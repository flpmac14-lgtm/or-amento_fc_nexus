// PDFs da Inteligência Fiscal – Planejamento 2027 (pedido do usuário, 02/12/2026).
// Mesmo motor/identidade dos PDFs da Reforma (classe Doc de reformaPdf.ts).
// Todo valor projetado sai marcado como "projetado"; o que depende do escritório, como
// "validar com o escritório".

import { rgb } from "pdf-lib";
import {
  AMBAR,
  AZUL,
  CINZA,
  CINZA_SIT,
  CLARO,
  Doc,
  L,
  M,
  NAVY,
  TEXTO,
  VERDE,
  VERMELHO,
  cnpjFmt,
  inteiro,
  moeda,
  moedaCurta,
} from "@/lib/reformaPdf";
import {
  AREAS,
  STATUS_ACAO,
  aliquotas2027,
  concentracao,
  resumoAbc,
  rotuloGrupo,
  rotuloHhi,
  type Acao,
  type AcaoStatus,
  type Alerta,
  type Cenario,
  type Conclusao,
  type Criterio,
  type LinhaAbc,
  type NivelRisco,
  type Parametro,
  type Parceiro,
  type ResultadoSimulacao,
  type Totais,
} from "@/lib/fiscal";

export type TipoPdfFiscal = "executivo" | "detalhado" | "comparativo" | "plano" | "diretoria" | "pendencias";

export type ContextoPdf = {
  t: Totais;
  forn: Parceiro[];
  cli: Parceiro[];
  abcForn: LinhaAbc<Parceiro>[];
  abcCli: LinhaAbc<Parceiro>[];
  sims: Record<Cenario, ResultadoSimulacao>;
  cenario: Cenario;
  anualizado: boolean;
  alertas: Alerta[];
  conclusoes: Conclusao[];
  acoes: Acao[];
  acoesStatus: Map<string, AcaoStatus>;
  prontidao: { indice: number; criterios: Criterio[] };
  ps: Parametro[];
  riscos: Map<string, { nivel: NivelRisco; motivos: string[]; qualidade: number }>;
  serie: { mes: string; compras: number; vendas: number }[];
  periodo: string;
  logo?: Uint8Array | null;
};

const pc = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;
const COR_P: Record<string, ReturnType<typeof rgb>> = { Alta: VERMELHO, Média: AMBAR, Baixa: CINZA };
const COR_RISCO: Record<string, ReturnType<typeof rgb>> = { Alto: VERMELHO, Médio: AMBAR, Baixo: VERDE, "Informações insuficientes": CINZA };
const rotStatusAcao = (s?: string) => STATUS_ACAO.find((x) => x.valor === s)?.rotulo ?? "Pendente";
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesRot = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;

function aviso(d: Doc, t: string) {
  d.paragrafo(t, 7, CINZA);
  d.y -= 10;
}

function faixaContexto(d: Doc, t: string) {
  const linhas = d.quebrar(t, 8.6, L - 16);
  const h = linhas.length * 12.1 + 10;
  d.garantir(h + 6);
  d.ret(M, d.y - h + 12, L, h, CLARO);
  d.paragrafo(t, 8.6, TEXTO, L - 16, M + 8);
  d.y -= 10;
}

function kpisPrincipais(d: Doc, c: ContextoPdf) {
  d.kpis([
    [moedaCurta(c.t.compras), "compras efetivas 2026", `${inteiro(c.t.fornecedores)} fornecedores · ${inteiro(c.t.docsEntrada)} notas`, NAVY],
    [moedaCurta(c.t.vendas), "faturamento efetivo 2026", `${inteiro(c.t.clientes)} clientes · ${inteiro(c.t.docsSaida)} notas`, VERDE],
    [`${Math.round(c.prontidao.indice)}%`, "preparação para 2027", "indicador objetivo (7 critérios)", c.prontidao.indice >= 75 ? VERDE : c.prontidao.indice >= 50 ? AMBAR : VERMELHO],
    [inteiro(c.alertas.filter((a) => a.prioridade === "Alta").length), "alertas de prioridade alta", `${inteiro(c.alertas.length)} alertas no total`, VERMELHO],
  ]);
}

