// Inteligência Fiscal – Planejamento Tributário 2027 (pedido do usuário, 02/12/2026).
// Cálculos puros (sem banco, sem React): Curva ABC, simulador 2026 x 2027, risco de
// fornecedor, alertas, indicador de preparação, relatório do analista e plano de ação.
// Sem imports com "@/": roda direto no Node pros testes (node --test).
//
// Regras de honestidade (pedido do usuário):
// - valores das notas são DESTACADOS, não tributo recolhido nem crédito aproveitado;
// - projeções de 2027 usam parâmetros com fonte (fi_parametro) e premissas editáveis;
// - nada aqui conclui irregularidade de fornecedor — só aponta o que precisa de revisão.

export const ROTA_FISCAL = "/fiscal";

// Quem abre a Inteligência Fiscal: o flpmac14 e a gabriele (pedido do usuário,
// 02/12/2026). Pelo e-mail, não pelo perfil (a luana também é perfil financeiro e
// não deve ver). Conferido no proxy, na API e na tela.
// rafael: conta somente consulta (lib/consultor.ts) — só lê; o PUT é barrado no proxy.ts.
const EMAILS_FISCAL = ["flpmac14@gmail.com", "gabriele@fcnexus.local", "rafael@fcnexus.local"];
export function podeVerFiscal(email: string | null | undefined): boolean {
  return EMAILS_FISCAL.includes((email ?? "").trim().toLowerCase());
}
export const MESES_ROT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export const GRUPOS_EFETIVOS = ["compra_venda", "industrializacao", "frete", "servico", "ativo", "uso_consumo", "energia_comunicacao"];
export const ROTULO_GRUPO: Record<string, [string, string]> = {
  compra_venda: ["Compra", "Venda"],
  industrializacao: ["Industrialização por terceiros", "Industrialização para terceiros"],
  frete: ["Frete contratado", "Frete prestado"],
  servico: ["Serviço tomado", "Serviço prestado"],
  ativo: ["Ativo imobilizado", "Venda de ativo"],
  uso_consumo: ["Uso e consumo", "Venda de material de consumo"],
  energia_comunicacao: ["Energia/comunicação", "Energia/comunicação"],
  devolucao: ["Devolução de venda (recebida)", "Devolução de compra (emitida)"],
  transferencia: ["Transferência recebida", "Transferência enviada"],
  remessa_industrializacao: ["Remessa/retorno de industrialização", "Remessa/retorno de industrialização"],
  remessa_retorno: ["Outras remessas/retornos", "Outras remessas/retornos"],
  outros: ["Outras entradas", "Outras saídas"],
};
export const rotuloGrupo = (g: string, dir: Direcao) => ROTULO_GRUPO[g]?.[dir === "entrada" ? 0 : 1] ?? g;

export type Direcao = "entrada" | "saida";
export type Cenario = "otimista" | "realista" | "conservador";
export const CENARIOS: Cenario[] = ["otimista", "realista", "conservador"];

/** Linha de fi_v_parceiro_mes. */
export type ParceiroMes = {
  direcao: Direcao;
  efetivo: boolean;
  grupo: string;
  parceiro_cnpj: string | null;
  parceiro_nome: string | null;
  parceiro_uf: string | null;
  parceiro_crt: string | null;
  mes: string;
  docs: number;
  valor: number;
  vprod: number;
  icms: number;
  st: number;
  ipi: number;
  pis: number;
  cofins: number;
  cbs: number;
  ibs: number;
  frete: number;
  descontos: number;
  outras: number;
  docs_ibscbs: number;
};

/** Linha de fi_v_item_resumo. */
export type ItemResumo = {
  direcao: Direcao;
  grupo: string;
  efetivo: boolean;
  ncm: string | null;
  cfop: string | null;
  cprod: string;
  xprod: string | null;
  ucom: string | null;
  parceiro_cnpj: string | null;
  parceiro_nome: string | null;
  itens: number;
  docs: number;
  qtd: number | null;
  vprod: number;
  icms: number;
  st: number;
  ipi: number;
  pis: number;
  cofins: number;
  cbs: number;
  ibs: number;
  csts_icms: string | null;
  csts_ibscbs: string | null;
  cclasstribs: string | null;
};

export type Parametro = {
  chave: string;
  grupo: string;
  descricao: string;
  valor: number | null;
  valor_texto: string | null;
  unidade: string | null;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  situacao: "vigente" | "provisorio" | "a_confirmar" | "premissa";
  fonte: string | null;
  url: string | null;
  consultado_em: string | null;
  observacao: string | null;
  atualizado_por: string | null;
  atualizado_em: string | null;
};

export type AuditoriaLinha = {
  tipo: string;
  chave: string | null;
  parceiro_cnpj: string | null;
  parceiro_nome: string | null;
  direcao: Direcao | null;
  referencia: string | null;
  detalhe: string;
  valor: number | null;
  docs: number;
};

export type CoberturaLinha = { fonte: "xml" | "sectra"; tipo: Direcao; modelo: string; total: number; canceladas: number; cruzadas: number; valor: number | null };

/** Regime oficial (rt_fornecedor_regime) — só o que o módulo usa. */
export type RegimeCnpj = { cnpj: string; situacao: string | null; simples: boolean | null; simples_exclusao: string | null; mei: boolean | null; ult_regime: string | null };

export type Tratativa = { alerta_id: string; status: "aberto" | "em_analise" | "resolvido" | "descartado"; responsavel: string | null; observacao: string | null; atualizado_por: string | null; atualizado_em: string | null };
export type AcaoStatus = { acao_id: string; status: "pendente" | "em_andamento" | "concluida" | "nao_aplica"; responsavel: string | null; prazo: string | null; observacao: string | null; atualizado_por: string | null; atualizado_em: string | null };

export const STATUS_ALERTA = [
  { valor: "aberto", rotulo: "Aberto" },
  { valor: "em_analise", rotulo: "Em análise" },
  { valor: "resolvido", rotulo: "Resolvido" },
  { valor: "descartado", rotulo: "Descartado" },
] as const;
export const STATUS_ACAO = [
  { valor: "pendente", rotulo: "Pendente" },
  { valor: "em_andamento", rotulo: "Em andamento" },
  { valor: "concluida", rotulo: "Concluída" },
  { valor: "nao_aplica", rotulo: "Não se aplica" },
] as const;

const n = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);

// ---------------------------------------------------------------------------------------
// Parâmetros
// ---------------------------------------------------------------------------------------
export function valorParam(ps: Parametro[], chave: string, padrao = 0): number {
  const p = ps.find((x) => x.chave === chave);
  return p?.valor == null ? padrao : n(p.valor);
}

export function aliquotas2027(ps: Parametro[]) {
  const ref = valorParam(ps, "cbs_referencia_2027", 0);
  const red = valorParam(ps, "cbs_reducao_2027", 0);
  const cbs = Math.max(0, ref - red);
  const ibs = valorParam(ps, "ibs_2027", 0);
  const provisorio = ps.some((p) => p.chave === "cbs_referencia_2027" && p.situacao !== "vigente");
  return { ref, red, cbs, ibs, provisorio };
}

export function premissas(ps: Parametro[], c: Cenario) {
  return {
    captura: valorParam(ps, `captura_credito_${c}`, 100) / 100,
    simplesRegular: valorParam(ps, `simples_regular_${c}`, 0) / 100,
    simplesCredito: valorParam(ps, `simples_credito_${c}`, 0) / 100,
    repasse: valorParam(ps, `repasse_${c}`, 100) / 100,
    splitDias: valorParam(ps, `split_dias_${c}`, 0),
  };
}

/** A MACFAB é cumulativa em PIS/COFINS (Lucro Presumido) pelo que as notas mostram? */
export function macfabCumulativa(ps: Parametro[]): boolean {
  const p = ps.find((x) => x.chave === "macfab_pis_cofins");
  return !p || /cumulativo/i.test(p.valor_texto ?? "") && !/não cumulativo/i.test(p.valor_texto ?? "");
}

// ---------------------------------------------------------------------------------------
// Parceiros (fornecedores / clientes) e Curva ABC
// ---------------------------------------------------------------------------------------
export type Parceiro = {
  cnpj: string;
  nome: string;
  uf: string | null;
  crt: string | null;
  direcao: Direcao;
  valor: number;
  docs: number;
  vprod: number;
  icms: number;
  st: number;
  ipi: number;
  pis: number;
  cofins: number;
  cbs: number;
  ibs: number;
  frete: number;
  descontos: number;
  outras: number;
  docs_ibscbs: number;
  meses: string[];
  por_mes: Record<string, number>;
  grupos: Record<string, number>;
};

