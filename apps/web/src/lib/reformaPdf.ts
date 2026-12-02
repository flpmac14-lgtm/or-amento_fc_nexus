// PDFs da aba Reforma Tributária — pedido do usuário (01/12/2026): relatórios
// profissionais pra mandar à diretoria pelo WhatsApp. Monta aqui mesmo (pdf-lib,
// sem servidor) e funciona igual no navegador e no Node (script de conferência).
// Tipos: "diretoria" (resumo executivo + plano de ação), "cobranca" (lista pra
// Compras/Comercial), "sem-erp" (XMLs sem entrada no Sectra) e "regime" (regime
// oficial de cada fornecedor no cadastro da Receita — 02/12/2026).

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import {
  NAO_DESTACA,
  PARCIAL,
  PRONTO,
  REGIMES_OFICIAIS,
  SIMPLES,
  SITUACOES,
  STATUS_COBRANCA,
  linhasRegime,
  type Fornecedor,
  type RegimeOficial,
  type RegimeRotulo,
  type RespostaReforma,
  type Situacao,
} from "@/lib/reforma";

export type TipoPdfReforma = "diretoria" | "cobranca" | "sem-erp" | "regime";

export type DocSemErp = {
  chave: string;
  modelo: string;
  numero: string | null;
  dt_emissao: string | null;
  emit_cnpj: string | null;
  emit_nome: string | null;
  vlr_total: number | null;
  finalidade: string | null;
};

const A4: [number, number] = [595.28, 841.89];
const M = 36; // margem
const L = A4[0] - 2 * M;
const NAVY = rgb(0.118, 0.227, 0.373); // #1e3a5f
const NAVY2 = rgb(0.078, 0.129, 0.227);
const TEXTO = rgb(0.13, 0.15, 0.19);
const CINZA = rgb(0.42, 0.45, 0.5);
const CLARO = rgb(0.94, 0.95, 0.97);
const BORDA = rgb(0.84, 0.86, 0.9);
const BRANCO = rgb(1, 1, 1);
const VERDE = rgb(0.13, 0.55, 0.3);
const VERMELHO = rgb(0.8, 0.22, 0.2);
const AMBAR = rgb(0.85, 0.55, 0.08);
const CINZA_SIT = rgb(0.6, 0.62, 0.66);
const AZUL = rgb(0.16, 0.5, 0.73);
const COR_SIT: Record<Situacao, RGB> = {
  [NAO_DESTACA]: VERMELHO,
  [PARCIAL]: AMBAR,
  [SIMPLES]: CINZA_SIT,
  [PRONTO]: VERDE,
  "Sem documentos em 2026": AZUL,
};

// Helvetica padrão só tem WinAnsi: troca o que não existe nela.
const limpo = (t: unknown) =>
  String(t ?? "")
    .replace(/[✔✓]/g, "OK")
    .replace(/[▲]/g, "+")
    .replace(/[▼]/g, "-")
    .replace(/→/g, "»")
    .replace(/[−≈]/g, (c) => (c === "−" ? "-" : "~"))
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E -ÿ–—•…€]/g, "");

const moeda = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const moedaCurta = (v: number) =>
  v >= 1e6 ? `R$ ${(v / 1e6).toFixed(1).replace(".", ",")} mi` : v >= 1e3 ? `R$ ${Math.round(v / 1e3).toLocaleString("pt-BR")} mil` : moeda(v);
const inteiro = (v: number) => v.toLocaleString("pt-BR");
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const dia = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const mesRot = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
const mesLongo = (m: string) =>
  `${["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"][Number(m.slice(5, 7)) - 1]}`;
const cnpjFmt = (c: string | null) =>
  c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : (c ?? "—");
const rotStatus = (s: string) => STATUS_COBRANCA.find((x) => x.valor === s)?.rotulo ?? s;

export class Doc {
  pdf!: PDFDocument;
  n!: PDFFont;
  b!: PDFFont;
  logo: PDFImage | null = null;
  pag!: PDFPage;
  y = 0;
  titulo = "";
  subtitulo = "";
  geradoEm = new Date();

  static async criar(titulo: string, subtitulo: string, logo?: Uint8Array | null) {
    const d = new Doc();
    d.pdf = await PDFDocument.create();
    d.pdf.setTitle(titulo);
    d.pdf.setAuthor("FC Nexus · MACFAB");
    d.pdf.setCreator("FC Nexus");
    d.n = await d.pdf.embedFont(StandardFonts.Helvetica);
    d.b = await d.pdf.embedFont(StandardFonts.HelveticaBold);
    if (logo) {
      try {
        d.logo = await d.pdf.embedPng(logo);
      } catch {
        d.logo = null;
      }
    }
    d.titulo = titulo;
    d.subtitulo = subtitulo;
    d.novaPagina();
    return d;
  }

  w(t: string, tam: number, f: PDFFont = this.n) {
    return f.widthOfTextAtSize(limpo(t), tam);
  }

  txt(t: string, x: number, y: number, tam: number, f: PDFFont = this.n, cor: RGB = TEXTO) {
    this.pag.drawText(limpo(t), { x, y, size: tam, font: f, color: cor });
  }

  txtDir(t: string, xDir: number, y: number, tam: number, f: PDFFont = this.n, cor: RGB = TEXTO) {
    this.txt(t, xDir - this.w(t, tam, f), y, tam, f, cor);
  }

