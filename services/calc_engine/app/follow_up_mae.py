"""Follow up como "filha" do Controle de obras (a "mãe").

Pedido explícito do usuário — reproduz o que a planilha faz com PROCV pelo
PO na aba OBRAS (ver supabase/migrations/0015_follow_up_mae_filha.sql):

- `propagar()`: roda a cada sincronização da Controle de obras (script
  agendado de 15 min). Atualiza nos itens do Follow up os campos que vêm da
  mãe (PROCV = primeira linha da aba OBRAS com aquele PO) e cria os pedidos
  com ST = "A" que ainda não estão no Follow up, no fim da lista. Itens cujo
  PO sumiu da mãe ficam como estão (o PROCV daria #N/D; guardamos o último
  valor conhecido).
- `editar()`: grava na hora um campo de acompanhamento digitado no app
  (etapas, coleta, fornecedor, orçamentos, obs. Felipe/Marcelo, preço
  previsto). Campos da mãe são recusados — não são editáveis.
- `calcular_status()`: a mesma fórmula da coluna Status da aba Gerencia.
"""

from __future__ import annotations

import re
import uuid
from datetime import date, datetime, timezone

from app.follow_up import ETAPAS, carregar_itens
from app.orcamentos_salvos import _conectar

# campo do Follow up → (campo da mãe em controle_obras_status.colunas, tipo)
CAMPOS_MAE: dict[str, tuple[str, str]] = {
    "prazo_contratual": ("pz_c", "data"),
    "cliente": ("cl", "texto"),
    "quantidade": ("qt", "numero"),
    "mac": ("mac", "texto"),
    "desenho": ("desenho", "texto"),
    "descricao": ("descricao", "texto"),
    "obs_alisson": ("obs", "texto"),
    "cor2": ("cor", "texto"),
    "cor_2": ("cor3", "texto"),
    "plano_pintura": ("ppu", "texto"),
    "st": ("st", "texto"),
    "nf": ("nf", "texto"),
    "tipagem": ("tipar", "texto"),
    "peso_unid": ("kg_pc", "numero"),
    "peso_total": ("kg_tot", "numero"),
    # Pedido do usuário (15/10/2026) — migrations 0046/0047: texto, tudo o que
    # está na planilha (datas viram dd/mm/aaaa, "3P", "CANCELADO …" ficam como estão).
    "meta": ("meta", "texto"),
}

# Campos de acompanhamento — os únicos editáveis no app.
CAMPOS_EDITAVEIS: dict[str, str] = {
    **{e: "etapa" for e in ETAPAS},
    "coleta": "coleta",
    "fornecedor": "texto",
    "orcamento_terceirizado_unid": "numero",
    "orcamento_custo_macfab_unid": "numero",
    "obs_felipe_marcelo": "texto",
    "preco_previsto": "numero",
    # Tique F.Material (migration 0033): esperando material pra fabricar.
    "falta_material": "booleano",
    # Tique M.Chegou (migration 0056): o material chegou do fornecedor.
    "material_chegou": "booleano",
    # Prioridade (migration 0087): 1 = 1º, 2 = 2º… — igual à ordem do Corte.
    "prioridade": "prioridade",
}

_NOMES_ETAPAS = {"eng": "Engenharia", "cor": "Corte", "mon": "Montagem", "sol": "Solda",
                 "usi": "Usinagem", "dob": "Dobra", "jat": "Jato", "pin": "Pintura"}


class CampoNaoEditavel(ValueError):
    pass


def calcular_status(etapas: dict) -> str:
    """=SE(CONT.SE(I:P;100)=8;"Pronto";"Falta "&<etapas ≠ 100, separadas por ", ">)"""
    faltando = [_NOMES_ETAPAS[e] for e in ETAPAS if _num(etapas.get(e)) != 100]
    return "Pronto" if not faltando else "Falta " + ", ".join(faltando)


def _num(v):
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


# --- conversão dos valores da mãe --------------------------------------------

