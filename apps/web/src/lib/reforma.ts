// Aba Reforma Tributária (IBS/CBS) — pedido do usuário (01/12/2026). flpmac14 e gabriele (02/12/2026).
// Tabelas rt_* (migration 0081, RLS sem policy); API em app/api/reforma; tela em app/reforma.
// Dados: scripts/sincronizar_reforma.py (pasta de XML + entradas do Sectra, ciclo de 15 min)
// e o upload pela tela, que lê os XMLs aqui no navegador (lerXml) e manda só os campos.
// A regra é a mesma de services/calc_engine/app/reforma_xml.py.

import { podeVerFinanceiro } from "@/lib/financeiro";

export const ROTA_REFORMA = "/reforma";

// gabriele também (pedido do usuário, 02/12/2026) — pelo e-mail, não pelo perfil
// (a luana também é perfil financeiro e não deve ver). Conferido no proxy, nas APIs e na tela.
const EMAILS_REFORMA = ["gabriele@fcnexus.local"];
export function podeVerReforma(email: string | null | undefined): boolean {
  return podeVerFinanceiro(email) || EMAILS_REFORMA.includes((email ?? "").trim().toLowerCase());
}

export const CNPJ_BASE = "13014242"; // MACFAB (filial 1); BRASMETAL fora do escopo
export const DESDE_REFORMA = "2026-01-01";

export const PRONTO = "Destaca IBS/CBS";
export const PARCIAL = "Destaca em parte";
export const NAO_DESTACA = "Não destaca";
export const SIMPLES = "Simples/MEI sem destaque";
export const SEM_2026 = "Sem documentos em 2026";
export const SITUACOES = [NAO_DESTACA, PARCIAL, SIMPLES, PRONTO, SEM_2026] as const;
export type Situacao = (typeof SITUACOES)[number];

export const CRT: Record<string, string> = {
  "1": "Simples Nacional",
  "2": "Simples (excesso de sublimite)",
  "3": "Regime normal",
  "4": "MEI",
};

export const STATUS_COBRANCA = [
  { valor: "pendente", rotulo: "Pendente" },
  { valor: "contatado", rotulo: "Contatado" },
  { valor: "aguardando", rotulo: "Aguardando retorno" },
  { valor: "resolvido", rotulo: "Resolvido" },
  { valor: "nao_aplica", rotulo: "Não se aplica" },
] as const;
export type StatusCobranca = (typeof STATUS_COBRANCA)[number]["valor"];

export type DocXml = {
  chave: string;
  modelo: string;
  numero: string | null;
  serie: string | null;
  dt_emissao: string | null; // ISO sem fuso
  finalidade: string | null;
  emit_cnpj: string | null;
  emit_nome: string | null;
  emit_uf: string | null;
  emit_crt: string | null;
  dest_cnpj: string | null;
  papel_macfab: "destinatario" | "tomador";
  vlr_total: number | null;
  tem_ibscbs: boolean;
  cst_ibscbs: string | null;
  cclasstrib: string | null;
  vlr_base_ibscbs: number | null;
  vlr_cbs: number | null;
  vlr_ibs: number | null;
  protocolo_cstat: string | null;
  arquivo?: string | null;
  sha256?: string;
};

export type Acompanhamento = {
  status: StatusCobranca;
  responsavel: string | null;
  contato: string | null;
  observacao: string | null;
  data_contato: string | null;
  atualizado_por: string | null;
  atualizado_em: string | null;
};

export const ACOMP_VAZIO: Acompanhamento = {
  status: "pendente",
  responsavel: null,
  contato: null,
  observacao: null,
  data_contato: null,
  atualizado_por: null,
  atualizado_em: null,
};

export type Fornecedor = {
  cnpj: string;
  nome: string | null;
  uf: string | null;
  crt: string | null;
  regime: string;
  docs: number;
  docs_2026: number;
  valor_2026: number;
  com_grupo: number;
  sem_grupo: number;
  cbs_2026: number;
  csts: string;
  ultimo: string | null;
  ultimo_sem_grupo: string | null;
  ultimo_com_grupo: string | null;
  situacao: Situacao;
  parcial_corrigido: boolean;
  cobrar: boolean;
  acompanhamento: Acompanhamento;
};