/** Soma por parceiro só as operações EFETIVAS (sem remessa/retorno/devolução/transferência). */
export function consolidarParceiros(pm: ParceiroMes[], direcao: Direcao): Parceiro[] {
  const m = new Map<string, Parceiro>();
  for (const r of pm) {
    if (r.direcao !== direcao || !r.efetivo) continue;
    const k = r.parceiro_cnpj ?? "?";
    let p = m.get(k);
    if (!p) {
      p = { cnpj: k, nome: r.parceiro_nome ?? k, uf: r.parceiro_uf, crt: r.parceiro_crt, direcao, valor: 0, docs: 0, vprod: 0, icms: 0, st: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0, frete: 0, descontos: 0, outras: 0, docs_ibscbs: 0, meses: [], por_mes: {}, grupos: {} };
      m.set(k, p);
    }
    p.valor += n(r.valor);
    p.docs += n(r.docs);
    p.vprod += n(r.vprod);
    p.icms += n(r.icms);
    p.st += n(r.st);
    p.ipi += n(r.ipi);
    p.pis += n(r.pis);
    p.cofins += n(r.cofins);
    p.cbs += n(r.cbs);
    p.ibs += n(r.ibs);
    p.frete += n(r.frete);
    p.descontos += n(r.descontos);
    p.outras += n(r.outras);
    p.docs_ibscbs += n(r.docs_ibscbs);
    p.por_mes[r.mes] = (p.por_mes[r.mes] ?? 0) + n(r.valor);
    p.grupos[r.grupo] = (p.grupos[r.grupo] ?? 0) + n(r.valor);
    p.crt = r.parceiro_crt ?? p.crt;
    if (r.parceiro_nome) p.nome = r.parceiro_nome;
  }
  for (const p of m.values()) p.meses = Object.keys(p.por_mes).sort();
  return [...m.values()].sort((a, b) => b.valor - a.valor);
}

export type LinhaAbc<T> = { item: T; posicao: number; medida: number; participacao: number; acumulado: number; classe: "A" | "B" | "C" };

/**
 * Curva ABC: ordena pela medida (desc) e classifica pelo % acumulado ANTES do item —
 * o item que cruza o limite ainda entra na classe (A contém pelo menos 1 item).
 */
export function curvaAbc<T>(lista: T[], medida: (t: T) => number, limA = 80, limB = 95): LinhaAbc<T>[] {
  const ord = lista.map((item) => ({ item, m: Math.max(0, medida(item)) })).sort((a, b) => b.m - a.m);
  const total = ord.reduce((s, x) => s + x.m, 0);
  let acum = 0;
  return ord.map((x, i) => {
    const antes = total ? (acum / total) * 100 : 0;
    acum += x.m;
    const acumulado = total ? (acum / total) * 100 : 0;
    const classe: "A" | "B" | "C" = antes < limA ? "A" : antes < limB ? "B" : "C";
    return { item: x.item, posicao: i + 1, medida: x.m, participacao: total ? (x.m / total) * 100 : 0, acumulado, classe };
  });
}

export function resumoAbc<T>(linhas: LinhaAbc<T>[]) {
  const total = linhas.reduce((s, l) => s + l.medida, 0);
  return (["A", "B", "C"] as const).map((c) => {
    const l = linhas.filter((x) => x.classe === c);
    const v = l.reduce((s, x) => s + x.medida, 0);
    return { classe: c, qtd: l.length, pctQtd: pct(l.length, linhas.length), valor: v, pctValor: pct(v, total) };
  });
}

/** Índice de concentração (HHI, 0–10.000) e participação dos maiores. */
export function concentracao(valores: number[]) {
  const ord = [...valores].sort((a, b) => b - a);
  const total = ord.reduce((s, v) => s + v, 0);
  const share = ord.map((v) => (total ? v / total : 0));
  return {
    hhi: Math.round(share.reduce((s, x) => s + (x * 100) ** 2, 0)),
    top1: (share[0] ?? 0) * 100,
    top3: share.slice(0, 3).reduce((s, x) => s + x, 0) * 100,
    top5: share.slice(0, 5).reduce((s, x) => s + x, 0) * 100,
  };
}

export const rotuloHhi = (h: number) => (h >= 2500 ? "alta concentração" : h >= 1500 ? "concentração moderada" : "baixa concentração");

// ---------------------------------------------------------------------------------------
// Totais e série mensal
// ---------------------------------------------------------------------------------------
export function serieMensal(pm: ParceiroMes[]) {
  const m = new Map<string, { mes: string; compras: number; vendas: number; docsEnt: number; docsSai: number; outrasEnt: number; outrasSai: number }>();
  for (const r of pm) {
    const x = m.get(r.mes) ?? { mes: r.mes, compras: 0, vendas: 0, docsEnt: 0, docsSai: 0, outrasEnt: 0, outrasSai: 0 };
    if (r.direcao === "entrada") {
      x.docsEnt += n(r.docs);
      if (r.efetivo) x.compras += n(r.valor);
      else x.outrasEnt += n(r.valor);
    } else {
      x.docsSai += n(r.docs);
      if (r.efetivo) x.vendas += n(r.valor);
      else x.outrasSai += n(r.valor);
    }
    m.set(r.mes, x);
  }
  return [...m.values()].sort((a, b) => a.mes.localeCompare(b.mes));
}

/** Meses "cheios" (o mês corrente costuma ter poucas notas). */
export function mesesCheios(serie: { mes: string; docsEnt: number; docsSai: number }[]) {
  if (serie.length < 2) return serie.length;
  const ult = serie[serie.length - 1];
  const media = serie.slice(0, -1).reduce((s, x) => s + x.docsEnt + x.docsSai, 0) / (serie.length - 1);
  return ult.docsEnt + ult.docsSai < media * 0.5 ? serie.length - 1 : serie.length;
}

export type Totais = {
  compras: number;
  vendas: number;
  docsEntrada: number;
  docsSaida: number;
  fornecedores: number;
  clientes: number;
  outrasEntradas: number;
  outrasSaidas: number;
  trib: { icms: number; st: number; ipi: number; pis: number; cofins: number; cbs: number; ibs: number };
  tribCompras: { icms: number; st: number; ipi: number; pis: number; cofins: number; cbs: number; ibs: number };
};

export function totais(pm: ParceiroMes[]): Totais {
  const t: Totais = {
    compras: 0, vendas: 0, docsEntrada: 0, docsSaida: 0, fornecedores: 0, clientes: 0, outrasEntradas: 0, outrasSaidas: 0,
    trib: { icms: 0, st: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0 },
    tribCompras: { icms: 0, st: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0 },
  };
  const forn = new Set<string>();
  const cli = new Set<string>();
  for (const r of pm) {
    if (r.direcao === "entrada") {
      t.docsEntrada += n(r.docs);
      if (r.efetivo) {
        t.compras += n(r.valor);
        forn.add(r.parceiro_cnpj ?? "?");
        for (const k of Object.keys(t.tribCompras) as (keyof Totais["trib"])[]) t.tribCompras[k] += n(r[k]);
      } else t.outrasEntradas += n(r.valor);
    } else {
      t.docsSaida += n(r.docs);
      if (r.efetivo) {
        t.vendas += n(r.valor);
        cli.add(r.parceiro_cnpj ?? "?");
        for (const k of Object.keys(t.trib) as (keyof Totais["trib"])[]) t.trib[k] += n(r[k]);
      } else t.outrasSaidas += n(r.valor);
    }
  }
  t.fornecedores = forn.size;
  t.clientes = cli.size;
  return t;
}

// ---------------------------------------------------------------------------------------
// Regime do fornecedor (oficial da Receita quando houver; senão o CRT da nota)
// ---------------------------------------------------------------------------------------
export type RegimeSimples = "normal" | "simples" | "desconhecido";
export function regimeFornecedor(p: Pick<Parceiro, "cnpj" | "crt">, regimes: Map<string, RegimeCnpj>): RegimeSimples {
  const r = regimes.get(p.cnpj);
  if (r && (r.simples != null || r.mei != null)) return r.simples || r.mei ? "simples" : "normal";
  if (p.crt === "3") return "normal";
  if (p.crt === "1" || p.crt === "2" || p.crt === "4") return "simples";
  return "desconhecido";
}

export const rotuloRegimeSimples = (r: RegimeSimples) => (r === "normal" ? "Regime normal" : r === "simples" ? "Simples/MEI" : "Não identificado");