def _valor_mae(v, tipo: str):
    if v is None or v == "":
        return None
    eh_data = isinstance(v, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", v)
    if tipo == "data":
        return date.fromisoformat(v) if eh_data else None
    if tipo == "numero":
        if isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return float(v)
        return _numero_br(str(v))
    # texto / código: nunca como número (não perde zero nem vira "7972.0")
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    if eh_data:
        return date.fromisoformat(v).strftime("%d/%m/%Y")
    return str(v)


def _numero_br(s: str):
    s = s.strip().replace("R$", "").replace("%", "").strip()
    if not s:
        return None
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})*(,\d+)?|-?\d+(,\d+)?", s):
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _igual(a, b) -> bool:
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, (int, float)) or hasattr(a, "is_finite"):
        try:
            return abs(float(a) - float(b)) < 1e-9
        except (TypeError, ValueError):
            return False
    return str(a) == str(b)


# --- propagação mãe → filha ---------------------------------------------------

def propagar(forcar: bool = False) -> dict:
    agora = datetime.now(timezone.utc)
    with _conectar() as conn, conn.cursor() as cur:
        cur.execute("select pg_advisory_xact_lock(hashtext('follow_up_mae'))")
        cur.execute("select colunas, arquivo_sha256, propagado_sha256, propagado_itens from controle_obras_status where id = 1")
        st = cur.fetchone()
        if not st:
            return {"atualizados": 0, "novos": 0, "motivo": "Controle de obras ainda não sincronizado"}
        # Egress do Supabase (migration 0025): só relê a mãe (~9 MB) se ela
        # mudou ou se entrou/saiu item da filha desde a última propagação.
        cur.execute("select count(*) from follow_up_itens")
        itens_antes = cur.fetchone()[0]
        if not forcar and st[1] and st[1] == st[2] and itens_antes == st[3]:
            return {"atualizados": 0, "novos": 0, "encerrados": 0, "motivo": "mãe sem alteração"}
        indice = {c["campo"]: i for i, c in enumerate(st[0]) if c.get("campo")}
        faltando = [m for m, _ in CAMPOS_MAE.values() if m not in indice] + ([] if "po" in indice else ["po"])
        if faltando:
            raise ValueError(f"Colunas da Controle de obras não encontradas: {', '.join(faltando)}")

        # PROCV exato: primeira linha com o PO (sem diferenciar maiúsculas).
        cur.execute("select linha_planilha, valores from controle_obras_linhas order by linha_planilha")
        mae: dict[str, tuple[int, list]] = {}
        for linha, valores in cur.fetchall():
            po = valores[indice["po"]]
            if po is None or str(po).strip() == "":
                continue
            mae.setdefault(_valor_mae(po, "texto").upper(), (linha, valores))

        campos = list(CAMPOS_MAE)
        cur.execute(f"select id, po, {', '.join(campos)}, ano from follow_up_itens")
        existentes = cur.fetchall()
        pos_existentes = {str(r[1]).upper() for r in existentes}

        atualizacoes = []
        # Sininho (migration 0019): ST que muda de/para "A" vira notificação.
        notificacoes = []
        i_st, i_cli, i_desc = campos.index("st"), campos.index("cliente"), campos.index("descricao")
        for row in existentes:
            item_id, po, atuais, ano_atual = row[0], row[1], row[2:-1], row[-1]
            achado = mae.get(str(po).upper())
            if not achado:
                continue
            linha, valores = achado
            novos = [_valor_mae(valores[indice[m]], t) for m, t in CAMPOS_MAE.values()]
            prazo = novos[campos.index("prazo_contratual")]
            ano = prazo.year if prazo else ano_atual
            if all(_igual(a, b) for a, b in zip(atuais, novos)) and ano == ano_atual:
                continue
            atualizacoes.append((*novos, ano, linha, agora, item_id))
            st_antes, st_depois = atuais[i_st], novos[i_st]
            if (st_antes == "A") != (st_depois == "A"):
                notificacoes.append(("encerrado" if st_antes == "A" else "reaberto", item_id, po,
                                     novos[i_cli], novos[i_desc], st_antes, st_depois))

        if atualizacoes:
            sets = ", ".join(f"{c} = %s" for c in campos)
            cur.executemany(
                f"""update follow_up_itens set {sets}, ano = %s, mae_linha = %s, mae_sincronizada_em = %s,
                    updated_at = now() where id = %s""",
                atualizacoes,
            )

        # Pedidos ativos da mãe que ainda não estão no Follow up → entram no fim.
        cur.execute("select coalesce(max(linha_planilha), 2) from follow_up_itens")
        proxima_linha = cur.fetchone()[0] + 1
        status_vazio = calcular_status({})
        inseridos = []
        for po_upper, (linha, valores) in mae.items():  # dict mantém a ordem da planilha
            if po_upper in pos_existentes or _valor_mae(valores[indice["st"]], "texto") != "A":
                continue
            novos = [_valor_mae(valores[indice[m]], t) for m, t in CAMPOS_MAE.values()]
            prazo = novos[campos.index("prazo_contratual")]
            po = _valor_mae(valores[indice["po"]], "texto")
            novo_id = uuid.uuid4()
            inseridos.append((novo_id, po, po, *novos, prazo.year if prazo else None, status_vazio,
                              proxima_linha, linha, agora))
            notificacoes.append(("novo", novo_id, po, novos[i_cli], novos[i_desc], None, "A"))
            proxima_linha += 1
        if inseridos:
            cur.executemany(
                f"""insert into follow_up_itens (id, chave, po, {', '.join(campos)}, ano, status, linha_planilha,
                        mae_linha, mae_sincronizada_em, origem, oculta_na_planilha, cores, dados_originais,
                        hash_conteudo)
                    values (%s, %s, %s, {', '.join(['%s'] * len(campos))}, %s, %s, %s, %s, %s,
                            'controle_obras', false, '{{}}', '{{}}', '')""",
                inseridos,
            )
        if notificacoes:
            cur.executemany(
                """insert into follow_up_notificacoes (tipo, item_id, po, cliente, descricao, st_antes, st_depois)
                   values (%s, %s, %s, %s, %s, %s, %s)""",
                notificacoes,
            )
        cur.execute(
            "update controle_obras_status set propagado_sha256 = %s, propagado_itens = %s where id = 1",
            (st[1], itens_antes + len(inseridos)),
        )
        conn.commit()
    return {"atualizados": len(atualizacoes), "novos": len(inseridos),
            "encerrados": sum(1 for n in notificacoes if n[0] == "encerrado")}


