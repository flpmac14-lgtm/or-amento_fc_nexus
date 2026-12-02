"""Aba Reforma Tributária (IBS/CBS) — pedido do usuário (01/12/2026).

Roda nesta máquina dentro do ciclo de 15 min (sincronizar_controle_obras.py):
1. XMLs de fornecedores: varre REFORMA_XML_PASTA (com subpastas) e grava em
   rt_xml_documento só os arquivos novos/alterados (controle por sha256 em
   sincronizar_reforma.estado, fora do git). Nada é movido nem alterado na pasta.
2. Entradas do Sectra (FN_NFE, filial 1, desde REFORMA_ERP_DESDE): no máximo 1x por
   hora e só grava se mudou (rt_nota_erp). Só SELECT no ERP — regra combinada.
3. Regime oficial dos fornecedores (02/12/2026): consulta pública de CNPJ (BrasilAPI,
   base da Receita) pra quem não foi consultado há 7 dias — no máximo
   REGIME_POR_CICLO CNPJs por ciclo, pra não alongar o ciclo. Grava rt_fornecedor_regime.

Uso: python scripts/sincronizar_reforma.py [--pasta CAMINHO] [--simular] [--regimes]
"""

import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(RAIZ / ".env")

from app.orcamentos_salvos import _conectar  # noqa: E402
from app.reforma_xml import ler_xml  # noqa: E402

ESTADO = RAIZ / "sincronizar_reforma.estado"
FILIAL = "1"
ERP_DESDE = os.environ.get("REFORMA_ERP_DESDE", "2026-01-01")
INTERVALO_ERP_S = 3600
ORIGEM = "script-local"
REGIME_POR_CICLO = 30
REGIME_VALIDADE = "7 days"

CAMPOS = ["chave", "modelo", "numero", "serie", "dt_emissao", "finalidade", "emit_cnpj", "emit_nome", "emit_uf",
          "emit_crt", "dest_cnpj", "papel_macfab", "vlr_total", "tem_ibscbs", "cst_ibscbs", "cclasstrib",
          "vlr_base_ibscbs", "vlr_cbs", "vlr_ibs", "protocolo_cstat", "arquivo", "sha256"]
SQL_UPSERT_XML = f"""
insert into rt_xml_documento ({", ".join(CAMPOS)})
values ({", ".join(["%s"] * len(CAMPOS))})
on conflict (chave) do update set {", ".join(f"{c} = excluded.{c}" for c in CAMPOS[1:])}, importado_em = now()
where rt_xml_documento.sha256 <> excluded.sha256
returning (xmax = 0) as novo
"""

SQL_ENTRADAS = """
SELECT N.CHAVENFE, N.NRODOCUMENTO, F.CGC, F.RAZAO, N.DTENTRADA, N.VLRNOTA
FROM FN_NFE N WITH (NOLOCK)
LEFT JOIN FN_FORNECEDORES F WITH (NOLOCK) ON F.CODIGO = N.FORNECEDOR
WHERE N.FILIAL = ? AND N.DTENTRADA >= ? AND N.CHAVENFE IS NOT NULL
"""


