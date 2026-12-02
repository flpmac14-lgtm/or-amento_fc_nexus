"""Inteligência Fiscal (planejamento 2027) — pedido do usuário (02/12/2026).

Roda nesta máquina dentro do ciclo de 15 min (sincronizar_controle_obras.py):
1. XMLs de 2026 com itens: entradas (REFORMA_XML_PASTA, pasta dos fornecedores) e
   saídas emitidas pela MACFAB (FISCAL_XML_EMITIDAS, padrão C:\\Sectra\\NE-ARQUIVOS).
   Incremental por sha256 (sincronizar_fiscal.estado, fora do git). Nada é movido nem
   alterado nas pastas. Duplicidade: a chave de acesso é a chave primária.
2. Notas do Sectra (FN_NFS e FN_NFE, filial 1, desde 2026) no máximo 1x por hora e só se
   mudou: cobertura da base e cancelamentos (STATUSNF='C' ou SITUACAO=2). Só SELECT.

Uso: python scripts/sincronizar_fiscal.py [--tudo]   (--tudo relê todos os XMLs)
"""

import hashlib
import json
import os
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(RAIZ / ".env")

from app.fiscal_xml import ler_nota  # noqa: E402
from app.orcamentos_salvos import _conectar  # noqa: E402

ESTADO = RAIZ / "sincronizar_fiscal.estado"
FILIAL = "1"
DESDE = "2026-01-01"
ANO_MIN = 26  # posição 3-4 da chave = ano de emissão (AA)
INTERVALO_ERP_S = 3600

DOC_CAMPOS = ["chave", "modelo", "numero", "serie", "dt_emissao", "tp_nf", "finalidade", "nat_op", "direcao",
              "emitida_macfab", "emit_cnpj", "dest_cnpj", "parceiro_cnpj", "parceiro_nome", "parceiro_uf",
              "parceiro_crt", "grupo", "cfop_principal", "n_itens", "vlr_total", "vlr_prod", "vlr_desc", "vlr_frete",
              "vlr_seg", "vlr_outro", "vlr_icms", "vlr_st", "vlr_ipi", "vlr_pis", "vlr_cofins", "vlr_bc_ibscbs",
              "vlr_cbs", "vlr_ibs", "tem_ibscbs", "protocolo_cstat", "origem", "arquivo", "sha256"]
ITEM_CAMPOS = ["chave", "n_item", "cprod", "xprod", "ncm", "cfop", "grupo", "qcom", "ucom", "vprod", "vdesc",
               "vfrete", "vseg", "voutro", "cst_icms", "orig", "vbc_icms", "picms", "vicms", "vst", "cst_ipi", "vipi",
               "cst_pis", "vpis", "cst_cofins", "vcofins", "cst_ibscbs", "cclasstrib", "vbc_ibscbs", "pcbs", "vcbs",
               "pibs", "vibs"]
SQL_DOC = f"""
insert into fi_documento ({", ".join(DOC_CAMPOS)}) values ({", ".join(["%s"] * len(DOC_CAMPOS))})
on conflict (chave) do update set {", ".join(f"{c} = excluded.{c}" for c in DOC_CAMPOS[1:])}, importado_em = now()
where fi_documento.sha256 <> excluded.sha256
returning (xmax = 0) as novo
"""
SQL_ITEM = f"insert into fi_item ({', '.join(ITEM_CAMPOS)}) values ({', '.join(['%s'] * len(ITEM_CAMPOS))})"