function graficoMensal(d: Doc, c: ContextoPdf) {
  d.secao("Evolução mensal das operações efetivas", "azul = compras · verde = faturamento");
  const gh = 110;
  d.garantir(gh + 26);
  const base = d.y - gh;
  const meses = c.serie;
  const max = Math.max(1, ...meses.flatMap((m) => [m.compras, m.vendas]));
  const passo = L / Math.max(1, meses.length);
  const bw = Math.min(14, passo * 0.32);
  meses.forEach((m, i) => {
    const x = M + i * passo + passo / 2 - bw;
    const h1 = (m.compras / max) * (gh - 12);
    const h2 = (m.vendas / max) * (gh - 12);
    d.ret(x, base, bw, h1, NAVY);
    d.ret(x + bw + 1, base, bw, h2, VERDE);
    const rot = mesRot(m.mes);
    d.txt(rot, M + i * passo + (passo - d.w(rot, 6.8)) / 2, base - 10, 6.8, d.n, CINZA);
  });
  d.pag.drawLine({ start: { x: M, y: base }, end: { x: M + L, y: base }, thickness: 0.7, color: CINZA });
  d.y = base - 36;
}

function tabelaAbc(d: Doc, linhas: LinhaAbc<Parceiro>[], qtd: number, tipo: "fornecedor" | "cliente", riscos?: ContextoPdf["riscos"]) {
  const cols = [
    { t: "#", w: 0.5, dir: true },
    { t: tipo === "fornecedor" ? "Fornecedor" : "Cliente", w: 4.6 },
    { t: "UF", w: 0.6 },
    { t: "Notas", w: 0.9, dir: true },
    { t: "Valor 2026", w: 2, dir: true },
    { t: "Part.", w: 1, dir: true },
    { t: "Acum.", w: 1, dir: true },
    { t: "ABC", w: 0.7 },
  ];
  if (riscos) cols.push({ t: "Risco", w: 1.4 });
  d.tabela(
    cols,
    linhas.slice(0, qtd).map((l) => {
      const r: (string | { v: string; cor?: ReturnType<typeof rgb>; neg?: boolean })[] = [
        String(l.posicao),
        { v: l.item.nome, neg: true },
        l.item.uf ?? "",
        inteiro(l.item.docs),
        moeda(l.medida),
        pc(l.participacao),
        pc(l.acumulado),
        { v: l.classe, neg: true, cor: l.classe === "A" ? VERDE : l.classe === "B" ? AZUL : CINZA },
      ];
      if (riscos) {
        const k = riscos.get(l.item.cnpj)?.nivel ?? "Informações insuficientes";
        r.push({ v: k === "Informações insuficientes" ? "Sem dados" : k, neg: false, cor: COR_RISCO[k] });
      }
      return r;
    }),
    7.6,
  );
}

function blocoSimulacao(d: Doc, c: ContextoPdf) {
  const a = aliquotas2027(c.ps);
  d.secao("Comparativo 2026 x 2027", `${c.anualizado ? "valores anualizados" : `período ${c.periodo}`} · CBS ${pc(a.cbs)} + IBS ${pc(a.ibs)}${a.provisorio ? " (alíquota provisória)" : ""}`);
  const S = c.sims;
  const linha = (rot: string, real: number | null, f: (s: ResultadoSimulacao) => number, neg = false) => [
    { v: rot, neg },
    real == null ? "—" : moeda(real),
    moeda(f(S.otimista)),
    { v: moeda(f(S.realista)), neg: true },
    moeda(f(S.conservador)),
  ];
  const r = S.realista;
  d.tabela(
    [
      { t: "Indicador", w: 4.4 },
      { t: "2026 (real, destacado)", w: 2.3, dir: true },
      { t: "2027 otimista", w: 2, dir: true },
      { t: "2027 realista", w: 2, dir: true },
      { t: "2027 conservador", w: 2.1, dir: true },
    ],
    [
      linha("Débito nas vendas (PIS/COFINS → CBS/IBS)", r.hist.debitoPisCofins, (s) => s.proj.debitoCbs + s.proj.debitoIbs),
      linha("Crédito nas compras (PIS/COFINS → CBS/IBS)", r.hist.creditoPisCofins, (s) => s.proj.creditoCbsIbs),
      linha("IPI líquido (vendas − compras)", Math.max(0, r.hist.ipiVendas - r.hist.ipiCompras), () => 0),
      linha("Carga federal sobre consumo", r.hist.cargaFederal, (s) => s.proj.cargaFederal, true),
      linha("Custo de aquisição (bruto)", r.hist.custoAquisicao, (s) => s.proj.custoAquisicao),
      linha("Créditos na aquisição", r.hist.creditosAquisicao, (s) => s.proj.creditosAquisicao),
      linha("Custo líquido após créditos", r.hist.custoLiquido, (s) => s.proj.custoLiquido, true),
      linha("Impacto na carga federal", null, (s) => s.impacto.cargaFederal, true),
      linha("Impacto na margem — preço líquido mantido", null, (s) => s.impacto.margemPrecoLiquido),
      linha("Impacto na margem — preço bruto mantido", null, (s) => s.impacto.margemPrecoBruto),
      linha("CBS/IBS líquida a recolher por mês", null, (s) => s.proj.cbsMensalLiquida),
      linha("Caixa: antecipação pelo split payment", null, (s) => s.proj.caixaSplit),
    ],
    7.6,
  );
  aviso(
    d,
    "2026 = valores DESTACADOS nas notas (não é tributo recolhido nem crédito aproveitado). 2027 = PROJEÇÃO com os parâmetros legais e premissas cadastrados no FC Nexus (com fonte e data). Impacto na margem medido sobre o faturamento — sem dados de custo de produção. Validar com o escritório.",
  );
}