// ---------------------------------------------------------------------------------------
// Simulador 2026 x 2027
// ---------------------------------------------------------------------------------------
export type BaseSimulacao = {
  meses: number;
  vendas: { total: number; vprod: number; desc: number; frete: number; outras: number; icms: number; ipi: number; pis: number; cofins: number; cbs: number; ibs: number };
  comprasNormal: { total: number; icms: number; ipi: number; pis: number; cofins: number; cbs: number; ibs: number; st: number };
  comprasSimples: { total: number; icms: number; ipi: number; st: number };
  comprasDesconhecido: { total: number; icms: number; ipi: number; pis: number; cofins: number; st: number };
};

export function baseSimulacao(pm: ParceiroMes[], regimes: Map<string, RegimeCnpj>, meses: number): BaseSimulacao {
  const b: BaseSimulacao = {
    meses,
    vendas: { total: 0, vprod: 0, desc: 0, frete: 0, outras: 0, icms: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0 },
    comprasNormal: { total: 0, icms: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0, st: 0 },
    comprasSimples: { total: 0, icms: 0, ipi: 0, st: 0 },
    comprasDesconhecido: { total: 0, icms: 0, ipi: 0, pis: 0, cofins: 0, st: 0 },
  };
  for (const r of pm) {
    if (!r.efetivo) continue;
    if (r.direcao === "saida") {
      const v = b.vendas;
      v.total += n(r.valor); v.vprod += n(r.vprod); v.desc += n(r.descontos); v.frete += n(r.frete); v.outras += n(r.outras);
      v.icms += n(r.icms); v.ipi += n(r.ipi); v.pis += n(r.pis); v.cofins += n(r.cofins); v.cbs += n(r.cbs); v.ibs += n(r.ibs);
      continue;
    }
    const reg = regimeFornecedor({ cnpj: r.parceiro_cnpj ?? "?", crt: r.parceiro_crt }, regimes);
    if (reg === "simples") {
      const c = b.comprasSimples;
      c.total += n(r.valor); c.icms += n(r.icms); c.ipi += n(r.ipi); c.st += n(r.st);
    } else if (reg === "normal") {
      const c = b.comprasNormal;
      c.total += n(r.valor); c.icms += n(r.icms); c.ipi += n(r.ipi); c.pis += n(r.pis); c.cofins += n(r.cofins); c.cbs += n(r.cbs); c.ibs += n(r.ibs); c.st += n(r.st);
    } else {
      const c = b.comprasDesconhecido;
      c.total += n(r.valor); c.icms += n(r.icms); c.ipi += n(r.ipi); c.pis += n(r.pis); c.cofins += n(r.cofins); c.st += n(r.st);
    }
  }
  return b;
}

export type ResultadoSimulacao = {
  cenario: Cenario;
  fator: number;
  aliq: { cbs: number; ibs: number };
  hist: { debitoPisCofins: number; creditoPisCofins: number; ipiVendas: number; ipiCompras: number; cargaFederal: number; custoAquisicao: number; creditosAquisicao: number; custoLiquido: number; cbsIbsTeste: number };
  proj: { baseVendas: number; debitoCbs: number; debitoIbs: number; creditoCbsIbs: number; creditoNormal: number; creditoSimples: number; cargaFederal: number; custoAquisicao: number; creditosAquisicao: number; custoLiquido: number; cbsMensalLiquida: number; caixaSplit: number };
  impacto: { cargaFederal: number; cargaPctVendas: number; custoLiquido: number; custoPct: number; margemPrecoLiquido: number; margemPrecoBruto: number; margemPrecoLiquidoPct: number; margemPrecoBrutoPct: number };
};

/**
 * Simula as mesmas operações efetivas de 2026 com as regras de 2027.
 * Histórico = destacado nas notas. Projetado = parâmetros + premissas do cenário.
 * fator = 1 (período real) ou 12/meses (anualizado).
 */
export function simular(b: BaseSimulacao, ps: Parametro[], cenario: Cenario, anualizar = false): ResultadoSimulacao {
  const f = anualizar && b.meses > 0 ? 12 / b.meses : 1;
  const a = aliquotas2027(ps);
  const pr = premissas(ps, cenario);
  const cbs = a.cbs / 100;
  const ibs = a.ibs / 100;
  const cumulativa = macfabCumulativa(ps);
  const v = b.vendas;
  const cn = b.comprasNormal;
  const cs = b.comprasSimples;
  const cd = b.comprasDesconhecido;

  // --- 2026 (destacado nas notas) ---
  const debitoPisCofins = v.pis + v.cofins;
  const creditoPisCofins = cumulativa ? 0 : cn.pis + cn.cofins + cd.pis + cd.cofins;
  const ipiCompras = cn.ipi + cs.ipi + cd.ipi;
  const cargaFed26 = debitoPisCofins - creditoPisCofins + Math.max(0, v.ipi - ipiCompras);
  const custo26 = cn.total + cs.total + cd.total;
  const cred26 = cn.icms + cs.icms + cd.icms + ipiCompras + creditoPisCofins;

  // --- 2027 (projetado) ---
  const baseVendas = v.vprod - v.desc + v.frete + v.outras - v.icms;
  const debitoCbs = baseVendas * cbs;
  const debitoIbs = baseVendas * ibs;
  // Fornecedores do regime normal (e não identificados, tratados como normal): preço sem
  // tributos federais mantido; CBS/IBS de 2027 sobre a base sem ICMS.
  const tribFed = (c: { ipi: number; pis: number; cofins: number }) => c.ipi + c.pis + c.cofins;
  const netNormal = cn.total - tribFed(cn) + (cd.total - tribFed(cd));
  const baseNormal = netNormal - cn.icms - cd.icms;
  const cbsIbsNormal = baseNormal * (cbs + ibs);
  const precoNormal27 = netNormal + pr.repasse * cbsIbsNormal + (1 - pr.repasse) * (tribFed(cn) + tribFed(cd));
  const creditoNormal = cbsIbsNormal * pr.captura;
  // Simples: preço igual; parte opta pelo regular (destaca CBS/IBS), o resto dá crédito limitado.
  const baseSimples = cs.total - cs.icms - cs.ipi;
  const creditoSimples = baseSimples * pr.simplesRegular * (cbs + ibs) * pr.captura + cs.total * (1 - pr.simplesRegular) * pr.simplesCredito;
  const custoSimples27 = cs.total - cs.ipi; // IPI vai a zero (exceto ZFM)
  const creditoCbsIbs = creditoNormal + creditoSimples;
  const custo27 = precoNormal27 + custoSimples27;
  const cred27 = cn.icms + cs.icms + cd.icms + creditoCbsIbs;
  const cargaFed27 = debitoCbs + debitoIbs - creditoCbsIbs;
  const cbsMensal = b.meses ? cargaFed27 / b.meses : 0;
  const caixaSplit = b.meses ? ((debitoCbs + debitoIbs) / b.meses) * (pr.splitDias / 30) : 0;

  const custoLiq26 = custo26 - cred26;
  const custoLiq27 = custo27 - cred27;
  // Margem: preço LÍQUIDO mantido (CBS cobrada por fora do cliente) → muda só o custo;
  // preço BRUTO mantido (MACFAB absorve) → receita líquida perde a diferença dos débitos.
  const margemLiq = -(custoLiq27 - custoLiq26);
  const margemBruto = margemLiq + debitoPisCofins - (debitoCbs + debitoIbs) + Math.max(0, v.ipi - ipiCompras);
  const receita = v.total - v.ipi;

  return {
    cenario,
    fator: f,
    aliq: { cbs: a.cbs, ibs: a.ibs },
    hist: {
      debitoPisCofins: debitoPisCofins * f, creditoPisCofins: creditoPisCofins * f, ipiVendas: v.ipi * f, ipiCompras: ipiCompras * f,
      cargaFederal: cargaFed26 * f, custoAquisicao: custo26 * f, creditosAquisicao: cred26 * f, custoLiquido: custoLiq26 * f,
      cbsIbsTeste: (v.cbs + v.ibs) * f,
    },
    proj: {
      baseVendas: baseVendas * f, debitoCbs: debitoCbs * f, debitoIbs: debitoIbs * f, creditoCbsIbs: creditoCbsIbs * f,
      creditoNormal: creditoNormal * f, creditoSimples: creditoSimples * f, cargaFederal: cargaFed27 * f,
      custoAquisicao: custo27 * f, creditosAquisicao: cred27 * f, custoLiquido: custoLiq27 * f,
      cbsMensalLiquida: cbsMensal, caixaSplit,
    },
    impacto: {
      cargaFederal: (cargaFed27 - cargaFed26) * f,
      cargaPctVendas: pct(cargaFed27 - cargaFed26, receita),
      custoLiquido: (custoLiq27 - custoLiq26) * f,
      custoPct: pct(custoLiq27 - custoLiq26, custoLiq26),
      margemPrecoLiquido: margemLiq * f,
      margemPrecoBruto: margemBruto * f,
      margemPrecoLiquidoPct: pct(margemLiq, receita),
      margemPrecoBrutoPct: pct(margemBruto, receita),
    },
  };
}