  cortar(t: string, tam: number, larg: number, f: PDFFont = this.n) {
    let s = limpo(t);
    if (f.widthOfTextAtSize(s, tam) <= larg) return s;
    while (s.length > 1 && f.widthOfTextAtSize(s + "…", tam) > larg) s = s.slice(0, -1);
    return s.trimEnd() + "…";
  }

  quebrar(t: string, tam: number, larg: number, f: PDFFont = this.n): string[] {
    const out: string[] = [];
    let atual = "";
    for (const p of limpo(t).split(/\s+/)) {
      const tent = atual ? `${atual} ${p}` : p;
      if (f.widthOfTextAtSize(tent, tam) > larg && atual) {
        out.push(atual);
        atual = p;
      } else atual = tent;
    }
    if (atual) out.push(atual);
    return out;
  }

  ret(x: number, y: number, w: number, h: number, cor: RGB, borda?: RGB) {
    this.pag.drawRectangle({ x, y, width: w, height: h, color: cor, borderColor: borda, borderWidth: borda ? 0.7 : 0 });
  }

  novaPagina() {
    this.pag = this.pdf.addPage(A4);
    const topo = A4[1];
    // Faixa do cabeçalho
    this.ret(0, topo - 64, A4[0], 64, NAVY);
    this.ret(0, topo - 67, A4[0], 3, rgb(0.13, 0.75, 0.6));
    if (this.logo) {
      const h = 34;
      const w = (this.logo.width / this.logo.height) * h;
      this.ret(M - 6, topo - 52, w + 12, h + 10, BRANCO);
      this.pag.drawImage(this.logo, { x: M, y: topo - 47, width: w, height: h });
      this.txt(this.titulo, M + w + 22, topo - 30, 14, this.b, BRANCO);
      this.txt(this.subtitulo, M + w + 22, topo - 45, 8.5, this.n, rgb(0.8, 0.86, 0.94));
    } else {
      this.txt(this.titulo, M, topo - 30, 14, this.b, BRANCO);
      this.txt(this.subtitulo, M, topo - 45, 8.5, this.n, rgb(0.8, 0.86, 0.94));
    }
    const data = this.geradoEm.toLocaleDateString("pt-BR");
    this.txtDir(data, A4[0] - M, topo - 30, 10, this.b, BRANCO);
    this.txtDir("Documento interno", A4[0] - M, topo - 45, 7.5, this.n, rgb(0.8, 0.86, 0.94));
    this.y = topo - 92;
  }

  garantir(alt: number) {
    if (this.y - alt < M + 24) this.novaPagina();
  }

  secao(t: string, sub?: string) {
    this.garantir(40);
    this.ret(M, this.y - 2, 3.5, 14, rgb(0.13, 0.75, 0.6));
    this.txt(t.toUpperCase(), M + 10, this.y + 1, 10.5, this.b, NAVY);
    if (sub) this.txtDir(sub, A4[0] - M, this.y + 1, 7.5, this.n, CINZA);
    this.y -= 18;
  }

  paragrafo(t: string, tam = 9, cor: RGB = TEXTO, larg = L, x = M) {
    for (const l of this.quebrar(t, tam, larg)) {
      this.garantir(tam + 4);
      this.txt(l, x, this.y, tam, this.n, cor);
      this.y -= tam + 3.5;
    }
  }

  /** Tabela com cabeçalho repetido a cada página, linhas zebradas e texto cortado. */
  tabela(cols: { t: string; w: number; dir?: boolean }[], linhas: (string | { v: string; cor?: RGB; neg?: boolean })[][], tam = 7.8) {
    const total = cols.reduce((s, c) => s + c.w, 0);
    const ws = cols.map((c) => (c.w / total) * L);
    const alt = tam + 7.5;
    const cab = () => {
      this.ret(M, this.y - alt + tam + 1, L, alt, NAVY2);
      let x = M;
      cols.forEach((c, i) => {
        const t = this.cortar(c.t, tam - 0.6, ws[i] - 8, this.b);
        if (c.dir) this.txtDir(t, x + ws[i] - 4, this.y - 1.5, tam - 0.6, this.b, BRANCO);
        else this.txt(t, x + 4, this.y - 1.5, tam - 0.6, this.b, BRANCO);
        x += ws[i];
      });
      this.y -= alt;
    };
    this.garantir(alt * 3);
    cab();
    linhas.forEach((ln, k) => {
      if (this.y - alt < M + 24) {
        this.novaPagina();
        cab();
      }
      if (k % 2 === 0) this.ret(M, this.y - alt + tam + 1, L, alt, CLARO);
      let x = M;
      ln.forEach((cel, i) => {
        const c = typeof cel === "string" ? { v: cel } : cel;
        const f = c.neg ? this.b : this.n;
        const t = this.cortar(c.v, tam, ws[i] - 8, f);
        if (cols[i].dir) this.txtDir(t, x + ws[i] - 4, this.y - 1.5, tam, f, c.cor ?? TEXTO);
        else this.txt(t, x + 4, this.y - 1.5, tam, f, c.cor ?? TEXTO);
        x += ws[i];
      });
      this.y -= alt;
    });
    this.y -= 8;
  }