function blocoConclusoes(d: Doc, cs: Conclusao[], completo: boolean) {
  for (const c of cs) {
    d.garantir(70);
    d.ret(M, d.y - 4, 3, 14, COR_P[c.prioridade]);
    d.txt(c.pergunta, M + 9, d.y, 9.6, d.b, NAVY);
    d.txtDir(`Prioridade ${c.prioridade.toLowerCase()}${c.validarEscritorio ? " · validar com o escritório" : ""}`, M + L, d.y, 7, d.n, COR_P[c.prioridade]);
    d.y -= 14;
    d.paragrafo(`Diagnóstico: ${c.diagnostico}`, 8.4);
    if (completo) {
      d.marcadores(c.evidencias, 7.8);
      d.paragrafo(`Justificativa: ${c.justificativa}`, 7.8, CINZA);
      d.paragrafo(`Impacto: ${c.impacto}`, 7.8);
    }
    d.paragrafo(`Recomendação: ${c.recomendacao}`, 8.2, rgb(0.05, 0.35, 0.2));
    d.y -= 10;
  }
}

function blocoPlano(d: Doc, c: ContextoPdf, so?: number) {
  const acoes = so ? c.acoes.slice(0, so) : c.acoes;
  d.tabela(
    [
      { t: "Área", w: 1.4 },
      { t: "Problema / oportunidade", w: 3.4 },
      { t: "Recomendação", w: 5.4 },
      { t: "Prior.", w: 0.9 },
      { t: "Prazo", w: 1.2 },
      { t: "Status", w: 1.4 },
    ],
    acoes.map((a) => [
      { v: a.area, neg: true },
      a.problema,
      a.recomendacao,
      { v: a.prioridade, cor: COR_P[a.prioridade] },
      (c.acoesStatus.get(a.id)?.prazo ?? a.prazo).split("-").reverse().join("/"),
      rotStatusAcao(c.acoesStatus.get(a.id)?.status),
    ]),
    7.2,
  );
}

function blocoProntidao(d: Doc, c: ContextoPdf) {
  d.secao("Indicador de preparação para 2027", `${Math.round(c.prontidao.indice)}% — critérios objetivos e verificáveis`);
  d.tabela(
    [
      { t: "Critério", w: 4.2 },
      { t: "Peso", w: 0.8, dir: true },
      { t: "Atingido", w: 1.1, dir: true },
      { t: "Evidência", w: 2.4 },
      { t: "Como é medido", w: 5.5 },
    ],
    c.prontidao.criterios.map((k) => [
      { v: k.nome, neg: true },
      String(k.peso),
      { v: `${Math.round(k.valor)}%`, cor: k.valor >= 75 ? VERDE : k.valor >= 50 ? AMBAR : VERMELHO, neg: true },
      k.evidencia,
      k.como,
    ]),
    7.2,
  );
}