def listar_notificacoes(limite: int = 200) -> list[dict]:
    """Últimas notificações do sininho (mais recentes primeiro)."""
    with _conectar() as conn, conn.cursor() as cur:
        cur.execute(
            """select id, tipo, item_id, po, cliente, descricao, st_antes, st_depois, criado_em
               from follow_up_notificacoes order by criado_em desc, id desc limit %s""",
            (max(1, min(limite, 1000)),),
        )
        return [
            {"id": r[0], "tipo": r[1], "item_id": str(r[2]) if r[2] else None, "po": r[3], "cliente": r[4],
             "descricao": r[5], "st_antes": r[6], "st_depois": r[7], "criado_em": r[8].isoformat()}
            for r in cur.fetchall()
        ]


# --- edição no app ------------------------------------------------------------

def _converter_edicao(campo: str, valor):
    tipo = CAMPOS_EDITAVEIS[campo]
    if tipo == "booleano":
        return valor is True or str(valor).strip().lower() in ("true", "1", "sim")
    if valor is None or (isinstance(valor, str) and valor.strip() == ""):
        return None
    if tipo == "prioridade":
        texto = str(valor).strip().rstrip("ºo°ª.").strip()
        if not texto.isdigit() or not 1 <= int(texto) <= 999:
            raise ValueError("Prioridade: informe um número inteiro de 1 a 999 (1 = 1º).")
        return int(texto)
    if tipo == "etapa":
        n = valor if isinstance(valor, (int, float)) and not isinstance(valor, bool) else _numero_br(str(valor))
        if n is None or not 0 <= float(n) <= 100:
            raise ValueError(f"{campo.upper()}: informe um percentual de 0 a 100.")
        return float(n)
    if tipo == "numero":
        n = valor if isinstance(valor, (int, float)) and not isinstance(valor, bool) else _numero_br(str(valor))
        if n is None:
            raise ValueError(f"{campo}: valor numérico inválido ('{valor}').")
        return float(n)
    return str(valor).strip()


# --- imagem colada/enviada pelo app -------------------------------------------
# Pedido explícito do usuário: clicar na coluna Foto e colar (Ctrl+V) uma
# imagem copiada. Guarda no mesmo esquema das fotos que vieram da planilha
# (follow_up_midias deduplicado por hash + vínculo em follow_up_imagens).

IMAGEM_MAX_BYTES = 15 * 1024 * 1024
_LADO_MAX = 2400
_TAMANHO_SEM_RECOMPRIMIR = 1_500_000


class ImagemInvalida(ValueError):
    pass