  /** Faixa de cartões de número grande (valor, rótulo, detalhe, cor). */
  kpis(lista: [string, string, string, RGB][]) {
    const n = lista.length;
    const kw = (L - (n - 1) * 8) / n;
    const kh = 62;
    this.garantir(kh + 10);
    lista.forEach(([v, r1, r2, cor], i) => {
      const x = M + i * (kw + 8);
      this.ret(x, this.y - kh, kw, kh, BRANCO, BORDA);
      this.ret(x, this.y - kh, 3.5, kh, cor);
      let tam = 21;
      while (this.w(v, tam, this.b) > kw - 18 && tam > 12) tam--;
      this.txt(v, x + 11, this.y - 26, tam, this.b, cor);
      this.txt(this.cortar(r1, 7.8, kw - 16, this.b), x + 11, this.y - 41, 7.8, this.b, TEXTO);
      this.txt(this.cortar(r2, 7, kw - 16), x + 11, this.y - 53, 7, this.n, CINZA);
    });
    this.y -= kh + 20;
  }

  /** Lista com marcador redondo. */
  marcadores(itens: string[], tam = 8.8) {
    for (const b of itens) {
      const linhas = this.quebrar(b, tam, L - 16);
      this.garantir(linhas.length * (tam + 3.2) + 4);
      this.pag.drawCircle({ x: M + 4, y: this.y + 3, size: 1.9, color: NAVY });
      linhas.forEach((l) => {
        this.txt(l, M + 12, this.y, tam);
        this.y -= tam + 3.2;
      });
      this.y -= 3;
    }
  }

  rodapes(rotulo: string) {
    const pags = this.pdf.getPages();
    const quando = this.geradoEm.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
    pags.forEach((p, i) => {
      p.drawLine({ start: { x: M, y: M + 6 }, end: { x: A4[0] - M, y: M + 6 }, thickness: 0.5, color: BORDA });
      p.drawText(limpo(`FC Nexus · MACFAB — ${rotulo}`), { x: M, y: M - 6, size: 7, font: this.n, color: CINZA });
      const d = limpo(`Gerado em ${quando}  ·  página ${i + 1} de ${pags.length}`);
      p.drawText(d, { x: A4[0] - M - this.n.widthOfTextAtSize(d, 7), y: M - 6, size: 7, font: this.n, color: CINZA });
    });
  }
}

function periodo(r: RespostaReforma): string {
  const m = r.por_mes;
  if (!m.length) return "sem notas de 2026";
  return `${mesRot(m[0].mes)} a ${mesRot(m[m.length - 1].mes)}`;
}

/** Último mês com volume "cheio" (o mês corrente costuma estar no começo). */
function mesesCheios(r: RespostaReforma) {
  const m = r.por_mes;
  if (m.length < 2) return m;
  const media = m.slice(0, -1).reduce((s, x) => s + x.docs, 0) / (m.length - 1);
  return m[m.length - 1].docs < media * 0.5 ? m.slice(0, -1) : m;
}

function situacaoCurta(f: Fornecedor) {
  return f.situacao === PARCIAL ? "Em parte" : f.situacao === NAO_DESTACA ? "Não destaca" : f.situacao;
}

