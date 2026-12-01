"""Leitura dos XMLs de fornecedores (NF-e 55 / CT-e 57) para a aba Reforma Tributária.
Porte de macfab-cbs-painel/app/xml_import.py (mesma regra). Usado por
scripts/sincronizar_reforma.py; a tela faz a mesma leitura no navegador (lib/reforma.ts).
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import datetime
from decimal import Decimal, InvalidOperation

CNPJ_BASE = "13014242"   # MACFAB (filial 1). BRASMETAL fica fora do escopo.
FINALIDADE = {"1": "normal", "2": "complementar", "3": "ajuste", "4": "devolucao"}
TOMA_PARTE = {"0": "rem", "1": "exped", "2": "receb", "3": "dest"}
CRT = {"1": "Simples Nacional", "2": "Simples (excesso de sublimite)", "3": "Regime normal", "4": "MEI"}

DESDE_REFORMA = datetime(2026, 1, 1)
PRONTO = "Destaca IBS/CBS"
PARCIAL = "Destaca em parte"
NAO_DESTACA = "Não destaca"
SIMPLES = "Simples/MEI sem destaque"
SEM_2026 = "Sem documentos em 2026"
SITUACOES = [NAO_DESTACA, PARCIAL, SIMPLES, PRONTO, SEM_2026]


def _ln(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _first(el, nome):
    if el is None:
        return None
    for e in el.iter():
        if _ln(e.tag) == nome:
            return e
    return None


def _child(el, nome):
    if el is None:
        return None
    for e in el:
        if _ln(e.tag) == nome:
            return e
    return None


def _txt(el, nome):
    e = _first(el, nome)
    return e.text.strip() if e is not None and e.text else None


def _dec(v):
    try:
        return Decimal(v) if v not in (None, "") else None
    except InvalidOperation:
        return None


def _doc(el):
    if el is None:
        return None
    for nome in ("CNPJ", "CPF"):
        c = _child(el, nome)
        if c is not None and c.text:
            return c.text.strip()
    return None


def _data(v):
    if not v:
        return None
    try:
        return datetime.fromisoformat(v[:19]) if "T" in v else datetime.fromisoformat(v[:10])
    except ValueError:
        return None


def _papel_cte(inf, cnpj_base):
    partes = {p: _doc(_child(inf, p)) for p in ("rem", "exped", "receb", "dest")}
    toma4 = _first(inf, "toma4")
    if toma4 is not None:
        tomador = _doc(toma4)
    else:
        toma = _txt(_first(inf, "toma3"), "toma")
        tomador = partes.get(TOMA_PARTE.get(toma or "", ""))
    if tomador and tomador.startswith(cnpj_base):
        return "tomador"
    if any(d and d.startswith(cnpj_base) for d in partes.values()):
        return "participante"
    return "outro"


def _ibscbs(inf):
    grupos = [e for e in inf.iter() if _ln(e.tag) == "IBSCBS"]
    csts = sorted({_txt(g, "CST") for g in grupos} - {None})
    classes = sorted({_txt(g, "cClassTrib") for g in grupos} - {None})
    tot = _first(inf, "IBSCBSTot")
    if tot is not None:
        base = _dec(_txt(tot, "vBCIBSCBS"))
        cbs = _dec(_txt(_child(tot, "gCBS"), "vCBS"))
        v = _child(_child(tot, "gIBS"), "vIBS")
        ibs = _dec(v.text if v is not None else None)
    elif grupos:
        base = cbs = ibs = None
        for g in grupos:
            gi = _child(g, "gIBSCBS")
            if gi is None:
                continue
            base = (base or Decimal(0)) + (_dec(_txt(gi, "vBC")) or 0)
            cbs = (cbs or Decimal(0)) + (_dec(_txt(_child(gi, "gCBS"), "vCBS")) or 0)
            v = _child(gi, "vIBS")
            ibs = (ibs or Decimal(0)) + (_dec(v.text if v is not None else None) or 0)
    else:
        base = cbs = ibs = None
    if grupos and cbs is None:
        cbs = Decimal(0)   # grupo presente sem valor (ex.: CST 410) = zero real
    return dict(tem_ibscbs=bool(grupos), cst_ibscbs=",".join(csts)[:60] or None,
                cclasstrib=",".join(classes)[:120] or None, vlr_base_ibscbs=base, vlr_cbs=cbs, vlr_ibs=ibs)


def ler_xml(conteudo: bytes, cnpj_base: str = CNPJ_BASE) -> dict:
    """nfeProc/cteProc → dicionário. ValueError com o motivo quando o arquivo não serve."""
    if not conteudo.strip():
        raise ValueError("arquivo vazio")
    if b"<!DOCTYPE" in conteudo[:2048] or b"<!ENTITY" in conteudo[:4096]:
        raise ValueError("XML com DTD/entidades não é aceito")
    try:
        root = ET.fromstring(conteudo)
    except ET.ParseError as e:
        raise ValueError(f"XML inválido ({e})") from None
    raiz = _ln(root.tag)
    inf = _first(root, "infNFe") if raiz in ("nfeProc", "NFe") else _first(root, "infCte")
    if inf is None:
        raise ValueError(f"não é NF-e nem CT-e (raiz {raiz})")
    chave = (inf.get("Id") or "")[-44:]
    if not (len(chave) == 44 and chave.isdigit()):
        raise ValueError("chave de acesso ausente")
    ide, emit = _child(inf, "ide"), _child(inf, "emit")
    modelo = _txt(ide, "mod") or chave[20:22]
    if _txt(ide, "tpAmb") == "2":
        raise ValueError("documento de homologação (tpAmb=2)")
    d = dict(chave=chave, modelo=modelo, numero=_txt(ide, "nNF") or _txt(ide, "nCT"), serie=_txt(ide, "serie"),
             dt_emissao=_data(_txt(ide, "dhEmi") or _txt(ide, "dEmi")),
             finalidade=FINALIDADE.get(_txt(ide, "finNFe") or ""),
             emit_cnpj=_doc(emit), emit_nome=(_txt(emit, "xNome") or "")[:120] or None,
             emit_uf=_txt(_first(emit, "enderEmit"), "UF"), emit_crt=_txt(emit, "CRT"),
             protocolo_cstat=_txt(_first(root, "infProt"), "cStat"))
    d["dest_cnpj"] = _doc(_child(inf, "dest"))
    if modelo == "57":
        d["papel_macfab"] = _papel_cte(inf, cnpj_base)
        d["vlr_total"] = _dec(_txt(_first(inf, "vPrest"), "vTPrest"))
    else:
        d["papel_macfab"] = "destinatario" if (d["dest_cnpj"] or "").startswith(cnpj_base) else "outro"
        d["vlr_total"] = _dec(_txt(_first(inf, "ICMSTot"), "vNF"))
    if (d["emit_cnpj"] or "").startswith(cnpj_base):
        raise ValueError("emitido pela própria MACFAB (não é documento de fornecedor)")
    if d["papel_macfab"] == "outro":
        raise ValueError("MACFAB não é destinatária nem tomadora")
    d.update(_ibscbs(inf))
    return d


def prontidao(docs) -> list[dict]:
    """Agrupa por emitente e classifica pelo destaque do grupo IBS/CBS desde 01/01/2026.
    `docs`: objetos com os atributos de RtXmlDocumento (só destinatário/tomador)."""
    por: dict[str, dict] = {}
    for x in sorted(docs, key=lambda d: d.dt_emissao or datetime.min):
        f = por.setdefault(x.emit_cnpj or "?", dict(
            cnpj=x.emit_cnpj, nome=x.emit_nome, uf=x.emit_uf, crt=None, modelos=set(), docs=0, valor=0.0,
            docs_2026=0, valor_2026=0.0, com_grupo=0, sem_grupo=0, cbs_2026=0.0, csts=set(),
            ultimo=None, ultimo_sem_grupo=None, ultimo_com_grupo=None))
        f["docs"] += 1
        f["valor"] += float(x.vlr_total or 0)
        f["modelos"].add(x.modelo)
        f["nome"], f["crt"] = x.emit_nome or f["nome"], x.emit_crt or f["crt"]
        f["ultimo"] = x.dt_emissao
        if x.dt_emissao and x.dt_emissao >= DESDE_REFORMA:
            f["docs_2026"] += 1
            f["valor_2026"] += float(x.vlr_total or 0)
            if x.tem_ibscbs:
                f["com_grupo"] += 1
                f["cbs_2026"] += float(x.vlr_cbs or 0)
                f["ultimo_com_grupo"] = x.dt_emissao
                if x.cst_ibscbs:
                    f["csts"].update(x.cst_ibscbs.split(","))
            else:
                f["sem_grupo"] += 1
                f["ultimo_sem_grupo"] = x.dt_emissao
    out = []
    fmt = lambda d: d.strftime("%Y-%m-%d") if d else None
    for f in por.values():
        if not f["docs_2026"]:
            sit = SEM_2026
        elif not f["sem_grupo"]:
            sit = PRONTO
        elif f["com_grupo"]:
            sit = PARCIAL
        elif f["crt"] in ("1", "2", "4"):
            sit = SIMPLES
        else:
            sit = NAO_DESTACA
        # Parcial que já corrigiu: a última nota sem grupo é anterior à última com grupo.
        corrigido = sit == PARCIAL and f["ultimo_com_grupo"] and f["ultimo_sem_grupo"] < f["ultimo_com_grupo"]
        out.append({**f, "situacao": sit, "regime": CRT.get(f["crt"], "não informado"),
                    "parcial_corrigido": bool(corrigido),
                    "modelos": ",".join(sorted(f["modelos"])), "csts": ",".join(sorted(f["csts"])),
                    "ultimo": fmt(f["ultimo"]), "ultimo_sem_grupo": fmt(f["ultimo_sem_grupo"]),
                    "ultimo_com_grupo": fmt(f["ultimo_com_grupo"]),
                    "valor": round(f["valor"], 2), "valor_2026": round(f["valor_2026"], 2),
                    "cbs_2026": round(f["cbs_2026"], 2)})
    ordem = {s: i for i, s in enumerate(SITUACOES)}
    return sorted(out, key=lambda f: (ordem[f["situacao"]], -f["valor_2026"], -f["valor"]))


def precisa_cobrar(f: dict) -> bool:
    """Regime normal sem destaque, ou parcial cuja nota mais recente ainda veio sem o grupo."""
    return f["situacao"] == NAO_DESTACA or (f["situacao"] == PARCIAL and not f["parcial_corrigido"])