function blocoParametros(d: Doc, ps: Parametro[], grupos: string[]) {
  d.tabela(
    [
      { t: "Regra / premissa", w: 4 },
      { t: "Valor", w: 2.6 },
      { t: "Situação", w: 1.2 },
      { t: "Vigência", w: 1.6 },
      { t: "Fonte (consulta)", w: 5 },
    ],
    ps
      .filter((p) => grupos.includes(p.grupo))
      .map((p) => [
        { v: p.descricao, neg: true },
        p.valor != null ? `${String(p.valor).replace(".", ",")} ${p.unidade ?? ""}` : (p.valor_texto ?? "—"),
        { v: { vigente: "Vigente", provisorio: "Provisório", a_confirmar: "A confirmar", premissa: "Premissa" }[p.situacao], cor: p.situacao === "vigente" ? VERDE : p.situacao === "premissa" ? AZUL : AMBAR },
        p.vigencia_inicio ? `${p.vigencia_inicio.slice(0, 4)}${p.vigencia_fim ? `–${p.vigencia_fim.slice(0, 4)}` : "+"}` : "—",
        `${p.fonte ?? "—"}${p.consultado_em ? ` (${p.consultado_em.split("-").reverse().join("/")})` : ""}`,
      ]),
    7,
  );
}

async function executivo(c: ContextoPdf) {
  const d = await Doc.criar("Inteligência Fiscal — Relatório Executivo", `Planejamento tributário 2027 · operações de ${c.periodo}`, c.logo);
  faixaContexto(d, "Leitura dos XMLs de 2026 (compras e vendas) para preparar a MACFAB para 2027, quando a CBS substitui PIS/COFINS e o IPI vai a zero. Valores de 2026 são os destacados nas notas; os de 2027 são projeções.");
  kpisPrincipais(d, c);
  const r = c.sims[c.cenario];
  d.kpis([
    [moedaCurta(r.proj.debitoCbs + r.proj.debitoIbs), "débito CBS/IBS 2027", "projetado sobre as vendas de 2026", NAVY],
    [moedaCurta(r.proj.creditoCbsIbs), "crédito CBS/IBS 2027", "projetado sobre as compras de 2026", VERDE],
    [moedaCurta(r.impacto.cargaFederal), "variação da carga federal", `vs PIS/COFINS + IPI de 2026 · ${c.cenario}`, r.impacto.cargaFederal > 0 ? VERMELHO : VERDE],
    [moedaCurta(r.proj.cbsMensalLiquida), "CBS/IBS líquida por mês", "efeito no fluxo de caixa (projetado)", AMBAR],
  ]);
  graficoMensal(d, c);
  d.secao("Principais conclusões");
  blocoConclusoes(d, c.conclusoes.filter((x) => x.prioridade === "Alta").slice(0, 5), false);
  d.secao("Ações prioritárias");
  blocoPlano(d, c, 8);
  aviso(d, "Fonte: XMLs de NF-e de 2026 (entradas e saídas da MACFAB, filial 1) e notas do Sectra. Parâmetros legais com fonte e data na aba Reforma 2027 do FC Nexus.");
  d.rodapes("Inteligência Fiscal · Relatório executivo");
  return d.pdf.save();
}

async function diretoria(c: ContextoPdf) {
  const d = await Doc.criar("Planejamento Tributário 2027 — Diretoria", `Consolidado para apresentação · operações de ${c.periodo}`, c.logo);
  faixaContexto(d, "Em 2027 o PIS/COFINS deixa de existir e entra a CBS (não cumulativa). Este consolidado mostra onde a MACFAB compra e vende, quanto isso muda a carga tributária e o que precisa ser decidido agora.");
  kpisPrincipais(d, c);
  graficoMensal(d, c);
  const cf = concentracao(c.forn.map((p) => p.valor));
  const cc = concentracao(c.cli.map((p) => p.valor));
  const ra = resumoAbc(c.abcForn);
  const rc = resumoAbc(c.abcCli);
  d.secao("Concentração");
  d.marcadores([
    `Fornecedores: ${ra[0].qtd} (classe A) somam ${pc(ra[0].pctValor)} das compras — ${rotuloHhi(cf.hhi)}; maior fornecedor ${pc(cf.top1)}.`,
    `Clientes: ${rc[0].qtd} (classe A) somam ${pc(rc[0].pctValor)} do faturamento — ${rotuloHhi(cc.hhi)}; maior cliente ${pc(cc.top1)}, 3 maiores ${pc(cc.top3)}.`,
  ]);
  d.y -= 8;
  d.secao("Principais clientes");
  tabelaAbc(d, c.abcCli, 8, "cliente");
  d.secao("Principais fornecedores");
  tabelaAbc(d, c.abcForn, 10, "fornecedor", c.riscos);
  blocoSimulacao(d, c);
  d.secao("Decisões e próximos passos");
  blocoConclusoes(d, c.conclusoes.filter((x) => x.prioridade === "Alta"), false);
  blocoPlano(d, c, 10);
  blocoProntidao(d, c);
  d.rodapes("Inteligência Fiscal · Consolidado para a diretoria");
  return d.pdf.save();
}