async function pdfDiretoria(r: RespostaReforma, logo: Uint8Array | null | undefined, semErp: number | null) {
  const t = r.totais;
  const d = await Doc.criar("Reforma Tributária — Prontidão dos Fornecedores", `IBS/CBS · notas recebidas de ${periodo(r)}`, logo);
  const forn = r.fornecedores;
  const cont = (s: Situacao) => forn.filter((f) => f.situacao === s);
  const valorDe = (l: Fornecedor[]) => l.reduce((s, f) => s + f.valor_2026, 0);
  const prontos = cont(PRONTO);
  const cobrar = forn.filter((f) => f.cobrar).sort((a, b) => b.valor_2026 - a.valor_2026);
  const simples = cont(SIMPLES).sort((a, b) => b.valor_2026 - a.valor_2026);
  const parcial = cont(PARCIAL);
  const naoDest = cont(NAO_DESTACA);
  const cheios = mesesCheios(r);

  // Faixa de contexto
  d.ret(M, d.y - 26, L, 34, CLARO);
  d.paragrafo(
    "A partir de 2027 a CBS passa a valer integralmente. O crédito da MACFAB depende do fornecedor destacar IBS/CBS na nota. Este relatório mostra quem já está pronto e quem precisa ser cobrado, com base nos XMLs das notas recebidas.",
    8.6,
    TEXTO,
    L - 16,
    M + 8,
  );
  d.y -= 12;

  // KPIs
  const kpis: [string, string, string, RGB][] = [
    [`${pct(t.valor_com_grupo_2026, t.valor_2026)}%`, "do valor já com IBS/CBS", `${pct(t.com_grupo_2026, t.docs_2026)}% das ${inteiro(t.docs_2026)} notas`, VERDE],
    [`${inteiro(prontos.length)}`, "fornecedores prontos", `de ${inteiro(t.fornecedores_2026)} com notas em 2026`, VERDE],
    [`${inteiro(t.a_cobrar)}`, "fornecedores a cobrar", `${moedaCurta(valorDe(cobrar))} comprados em 2026`, VERMELHO],
    [moedaCurta(t.cbs_2026), "CBS destacada em 2026", `IBS ${moedaCurta(t.ibs_2026)} · alíquotas de teste`, NAVY],
  ];
  d.kpis(kpis);

  // Leitura rápida
  d.secao("Leitura rápida");
  const bullets: string[] = [];
  bullets.push(
    `${pct(valorDe(prontos), t.valor_2026)}% do valor comprado em 2026 é de fornecedores que já destacam IBS/CBS em todas as notas — o grosso do volume está pronto.`,
  );
  if (cheios.length >= 2) {
    const a = cheios[0];
    const z = cheios[cheios.length - 1];
    bullets.push(
      `Evolução: as notas com IBS/CBS passaram de ${pct(a.com_grupo, a.docs)}% em ${mesLongo(a.mes)} para ${pct(z.com_grupo, z.docs)}% em ${mesLongo(z.mes)}.`,
    );
  }
  bullets.push(
    `${inteiro(t.a_cobrar)} fornecedores precisam ser cobrados: ${inteiro(naoDest.length)} de regime normal ${naoDest.length === 1 ? "não destaca" : "não destacam"} nada e ${inteiro(cobrar.length - naoDest.length)} ${cobrar.length - naoDest.length === 1 ? "destaca" : "destacam"} só em parte (a nota mais recente ainda veio sem o grupo). Lista na página seguinte.`,
  );
  const corrigidos = parcial.filter((f) => f.parcial_corrigido).length;
  if (corrigidos) bullets.push(`${inteiro(corrigidos)} fornecedores que começaram o ano sem destacar já corrigiram — as notas mais recentes vêm com IBS/CBS.`);
  if (simples.length)
    bullets.push(
      `${inteiro(simples.length)} fornecedores do Simples Nacional (${moedaCurta(valorDe(simples))} em 2026) não destacam, o que é normal hoje. Em 2027 eles podem optar por recolher IBS/CBS por fora, o que muda o crédito da MACFAB — vale confirmar o regime dos maiores.`,
    );
  if (semErp) bullets.push(`${inteiro(semErp)} notas recebidas em 2026 não têm entrada lançada no Sectra — conferir se foram recusadas ou ficaram sem lançamento.`);
  d.marcadores(bullets);
  d.y -= 6;

  // Gráfico mensal
  d.secao("Notas recebidas por mês em 2026", "verde = com IBS/CBS · vermelho = sem · % = notas com IBS/CBS");
  const gh = 120;
  d.garantir(gh + 30);
  const base = d.y - gh;
  const meses = r.por_mes;
  const max = Math.max(1, ...meses.map((m) => m.docs));
  const passo = L / Math.max(1, meses.length);
  const bw = Math.min(26, passo * 0.6);
  [0.5, 1].forEach((f) => {
    const yy = base + (gh - 14) * f;
    d.pag.drawLine({ start: { x: M, y: yy }, end: { x: M + L, y: yy }, thickness: 0.4, color: BORDA, dashArray: [2, 2] });
  });
  meses.forEach((m, i) => {
    const x = M + i * passo + (passo - bw) / 2;
    const h = (m.docs / max) * (gh - 14);
    const hv = m.docs ? (m.com_grupo / m.docs) * h : 0;
    d.ret(x, base, bw, hv, VERDE);
    d.ret(x, base + hv, bw, h - hv, rgb(0.9, 0.42, 0.38));
    const parcialMes = i === meses.length - 1 && cheios.length < meses.length;
    const p = parcialMes ? `${m.docs} nota${m.docs === 1 ? "" : "s"}` : `${pct(m.com_grupo, m.docs)}%`;
    d.txt(p, x + (bw - d.w(p, 7, d.b)) / 2, base + h + 3, 7, d.b, parcialMes ? CINZA : TEXTO);
    const rot = mesRot(m.mes) + (parcialMes ? "*" : "");
    d.txt(rot, x + (bw - d.w(rot, 6.8)) / 2, base - 10, 6.8, d.n, CINZA);
  });
  d.pag.drawLine({ start: { x: M, y: base }, end: { x: M + L, y: base }, thickness: 0.7, color: CINZA });
  d.y = base - 18;
  if (cheios.length < meses.length) {
    d.txt("* mês em andamento (poucas notas até agora)", M, d.y, 6.8, d.n, CINZA);
    d.y -= 12;
  }
  d.y -= 6;

  // Situação
  d.secao("Fornecedores por situação", "valor = compras de 2026 (valor das notas)");
  const sits = SITUACOES.filter((s) => cont(s).length);
  d.garantir(30);
  let x0 = M;
  const totV = Math.max(1, valorDe(forn));
  sits.forEach((s) => {
    const w = (valorDe(cont(s)) / totV) * L;
    d.ret(x0, d.y - 12, w, 14, COR_SIT[s]);
    x0 += w;
  });
  d.y -= 24;
  d.tabela(
    [
      { t: "Situação", w: 3.2 },
      { t: "O que significa", w: 6 },
      { t: "Fornecedores", w: 1.6, dir: true },
      { t: "Valor 2026", w: 2.2, dir: true },
      { t: "% valor", w: 1.3, dir: true },
    ],
    sits.map((s) => [
      { v: s, cor: COR_SIT[s], neg: true },
      {
        [NAO_DESTACA]: "Regime normal, nenhuma nota com IBS/CBS",
        [PARCIAL]: "Parte das notas sem o grupo IBS/CBS",
        [SIMPLES]: "Simples/MEI — sem destaque, normal hoje",
        [PRONTO]: "Todas as notas de 2026 com IBS/CBS",
        "Sem documentos em 2026": "Sem notas no período",
      }[s],
      inteiro(cont(s).length),
      moeda(valorDe(cont(s))),
      `${((valorDe(cont(s)) / totV) * 100).toFixed(1).replace(".", ",")}%`,
    ]),
    8,
  );

  // Página 2 — Plano de ação
  d.novaPagina();
  d.secao("Plano de ação — fornecedores a cobrar", `${inteiro(cobrar.length)} fornecedores · ordenados pelo valor comprado`);
  d.paragrafo(
    "Pedir a cada um que passe a informar o grupo IBS/CBS (CST, cClassTrib, base e valores) em todas as notas emitidas para a MACFAB. O status de cada contato é acompanhado na aba Reforma Tributária do FC Nexus.",
    8.3,
    CINZA,
  );
  d.y -= 4;
  d.tabela(
    [
      { t: "Fornecedor", w: 5.2 },
      { t: "CNPJ", w: 2.6 },
      { t: "Situação", w: 1.7 },
      { t: "Sem grupo", w: 1.5, dir: true },
      { t: "Última sem", w: 1.6 },
      { t: "Valor 2026", w: 2.1, dir: true },
      { t: "Status", w: 1.8 },
    ],
    cobrar.map((f) => [
      { v: f.nome ?? "—", neg: true },
      cnpjFmt(f.cnpj),
      { v: situacaoCurta(f), cor: COR_SIT[f.situacao] },
      `${f.sem_grupo} de ${f.docs_2026}`,
      dia(f.ultimo_sem_grupo),
      moeda(f.valor_2026),
      { v: rotStatus(f.acompanhamento.status), cor: f.acompanhamento.status === "resolvido" ? VERDE : f.acompanhamento.status === "pendente" ? VERMELHO : AMBAR },
    ]),
  );

  if (simples.length) {
    d.secao("Simples Nacional — confirmar regime para 2027", `10 maiores de ${inteiro(simples.length)}`);
    d.tabela(
      [
        { t: "Fornecedor", w: 5.6 },
        { t: "CNPJ", w: 2.6 },
        { t: "UF", w: 0.8 },
        { t: "Notas 2026", w: 1.5, dir: true },
        { t: "Valor 2026", w: 2.2, dir: true },
        { t: "Última nota", w: 1.7 },
      ],
      simples.slice(0, 10).map((f) => [{ v: f.nome ?? "—", neg: true }, cnpjFmt(f.cnpj), f.uf ?? "", inteiro(f.docs_2026), moeda(f.valor_2026), dia(f.ultimo)]),
    );
  }

  // Próximos passos
  d.secao("Próximos passos");
  const passos: [string, string][] = [
    ["Compras / Comercial", `Contatar os ${inteiro(cobrar.length)} fornecedores da lista acima e registrar o retorno no FC Nexus.`],
    ["Compras", `Confirmar com os maiores fornecedores do Simples se vão recolher IBS/CBS por fora em 2027.`],
    ...(semErp ? ([["Fiscal", `Conferir as ${inteiro(semErp)} notas recebidas sem entrada no Sectra (relatório próprio no FC Nexus).`]] as [string, string][]) : []),
    ["Contabilidade", "Liberar a credencial do Receita Integra para conciliar automaticamente com a apuração oficial da CBS (API da Receita)."],
  ];
  passos.forEach(([quem, oque], i) => {
    const linhas = d.quebrar(oque, 8.6, L - 150);
    const h = Math.max(24, linhas.length * 11.5 + 12);
    d.garantir(h + 6);
    d.ret(M, d.y - h + 12, L, h, i % 2 ? BRANCO : CLARO, BORDA);
    d.pag.drawCircle({ x: M + 14, y: d.y - h / 2 + 12, size: 8, color: NAVY });
    const num = String(i + 1);
    d.txt(num, M + 14 - d.w(num, 8.5, d.b) / 2, d.y - h / 2 + 9, 8.5, d.b, BRANCO);
    d.txt(quem, M + 30, d.y - h / 2 + 9, 8.6, d.b, NAVY);
    let yy = d.y - h / 2 + 9 + ((linhas.length - 1) * 11.5) / 2;
    linhas.forEach((l) => {
      d.txt(l, M + 140, yy, 8.6);
      yy -= 11.5;
    });
    d.y -= h + 5;
  });

  d.y -= 6;
  d.paragrafo(
    `Fonte: XMLs de NF-e/CT-e recebidos pela MACFAB (filial 1) e entradas do Sectra. Valores de CBS/IBS de 2026 seguem as alíquotas de teste da transição. Atualizado automaticamente no FC Nexus.`,
    7,
    CINZA,
  );
  d.rodapes("Reforma Tributária · Relatório para a diretoria");
  return d.pdf.save();
}