// ---------------------------------------------------------------------------------------
// Risco fiscal do fornecedor (independente da Curva ABC). Fala de risco de CRÉDITO e de
// INFORMAÇÃO — nunca presume inadimplência ou irregularidade.
// ---------------------------------------------------------------------------------------
export type NivelRisco = "Baixo" | "Médio" | "Alto" | "Informações insuficientes";
export const NIVEIS_RISCO: NivelRisco[] = ["Alto", "Médio", "Baixo", "Informações insuficientes"];

export function riscoFornecedor(p: Parceiro, reg: RegimeCnpj | undefined, achados: AuditoriaLinha[]): { nivel: NivelRisco; motivos: string[]; qualidade: number } {
  const motivos: string[] = [];
  const simplesOficial = reg ? !!(reg.simples || reg.mei) : null;
  const simplesNota = p.crt === "1" || p.crt === "2" || p.crt === "4";
  const pctGrupo = pct(p.docs_ibscbs, p.docs);
  const ncmDiv = achados.filter((a) => a.tipo === "ncm_produto").length;
  const semSectra = achados.filter((a) => a.tipo === "xml_sem_sectra").length;
  // qualidade da informação (0–100): CRT presente, regime consultado, IBS/CBS quando normal, NCM consistente
  let q = 0;
  q += p.crt ? 25 : 0;
  q += reg ? 25 : 0;
  q += simplesNota || simplesOficial ? 25 : (pctGrupo / 100) * 25;
  q += ncmDiv ? 10 : 25;
  const qualidade = Math.round(q);

  if (!reg && !p.crt) return { nivel: "Informações insuficientes", motivos: ["Sem regime na nota e sem consulta à Receita"], qualidade };
  let nivel: NivelRisco = "Baixo";
  const subir = (x: NivelRisco) => {
    const ord: NivelRisco[] = ["Baixo", "Médio", "Alto"];
    if (ord.indexOf(x) > ord.indexOf(nivel)) nivel = x;
  };
  if (reg?.situacao && reg.situacao !== "ATIVA") {
    motivos.push(`CNPJ ${reg.situacao.toLowerCase()} no cadastro da Receita`);
    subir("Alto");
  }
  if (simplesOficial === false && simplesNota) {
    motivos.push("Nota emitida como Simples, mas a Receita indica que saiu do Simples");
    subir("Alto");
  }
  if (simplesOficial === true && p.crt === "3") {
    motivos.push("Nota emitida como regime normal, mas a Receita indica Simples");
    subir("Médio");
  }
  const normal = simplesOficial === false || (simplesOficial == null && p.crt === "3");
  if (normal && p.docs && pctGrupo === 0) {
    motivos.push("Regime normal sem IBS/CBS destacado em nenhuma nota de 2026");
    subir("Alto");
  } else if (normal && pctGrupo < 100) {
    motivos.push(`IBS/CBS destacado em ${Math.round(pctGrupo)}% das notas`);
    subir("Médio");
  }
  if (simplesOficial || (simplesOficial == null && simplesNota)) {
    motivos.push("Simples/MEI: crédito de IBS/CBS limitado em 2027, salvo opção pelo regime regular");
    subir("Médio");
  }
  if (ncmDiv) {
    motivos.push(`${ncmDiv} produto(s) com NCMs diferentes entre notas`);
    subir("Médio");
  }
  if (semSectra) {
    motivos.push(`${semSectra} nota(s) sem lançamento no Sectra`);
    subir("Médio");
  }
  if (!motivos.length) motivos.push("Regime normal, cadastro ativo e IBS/CBS em todas as notas");
  return { nivel, motivos, qualidade };
}

// ---------------------------------------------------------------------------------------
// Alertas da auditoria
// ---------------------------------------------------------------------------------------
export type Prioridade = "Alta" | "Média" | "Baixa";
export type Area = "Fiscal" | "Contabilidade" | "Compras" | "Financeiro" | "Comercial" | "TI" | "Diretoria";
export const AREAS: Area[] = ["Fiscal", "Contabilidade", "Compras", "Financeiro", "Comercial", "TI", "Diretoria"];

export type Alerta = {
  id: string;
  tipo: string;
  titulo: string;
  descricao: string;
  chave: string | null;
  parceiro: string | null;
  parceiro_cnpj: string | null;
  valor: number;
  impacto: number;
  impactoTexto: string;
  prioridade: Prioridade;
  recomendacao: string;
  responsavel: Area;
  validacaoContabil: boolean;
};

const REGRAS_ALERTA: Record<string, { titulo: string; prioridade: (a: AuditoriaLinha) => Prioridade; area: Area; rec: string; credito: boolean; contabil: boolean }> = {
  sectra_sem_xml: {
    titulo: "Lançada no Sectra sem XML na base",
    prioridade: (a) => (n(a.valor) > 50000 ? "Alta" : "Média"),
    area: "Fiscal",
    rec: "Baixar o XML (portal da SEFAZ / DF-e / e-mail do fornecedor) e salvar na pasta monitorada. Sem o XML não há como comprovar o IBS/CBS destacado nem tomar o crédito em 2027.",
    credito: true,
    contabil: false,
  },
  xml_sem_sectra: {
    titulo: "XML recebido sem lançamento no Sectra",
    prioridade: (a) => (n(a.valor) > 100000 ? "Alta" : "Média"),
    area: "Fiscal",
    rec: "Conferir se a nota foi recusada, está em trânsito ou ficou sem lançamento. Se for devida, lançar; se não, registrar o desconhecimento/manifestação.",
    credito: true,
    contabil: true,
  },
  ibscbs_ausente_entrada: {
    titulo: "Fornecedor do regime normal sem IBS/CBS na nota",
    prioridade: (a) => (n(a.valor) > 20000 ? "Alta" : "Média"),
    area: "Compras",
    rec: "Pedir ao fornecedor que informe o grupo IBS/CBS (CST, cClassTrib, base e valores) em todas as notas. Em 2027 o crédito depende do destaque.",
    credito: true,
    contabil: false,
  },
  ibscbs_ausente_saida: {
    titulo: "Nota emitida pela MACFAB sem grupo IBS/CBS",
    prioridade: () => "Alta",
    area: "Fiscal",
    rec: "Revisar o cadastro fiscal do produto/operação no Sectra (CST e cClassTrib) e corrigir a parametrização antes de 2027.",
    credito: false,
    contabil: true,
  },
  ncm_descricao: {
    titulo: "Mesma descrição vendida com NCMs diferentes",
    prioridade: () => "Alta",
    area: "Fiscal",
    rec: "Revisar a classificação fiscal (NCM) dos produtos da MACFAB. NCM errado afeta IPI, ICMS e, em 2027, o cClassTrib e eventuais reduções do IBS/CBS.",
    credito: false,
    contabil: true,
  },
  ncm_produto: {
    titulo: "Mesmo produto com NCMs diferentes",
    prioridade: (a) => (a.direcao === "saida" ? "Alta" : "Média"),
    area: "Fiscal",
    rec: "Confirmar o NCM correto com o fornecedor/engenharia e padronizar o cadastro do material.",
    credito: false,
    contabil: true,
  },
  tributacao_divergente: {
    titulo: "Operações semelhantes com tributação diferente",
    prioridade: () => "Alta",
    area: "Fiscal",
    rec: "Mesmo NCM e CFOP com CST/alíquota de ICMS ou cClassTrib diferentes. Verificar se há motivo (benefício, destino) ou erro de parametrização.",
    credito: false,
    contabil: true,
  },
  cfop_uf: {
    titulo: "CFOP incompatível com a UF",
    prioridade: () => "Média",
    area: "Fiscal",
    rec: "CFOP estadual em operação interestadual (ou o contrário). Verificar e corrigir com carta de correção, se cabível.",
    credito: false,
    contabil: true,
  },
  autorizada_fora_prazo: {
    titulo: "Nota autorizada fora do prazo",
    prioridade: () => "Baixa",
    area: "Fiscal",
    rec: "Sem impacto direto no crédito; acompanhar se o fornecedor recorrentemente emite fora do prazo.",
    credito: false,
    contabil: false,
  },
};