def preparar_imagem(conteudo: bytes) -> tuple[bytes, str, int, int]:
    """Valida que é imagem; reduz/recomprime só se for grande (print de tela
    em 4K, foto de celular). Devolve (bytes, content_type, largura, altura)."""
    import io

    from PIL import Image, ImageOps

    if len(conteudo) > IMAGEM_MAX_BYTES:
        raise ImagemInvalida("Imagem grande demais (limite 15 MB).")
    try:
        im = Image.open(io.BytesIO(conteudo))
        im.load()
    except Exception as e:  # noqa: BLE001 — qualquer falha do Pillow = não é imagem
        raise ImagemInvalida("O arquivo enviado não é uma imagem válida.") from e
    formato = (im.format or "").upper()
    tipos = {"PNG": "image/png", "JPEG": "image/jpeg", "GIF": "image/gif", "WEBP": "image/webp"}
    if formato in tipos and len(conteudo) <= _TAMANHO_SEM_RECOMPRIMIR and max(im.size) <= _LADO_MAX:
        return conteudo, tipos[formato], im.size[0], im.size[1]

    im = ImageOps.exif_transpose(im)
    im.thumbnail((_LADO_MAX, _LADO_MAX))
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        fundo = Image.new("RGB", im.size, (255, 255, 255))
        fundo.paste(im, mask=im.split()[-1])
        im = fundo
    elif im.mode != "RGB":
        im = im.convert("RGB")
    saida = io.BytesIO()
    im.save(saida, "JPEG", quality=85, optimize=True)
    return saida.getvalue(), "image/jpeg", im.size[0], im.size[1]


# Mesmo nº de desenho = mesma peça (pedido do usuário 11/11/2026): a imagem
# anexada num item vai também pros outros itens com o mesmo desenho, e a
# remoção também vale pra todos eles. Só desenho com algum dígito (evita
# juntar itens por texto genérico).
_SQL_MESMO_DESENHO = """
    select o.id from follow_up_itens o, follow_up_itens a
     where a.id = %s and o.id <> a.id
       and a.desenho ~ '[0-9]'
       and upper(trim(o.desenho)) = upper(trim(a.desenho))
"""


def _ids_mesmo_desenho(cur, item_id: str) -> list[str]:
    cur.execute(_SQL_MESMO_DESENHO, (item_id,))
    return [str(r[0]) for r in cur.fetchall()]


def _vincular_na_frente(cur, item_id: str, sha: str, enviada_por: str | None) -> None:
    # Imagem nova entra na FRENTE (pedido do usuário 07/11/2026): trocou a foto no Follow up,
    # ela vira a principal em todo lugar que mostra a 1ª (Croqui, OP, Almoxarifado, Data book…).
    cur.execute("delete from follow_up_imagens_removidas where item_id = %s and midia_sha256 = %s", (item_id, sha))
    frente = "(select coalesce(min(ordem), 1) - 1 from follow_up_imagens where item_id = %s)"
    # Já tem essa mesma imagem (ex.: veio da planilha): só passa pra frente, sem duplicar.
    cur.execute(f"update follow_up_imagens set ordem = {frente} where item_id = %s and midia_sha256 = %s",
                (item_id, item_id, sha))
    if not cur.rowcount:
        cur.execute(
            f"""insert into follow_up_imagens (item_id, midia_sha256, ordem, origem, enviada_por)
                values (%s, %s, {frente}, 'enviada_app', %s)""",
            (item_id, sha, item_id, enviada_por),
        )
    cur.execute("update follow_up_itens set editado_em = now(), editado_por = %s, updated_at = now() where id = %s",
                (enviada_por, item_id))


def _com_replicados(cur, item_id: str, outros: list[str]) -> dict:
    item = carregar_itens(cur, item_id)[0]
    item["replicados"] = [carregar_itens(cur, o)[0] for o in outros]
    return item


def adicionar_imagem(item_id: str, conteudo: bytes, enviada_por: str | None = None) -> dict | None:
    import hashlib

    dados, tipo, largura, altura = preparar_imagem(conteudo)
    sha = hashlib.sha256(dados).hexdigest()
    with _conectar() as conn, conn.cursor() as cur:
        cur.execute("select 1 from follow_up_itens where id = %s for update", (item_id,))
        if not cur.fetchone():
            return None
        cur.execute(
            """insert into follow_up_midias (sha256, content_type, conteudo, largura, altura, tamanho)
               values (%s, %s, %s, %s, %s, %s) on conflict (sha256) do nothing""",
            (sha, tipo, dados, largura, altura, len(dados)),
        )
        outros = _ids_mesmo_desenho(cur, item_id)
        for i in [item_id, *outros]:
            _vincular_na_frente(cur, i, sha, enviada_por)
        item = _com_replicados(cur, item_id, outros)
        conn.commit()
    return item