async function pdfCobranca(r: RespostaReforma, logo: Uint8Array | null | undefined) {
  const cobrar = r.fornecedores.filter((f) => f.cobrar).sort((a, b) => b.valor_2026 - a.valor_2026);
  const d = await Doc.criar("Fornecedores a cobrar — IBS/CBS", `Destaque do grupo IBS/CBS nas notas · ${cobrar.length} fornecedores`, logo);
  d.paragrafo(
    "Fornecedores de regime normal que não destacam IBS/CBS nas notas emitidas para a MACFAB, e os que destacam só em parte com a nota mais recente ainda sem o grupo. Pedir que passem a informar CST, cClassTrib, base e valores de IBS/CBS em todas as notas.",
    8.6,
  );
  d.y -= 6;
  d.tabela(
    [
      { t: "Fornecedor", w: 4.6 },
      { t: "CNPJ", w: 2.5 },
      { t: "UF", w: 0.7 },
      { t: "Situação", w: 1.6 },
      { t: "Sem grupo", w: 1.4, dir: true },
      { t: "Última sem", w: 1.5 },
      { t: "Valor 2026", w: 2, dir: true },
      { t: "Status", w: 1.8 },
    ],
    cobrar.map((f) => [
      { v: f.nome ?? "—", neg: true },
      cnpjFmt(f.cnpj),
      f.uf ?? "",
      { v: situacaoCurta(f), cor: COR_SIT[f.situacao] },
      `${f.sem_grupo} de ${f.docs_2026}`,
      dia(f.ultimo_sem_grupo),
      moeda(f.valor_2026),
      rotStatus(f.acompanhamento.status),
    ]),
  );
  const comNota = cobrar.filter((f) => f.acompanhamento.responsavel || f.acompanhamento.contato || f.acompanhamento.observacao);
  if (comNota.length) {
    d.secao("Contatos e observações registrados");
    d.tabela(
      [
        { t: "Fornecedor", w: 3.6 },
        { t: "Responsável", w: 1.8 },
        { t: "Contato", w: 2.8 },
        { t: "Data", w: 1.2 },
        { t: "Observação", w: 5 },
      ],
      comNota.map((f) => [
        { v: f.nome ?? "—", neg: true },
        f.acompanhamento.responsavel ?? "",
        f.acompanhamento.contato ?? "",
        dia(f.acompanhamento.data_contato),
        f.acompanhamento.observacao ?? "",
      ]),
    );
  }
  d.rodapes("Reforma Tributária · Fornecedores a cobrar");
  return d.pdf.save();
}