export type Importacao = {
  executado_em: string;
  origem: string;
  tipo: "xml" | "erp";
  lidos: number;
  novos: number;
  atualizados: number;
  ignorados: number;
  erros: number;
};

export type RespostaReforma = {
  fornecedores: Fornecedor[];
  por_mes: { mes: string; docs: number; com_grupo: number; valor: number; cbs: number; ibs: number }[];
  cst: { cst: string; docs: number }[];
  totais: {
    docs_2026: number;
    com_grupo_2026: number;
    valor_2026: number;
    valor_com_grupo_2026: number;
    cbs_2026: number;
    ibs_2026: number;
    fornecedores_2026: number;
    a_cobrar: number;
    erp_sincronizado: boolean;
    sem_erp_2026: number | null;
  };
  importacoes: Importacao[];
};

// ── Prontidão (servidor) ────────────────────────────────────────────────
export type DocResumo = Pick<
  DocXml,
  "chave" | "dt_emissao" | "emit_cnpj" | "emit_nome" | "emit_uf" | "emit_crt" | "vlr_total" | "tem_ibscbs" | "cst_ibscbs" | "cclasstrib" | "vlr_cbs" | "vlr_ibs"
>;

export function prontidao(docs: DocResumo[], acomp: Record<string, Acompanhamento>): Fornecedor[] {
  const por = new Map<string, Fornecedor & { _csts: Set<string> }>();
  const ord = [...docs].sort((a, b) => (a.dt_emissao ?? "").localeCompare(b.dt_emissao ?? ""));
  for (const x of ord) {
    const k = x.emit_cnpj ?? "?";
    let f = por.get(k);
    if (!f) {
      f = {
        cnpj: k, nome: x.emit_nome, uf: x.emit_uf, crt: null, regime: "", docs: 0, docs_2026: 0, valor_2026: 0,
        com_grupo: 0, sem_grupo: 0, cbs_2026: 0, csts: "", ultimo: null, ultimo_sem_grupo: null, ultimo_com_grupo: null,
        situacao: SEM_2026, parcial_corrigido: false, cobrar: false, acompanhamento: ACOMP_VAZIO, _csts: new Set(),
      };
      por.set(k, f);
    }
    const dia = x.dt_emissao ? x.dt_emissao.slice(0, 10) : null;
    f.docs++;
    f.nome = x.emit_nome || f.nome;
    f.crt = x.emit_crt || f.crt;
    f.ultimo = dia;
    if (dia && dia >= DESDE_REFORMA) {
      f.docs_2026++;
      f.valor_2026 += Number(x.vlr_total ?? 0);
      if (x.tem_ibscbs) {
        f.com_grupo++;
        f.cbs_2026 += Number(x.vlr_cbs ?? 0);
        f.ultimo_com_grupo = dia;
        (x.cst_ibscbs ?? "").split(",").filter(Boolean).forEach((c) => f!._csts.add(c));
      } else {
        f.sem_grupo++;
        f.ultimo_sem_grupo = dia;
      }
    }
  }
  const ordem = new Map(SITUACOES.map((s, i) => [s, i]));
  return [...por.values()]
    .map(({ _csts, ...f }) => {
      let s: Situacao;
      if (!f.docs_2026) s = SEM_2026;
      else if (!f.sem_grupo) s = PRONTO;
      else if (f.com_grupo) s = PARCIAL;
      else if (["1", "2", "4"].includes(f.crt ?? "")) s = SIMPLES;
      else s = NAO_DESTACA;
      const corrigido = s === PARCIAL && !!f.ultimo_com_grupo && !!f.ultimo_sem_grupo && f.ultimo_sem_grupo < f.ultimo_com_grupo;
      return {
        ...f,
        situacao: s,
        regime: CRT[f.crt ?? ""] ?? "não informado",
        parcial_corrigido: corrigido,
        cobrar: s === NAO_DESTACA || (s === PARCIAL && !corrigido),
        csts: [..._csts].sort().join(","),
        valor_2026: Math.round(f.valor_2026 * 100) / 100,
        cbs_2026: Math.round(f.cbs_2026 * 100) / 100,
        acompanhamento: acomp[f.cnpj] ?? ACOMP_VAZIO,
      };
    })
    .sort((a, b) => ordem.get(a.situacao)! - ordem.get(b.situacao)! || b.valor_2026 - a.valor_2026);
}