export function gerarAlertas(aud: AuditoriaLinha[], ps: Parametro[], forn: Parceiro[], regimes: Map<string, RegimeCnpj>): Alerta[] {
  const a27 = aliquotas2027(ps);
  const taxa = (a27.cbs + a27.ibs) / 100;
  const out: Alerta[] = [];
  for (const l of aud) {
    const r = REGRAS_ALERTA[l.tipo];
    if (!r) continue;
    const valor = n(l.valor);
    const impacto = r.credito && l.direcao !== "saida" ? valor * taxa : 0;
    out.push({
      id: `${l.tipo}:${l.chave ?? ""}:${l.referencia ?? ""}:${l.parceiro_cnpj ?? ""}`.slice(0, 250),
      tipo: l.tipo,
      titulo: r.titulo,
      descricao: l.detalhe,
      chave: l.chave,
      parceiro: l.parceiro_nome,
      parceiro_cnpj: l.parceiro_cnpj,
      valor,
      impacto,
      impactoTexto: impacto ? `crédito de IBS/CBS em risco (estimado a ${(taxa * 100).toFixed(1).replace(".", ",")}%)` : r.credito ? "rastreabilidade" : "classificação/parametrização",
      prioridade: r.prioridade(l),
      recomendacao: r.rec,
      responsavel: r.area,
      validacaoContabil: r.contabil,
    });
  }
  // Cadastro (Receita) — alerta por fornecedor
  for (const p of forn) {
    const reg = regimes.get(p.cnpj);
    if (!reg) continue;
    if (reg.situacao && reg.situacao !== "ATIVA")
      out.push({
        id: `cadastro_irregular:${p.cnpj}`, tipo: "cadastro_irregular", titulo: "Fornecedor com CNPJ irregular na Receita",
        descricao: `${p.nome}: CNPJ ${reg.situacao.toLowerCase()} na consulta pública, com ${p.docs} nota(s) em 2026.`,
        chave: null, parceiro: p.nome, parceiro_cnpj: p.cnpj, valor: p.valor, impacto: p.valor * taxa,
        impactoTexto: "crédito de IBS/CBS em risco (estimado)", prioridade: "Alta",
        recomendacao: "Confirmar a situação com o fornecedor e com o escritório antes de novas compras. Nota de CNPJ baixado/inapto pode ter o crédito glosado.",
        responsavel: "Compras", validacaoContabil: true,
      });
    const simplesNota = p.crt === "1" || p.crt === "2" || p.crt === "4";
    if (reg.simples === false && !reg.mei && simplesNota)
      out.push({
        id: `regime_divergente:${p.cnpj}`, tipo: "regime_divergente", titulo: "Fornecedor saiu do Simples e ainda emite como Simples",
        descricao: `${p.nome}: excluído do Simples${reg.simples_exclusao ? ` em ${reg.simples_exclusao.slice(0, 10).split("-").reverse().join("/")}` : ""}, mas as notas de 2026 vêm com CRT de Simples.`,
        chave: null, parceiro: p.nome, parceiro_cnpj: p.cnpj, valor: p.valor, impacto: p.valor * taxa,
        impactoTexto: "crédito de IBS/CBS em risco (estimado)", prioridade: "Alta",
        recomendacao: "Pedir ao fornecedor que corrija o CRT e passe a destacar IBS/CBS como regime normal.",
        responsavel: "Compras", validacaoContabil: false,
      });
  }
  const ordP = { Alta: 0, Média: 1, Baixa: 2 };
  return out.sort((x, y) => ordP[x.prioridade] - ordP[y.prioridade] || y.impacto - x.impacto || y.valor - x.valor);
}

// ---------------------------------------------------------------------------------------
// Indicador de preparação para 2027 — critérios objetivos e verificáveis
// ---------------------------------------------------------------------------------------
export type Criterio = { id: string; nome: string; peso: number; valor: number; atingido: number; como: string; evidencia: string };

export function prontidao2027(x: {
  forn: Parceiro[];
  abcForn: LinhaAbc<Parceiro>[];
  regimes: Map<string, RegimeCnpj>;
  vendasDocs: number;
  vendasDocsIbscbs: number;
  cobertura: CoberturaLinha[];
  alertas: Alerta[];
  tratativas: Map<string, Tratativa>;
  ps: Parametro[];
  acoes: { id: string }[];
  acoesStatus: Map<string, AcaoStatus>;
}): { indice: number; criterios: Criterio[] } {
  const normais = x.forn.filter((p) => regimeFornecedor(p, x.regimes) === "normal");
  const vNormal = normais.reduce((s, p) => s + p.valor, 0);
  const vComGrupo = normais.reduce((s, p) => s + (p.docs ? (p.valor * p.docs_ibscbs) / p.docs : 0), 0);
  const classeA = x.abcForn.filter((l) => l.classe === "A");
  const prontoA = classeA.filter((l) => {
    const r = regimeFornecedor(l.item, x.regimes);
    return r === "simples" || (r === "normal" && l.item.docs_ibscbs === l.item.docs);
  });
  const sectra = x.cobertura.filter((c) => c.fonte === "sectra" && (c.modelo === "55" || c.modelo === "57"));
  const comChave = sectra.reduce((s, c) => s + n(c.total) - n(c.canceladas), 0);
  const cruzadas = sectra.reduce((s, c) => s + n(c.cruzadas), 0);
  const altas = x.alertas.filter((a) => a.prioridade === "Alta");
  const altasTratadas = altas.filter((a) => {
    const t = x.tratativas.get(a.id)?.status;
    return t === "resolvido" || t === "descartado";
  });
  const leg = x.ps.filter((p) => p.grupo === "legislacao");
  const legOk = leg.filter((p) => p.situacao === "vigente");
  const feitas = x.acoes.filter((a) => {
    const s = x.acoesStatus.get(a.id)?.status;
    return s === "concluida" || s === "nao_aplica";
  });
  // den = 0: "nada a cumprir" conta como atingido só nos alertas (sem alerta alto = ok).
  const c = (id: string, nome: string, peso: number, num: number, den: number, como: string, evid: string, vazioOk = false): Criterio => {
    const v = den ? Math.min(1, num / den) : vazioOk ? 1 : 0;
    return { id, nome, peso, valor: v * 100, atingido: v * peso, como, evidencia: evid };
  };
  const criterios = [
    c("compras_ibscbs", "Compras de regime normal com IBS/CBS destacado", 25, vComGrupo, vNormal, "Valor das notas com grupo IBS/CBS ÷ valor comprado de fornecedores do regime normal (2026).", `${Math.round(pct(vComGrupo, vNormal))}% de ${Math.round(vNormal).toLocaleString("pt-BR")} reais`),
    c("fornecedores_a", "Fornecedores classe A prontos", 20, prontoA.length, classeA.length, "Classe A (Curva ABC por valor) com IBS/CBS em todas as notas, ou Simples identificado.", `${prontoA.length} de ${classeA.length}`),
    c("vendas_ibscbs", "Notas emitidas com grupo IBS/CBS", 15, x.vendasDocsIbscbs, x.vendasDocs, "Notas de venda efetiva emitidas pela MACFAB com o grupo IBS/CBS ÷ total.", `${x.vendasDocsIbscbs} de ${x.vendasDocs}`),
    c("cobertura", "Cobertura dos XMLs (NF-e e CT-e do Sectra)", 15, cruzadas, comChave, "Notas com chave lançadas no Sectra (sem canceladas) que têm XML na base.", `${cruzadas} de ${comChave}`),
    c("alertas", "Alertas de prioridade alta tratados", 10, altasTratadas.length, altas.length, "Alertas 'Alta' com tratativa resolvida ou descartada ÷ total de alertas 'Alta'.", `${altasTratadas.length} de ${altas.length}`, true),
    c("parametros", "Regras legais de 2027 confirmadas", 5, legOk.length, leg.length, "Parâmetros legais com situação 'vigente' (texto publicado) ÷ total de parâmetros legais.", `${legOk.length} de ${leg.length}`),
    c("plano", "Plano de ação concluído", 10, feitas.length, x.acoes.length, "Ações do plano concluídas ou 'não se aplica' ÷ total de ações.", `${feitas.length} de ${x.acoes.length}`),
  ];
  return { indice: criterios.reduce((s, k) => s + k.atingido, 0), criterios };
}