async function pdfSemErp(docs: DocSemErp[], logo: Uint8Array | null | undefined) {
  const total = docs.reduce((s, x) => s + Number(x.vlr_total ?? 0), 0);
  const d = await Doc.criar("Notas recebidas sem entrada no Sectra", `${docs.length} notas de 2026 · ${moeda(total)}`, logo);
  d.paragrafo(
    "XMLs de notas emitidas para a MACFAB em 2026 que não têm entrada correspondente (FN_NFE, filial 1) no Sectra. Podem ser notas recusadas, em trânsito ou que ficaram sem lançamento — sem lançamento, o crédito de IBS/CBS não é aproveitado.",
    8.6,
  );
  d.y -= 6;
  d.tabela(
    [
      { t: "Emissão", w: 1.4 },
      { t: "Tipo", w: 0.9 },
      { t: "Número", w: 1.3 },
      { t: "Fornecedor", w: 5 },
      { t: "CNPJ", w: 2.5 },
      { t: "Valor", w: 2, dir: true },
      { t: "Finalidade", w: 1.5 },
    ],
    docs.map((x) => [
      dia(x.dt_emissao),
      x.modelo === "57" ? "CT-e" : "NF-e",
      x.numero ?? "",
      { v: x.emit_nome ?? "—", neg: true },
      cnpjFmt(x.emit_cnpj),
      moeda(Number(x.vlr_total ?? 0)),
      x.finalidade ?? "",
    ]),
  );
  d.rodapes("Reforma Tributária · Notas sem entrada no Sectra");
  return d.pdf.save();
}

const COR_REGIME: Record<RegimeRotulo, RGB> = {
  "Simples Nacional": CINZA_SIT,
  MEI: rgb(0.5, 0.52, 0.56),
  "Lucro Real": NAVY,
  "Lucro Presumido": AZUL,
  "Normal (Real/Presumido não informado)": rgb(0.45, 0.62, 0.8),
  "Não consultado": rgb(0.8, 0.8, 0.82),
};
const regimeCurto = (r: RegimeRotulo) => (r === "Normal (Real/Presumido não informado)" ? "Regime normal*" : r);