/** Resumo completo da aba (usado pela rota /api/reforma e pelo gerador de PDF). */
export function montarResposta(
  docs: DocResumo[],
  acomp: Record<string, Acompanhamento>,
  erp: Set<string>,
  importacoes: Importacao[],
): RespostaReforma {
  const n = (v: unknown) => Number(v ?? 0);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const fornecedores = prontidao(docs, acomp);
  const d26 = docs.filter((d) => (d.dt_emissao ?? "").slice(0, 10) >= DESDE_REFORMA);
  const porMes = new Map<string, { docs: number; com_grupo: number; valor: number; cbs: number; ibs: number }>();
  const cst = new Map<string, number>();
  for (const d of d26) {
    const k = String(d.dt_emissao).slice(0, 7);
    const m = porMes.get(k) ?? { docs: 0, com_grupo: 0, valor: 0, cbs: 0, ibs: 0 };
    m.docs++;
    m.valor += n(d.vlr_total);
    if (d.tem_ibscbs) {
      m.com_grupo++;
      m.cbs += n(d.vlr_cbs);
      m.ibs += n(d.vlr_ibs);
      const c = `${d.cst_ibscbs ?? "?"} / ${d.cclasstrib ?? "?"}`;
      cst.set(c, (cst.get(c) ?? 0) + 1);
    }
    porMes.set(k, m);
  }
  const com = d26.filter((d) => d.tem_ibscbs);
  const ativos = fornecedores.filter((f) => f.docs_2026 > 0);
  return {
    fornecedores: ativos,
    por_mes: [...porMes.entries()].sort().map(([mes, m]) => ({ mes, ...m, valor: r2(m.valor), cbs: r2(m.cbs), ibs: r2(m.ibs) })),
    cst: [...cst.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c, q]) => ({ cst: c, docs: q })),
    totais: {
      docs_2026: d26.length,
      com_grupo_2026: com.length,
      valor_2026: r2(d26.reduce((s, d) => s + n(d.vlr_total), 0)),
      valor_com_grupo_2026: r2(com.reduce((s, d) => s + n(d.vlr_total), 0)),
      cbs_2026: r2(com.reduce((s, d) => s + n(d.vlr_cbs), 0)),
      ibs_2026: r2(com.reduce((s, d) => s + n(d.vlr_ibs), 0)),
      fornecedores_2026: ativos.length,
      a_cobrar: fornecedores.filter((f) => f.cobrar).length,
      erp_sincronizado: erp.size > 0,
      sem_erp_2026: erp.size ? d26.filter((d) => !erp.has(d.chave)).length : null,
    },
    importacoes,
  };
}

// ── Leitura do XML no navegador (mesma regra do reforma_xml.py) ─────────
const FINALIDADE: Record<string, string> = { "1": "normal", "2": "complementar", "3": "ajuste", "4": "devolucao" };
const TOMA_PARTE: Record<string, string> = { "0": "rem", "1": "exped", "2": "receb", "3": "dest" };

const todos = (el: Element | Document, nome: string) => Array.from(el.getElementsByTagNameNS("*", nome));
const primeiro = (el: Element | Document | null | undefined, nome: string): Element | null =>
  el ? (el.getElementsByTagNameNS("*", nome)[0] ?? null) : null;
const filho = (el: Element | null | undefined, nome: string): Element | null =>
  el ? (Array.from(el.children).find((c) => c.localName === nome) ?? null) : null;