def remover_imagem(imagem_id: str, removida_por: str | None = None) -> dict | None:
    """Remove a imagem do item — e a mesma imagem dos outros itens com o mesmo
    desenho. Se veio da planilha, fica anotada em follow_up_imagens_removidas
    pra a sync de 15 min não trazer de volta."""
    with _conectar() as conn, conn.cursor() as cur:
        cur.execute("select item_id, midia_sha256 from follow_up_imagens where id = %s", (imagem_id,))
        row = cur.fetchone()
        if not row:
            return None
        item_id, sha = str(row[0]), row[1]
        outros = _ids_mesmo_desenho(cur, item_id)
        cur.execute(
            "select item_id, origem from follow_up_imagens where midia_sha256 = %s and item_id = any(%s::uuid[])",
            (sha, [item_id, *outros]),
        )
        afetados = cur.fetchall()
        for it, origem in afetados:
            if origem != "enviada_app":
                cur.execute(
                    """insert into follow_up_imagens_removidas (item_id, midia_sha256, removida_por)
                       values (%s, %s, %s) on conflict do nothing""",
                    (it, sha, removida_por),
                )
            cur.execute("delete from follow_up_imagens where item_id = %s and midia_sha256 = %s", (it, sha))
            cur.execute("update follow_up_itens set editado_em = now(), editado_por = %s, updated_at = now() "
                        "where id = %s", (removida_por, it))
        # A mídia em si fica guardada se ainda houver uso (ou se foi removida da
        # planilha — a anotação em _removidas aponta pra ela).
        cur.execute(
            "delete from follow_up_midias m where sha256 = %s and not exists "
            "(select 1 from follow_up_imagens i where i.midia_sha256 = m.sha256) and not exists "
            "(select 1 from fotos_setor f where f.midia_sha256 = m.sha256) and not exists "
            "(select 1 from pintura_fotos p where p.midia_sha256 = m.sha256) and not exists "
            "(select 1 from follow_up_imagens_removidas r where r.midia_sha256 = m.sha256)",
            (sha,),
        )
        replicados = sorted({str(it) for it, _ in afetados} - {item_id})
        item = _com_replicados(cur, item_id, replicados)
        conn.commit()
    return item


def editar(item_id: str, alteracoes: dict, editado_por: str | None = None) -> dict | None:
    if not alteracoes:
        raise ValueError("Nada para salvar.")
    bloqueados = [c for c in alteracoes if c not in CAMPOS_EDITAVEIS]
    if bloqueados:
        raise CampoNaoEditavel(
            f"Campo(s) não editável(is) no app: {', '.join(bloqueados)} — vêm da Controle de obras ou são calculados."
        )
    valores = {c: _converter_edicao(c, v) for c, v in alteracoes.items()}
    if "coleta" in valores:
        m = re.fullmatch(r"(\d{1,2})/(\d{1,2})/(\d{2,4})", valores["coleta"] or "")
        coleta_data = None
        if m:
            d, mes, a = (int(x) for x in m.groups())
            try:
                coleta_data = date(a + 2000 if a < 100 else a, mes, d)
                valores["coleta"] = coleta_data.strftime("%d/%m/%Y")
            except ValueError:
                coleta_data = None
        valores["coleta_data"] = coleta_data

    with _conectar() as conn, conn.cursor() as cur:
        cur.execute(f"select {', '.join(ETAPAS)} from follow_up_itens where id = %s for update", (item_id,))
        row = cur.fetchone()
        if not row:
            return None
        if any(e in valores for e in ETAPAS):
            etapas = dict(zip(ETAPAS, row))
            etapas.update({e: valores[e] for e in ETAPAS if e in valores})
            valores["status"] = calcular_status(etapas)
        sets = ", ".join(f"{c} = %s" for c in valores)
        cur.execute(
            f"update follow_up_itens set {sets}, editado_em = now(), editado_por = %s, updated_at = now() where id = %s",
            (*valores.values(), editado_por, item_id),
        )
        item = carregar_itens(cur, item_id)[0]
        conn.commit()
    return item