async function pdfRegime(r: RespostaReforma, regimes: RegimeOficial[], logo: Uint8Array | null | undefined) {
  const linhas = linhasRegime(r.fornecedores, regimes);
  const consulta = regimes.map((x) => x.consultado_em).sort().at(-1);
  const d = await Doc.criar(
    "Regime tributário dos fornecedores",
    `Cadastro da Receita · ${inteiro(linhas.length)} fornecedores com nota em 2026${consulta ? ` · consultado até ${dia(consulta)}` : ""}`,
    logo,
  );
  const por = (reg: RegimeRotulo) => linhas.filter((l) => l.regime === reg);
  const valor = (l: { f: Fornecedor }[]) => l.reduce((s, x) => s + x.f.valor_2026, 0);
  const totalV = valor(linhas);
  const simples = [...por("Simples Nacional"), ...por("MEI")];
  const normal = linhas.filter((l) => l.regime !== "Simples Nacional" && l.regime !== "MEI" && l.regime !== "Não consultado");

  d.ret(M, d.y - 26, L, 34, CLARO);
  d.paragrafo(
    "Regime de cada fornecedor no cadastro de CNPJ da Receita. Na reforma, fornecedor de regime normal (Lucro Real ou Presumido) destaca IBS/CBS e gera crédito integral; o do Simples gera crédito reduzido, a menos que opte pelo regime regular de IBS/CBS a partir de 2027.",
    8.6,
    TEXTO,
    L - 16,
    M + 8,
  );
  d.y -= 12;

  d.kpis([
    [inteiro(normal.length), "regime normal", `${pct(valor(normal), totalV)}% do valor comprado em 2026`, NAVY],
    [inteiro(simples.length), "Simples Nacional / MEI", `${pct(valor(simples), totalV)}% do valor · ${moedaCurta(valor(simples))}`, CINZA_SIT],
    [inteiro(linhas.filter((l) => l.grave).length), "pedem ação", "cobrar ou conferir cadastro", VERMELHO],
    [inteiro(simples.filter((l) => l.atencao.startsWith("Confirmar")).length), "do Simples a confirmar", "regime regular em 2027?", AMBAR],
  ]);

  d.secao("Como as compras de 2026 se dividem", "por valor comprado");
  const regs = REGIMES_OFICIAIS.filter((g) => por(g).length);
  let x = M;
  const bh = 16;
  d.garantir(bh + 10);
  for (const g of regs) {
    const w = totalV ? (valor(por(g)) / totalV) * L : 0;
    d.ret(x, d.y - bh, w, bh, COR_REGIME[g]);
    const p = `${pct(valor(por(g)), totalV)}%`;
    if (w > d.w(p, 7.5, d.b) + 6) d.txt(p, x + (w - d.w(p, 7.5, d.b)) / 2, d.y - bh + 5, 7.5, d.b, BRANCO);
    x += w;
  }
  d.y -= bh + 12;
  d.tabela(
    [
      { t: "Regime (Receita)", w: 3.4 },
      { t: "Fornecedores", w: 1.4, dir: true },
      { t: "Valor 2026", w: 2, dir: true },
      { t: "% valor", w: 1.1, dir: true },
      { t: "Já destacam IBS/CBS", w: 2, dir: true },
    ],
    regs.map((g) => {
      const l = por(g);
      return [
        { v: regimeCurto(g), neg: true, cor: g === "Simples Nacional" || g === "MEI" ? rgb(0.45, 0.47, 0.5) : COR_REGIME[g] },
        inteiro(l.length),
        moeda(valor(l)),
        `${pct(valor(l), totalV)}%`,
        `${inteiro(l.filter((y) => y.f.com_grupo > 0).length)} de ${inteiro(l.length)}`,
      ];
    }),
    8.2,
  );

  d.secao("Leitura rápida");
  const graves = linhas.filter((l) => l.grave);
  const irregulares = linhas.filter((l) => l.r?.situacao && l.r.situacao !== "ATIVA");
  const diverg = linhas.filter((l) => l.atencao.startsWith("Saiu do Simples") || l.atencao.startsWith("Nota vem"));
  const semInfo = por("Normal (Real/Presumido não informado)");
  const b: string[] = [
    `${pct(valor(normal), totalV)}% do valor comprado em 2026 vem de fornecedores de regime normal — esses dão crédito integral de IBS/CBS quando destacam na nota.`,
    `${inteiro(simples.length)} fornecedores são do Simples Nacional ou MEI (${moedaCurta(valor(simples))}). Para 2027, vale perguntar aos maiores se vão optar pelo regime regular de IBS/CBS.`,
  ];
  if (irregulares.length)
    b.push(
      `${inteiro(irregulares.length)} ${irregulares.length === 1 ? "fornecedor está" : "fornecedores estão"} com CNPJ irregular na Receita (${irregulares.map((l) => `${l.f.nome ?? l.f.cnpj} — ${(l.r?.situacao ?? "").toLowerCase()}`).join("; ")}). Conferir antes de comprar de novo.`,
    );
  b.push(
    diverg.length
      ? `${inteiro(diverg.length)} ${diverg.length === 1 ? "fornecedor emite" : "fornecedores emitem"} nota com regime diferente do cadastro da Receita (${diverg.map((l) => l.f.nome ?? l.f.cnpj).join("; ")}). Quem saiu do Simples já deveria destacar IBS/CBS — cobrar junto com os demais.`
      : "O regime informado nas notas (XML) bate com o cadastro da Receita para todos os fornecedores.",
  );
  if (semInfo.length)
    b.push(
      `* ${inteiro(semInfo.length)} de regime normal não têm Lucro Real/Presumido na base pública (vem da declaração de IR). Isso não muda o crédito; só não dá para separar os dois sem perguntar.`,
    );
  d.marcadores(b);
  d.y -= 4;

  if (graves.length) {
    d.secao("Pedem ação", `${graves.length} fornecedores`);
    d.tabela(
      [
        { t: "Fornecedor", w: 3.6 },
        { t: "CNPJ", w: 2.6 },
        { t: "Regime (Receita)", w: 2.1 },
        { t: "Valor 2026", w: 2, dir: true },
        { t: "O que fazer", w: 5.4 },
      ],
      graves.map((l) => [
        { v: l.f.nome ?? "—", neg: true },
        cnpjFmt(l.f.cnpj),
        regimeCurto(l.regime),
        moeda(l.f.valor_2026),
        { v: l.atencao, cor: VERMELHO },
      ]),
    );
  }

  d.secao("Todos os fornecedores", "ordem de valor comprado em 2026");
  d.tabela(
    [
      { t: "Fornecedor", w: 4.6 },
      { t: "CNPJ", w: 2.4 },
      { t: "UF", w: 0.55 },
      { t: "Regime (Receita)", w: 2.3 },
      { t: "Optou em", w: 1.6 },
      { t: "Notas", w: 0.8, dir: true },
      { t: "Valor 2026", w: 1.9, dir: true },
      { t: "IBS/CBS", w: 1.35 },
    ],
    linhas.map((l) => [
      { v: l.f.nome ?? "—", neg: true },
      cnpjFmt(l.f.cnpj),
      l.r?.uf ?? l.f.uf ?? "",
      { v: regimeCurto(l.regime), cor: l.grave ? VERMELHO : TEXTO },
      l.regime === "Simples Nacional" || l.regime === "MEI" ? dia(l.r?.simples_desde) : "",
      inteiro(l.f.docs_2026),
      moeda(l.f.valor_2026),
      l.f.com_grupo === 0 ? { v: "Não", cor: CINZA } : l.f.sem_grupo === 0 ? { v: "Sim", cor: VERDE } : { v: "Em parte", cor: AMBAR },
    ]),
    7.4,
  );
  d.paragrafo(
    "Fonte: cadastro de CNPJ da Receita Federal (consulta pública), atualizado no FC Nexus 1x por semana. Simples/MEI é a situação atual; Lucro Real/Presumido vem da última declaração de IR disponível (em geral 2024). * Regime normal sem Real/Presumido na base pública. A opção do Simples pelo regime regular de IBS/CBS em 2027 ainda não aparece na base pública.",
    7,
    CINZA,
  );
  d.rodapes("Reforma Tributária · Regime dos fornecedores");
  return d.pdf.save();
}