async function detalhado(c: ContextoPdf) {
  const d = await Doc.criar("Inteligência Fiscal — Relatório Fiscal Detalhado", `Análise do analista fiscal · operações de ${c.periodo}`, c.logo);
  faixaContexto(d, "Relatório gerado automaticamente a partir dos XMLs de 2026. Cada conclusão traz diagnóstico, evidências, justificativa, impacto e recomendação. Indícios da auditoria não confirmam irregularidade: precisam de conferência.");
  kpisPrincipais(d, c);
  d.secao("Tributos destacados em 2026", "valores destacados nas notas efetivas");
  const T = c.t;
  d.tabela(
    [
      { t: "Tributo", w: 3 },
      { t: "Nas compras", w: 2, dir: true },
      { t: "Nas vendas", w: 2, dir: true },
      { t: "% das vendas", w: 1.4, dir: true },
    ],
    (["icms", "st", "ipi", "pis", "cofins", "cbs", "ibs"] as const).map((k) => [
      { v: { icms: "ICMS", st: "ICMS-ST", ipi: "IPI", pis: "PIS", cofins: "COFINS", cbs: "CBS (teste 2026)", ibs: "IBS (teste 2026)" }[k], neg: true },
      moeda(T.tribCompras[k]),
      moeda(T.trib[k]),
      pc(T.vendas ? (T.trib[k] / T.vendas) * 100 : 0),
    ]),
  );
  d.secao("Análise do analista fiscal");
  blocoConclusoes(d, c.conclusoes, true);
  blocoSimulacao(d, c);
  d.secao("Alertas da auditoria (prioridade alta)", `${c.alertas.filter((a) => a.prioridade === "Alta").length} alertas`);
  d.tabela(
    [
      { t: "Alerta", w: 3.2 },
      { t: "Detalhe", w: 5.4 },
      { t: "Parceiro", w: 3 },
      { t: "Valor", w: 1.7, dir: true },
      { t: "Resp.", w: 1.2 },
    ],
    c.alertas
      .filter((a) => a.prioridade === "Alta")
      .slice(0, 150)
      .map((a) => [{ v: a.titulo, neg: true }, a.descricao, a.parceiro ?? "—", moeda(a.valor), a.responsavel]),
    6.8,
  );
  d.secao("Parâmetros legais utilizados");
  blocoParametros(d, c.ps, ["legislacao", "empresa"]);
  d.rodapes("Inteligência Fiscal · Relatório fiscal detalhado");
  return d.pdf.save();
}

async function comparativo(c: ContextoPdf) {
  const d = await Doc.criar("Comparativo Tributário 2026 x 2027", `Simulação das operações de ${c.periodo} com as regras de 2027`, c.logo);
  faixaContexto(d, "As mesmas compras e vendas efetivas de 2026, recalculadas com as regras de 2027 em três cenários. A diferença entre os cenários está nas premissas (crédito aproveitado, fornecedores do Simples, repasse de preço, split payment).");
  blocoSimulacao(d, c);
  d.secao("Premissas dos cenários");
  blocoParametros(d, c.ps, ["premissa"]);
  d.secao("Regras legais usadas");
  blocoParametros(d, c.ps, ["legislacao", "empresa"]);
  d.rodapes("Inteligência Fiscal · Comparativo 2026 x 2027");
  return d.pdf.save();
}

async function plano(c: ContextoPdf) {
  const d = await Doc.criar("Plano de Ação 2027", `MACFAB · ${c.acoes.length} ações por área`, c.logo);
  faixaContexto(d, "Ações geradas a partir dos dados de 2026 (fornecedores, clientes, auditoria e simulação). Status e responsáveis são atualizados no FC Nexus.");
  blocoProntidao(d, c);
  for (const area of AREAS) {
    const acoes = c.acoes.filter((a) => a.area === area);
    if (!acoes.length) continue;
    d.secao(area, `${acoes.length} ação(ões)`);
    d.tabela(
      [
        { t: "Problema / oportunidade", w: 3.2 },
        { t: "Recomendação", w: 4.6 },
        { t: "Justificativa", w: 3.2 },
        { t: "Prior.", w: 0.9 },
        { t: "Prazo", w: 1.2 },
        { t: "Impacto estimado", w: 2.6 },
        { t: "Status", w: 1.3 },
      ],
      acoes.map((a) => [
        { v: a.problema, neg: true },
        a.recomendacao,
        a.justificativa,
        { v: a.prioridade, cor: COR_P[a.prioridade] },
        (c.acoesStatus.get(a.id)?.prazo ?? a.prazo).split("-").reverse().join("/"),
        a.impacto,
        rotStatusAcao(c.acoesStatus.get(a.id)?.status),
      ]),
      6.8,
    );
  }
  d.rodapes("Inteligência Fiscal · Plano de ação 2027");
  return d.pdf.save();
}