SQL_NFS = """
SELECT N.CODIGO, N.CHAVENFE, N.MODELO, N.ENTSAIDA, N.STATUSNF, N.SITUACAO, N.DTEMISSAO, N.VLRTOTAL, F.CGC, F.CPF, F.RAZAO
FROM FN_NFS N WITH (NOLOCK) LEFT JOIN FN_FORNECEDORES F WITH (NOLOCK) ON F.CODIGO = N.CLIENTE
WHERE N.FILIAL = ? AND N.DTEMISSAO >= ?
"""
SQL_NFE = """
SELECT N.CODIGO, N.CHAVENFE, N.MODELO, 'E', N.STATUSNF, N.SITUACAO, N.DTENTRADA, N.VLRNOTA, F.CGC, F.CPF, F.RAZAO
FROM FN_NFE N WITH (NOLOCK) LEFT JOIN FN_FORNECEDORES F WITH (NOLOCK) ON F.CODIGO = N.FORNECEDOR
WHERE N.FILIAL = ? AND N.DTENTRADA >= ?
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


def _pastas() -> list[tuple[str, Path]]:
    out = []
    forn = os.environ.get("REFORMA_XML_PASTA", "")
    emit = os.environ.get("FISCAL_XML_EMITIDAS", r"C:\Sectra\NE-ARQUIVOS")
    if forn:
        out.append(("fornecedores", Path(forn)))
    if emit:
        out.append(("emitidas", Path(emit)))
    return out


def _do_ano(p: Path) -> bool:
    """Pelo nome (chave) dá pra pular anos anteriores sem abrir o arquivo."""
    n = p.stem[-44:]
    return not (len(n) == 44 and n.isdigit()) or int(n[2:4]) >= ANO_MIN


def sincronizar_xml(tudo: bool = False) -> str | None:
    estado = _estado()
    enviados = set() if tudo else set(estado["enviados"])
    lidos = novos = atualizados = 0
    erros: list = []
    vistos: list[str] = []
    with _conectar() as conn, conn.cursor() as cur:
        for origem, raiz in _pastas():
            if not raiz.is_dir():
                erros.append([str(raiz), "pasta não encontrada"])
                continue
            for p in sorted(raiz.rglob("*.xml")):
                if not _do_ano(p):
                    continue
                conteudo = p.read_bytes()
                sha = hashlib.sha256(conteudo).hexdigest()
                if sha in enviados:
                    continue
                lidos += 1
                vistos.append(sha)
                try:
                    d, itens = ler_nota(conteudo)
                except ValueError as e:
                    erros.append([p.name, str(e)])
                    continue
                if not d["dt_emissao"] or d["dt_emissao"].year < 2000 + ANO_MIN:
                    continue
                d.update(origem=origem, arquivo=str(p.relative_to(raiz))[:260], sha256=sha)
                cur.execute(SQL_DOC, tuple(d.get(c) for c in DOC_CAMPOS))
                r = cur.fetchone()
                if r is None:
                    continue  # mesma chave e mesmo conteúdo (ex.: a nota está nas duas pastas)
                novos += r[0]
                atualizados += not r[0]
                cur.execute("delete from fi_item where chave = %s", (d["chave"],))
                cur.executemany(SQL_ITEM, [tuple(i.get(c) for c in ITEM_CAMPOS) for i in itens])
        conn.commit()
    if not lidos:
        return None
    estado["enviados"] = sorted(set(estado["enviados"]) | set(vistos))
    _salvar(estado)
    return f"fiscal: {lidos} XML lidos, {novos} novos, {atualizados} atualizados, {len(erros)} recusados"


def _conectar_erp():
    import pyodbc

    return pyodbc.connect(
        "DRIVER={ODBC Driver 17 for SQL Server};"
        f"SERVER={os.environ['ERP_SQL_SERVER']};DATABASE={os.environ['ERP_SQL_DATABASE']};"
        f"UID={os.environ['ERP_SQL_USER']};PWD={os.environ['ERP_SQL_PASSWORD']};TrustServerCertificate=yes",
        timeout=10,
    )


def _dig(v) -> str | None:
    s = "".join(c for c in str(v or "") if c.isdigit())
    return s or None


def sincronizar_sectra(forcar: bool = False) -> str | None:
    estado = _estado()
    if not forcar and time.time() - estado["erp_em"] < INTERVALO_ERP_S:
        return None
    linhas = {}
    with _conectar_erp() as erp:
        cur = erp.cursor()
        for origem, sql in (("NFS", SQL_NFS), ("NFE", SQL_NFE)):
            for cod, chave, modelo, es, status, sit, dt, valor, cgc, cpf, razao in cur.execute(sql, (FILIAL, DESDE)).fetchall():
                chave = (chave or "").strip()
                ok = len(chave) == 44 and chave.isdigit()
                id_ = chave if ok else f"{origem}:{cod}"
                linhas[id_] = (
                    id_, chave if ok else None, origem, (modelo or "").strip() or None, (es or "").strip() or None,
                    (status or "").strip() or None, (status or "").strip() == "C" or str(sit or "").strip() in ("2", "2.0"),
                    dt.date() if dt else None, float(valor) if valor is not None else None,
                    (_dig(cgc) or _dig(cpf) or "")[:14] or None, (razao or "").strip()[:160] or None,
                )
    h = hashlib.sha256(json.dumps(sorted(linhas.values()), default=str).encode()).hexdigest()
    estado["erp_em"] = time.time()
    if h == estado["erp_hash"]:
        _salvar(estado)
        return None
    with _conectar() as conn, conn.cursor() as cur:
        cur.executemany(
            """insert into fi_sectra_nota (id, chave, origem, modelo, entsaida, status, cancelada, dt, valor, cnpj, nome)
               values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               on conflict (id) do update set chave = excluded.chave, origem = excluded.origem, modelo = excluded.modelo,
               entsaida = excluded.entsaida, status = excluded.status, cancelada = excluded.cancelada, dt = excluded.dt,
               valor = excluded.valor, cnpj = excluded.cnpj, nome = excluded.nome, atualizado_em = now()""",
            list(linhas.values()),
        )
        cur.execute("""
            update fi_documento d set cancelada = s.cancelada,
                   cancelada_fonte = case when s.cancelada then 'Sectra (' || s.origem || ' status ' || coalesce(s.status, '?') || ')' end
            from fi_sectra_nota s where s.chave = d.chave and d.cancelada is distinct from s.cancelada""")
        conn.commit()
    estado["erp_hash"] = h
    _salvar(estado)
    canc = sum(1 for x in linhas.values() if x[6])
    return f"fiscal: {len(linhas)} notas do Sectra ({canc} canceladas)"


def sincronizar_se_mudou() -> list[str]:
    """Chamado pelo ciclo de 15 min. Devolve as linhas de resumo pro log."""
    out = []
    for f in (sincronizar_xml, sincronizar_sectra):
        r = f()
        if r:
            out.append(r)
    return out


if __name__ == "__main__":
    print(sincronizar_xml(tudo="--tudo" in sys.argv) or "XML: nada novo")
    print(sincronizar_sectra(forcar=True) or "Sectra: sem mudança")
