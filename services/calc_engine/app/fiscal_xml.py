"""Inteligência Fiscal (planejamento 2027) — leitura completa de NF-e/CT-e, com itens.

Pedido do usuário (02/12/2026). Diferente de reforma_xml.py (só cabeçalho e só
fornecedores), aqui entram também as notas EMITIDAS pela MACFAB (vendas, remessas,
devoluções) e cada item com NCM, CFOP, CST/CSOSN e tributos destacados.

Os valores são os DESTACADOS no documento: não são tributo recolhido nem crédito
aproveitado (isso depende da apuração do escritório).
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from decimal import Decimal

from app.reforma_xml import CNPJ_BASE, FINALIDADE, _child, _data, _dec, _doc, _first, _ln, _papel_cte, _txt

# --- Classificação da operação pelo CFOP (3 últimos dígitos) -------------------------
# Remessas e retornos NÃO contam como compra/faturamento efetivo.
_GRUPOS = [
    ("devolucao", {*range(201, 213), 410, 411, 503, 553, 555, 660, 661, 662, 918, 919}),
    ("transferencia", {*range(151, 160), 408, 409, 552, 557, 658, 659}),
    ("industrializacao", {124, 125}),          # serviço de industrialização (por/para terceiros)
    ("remessa_industrializacao", {901, 902, 903, 924, 925}),
    ("frete", {*range(351, 361), 932}),
    ("servico", {933}),
    ("ativo", {551, 406}),
    ("uso_consumo", {556, 407, 653}),
    ("energia_comunicacao", {*range(251, 258), *range(301, 308)}),
    ("compra_venda", {*range(101, 129), *range(401, 406), 651, 652, 654, 655, 656, 922, 923}),
    ("remessa_retorno", set(range(904, 950))),
]
OPERACOES = {
    "compra_venda": ("Compra", "Venda"),
    "industrializacao": ("Industrialização por terceiros", "Industrialização para terceiros"),
    "frete": ("Frete contratado", "Frete prestado"),
    "servico": ("Serviço tomado", "Serviço prestado"),
    "ativo": ("Ativo imobilizado", "Venda de ativo"),
    "uso_consumo": ("Uso e consumo", "Venda de material de consumo"),
    "energia_comunicacao": ("Energia/comunicação", "Energia/comunicação"),
    "devolucao": ("Devolução de venda (recebida)", "Devolução de compra (emitida)"),
    "transferencia": ("Transferência recebida", "Transferência enviada"),
    "remessa_industrializacao": ("Remessa/retorno de industrialização", "Remessa/retorno de industrialização"),
    "remessa_retorno": ("Outras remessas/retornos", "Outras remessas/retornos"),
    "outros": ("Outras entradas", "Outras saídas"),
}
# Grupos que entram como compra/faturamento EFETIVO.
EFETIVOS = {"compra_venda", "industrializacao", "frete", "servico", "ativo", "uso_consumo", "energia_comunicacao"}


def grupo_cfop(cfop: str | None) -> str:
    if not cfop or len(cfop) != 4 or not cfop.isdigit():
        return "outros"
    fim = int(cfop[1:])
    for nome, faixa in _GRUPOS:
        if fim in faixa:
            return nome
    return "outros"


def _soma(itens, campo):
    return sum((i[campo] or Decimal(0) for i in itens), Decimal(0))


def _imposto_icms(imp):
    """ICMS do item: CST ou CSOSN, base, alíquota, valor e ST."""
    icms = _child(imp, "ICMS")
    g = icms[0] if icms is not None and len(icms) else None
    if g is None:
        return dict(cst_icms=None, orig=None, vbc_icms=None, picms=None, vicms=None, vst=None)
    cst = _txt(g, "CST")
    csosn = _txt(g, "CSOSN")
    return dict(
        cst_icms=(f"CSOSN {csosn}" if csosn else cst),
        orig=_txt(g, "orig"),
        vbc_icms=_dec(_txt(g, "vBC")),
        picms=_dec(_txt(g, "pICMS")),
        vicms=_dec(_txt(g, "vICMS")),
        vst=(_dec(_txt(g, "vICMSST")) or Decimal(0)) + (_dec(_txt(g, "vICMSSTRet")) or Decimal(0)) or None,
    )


def _grupo_trib(imp, nome, valor):
    g = _child(imp, nome)
    if g is None:
        return None, None
    return _txt(g, "CST"), _dec(_txt(g, valor))


def _ibscbs_item(imp):
    g = _child(imp, "IBSCBS")
    if g is None:
        return dict(cst_ibscbs=None, cclasstrib=None, vbc_ibscbs=None, pcbs=None, vcbs=None, pibs=None, vibs=None)
    gi = _child(g, "gIBSCBS")
    gcbs = _child(gi, "gCBS")
    gibs_uf = _child(gi, "gIBSUF")
    gibs_mun = _child(gi, "gIBSMun")
    p_ibs = (_dec(_txt(gibs_uf, "pIBSUF")) or Decimal(0)) + (_dec(_txt(gibs_mun, "pIBSMun")) or Decimal(0))
    v = _child(gi, "vIBS")
    return dict(
        cst_ibscbs=_txt(g, "CST"),
        cclasstrib=_txt(g, "cClassTrib"),
        vbc_ibscbs=_dec(_txt(gi, "vBC")),
        pcbs=_dec(_txt(gcbs, "pCBS")),
        vcbs=_dec(_txt(gcbs, "vCBS")) if gi is not None else Decimal(0),
        pibs=p_ibs if gi is not None else None,
        vibs=_dec(v.text if v is not None else None) if gi is not None else Decimal(0),
    )


def _itens_nfe(inf):
    out = []
    for det in (e for e in inf if _ln(e.tag) == "det"):
        prod, imp = _child(det, "prod"), _child(det, "imposto")
        cfop = _txt(prod, "CFOP")
        cst_ipi, vipi = _grupo_trib(_child(imp, "IPI"), "IPITrib", "vIPI") if _child(imp, "IPI") is not None else (None, None)
        if cst_ipi is None and _child(imp, "IPI") is not None:
            cst_ipi = _txt(_child(imp, "IPI"), "CST")
        pis = _child(imp, "PIS")
        cof = _child(imp, "COFINS")
        it = dict(
            n_item=int(det.get("nItem") or len(out) + 1),
            cprod=(_txt(prod, "cProd") or "")[:60] or None,
            xprod=(_txt(prod, "xProd") or "")[:200] or None,
            ncm=_txt(prod, "NCM"),
            cfop=cfop,
            grupo=grupo_cfop(cfop),
            qcom=_dec(_txt(prod, "qCom")),
            ucom=(_txt(prod, "uCom") or "")[:10] or None,
            vprod=_dec(_txt(prod, "vProd")) or Decimal(0),
            vdesc=_dec(_txt(prod, "vDesc")),
            vfrete=_dec(_txt(prod, "vFrete")),
            vseg=_dec(_txt(prod, "vSeg")),
            voutro=_dec(_txt(prod, "vOutro")),
            cst_ipi=cst_ipi,
            vipi=vipi,
            cst_pis=_txt(pis[0], "CST") if pis is not None and len(pis) else None,
            vpis=_dec(_txt(pis, "vPIS")) if pis is not None else None,
            cst_cofins=_txt(cof[0], "CST") if cof is not None and len(cof) else None,
            vcofins=_dec(_txt(cof, "vCOFINS")) if cof is not None else None,
        )
        it.update(_imposto_icms(imp))
        it.update(_ibscbs_item(imp))
        out.append(it)
    return out


def _vazio_item():
    return dict(cprod=None, ncm=None, qcom=None, ucom=None, vdesc=None, vfrete=None, vseg=None, voutro=None,
                cst_ipi=None, vipi=None, cst_pis=None, vpis=None, cst_cofins=None, vcofins=None, orig=None,
                vst=None, cst_ibscbs=None, cclasstrib=None, vbc_ibscbs=None, pcbs=None, vcbs=None, pibs=None, vibs=None)


def ler_nota(conteudo: bytes, cnpj_base: str = CNPJ_BASE) -> tuple[dict, list[dict]]:
    """nfeProc/cteProc → (documento, itens). ValueError quando o arquivo não serve."""
    if not conteudo.strip():
        raise ValueError("arquivo vazio")
    if b"<!DOCTYPE" in conteudo[:2048] or b"<!ENTITY" in conteudo[:4096]:
        raise ValueError("XML com DTD/entidades não é aceito")
    try:
        root = ET.fromstring(conteudo)
    except ET.ParseError as e:
        raise ValueError(f"XML inválido ({e})") from None
    raiz = _ln(root.tag)
    if raiz in ("procEventoNFe", "evento", "envEvento", "retEnvEvento"):
        raise ValueError("arquivo de evento (tratado à parte)")
    inf = _first(root, "infNFe") if raiz in ("nfeProc", "NFe") else _first(root, "infCte")
    if inf is None:
        raise ValueError(f"não é NF-e nem CT-e (raiz {raiz})")
    chave = (inf.get("Id") or "")[-44:]
    if not (len(chave) == 44 and chave.isdigit()):
        raise ValueError("chave de acesso ausente")
    ide, emit, dest = _child(inf, "ide"), _child(inf, "emit"), _child(inf, "dest")
    if _txt(ide, "tpAmb") == "2":
        raise ValueError("documento de homologação (tpAmb=2)")
    modelo = _txt(ide, "mod") or chave[20:22]
    emit_cnpj, dest_cnpj = _doc(emit), _doc(dest)
    propria = (emit_cnpj or "").startswith(cnpj_base)
    tp_nf = _txt(ide, "tpNF")  # 0 entrada, 1 saída (NF-e)

    d = dict(
        chave=chave, modelo=modelo, numero=_txt(ide, "nNF") or _txt(ide, "nCT"), serie=_txt(ide, "serie"),
        dt_emissao=_data(_txt(ide, "dhEmi") or _txt(ide, "dEmi")), tp_nf=tp_nf,
        finalidade=FINALIDADE.get(_txt(ide, "finNFe") or ""), nat_op=(_txt(ide, "natOp") or "")[:120] or None,
        emit_cnpj=emit_cnpj, dest_cnpj=dest_cnpj, emitida_macfab=propria,
        protocolo_cstat=_txt(_first(root, "infProt"), "cStat"),
    )

    if modelo == "57":
        papel = _papel_cte(inf, cnpj_base)
        if papel == "outro" and not propria:
            raise ValueError("MACFAB não participa do CT-e")
        cfop = _txt(ide, "CFOP")
        vprest = _dec(_txt(_first(inf, "vPrest"), "vTPrest")) or Decimal(0)
        imp = _first(inf, "imp")
        icms = _first(imp, "ICMS")
        g = icms[0] if icms is not None and len(icms) else None
        it = _vazio_item()
        it.update(n_item=1, xprod="Frete (CT-e)", cfop=cfop, grupo="frete", vprod=vprest,
                  cst_icms=_txt(g, "CST"), vbc_icms=_dec(_txt(g, "vBC")), picms=_dec(_txt(g, "pICMS")),
                  vicms=_dec(_txt(g, "vICMS")))
        it.update(_ibscbs_item(imp) if imp is not None else {})
        itens = [it]
        d.update(direcao="saida" if propria else "entrada",
                 parceiro_cnpj=dest_cnpj if propria else emit_cnpj,
                 parceiro_nome=(_txt(dest if propria else emit, "xNome") or "")[:160] or None,
                 parceiro_uf=_txt(_first(dest if propria else emit, "enderDest" if propria else "enderEmit"), "UF"),
                 parceiro_crt=None if propria else _txt(emit, "CRT"),
                 vlr_total=vprest)
    else:
        if not propria and not (dest_cnpj or "").startswith(cnpj_base):
            raise ValueError("MACFAB não é emitente nem destinatária")
        itens = _itens_nfe(inf)
        # Emitida pela MACFAB com tpNF=0 é entrada própria (ex.: compra de pessoa física, importação).
        direcao = ("saida" if tp_nf != "0" else "entrada") if propria else "entrada"
        parte = dest if propria else emit
        tot = _first(inf, "ICMSTot")
        d.update(direcao=direcao, parceiro_cnpj=dest_cnpj if propria else emit_cnpj,
                 parceiro_nome=(_txt(parte, "xNome") or "")[:160] or None,
                 parceiro_uf=_txt(_first(parte, "enderDest" if propria else "enderEmit"), "UF"),
                 parceiro_crt=None if propria else _txt(emit, "CRT"),
                 vlr_total=_dec(_txt(tot, "vNF")) or Decimal(0))
        d.update(vlr_icms_tot=_dec(_txt(tot, "vICMS")), vlr_st_tot=_dec(_txt(tot, "vST")),
                 vlr_ipi_tot=_dec(_txt(tot, "vIPI")), vlr_pis_tot=_dec(_txt(tot, "vPIS")),
                 vlr_cofins_tot=_dec(_txt(tot, "vCOFINS")), vlr_ii_tot=_dec(_txt(tot, "vII")))

    # Totais a partir dos itens (mesma base para entrada e saída)
    for campo in ("vprod", "vdesc", "vfrete", "vseg", "voutro", "vicms", "vst", "vipi", "vpis", "vcofins",
                  "vbc_ibscbs", "vcbs", "vibs"):
        d[f"vlr_{campo[1:] if campo.startswith('v') else campo}"] = _soma(itens, campo)
    d["tem_ibscbs"] = any(i.get("cst_ibscbs") for i in itens)
    por_grupo: dict[str, Decimal] = {}
    for i in itens:
        por_grupo[i["grupo"]] = por_grupo.get(i["grupo"], Decimal(0)) + (i["vprod"] or Decimal(0))
    d["grupo"] = max(por_grupo, key=por_grupo.get) if por_grupo else "outros"
    d["cfop_principal"] = max(((i["cfop"], i["vprod"] or 0) for i in itens), key=lambda x: x[1])[0] if itens else None
    d["n_itens"] = len(itens)
    for i in itens:
        i["chave"] = chave
    return d, itens