const txt = (el: Element | null | undefined, nome: string): string | null => {
  const t = primeiro(el, nome)?.textContent?.trim();
  return t ? t : null;
};
const num = (v: string | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const doc = (el: Element | null | undefined): string | null =>
  filho(el, "CNPJ")?.textContent?.trim() || filho(el, "CPF")?.textContent?.trim() || null;

function papelCte(inf: Element): string {
  const partes: Record<string, string | null> = {};
  for (const p of ["rem", "exped", "receb", "dest"]) partes[p] = doc(filho(inf, p));
  const toma4 = primeiro(inf, "toma4");
  const tomador = toma4 ? doc(toma4) : partes[TOMA_PARTE[txt(primeiro(inf, "toma3"), "toma") ?? ""] ?? ""] ?? null;
  if (tomador?.startsWith(CNPJ_BASE)) return "tomador";
  if (Object.values(partes).some((d) => d?.startsWith(CNPJ_BASE))) return "participante";
  return "outro";
}

function ibscbs(inf: Element) {
  const grupos = todos(inf, "IBSCBS");
  const csts = [...new Set(grupos.map((g) => txt(g, "CST")).filter(Boolean) as string[])].sort();
  const classes = [...new Set(grupos.map((g) => txt(g, "cClassTrib")).filter(Boolean) as string[])].sort();
  let base: number | null = null;
  let cbs: number | null = null;
  let ibs: number | null = null;
  const tot = primeiro(inf, "IBSCBSTot");
  if (tot) {
    base = num(txt(tot, "vBCIBSCBS"));
    cbs = num(txt(filho(tot, "gCBS"), "vCBS"));
    ibs = num(filho(filho(tot, "gIBS"), "vIBS")?.textContent);
  } else {
    for (const g of grupos) {
      const gi = filho(g, "gIBSCBS");
      if (!gi) continue;
      base = (base ?? 0) + (num(txt(gi, "vBC")) ?? 0);
      cbs = (cbs ?? 0) + (num(txt(filho(gi, "gCBS"), "vCBS")) ?? 0);
      ibs = (ibs ?? 0) + (num(filho(gi, "vIBS")?.textContent) ?? 0);
    }
  }
  if (grupos.length && cbs == null) cbs = 0; // grupo presente sem valor (ex.: CST 410) = zero real
  return {
    tem_ibscbs: grupos.length > 0,
    cst_ibscbs: csts.join(",").slice(0, 60) || null,
    cclasstrib: classes.join(",").slice(0, 120) || null,
    vlr_base_ibscbs: base,
    vlr_cbs: cbs,
    vlr_ibs: ibs,
  };
}

/** Lê um nfeProc/cteProc. Lança Error com o motivo quando o arquivo não serve. */
export function lerXml(texto: string): DocXml {
  if (!texto.trim()) throw new Error("arquivo vazio");
  if (/<!DOCTYPE|<!ENTITY/i.test(texto.slice(0, 4096))) throw new Error("XML com DTD/entidades não é aceito");
  const xml = new DOMParser().parseFromString(texto, "application/xml");
  if (xml.getElementsByTagName("parsererror").length) throw new Error("XML inválido");
  const raiz = xml.documentElement.localName;
  const inf = raiz === "nfeProc" || raiz === "NFe" ? primeiro(xml, "infNFe") : primeiro(xml, "infCte");
  if (!inf) throw new Error(`não é NF-e nem CT-e (raiz ${raiz})`);
  const chave = (inf.getAttribute("Id") ?? "").slice(-44);
  if (!/^\d{44}$/.test(chave)) throw new Error("chave de acesso ausente");
  const ide = filho(inf, "ide");
  const emit = filho(inf, "emit");
  const modelo = txt(ide, "mod") ?? chave.slice(20, 22);
  if (txt(ide, "tpAmb") === "2") throw new Error("documento de homologação (tpAmb=2)");
  const dh = txt(ide, "dhEmi") ?? txt(ide, "dEmi");
  const emitCnpj = doc(emit);
  const destCnpj = doc(filho(inf, "dest"));
  const papel = modelo === "57" ? papelCte(inf) : destCnpj?.startsWith(CNPJ_BASE) ? "destinatario" : "outro";
  if (emitCnpj?.startsWith(CNPJ_BASE)) throw new Error("emitido pela própria MACFAB (não é documento de fornecedor)");
  if (papel !== "destinatario" && papel !== "tomador") throw new Error("MACFAB não é destinatária nem tomadora");
  return {
    chave,
    modelo,
    numero: txt(ide, "nNF") ?? txt(ide, "nCT"),
    serie: txt(ide, "serie"),
    dt_emissao: dh ? dh.slice(0, 19) : null,
    finalidade: FINALIDADE[txt(ide, "finNFe") ?? ""] ?? null,
    emit_cnpj: emitCnpj,
    emit_nome: (txt(emit, "xNome") ?? "").slice(0, 120) || null,
    emit_uf: txt(primeiro(emit, "enderEmit"), "UF"),
    emit_crt: txt(emit, "CRT"),
    dest_cnpj: destCnpj,
    papel_macfab: papel,
    vlr_total: modelo === "57" ? num(txt(primeiro(inf, "vPrest"), "vTPrest")) : num(txt(primeiro(inf, "ICMSTot"), "vNF")),
    protocolo_cstat: txt(primeiro(xml, "infProt"), "cStat"),
    ...ibscbs(inf),
  };
}

export async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Regime oficial do fornecedor (cadastro CNPJ da Receita via consulta pública,
// tabela rt_fornecedor_regime, atualizada 1x/semana pelo script local). 02/12/2026.
export type RegimeOficial = {
  cnpj: string;
  razao: string | null;
  situacao: string | null;
  simples: boolean | null;
  simples_desde: string | null;
  simples_exclusao: string | null;
  mei: boolean | null;
  porte: string | null;
  uf: string | null;
  ult_regime: string | null;
  ult_regime_ano: number | null;
  erro: string | null;
  consultado_em: string;
};

export const REGIMES_OFICIAIS = ["Simples Nacional", "MEI", "Lucro Real", "Lucro Presumido", "Normal (Real/Presumido não informado)", "Não consultado"] as const;
export type RegimeRotulo = (typeof REGIMES_OFICIAIS)[number];

export function rotuloRegime(r: RegimeOficial | undefined): RegimeRotulo {
  if (!r || (r.erro && r.simples == null)) return "Não consultado";
  if (r.mei) return "MEI";
  if (r.simples) return "Simples Nacional";
  if (r.ult_regime === "LUCRO REAL") return "Lucro Real";
  if (r.ult_regime === "LUCRO PRESUMIDO") return "Lucro Presumido";
  return "Normal (Real/Presumido não informado)";
}

export type LinhaRegime = { f: Fornecedor; r: RegimeOficial | undefined; regime: RegimeRotulo; atencao: string; grave: boolean };

/** Junta prontidão (XML) com o cadastro da Receita e diz o que fazer com cada um. */
export function linhasRegime(forn: Fornecedor[], regimes: RegimeOficial[]): LinhaRegime[] {
  const porCnpj = new Map(regimes.map((r) => [r.cnpj, r]));
  return forn
    .filter((f) => f.docs_2026 > 0)
    .map((f) => {
      const r = porCnpj.get(f.cnpj);
      const regime = rotuloRegime(r);
      const simplesOficial = regime === "Simples Nacional" || regime === "MEI";
      const simplesNota = f.crt === "1" || f.crt === "2" || f.crt === "4";
      let atencao = "";
      let grave = false;
      if (r?.situacao && r.situacao !== "ATIVA") {
        atencao = `Empresa ${r.situacao.toLowerCase()} na Receita`;
        grave = true;
      } else if (regime !== "Não consultado" && f.crt && simplesNota !== simplesOficial) {
        const saiu = r?.simples_exclusao && !simplesOficial ? ` em ${r.simples_exclusao.slice(0, 10).split("-").reverse().join("/")}` : "";
        atencao = simplesOficial ? "Nota vem como regime normal; Receita diz Simples" : `Saiu do Simples${saiu}: cobrar`;
        grave = true;
      } else if (f.cobrar) {
        atencao = "Cobrar destaque de IBS/CBS na nota";
        grave = true;
      } else if (simplesOficial && f.com_grupo === 0) {
        atencao = "Confirmar se opta pelo regime regular de IBS/CBS em 2027";
      }
      return { f, r, regime, atencao, grave };
    })
    .sort((a, b) => b.f.valor_2026 - a.f.valor_2026);
}