// ---------------------------------------------------------------------------------------
// Relatório do analista + plano de ação (texto gerado a partir dos dados; sem IA paga)
// ---------------------------------------------------------------------------------------
export type Conclusao = {
  id: string;
  pergunta: string;
  diagnostico: string;
  evidencias: string[];
  justificativa: string;
  impacto: string;
  recomendacao: string;
  prioridade: Prioridade;
  validarEscritorio: boolean;
};

export type Acao = {
  id: string;
  area: Area;
  problema: string;
  recomendacao: string;
  justificativa: string;
  prioridade: Prioridade;
  prazo: string; // AAAA-MM-DD sugerido
  impacto: string;
};

const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pc = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;

export type EntradaAnalise = {
  t: Totais;
  forn: Parceiro[];
  cli: Parceiro[];
  abcForn: LinhaAbc<Parceiro>[];
  abcCli: LinhaAbc<Parceiro>[];
  regimes: Map<string, RegimeCnpj>;
  itens: ItemResumo[];
  alertas: Alerta[];
  sim: ResultadoSimulacao;
  ps: Parametro[];
  cobertura: CoberturaLinha[];
};

export function analisar(e: EntradaAnalise): { conclusoes: Conclusao[]; acoes: Acao[] } {
  const C: Conclusao[] = [];
  const A: Acao[] = [];
  const a27 = aliquotas2027(e.ps);
  const cumulativa = macfabCumulativa(e.ps);

  // 1. Onde mais gasta
  const porNcm = new Map<string, { ncm: string; v: number; desc: string }>();
  for (const i of e.itens) {
    if (i.direcao !== "entrada" || !i.efetivo) continue;
    const k = i.ncm ?? "sem NCM";
    const x = porNcm.get(k) ?? { ncm: k, v: 0, desc: i.xprod ?? "" };
    x.v += n(i.vprod);
    porNcm.set(k, x);
  }
  const ncms = [...porNcm.values()].sort((a, b) => b.v - a.v);
  const totNcm = ncms.reduce((s, x) => s + x.v, 0);
  const porGrupo = new Map<string, number>();
  for (const p of e.forn) for (const [g, v] of Object.entries(p.grupos)) porGrupo.set(g, (porGrupo.get(g) ?? 0) + v);
  const grupos = [...porGrupo.entries()].sort((a, b) => b[1] - a[1]);
  if (ncms.length)
    C.push({
      id: "gasto",
      pergunta: "Onde a MACFAB mais gasta?",
      diagnostico: `As compras efetivas de 2026 somam ${brl(e.t.compras)}. Os 5 NCMs mais comprados concentram ${pc(pct(ncms.slice(0, 5).reduce((s, x) => s + x.v, 0), totNcm))} do valor dos produtos.`,
      evidencias: [
        ...ncms.slice(0, 5).map((x) => `NCM ${x.ncm} (ex.: ${x.desc.slice(0, 40)}): ${brl(x.v)} — ${pc(pct(x.v, totNcm))}`),
        `Por tipo de operação: ${grupos.slice(0, 4).map(([g, v]) => `${rotuloGrupo(g, "entrada")} ${brl(v)}`).join("; ")}`,
      ],
      justificativa: "São os insumos que mais pesam no custo; qualquer mudança de preço ou de crédito nesses itens tem efeito direto na margem.",
      impacto: `Com CBS+IBS de ${pc(a27.cbs + a27.ibs)} em 2027, os 5 NCMs principais geram cerca de ${brl(ncms.slice(0, 5).reduce((s, x) => s + x.v, 0) * ((a27.cbs + a27.ibs) / 100))} de crédito potencial no ano (se os fornecedores destacarem).`,
      recomendacao: "Negociar os contratos desses insumos já considerando 2027 (preço sem PIS/COFINS/IPI + CBS/IBS destacados) e garantir que os fornecedores deles destaquem IBS/CBS.",
      prioridade: "Alta",
      validarEscritorio: false,
    });

  // 2. Fornecedores — concentração
  const ra = resumoAbc(e.abcForn);
  const concF = concentracao(e.forn.map((p) => p.valor));
  C.push({
    id: "fornecedores",
    pergunta: "Quais fornecedores representam a maior parte das compras?",
    diagnostico: `${ra[0].qtd} fornecedores (classe A, ${pc(ra[0].pctQtd)} do total) respondem por ${pc(ra[0].pctValor)} das compras efetivas. Concentração: ${rotuloHhi(concF.hhi)} (HHI ${concF.hhi}).`,
    evidencias: e.abcForn.slice(0, 5).map((l) => `${l.posicao}º ${l.item.nome}: ${brl(l.medida)} (${pc(l.participacao)})`),
    justificativa: "A preparação para 2027 rende mais concentrando o esforço nos poucos fornecedores que formam a maior parte do valor (e do crédito).",
    impacto: `O maior fornecedor sozinho tem ${pc(concF.top1)} das compras; os 5 maiores, ${pc(concF.top5)}.`,
    recomendacao: "Tratar a classe A individualmente (contato, confirmação do regime e do destaque de IBS/CBS) e a classe C por comunicado geral.",
    prioridade: "Alta",
    validarEscritorio: false,
  });

  // 3. Clientes — dependência
  const concC = concentracao(e.cli.map((p) => p.valor));
  const rc = resumoAbc(e.abcCli);
  const top = e.abcCli[0];
  C.push({
    id: "clientes",
    pergunta: "Quais clientes representam a maior parte do faturamento? Existe dependência excessiva?",
    diagnostico: `O faturamento efetivo de 2026 (${brl(e.t.vendas)}) vem de ${e.cli.length} clientes. ${rc[0].qtd} cliente(s) formam ${pc(rc[0].pctValor)} do faturamento — ${rotuloHhi(concC.hhi)} (HHI ${concC.hhi}).`,
    evidencias: e.abcCli.slice(0, 5).map((l) => `${l.posicao}º ${l.item.nome} (${l.item.uf ?? "?"}): ${brl(l.medida)} — ${pc(l.participacao)}`),
    justificativa: "Alta dependência de poucos clientes aumenta o risco comercial. Em 2027, o preço líquido negociado com esses clientes define quem absorve a mudança de PIS/COFINS para CBS.",
    impacto: top ? `${top.item.nome} representa ${pc(top.participacao)} do faturamento; os 3 maiores, ${pc(concC.top3)}.` : "—",
    recomendacao: concC.top1 > 25 ? "Dependência elevada: negociar com os principais clientes cláusula de reequilíbrio para a troca de PIS/COFINS pela CBS (preço líquido de tributos) e avaliar diversificação comercial." : "Manter monitoramento da concentração mês a mês.",
    prioridade: concC.top1 > 25 ? "Alta" : "Média",
    validarEscritorio: false,
  });
  if (concC.top1 > 25)
    A.push({ id: "cli_clausula", area: "Comercial", problema: `Dependência de poucos clientes (${pc(concC.top3)} nos 3 maiores)`, recomendacao: "Revisar contratos e propostas dos principais clientes para preço líquido de tributos, com CBS/IBS destacados por fora a partir de 2027.", justificativa: "Evita absorver a diferença entre PIS/COFINS (cumulativos) e CBS na margem.", prioridade: "Alta", prazo: "2026-12-20", impacto: `até ${brl(Math.abs(e.sim.impacto.margemPrecoBruto - e.sim.impacto.margemPrecoLiquido))} no ano (diferença entre manter preço bruto e preço líquido, cenário ${e.sim.cenario})` });

  // 4. Fornecedores a priorizar
  const prior = e.abcForn
    .filter((l) => l.classe !== "C")
    .map((l) => ({ l, reg: regimeFornecedor(l.item, e.regimes) }))
    .filter(({ l, reg }) => reg === "simples" || reg === "desconhecido" || (reg === "normal" && l.item.docs_ibscbs < l.item.docs));
  C.push({
    id: "prioridade_fornecedores",
    pergunta: "Quais fornecedores devem ser priorizados na preparação para 2027?",
    diagnostico: `${prior.length} fornecedores das classes A e B ainda não estão prontos: destacam IBS/CBS só em parte, não destacam, são do Simples (crédito limitado) ou não têm regime identificado.`,
    evidencias: prior.slice(0, 8).map(({ l, reg }) => `${l.item.nome} (classe ${l.classe}, ${brl(l.medida)}): ${reg === "simples" ? "Simples/MEI" : reg === "normal" ? `IBS/CBS em ${l.item.docs_ibscbs} de ${l.item.docs} notas` : "regime não identificado"}`),
    justificativa: "São os que mais pesam no crédito de 2027 e ainda dependem de ação.",
    impacto: `Compras de ${brl(prior.reduce((s, x) => s + x.l.medida, 0))} em 2026 (crédito potencial de ${brl(prior.reduce((s, x) => s + x.l.medida, 0) * ((a27.cbs + a27.ibs) / 100))} se passarem a destacar).`,
    recomendacao: "Contato individual: confirmar regime para 2027, pedir destaque de IBS/CBS e, para o Simples, perguntar se vão optar pelo regime regular.",
    prioridade: prior.length ? "Alta" : "Baixa",
    validarEscritorio: false,
  });
  if (prior.length)
    A.push({ id: "forn_prioritarios", area: "Compras", problema: `${prior.length} fornecedores A/B não prontos para 2027`, recomendacao: "Contato individual com cada um (lista na aba Fornecedores, filtro risco Alto/Médio) e registro da resposta.", justificativa: "Concentram o crédito de IBS/CBS de 2027.", prioridade: "Alta", prazo: "2026-12-31", impacto: `crédito potencial de ${brl(prior.reduce((s, x) => s + x.l.medida, 0) * ((a27.cbs + a27.ibs) / 100))}/ano` });

  // 5. Operações de maior impacto (mudança de regime de PIS/COFINS)
  const s = e.sim;
  C.push({
    id: "impacto_2027",
    pergunta: "Quais operações terão maior impacto potencial com a Reforma Tributária?",
    diagnostico: cumulativa
      ? `As vendas são o ponto central: hoje a MACFAB destaca PIS/COFINS cumulativos (${brl(s.hist.debitoPisCofins)} em 2026, sem crédito nas compras). Em 2027 a CBS de ${pc(a27.cbs)} é não cumulativa: débito estimado de ${brl(s.proj.debitoCbs + s.proj.debitoIbs)} e crédito de ${brl(s.proj.creditoCbsIbs)} nas compras.`
      : `Débito de CBS/IBS estimado em ${brl(s.proj.debitoCbs + s.proj.debitoIbs)} e crédito de ${brl(s.proj.creditoCbsIbs)} (cenário ${s.cenario}).`,
    evidencias: [
      `Carga federal sobre consumo 2026 (PIS/COFINS + IPI líquido): ${brl(s.hist.cargaFederal)}`,
      `Carga federal projetada 2027 (CBS + IBS líquidos): ${brl(s.proj.cargaFederal)}`,
      `Diferença: ${brl(s.impacto.cargaFederal)} (${pc(s.impacto.cargaPctVendas)} do faturamento)`,
      `Compras do Simples: crédito estimado de ${brl(s.proj.creditoSimples)} (premissa)`,
    ],
    justificativa: "A CBS é cobrada por fora e gera crédito para clientes do regime normal; o efeito na margem depende de a MACFAB conseguir manter o preço líquido de tributos.",
    impacto: `Margem: ${brl(s.impacto.margemPrecoLiquido)} se o preço líquido for mantido; ${brl(s.impacto.margemPrecoBruto)} se o preço bruto for mantido (cenário ${s.cenario}, valores projetados).`,
    recomendacao: "Revisar a formação de preço para 2027 (preço líquido + CBS/IBS por fora) e simular a carga com o escritório, incluindo a opção de regime de IRPJ/CSLL.",
    prioridade: "Alta",
    validarEscritorio: true,
  });
  A.push({ id: "preco_2027", area: "Comercial", problema: "Formação de preço de venda para 2027", recomendacao: "Montar tabela de preço líquido de tributos e destacar CBS/IBS por fora a partir de 01/01/2027; revisar propostas em aberto com entrega em 2027.", justificativa: "A troca de PIS/COFINS cumulativos pela CBS muda o valor bruto da nota.", prioridade: "Alta", prazo: "2026-12-20", impacto: `${brl(Math.abs(s.impacto.margemPrecoBruto))} em risco na margem se o preço bruto ficar igual (cenário ${s.cenario})` });
  A.push({ id: "regime_escritorio", area: "Contabilidade", problema: "Regime tributário da MACFAB em 2027", recomendacao: "Confirmar o regime de PIS/COFINS (hoje cumulativo, pelas notas) e avaliar com números se Lucro Presumido continua vantajoso com a CBS não cumulativa.", justificativa: "Toda a simulação depende do regime; a CBS muda a conta do Presumido x Real.", prioridade: "Alta", prazo: "2026-12-15", impacto: "base de toda a projeção" });

  // 6. Produtos que precisam de revisão tributária
  const prod = e.alertas.filter((a) => a.tipo === "ncm_descricao" || a.tipo === "tributacao_divergente" || (a.tipo === "ncm_produto" && a.descricao));
  const prodSaida = prod.filter((a) => a.tipo !== "ncm_produto");
  C.push({
    id: "produtos",
    pergunta: "Quais produtos precisam de revisão tributária?",
    diagnostico: prod.length ? `${prodSaida.length} ocorrência(s) nas vendas da MACFAB (mesma descrição com NCMs diferentes ou mesmo NCM/CFOP com tributação diferente) e ${prod.length - prodSaida.length} em produtos comprados com NCM variando entre notas.` : "Não foram encontradas divergências de NCM ou de tributação entre notas semelhantes.",
    evidencias: prodSaida.slice(0, 6).map((a) => `${a.descricao} — ${brl(a.valor)}`),
    justificativa: "NCM define IPI, ICMS e, em 2027, o enquadramento do IBS/CBS (cClassTrib e eventuais reduções). Divergência entre notas semelhantes indica cadastro inconsistente.",
    impacto: prod.length ? `Vendas envolvidas: ${brl(prodSaida.reduce((s2, a) => s2 + a.valor, 0))} (valor das notas, não é imposto).` : "—",
    recomendacao: "Revisar o cadastro fiscal (NCM, CST, cClassTrib) dos produtos listados com o escritório e corrigir no Sectra antes de 2027.",
    prioridade: prodSaida.length ? "Alta" : prod.length ? "Média" : "Baixa",
    validarEscritorio: true,
  });
  if (prodSaida.length)
    A.push({ id: "ncm_revisao", area: "Fiscal", problema: `${prodSaida.length} divergências de NCM/tributação nas vendas`, recomendacao: "Revisar NCM, CST e cClassTrib dos produtos listados na Auditoria e padronizar no Sectra.", justificativa: "Classificação errada gera risco de autuação e erro no IBS/CBS de 2027.", prioridade: "Alta", prazo: "2027-01-31", impacto: `vendas envolvidas de ${brl(prodSaida.reduce((s2, a) => s2 + a.valor, 0))}` });

  // 7. Oportunidades de crédito
  const freteSemXml = e.alertas.filter((a) => a.tipo === "sectra_sem_xml" && a.descricao.startsWith("CT-e"));
  const usoAtivo = (porGrupo.get("uso_consumo") ?? 0) + (porGrupo.get("ativo") ?? 0) + (porGrupo.get("energia_comunicacao") ?? 0);
  C.push({
    id: "creditos",
    pergunta: "Quais oportunidades de créditos tributários devem ser avaliadas?",
    diagnostico: cumulativa
      ? `Hoje, no regime cumulativo, as compras não geram crédito de PIS/COFINS. Em 2027 a CBS/IBS das compras passa a gerar crédito: ${brl(s.proj.creditoCbsIbs)} estimados no cenário ${s.cenario}.`
      : `Crédito de CBS/IBS estimado em ${brl(s.proj.creditoCbsIbs)} (cenário ${s.cenario}).`,
    evidencias: [
      `Fretes: ${freteSemXml.length} CT-e lançados no Sectra sem XML (${brl(freteSemXml.reduce((s2, a) => s2 + a.valor, 0))}) — sem XML não há como comprovar o crédito.`,
      `Uso e consumo, ativo imobilizado e energia: ${brl(usoAtivo)} em notas com XML (a LC 214/2025 amplia o crédito para aquisições em geral, com exceções — validar).`,
      `Fornecedores do Simples: ${brl(e.forn.filter((p) => regimeFornecedor(p, e.regimes) === "simples").reduce((s2, p) => s2 + p.valor, 0))} em compras com crédito limitado.`,
    ],
    justificativa: "O crédito amplo da CBS/IBS só se materializa com documento fiscal válido e destaque correto.",
    impacto: `${brl(s.proj.creditoCbsIbs)} de crédito projetado por ano (cenário ${s.cenario}); valor projetado, não é crédito aproveitado.`,
    recomendacao: "Capturar todos os XMLs (inclusive CT-e), conferir o destaque nas compras e mapear com o escritório quais aquisições de uso e consumo e ativo passam a dar crédito.",
    prioridade: "Alta",
    validarEscritorio: true,
  });
  if (freteSemXml.length)
    A.push({ id: "cte_xml", area: "TI", problema: `${freteSemXml.length} CT-e sem XML na base`, recomendacao: "Configurar a captura automática dos XMLs de CT-e (DF-e/manifesto ou e-mail) para a pasta monitorada.", justificativa: "Frete é crédito de CBS/IBS em 2027 e precisa do XML.", prioridade: "Média", prazo: "2027-01-31", impacto: `fretes de ${brl(freteSemXml.reduce((s2, a) => s2 + a.valor, 0))} em 2026` });

  // 8. Riscos fiscais
  const altos = e.alertas.filter((a) => a.prioridade === "Alta");
  const porTipo = new Map<string, { t: string; q: number; v: number }>();
  for (const a of altos) {
    const x = porTipo.get(a.tipo) ?? { t: a.titulo, q: 0, v: 0 };
    x.q++;
    x.v += a.valor;
    porTipo.set(a.tipo, x);
  }
  C.push({
    id: "riscos",
    pergunta: "Quais riscos fiscais precisam ser tratados?",
    diagnostico: `${altos.length} alertas de prioridade alta na auditoria automática.`,
    evidencias: [...porTipo.values()].sort((a, b) => b.v - a.v).map((x) => `${x.t}: ${x.q} ocorrência(s), ${brl(x.v)} em notas`),
    justificativa: "São indícios para revisão — não confirmam irregularidade. Precisam de conferência do Fiscal e, em parte, do escritório.",
    impacto: `Crédito de IBS/CBS potencialmente em risco: ${brl(altos.reduce((s2, a) => s2 + a.impacto, 0))} (estimado).`,
    recomendacao: "Tratar os alertas 'Alta' na aba Auditoria, registrando responsável e status.",
    prioridade: altos.length ? "Alta" : "Baixa",
    validarEscritorio: true,
  });
  const semXmlSaida = e.alertas.filter((a) => a.tipo === "sectra_sem_xml" && !a.descricao.startsWith("CT-e"));
  if (semXmlSaida.length)
    A.push({ id: "xml_faltantes", area: "Fiscal", problema: `${semXmlSaida.length} NF-e do Sectra sem XML na base`, recomendacao: "Localizar os XMLs (NE-ARQUIVOS, portal, fornecedor) e salvar nas pastas monitoradas.", justificativa: "A base de 2026 precisa estar completa para a apuração assistida da CBS e para as análises.", prioridade: "Média", prazo: "2027-01-15", impacto: `${brl(semXmlSaida.reduce((s2, a) => s2 + a.valor, 0))} em notas` });
  const irreg = e.alertas.filter((a) => a.tipo === "cadastro_irregular" || a.tipo === "regime_divergente");
  if (irreg.length)
    A.push({ id: "cadastro_forn", area: "Compras", problema: `${irreg.length} fornecedor(es) com cadastro/regime divergente na Receita`, recomendacao: "Confirmar a situação com cada fornecedor e bloquear novas compras de CNPJ baixado/inapto até esclarecer.", justificativa: "Crédito de nota de CNPJ irregular pode ser glosado.", prioridade: "Alta", prazo: "2026-12-20", impacto: `${brl(irreg.reduce((s2, a) => s2 + a.valor, 0))} comprados em 2026` });

  // 9. Processos internos
  C.push({
    id: "processos",
    pergunta: "Quais mudanças devem ser realizadas nos processos internos?",
    diagnostico: "A base mostra três pontos de processo: o Sectra não grava o IBS/CBS destacado pelos fornecedores nas entradas (valor só existe no XML), parte dos XMLs (principalmente CT-e) não chega à base e o cadastro de regime dos fornecedores não é conferido com a Receita.",
    evidencias: [
      "FN_NFE: colunas de IBS/CBS existem, mas estão zeradas (mapeamento do Sectra, 30/11/2026).",
      `CT-e lançados sem XML: ${freteSemXml.length}`,
      `Fornecedores com regime/cadastro divergente: ${irreg.length}`,
    ],
    justificativa: "Em 2027 o crédito de CBS depende do documento e da conciliação com a apuração assistida da Receita.",
    impacto: "Sem os ajustes, o crédito precisa ser conferido manualmente nota a nota.",
    recomendacao: "Parametrizar o Sectra para gravar IBS/CBS das entradas, automatizar a captura de XML (NF-e e CT-e) e conferir o regime do fornecedor no cadastro (consulta semanal já ativa no FC Nexus).",
    prioridade: "Média",
    validarEscritorio: false,
  });
  A.push({ id: "sectra_ibscbs_entrada", area: "TI", problema: "Sectra não grava o IBS/CBS das notas de entrada", recomendacao: "Abrir chamado com o suporte do Sectra para importar CST, cClassTrib, base e valores de IBS/CBS do XML na entrada (FN_NFEITENS).", justificativa: "Necessário para a apuração do crédito de CBS em 2027 dentro do ERP.", prioridade: "Alta", prazo: "2026-12-31", impacto: "crédito de CBS/IBS de 2027 depende disso" });
  A.push({ id: "receita_integra", area: "TI", problema: "Integração com a apuração assistida da CBS", recomendacao: "Obter a credencial Receita Integra com o escritório e ativar a conciliação automática no FC Nexus.", justificativa: "Permite conferir débitos e créditos da CBS com a Receita.", prioridade: "Média", prazo: "2027-02-28", impacto: "conferência automática da apuração" });
  A.push({ id: "diretoria_aprovacao", area: "Diretoria", problema: "Decisões de 2027 (preço, regime, fornecedores)", recomendacao: "Aprovar a política de preço líquido de tributos, a revisão de regime com o escritório e a priorização dos fornecedores classe A.", justificativa: "Decisões transversais que dependem da diretoria.", prioridade: "Alta", prazo: "2026-12-15", impacto: "viabiliza as demais ações" });
  A.push({ id: "caixa_split", area: "Financeiro", problema: "Fluxo de caixa com a CBS em 2027", recomendacao: `Prever no fluxo de caixa a CBS/IBS líquida de cerca de ${brl(s.proj.cbsMensalLiquida)} por mês (cenário ${s.cenario}) e acompanhar a regulamentação do split payment.`, justificativa: "Hoje o PIS/COFINS cumulativo é menor; a CBS muda o valor mensal a recolher.", prioridade: "Média", prazo: "2026-12-31", impacto: `${brl(s.proj.cbsMensalLiquida)}/mês projetado` });

  // 10. Informações adicionais
  const cob = e.cobertura.filter((c) => c.fonte === "sectra" && c.modelo !== "55" && c.modelo !== "57");
  C.push({
    id: "informacoes",
    pergunta: "Quais informações adicionais são necessárias para melhorar a análise?",
    diagnostico: "A análise usa só os XMLs. Para conclusões de margem e de crédito efetivo faltam dados que não estão nos documentos.",
    evidencias: [
      "Custos de produção por produto (para impacto real na margem).",
      `Documentos sem chave no Sectra (modelos ${cob.map((c) => c.modelo).join(", ")}): ${cob.reduce((s2, c) => s2 + n(c.total), 0)} lançamentos, sem XML para análise.`,
      "Confirmação do regime de IRPJ/CSLL e PIS/COFINS da MACFAB e da apuração real (tributo recolhido x destacado).",
      "Resolução do Senado com a alíquota de referência da CBS de 2027 e regulamentação do split payment.",
    ],
    justificativa: "Destacado ≠ recolhido ≠ crédito aproveitado: a validação final é do escritório.",
    impacto: "—",
    recomendacao: "Levantar custos por produto no Sectra e pedir ao escritório a apuração real de 2026 para calibrar o simulador.",
    prioridade: "Média",
    validarEscritorio: true,
  });
  A.push({ id: "custos", area: "Financeiro", problema: "Sem custo por produto na análise", recomendacao: "Extrair do Sectra o custo médio por produto vendido para medir o impacto real da reforma na margem.", justificativa: "O simulador hoje mede impacto sobre o faturamento, não sobre a margem real.", prioridade: "Baixa", prazo: "2027-02-28", impacto: "precisão do simulador" });

  const ordP = { Alta: 0, Média: 1, Baixa: 2 };
  A.sort((x, y) => ordP[x.prioridade] - ordP[y.prioridade] || x.prazo.localeCompare(y.prazo));
  return { conclusoes: C, acoes: A };
}