async function pendencias(c: ContextoPdf) {
  const d = await Doc.criar("Pendências para o Escritório de Contabilidade", "Pontos que dependem de validação contábil/fiscal", c.logo);
  faixaContexto(d, "Lista do que o FC Nexus identificou nos XMLs de 2026 e que precisa de confirmação do escritório antes de virar decisão. Valores destacados nas notas não são tributo recolhido nem crédito aproveitado.");
  d.secao("Regras e premissas a confirmar");
  blocoParametros(d, c.ps.filter((p) => p.situacao !== "vigente"), ["legislacao", "empresa", "premissa"]);
  d.secao("Conclusões que dependem do escritório");
  blocoConclusoes(d, c.conclusoes.filter((x) => x.validarEscritorio), false);
  const al = c.alertas.filter((a) => a.validacaoContabil);
  const porTipo = new Map<string, { t: string; q: number; v: number; rec: string }>();
  for (const a of al) {
    const x = porTipo.get(a.tipo) ?? { t: a.titulo, q: 0, v: 0, rec: a.recomendacao };
    x.q++;
    x.v += a.valor;
    porTipo.set(a.tipo, x);
  }
  d.secao("Alertas que pedem revisão contábil", `${al.length} ocorrências`);
  d.tabela(
    [
      { t: "Tipo", w: 3.2 },
      { t: "Ocorrências", w: 1.2, dir: true },
      { t: "Valor das notas", w: 2, dir: true },
      { t: "O que verificar", w: 7 },
    ],
    [...porTipo.values()].sort((a, b) => b.v - a.v).map((x) => [{ v: x.t, neg: true }, inteiro(x.q), moeda(x.v), x.rec]),
    7.2,
  );
  d.secao("Detalhe (até 120 ocorrências de maior valor)");
  d.tabela(
    [
      { t: "Tipo", w: 2.8 },
      { t: "Detalhe", w: 6 },
      { t: "Parceiro", w: 3 },
      { t: "Valor", w: 1.8, dir: true },
    ],
    [...al].sort((a, b) => b.valor - a.valor).slice(0, 120).map((a) => [a.titulo, a.descricao, a.parceiro ?? "—", moeda(a.valor)]),
    6.6,
  );
  d.rodapes("Inteligência Fiscal · Pendências para o escritório");
  return d.pdf.save();
}

export async function gerarPdfFiscal(tipo: TipoPdfFiscal, c: ContextoPdf): Promise<Uint8Array> {
  if (tipo === "executivo") return executivo(c);
  if (tipo === "detalhado") return detalhado(c);
  if (tipo === "comparativo") return comparativo(c);
  if (tipo === "plano") return plano(c);
  if (tipo === "pendencias") return pendencias(c);
  return diretoria(c);
}