export async function gerarPdfReforma(
  tipo: TipoPdfReforma,
  dados: RespostaReforma,
  opcoes: { logo?: Uint8Array | null; semErp?: DocSemErp[] | null; regimes?: RegimeOficial[] | null } = {},
): Promise<Uint8Array> {
  if (tipo === "regime") return pdfRegime(dados, opcoes.regimes ?? [], opcoes.logo);
  if (tipo === "cobranca") return pdfCobranca(dados, opcoes.logo);
  if (tipo === "sem-erp") return pdfSemErp(opcoes.semErp ?? [], opcoes.logo);
  return pdfDiretoria(dados, opcoes.logo, dados.totais.sem_erp_2026);
}

export function nomePdfReforma(tipo: TipoPdfReforma, quando = new Date()): string {
  const d = `${String(quando.getDate()).padStart(2, "0")}-${String(quando.getMonth() + 1).padStart(2, "0")}-${quando.getFullYear()}`;
  return {
    diretoria: `Reforma Tributaria - Relatorio Diretoria ${d}.pdf`,
    cobranca: `Reforma Tributaria - Fornecedores a cobrar ${d}.pdf`,
    "sem-erp": `Reforma Tributaria - Notas sem entrada no Sectra ${d}.pdf`,
    regime: `Reforma Tributaria - Regime dos fornecedores ${d}.pdf`,
  }[tipo];
}

export function textoWhatsAppReforma(tipo: TipoPdfReforma, r: RespostaReforma): string {
  const t = r.totais;
  if (tipo === "cobranca") return `*Reforma Tributária — fornecedores a cobrar*\n${t.a_cobrar} fornecedores ainda sem destaque de IBS/CBS nas notas. Lista em anexo.`;
  if (tipo === "regime")
    return `*Reforma Tributária — regime tributário dos fornecedores*\nRegime de cada fornecedor no cadastro da Receita (Simples, Lucro Real, Presumido), com quem pede ação. Relatório em anexo.`;
  if (tipo === "sem-erp") return `*Reforma Tributária — notas sem entrada no Sectra*\n${t.sem_erp_2026 ?? 0} notas recebidas em 2026 sem lançamento. Lista em anexo.`;
  return [
    "*Reforma Tributária — prontidão dos fornecedores (IBS/CBS)*",
    `• ${pct(t.valor_com_grupo_2026, t.valor_2026)}% do valor comprado em 2026 já vem com IBS/CBS (${pct(t.com_grupo_2026, t.docs_2026)}% das notas)`,
    `• ${t.a_cobrar} fornecedores a cobrar`,
    `• CBS destacada em 2026: ${moeda(t.cbs_2026)}`,
    "Relatório completo em anexo.",
  ].join("\n");
}

// Reaproveitado pela Inteligência Fiscal (lib/fiscalPdf.ts, 02/12/2026).
export { A4, M, L, NAVY, TEXTO, CINZA, CLARO, BORDA, VERDE, VERMELHO, AMBAR, AZUL, CINZA_SIT, moeda, moedaCurta, inteiro, dia, cnpjFmt };