def _estado() -> dict:
    try:
        e = json.loads(ESTADO.read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        e = {}
    e.setdefault("enviados", [])
    e.setdefault("erp_em", 0)
    e.setdefault("erp_hash", "")
    return e


def _salvar(e: dict) -> None:
    ESTADO.write_text(json.dumps(e), encoding="utf-8")


def _registrar(cur, tipo: str, lidos: int, novos: int, atualizados: int, ignorados: int, erros: list) -> None:
    cur.execute(
        "insert into rt_importacao (origem, tipo, lidos, novos, atualizados, ignorados, erros) values (%s,%s,%s,%s,%s,%s,%s)",
        (ORIGEM, tipo, lidos, novos, atualizados, ignorados, json.dumps(erros[:500], ensure_ascii=False)),
    )


def sincronizar_xml(pasta: str | None = None, simular: bool = False) -> str | None:
    pasta = pasta or os.environ.get("REFORMA_XML_PASTA", "")
    if not pasta:
        return None
    raiz = Path(pasta)
    if not raiz.is_dir():
        raise FileNotFoundError(f"pasta de XML da Reforma não encontrada: {raiz}")
    estado = _estado()
    enviados = set(estado["enviados"])
    linhas, erros, novos_hash, lidos = [], [], [], 0
    for p in sorted(raiz.rglob("*")):
        if not (p.is_file() and p.suffix.lower() == ".xml"):
            continue
        conteudo = p.read_bytes()
        sha = hashlib.sha256(conteudo).hexdigest()
        if sha in enviados:
            continue
        lidos += 1
        novos_hash.append(sha)
        try:
            d = ler_xml(conteudo)
        except ValueError as e:
            erros.append([p.name, str(e)])
            continue
        d["arquivo"], d["sha256"] = str(p.relative_to(raiz))[:260], sha
        linhas.append(tuple(d.get(c) for c in CAMPOS))
    if not lidos:
        return None
    if simular:
        return f"{lidos} XML novos na pasta: {len(linhas)} válidos, {len(erros)} recusados (simulado, nada gravado)"
    novos = atualizados = 0
    with _conectar() as conn, conn.cursor() as cur:
        for linha in linhas:
            cur.execute(SQL_UPSERT_XML, linha)
            r = cur.fetchone()
            if r is None:
                continue  # mesma chave, mesmo conteúdo
            if r[0]:
                novos += 1
            else:
                atualizados += 1
        ignorados = len(linhas) - novos - atualizados
        _registrar(cur, "xml", lidos, novos, atualizados, ignorados, erros)
        conn.commit()
    # Recusados também contam como vistos: reenviar o mesmo arquivo não muda nada.
    estado["enviados"].extend(novos_hash)
    _salvar(estado)
    return f"{lidos} XML: {novos} novos, {atualizados} atualizados, {ignorados} já existiam, {len(erros)} recusados"


def _conectar_erp():
    import pyodbc

    return pyodbc.connect(
        "DRIVER={ODBC Driver 17 for SQL Server};"
        f"SERVER={os.environ['ERP_SQL_SERVER']};DATABASE={os.environ['ERP_SQL_DATABASE']};"
        f"UID={os.environ['ERP_SQL_USER']};PWD={os.environ['ERP_SQL_PASSWORD']};TrustServerCertificate=yes",
        timeout=10,
    )


def sincronizar_entradas(simular: bool = False, forcar: bool = False) -> str | None:
    estado = _estado()
    if not forcar and time.time() - estado["erp_em"] < INTERVALO_ERP_S:
        return None
    with _conectar_erp() as erp:
        rows = erp.cursor().execute(SQL_ENTRADAS, (FILIAL, ERP_DESDE)).fetchall()
    notas = {}
    for chave, numero, cgc, razao, dtent, valor in rows:
        chave = (chave or "").strip()
        if len(chave) != 44 or not chave.isdigit():
            continue
        notas[chave] = (
            chave,
            str(numero).strip() if numero is not None else None,
            "".join(c for c in str(cgc or "") if c.isdigit())[:14] or None,
            (razao or "").strip()[:120] or None,
            dtent.date() if dtent else None,
            float(valor) if valor is not None else None,
        )
    h = hashlib.sha256(json.dumps(sorted(notas.values()), default=str).encode()).hexdigest()
    estado["erp_em"] = time.time()
    if h == estado["erp_hash"]:
        _salvar(estado)
        return None
    if simular:
        return f"{len(notas)} entradas do Sectra desde {ERP_DESDE} (simulado, nada gravado)"
    with _conectar() as conn, conn.cursor() as cur:
        cur.executemany(
            """insert into rt_nota_erp (chave, numero, cnpj, razao, dt_entrada, vlr_total) values (%s,%s,%s,%s,%s,%s)
               on conflict (chave) do update set numero = excluded.numero, cnpj = excluded.cnpj, razao = excluded.razao,
               dt_entrada = excluded.dt_entrada, vlr_total = excluded.vlr_total, atualizado_em = now()""",
            list(notas.values()),
        )
        _registrar(cur, "erp", len(rows), len(notas), 0, len(rows) - len(notas), [])
        conn.commit()
    estado["erp_hash"] = h
    _salvar(estado)
    return f"{len(notas)} entradas do Sectra gravadas (desde {ERP_DESDE})"


SQL_REGIME_PENDENTE = rf"""
select d.emit_cnpj from rt_xml_documento d
left join rt_fornecedor_regime r on r.cnpj = d.emit_cnpj
where d.dt_emissao >= %s and d.emit_cnpj ~ '^\d{{14}}$'
  and (r.cnpj is null or r.consultado_em < now() - interval '{REGIME_VALIDADE}')
group by d.emit_cnpj, r.consultado_em
order by r.consultado_em nulls first, sum(d.vlr_total) desc
limit %s
"""
SQL_UPSERT_REGIME = """
insert into rt_fornecedor_regime (cnpj, razao, situacao, simples, simples_desde, simples_exclusao, mei, porte, uf,
  ult_regime, ult_regime_ano, erro, consultado_em)
values (%(cnpj)s, %(razao)s, %(situacao)s, %(simples)s, %(simples_desde)s, %(simples_exclusao)s, %(mei)s, %(porte)s,
  %(uf)s, %(ult_regime)s, %(ult_regime_ano)s, %(erro)s, now())
on conflict (cnpj) do update set
  razao = coalesce(excluded.razao, rt_fornecedor_regime.razao),
  situacao = coalesce(excluded.situacao, rt_fornecedor_regime.situacao),
  simples = coalesce(excluded.simples, rt_fornecedor_regime.simples),
  simples_desde = coalesce(excluded.simples_desde, rt_fornecedor_regime.simples_desde),
  simples_exclusao = coalesce(excluded.simples_exclusao, rt_fornecedor_regime.simples_exclusao),
  mei = coalesce(excluded.mei, rt_fornecedor_regime.mei),
  porte = coalesce(excluded.porte, rt_fornecedor_regime.porte),
  uf = coalesce(excluded.uf, rt_fornecedor_regime.uf),
  ult_regime = coalesce(excluded.ult_regime, rt_fornecedor_regime.ult_regime),
  ult_regime_ano = coalesce(excluded.ult_regime_ano, rt_fornecedor_regime.ult_regime_ano),
  erro = excluded.erro, consultado_em = now()
"""


def consultar_cnpj(cnpj: str) -> dict:
    """Cadastro público do CNPJ (BrasilAPI → base da Receita). Erro vira campo 'erro'."""
    reg = {k: None for k in ("razao", "situacao", "simples", "simples_desde", "simples_exclusao", "mei", "porte", "uf",
                             "ult_regime", "ult_regime_ano", "erro")}
    reg["cnpj"] = cnpj
    for tent in range(3):
        try:
            req = urllib.request.Request(f"https://brasilapi.com.br/api/cnpj/v1/{cnpj}", headers={"User-Agent": "consulta-cnpj/1.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                d = json.load(r)
            rt = sorted(d.get("regime_tributario") or [], key=lambda x: x.get("ano") or 0)
            reg.update(
                razao=(d.get("razao_social") or "")[:160] or None,
                situacao=d.get("descricao_situacao_cadastral"),
                simples=d.get("opcao_pelo_simples"),
                simples_desde=d.get("data_opcao_pelo_simples"),
                simples_exclusao=d.get("data_exclusao_do_simples"),
                mei=d.get("opcao_pelo_mei"),
                porte=d.get("porte"),
                uf=d.get("uf"),
                ult_regime=rt[-1].get("forma_de_tributacao") if rt else None,
                ult_regime_ano=rt[-1].get("ano") if rt else None,
                erro=None,
            )
            return reg
        except urllib.error.HTTPError as e:
            reg["erro"] = f"HTTP {e.code}"
            if e.code == 404:
                return reg
        except Exception as e:  # rede/timeout: tenta de novo
            reg["erro"] = str(e)[:120]
        time.sleep(3 * (tent + 1))
    return reg


def sincronizar_regimes(limite: int = REGIME_POR_CICLO) -> str | None:
    with _conectar() as conn, conn.cursor() as cur:
        cur.execute(SQL_REGIME_PENDENTE, (ERP_DESDE, limite))
        cnpjs = [r[0] for r in cur.fetchall()]
        if not cnpjs:
            return None
        erros = 0
        for i, cnpj in enumerate(cnpjs):
            reg = consultar_cnpj(cnpj)
            erros += bool(reg["erro"])
            cur.execute(SQL_UPSERT_REGIME, reg)
            conn.commit()
            if i < len(cnpjs) - 1:
                time.sleep(0.8)
    return f"regime de {len(cnpjs)} fornecedores consultado na Receita ({erros} com erro)"


def sincronizar_se_mudou() -> list[str]:
    """Chamado pelo ciclo de 15 min. Devolve as linhas de resumo pro log."""
    out = []
    for f in (sincronizar_xml, sincronizar_entradas, sincronizar_regimes):
        r = f()
        if r:
            out.append(r)
    return out


if __name__ == "__main__":
    if "--regimes" in sys.argv:
        print(sincronizar_regimes(limite=10_000) or "Regimes: todos consultados nos últimos 7 dias")
        sys.exit(0)
    simular = "--simular" in sys.argv
    pasta = sys.argv[sys.argv.index("--pasta") + 1] if "--pasta" in sys.argv else None
    print(sincronizar_xml(pasta, simular) or "XML: nada novo")
    print(sincronizar_entradas(simular, forcar=True) or "Entradas do Sectra: sem mudança")