/** Ficha individual de fornecedor ou cliente. */
export async function gerarPdfFicha(
  c: ContextoPdf,
  p: Parceiro,
  extra: { classe: string; posicao: number; participacao: number; regime: string; risco?: { nivel: NivelRisco; motivos: string[]; qualidade: number }; alertas: Alerta[]; produtos: { nome: string; ncm: string | null; valor: number }[]; credito2027: number; debito2027: number },
): Promise<Uint8Array> {
  const forn = p.direcao === "entrada";
  const d = await Doc.criar(`Ficha do ${forn ? "fornecedor" : "cliente"}`, `${p.nome} · ${cnpjFmt(p.cnpj)}`, c.logo);
  d.kpis([
    [moedaCurta(p.valor), forn ? "comprado em 2026" : "faturado em 2026", `${inteiro(p.docs)} notas · ticket ${moedaCurta(p.docs ? p.valor / p.docs : 0)}`, NAVY],
    [`${extra.classe} · ${extra.posicao}º`, "Curva ABC (valor)", `${pc(extra.participacao)} do total`, extra.classe === "A" ? VERDE : extra.classe === "B" ? AZUL : CINZA_SIT],
    [`${p.meses.length}/12`, "meses com operação", "frequência em 2026", AMBAR],
    forn
      ? [extra.risco?.nivel === "Informações insuficientes" ? "Sem dados" : (extra.risco?.nivel ?? "—"), "risco fiscal", `qualidade da informação ${extra.risco?.qualidade ?? 0}/100`, COR_RISCO[extra.risco?.nivel ?? "Informações insuficientes"]]
      : [moedaCurta(extra.debito2027), "débito CBS/IBS 2027", "projetado sobre o faturamento", VERDE],
  ]);
  d.secao("Dados fiscais");
  d.marcadores([
    `Regime: ${extra.regime}${p.uf ? ` · UF ${p.uf}` : ""}`,
    `Tributos destacados em 2026: ICMS ${moeda(p.icms)} · IPI ${moeda(p.ipi)} · PIS ${moeda(p.pis)} · COFINS ${moeda(p.cofins)} · CBS ${moeda(p.cbs)} · IBS ${moeda(p.ibs)}`,
    `Notas com grupo IBS/CBS: ${inteiro(p.docs_ibscbs)} de ${inteiro(p.docs)}`,
    forn ? `Crédito potencial de CBS/IBS em 2027 (projetado): ${moeda(extra.credito2027)}` : `Débito de CBS/IBS em 2027 sobre este faturamento (projetado): ${moeda(extra.debito2027)}`,
    `Operações: ${Object.entries(p.grupos).map(([g, v]) => `${rotuloGrupo(g, p.direcao)} ${moeda(v)}`).join("; ")}`,
  ]);
  if (extra.risco) {
    d.secao("Pontos de atenção para 2027");
    d.marcadores(extra.risco.motivos);
  }
  d.secao("Evolução mensal");
  d.tabela(
    [
      { t: "Mês", w: 1 },
      { t: "Valor", w: 2, dir: true },
    ],
    p.meses.map((m) => [mesRot(m), moeda(p.por_mes[m])]),
  );
  if (extra.produtos.length) {
    d.secao(forn ? "Principais produtos comprados" : "Principais produtos vendidos");
    d.tabela(
      [
        { t: "Produto", w: 6 },
        { t: "NCM", w: 1.4 },
        { t: "Valor", w: 2, dir: true },
      ],
      extra.produtos.slice(0, 20).map((x) => [x.nome, x.ncm ?? "—", moeda(x.valor)]),
      7.4,
    );
  }
  if (extra.alertas.length) {
    d.secao("Alertas da auditoria", `${extra.alertas.length}`);
    d.tabela(
      [
        { t: "Alerta", w: 3 },
        { t: "Detalhe", w: 6 },
        { t: "Prior.", w: 1 },
      ],
      extra.alertas.slice(0, 40).map((a) => [{ v: a.titulo, neg: true }, a.descricao, { v: a.prioridade, cor: COR_P[a.prioridade] }]),
      7,
    );
  }
  aviso(d, "Valores destacados nos XMLs de 2026; projeções de 2027 com os parâmetros do FC Nexus. A classificação de risco aponta necessidade de revisão de informação — não presume irregularidade do parceiro.");
  d.rodapes(`Inteligência Fiscal · Ficha ${forn ? "do fornecedor" : "do cliente"}`);
  return d.pdf.save();
}

export function nomePdfFiscal(tipo: TipoPdfFiscal | "ficha", quando = new Date(), nome?: string): string {
  const d = `${String(quando.getDate()).padStart(2, "0")}-${String(quando.getMonth() + 1).padStart(2, "0")}-${quando.getFullYear()}`;
  const base = {
    executivo: "Relatorio Executivo",
    detalhado: "Relatorio Fiscal Detalhado",
    comparativo: "Comparativo 2026 x 2027",
    plano: "Plano de Acao 2027",
    diretoria: "Consolidado Diretoria",
    pendencias: "Pendencias Escritorio",
    ficha: `Ficha ${(nome ?? "").replace(/[^\w ]+/g, "").slice(0, 40).trim()}`,
  }[tipo];
  return `Inteligencia Fiscal - ${base} ${d}.pdf`;
}
