"use client";

// Inteligência Fiscal – Planejamento Tributário 2027 (pedido do usuário, 02/12/2026).
// 12 seções sobre os XMLs de 2026 (entradas + saídas), notas do Sectra e parâmetros
// legais editáveis. Cálculos em lib/fiscal.ts (testados), PDFs em lib/fiscalPdf.ts.
// Carrega a base 1x (sem polling) e o resumo por item em seguida.

import { useCallback, useEffect, useMemo, useState } from "react";
import AppShell, { classeBotaoCabecalho } from "@/components/AppShell";
import ShellConsulta from "@/components/ShellConsulta";
import {
  BarraH,
  BarrasMensais,
  Kpi,
  Medidor,
  Modal,
  Origem,
  Pareto,
  Secao,
  Selo,
  Tabela,
  botao,
  botaoPrimario,
  campo,
  cartao,
  cnpjFmt,
  corClasse,
  corPrioridade,
  corRisco,
  corSituacao,
  dia,
  inteiro,
  mesRot,
  moeda,
  moedaCurta,
  pctFmt,
  rotSituacao,
  type Coluna,
} from "@/components/fiscal/ui";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import {
  AREAS,
  CENARIOS,
  NIVEIS_RISCO,
  STATUS_ACAO,
  STATUS_ALERTA,
  aliquotas2027,
  analisar,
  baseSimulacao,
  concentracao,
  consolidarParceiros,
  curvaAbc,
  gerarAlertas,
  macfabCumulativa,
  podeVerFiscal,
  mesesCheios,
  prontidao2027,
  regimeFornecedor,
  resumoAbc,
  riscoFornecedor,
  rotuloGrupo,
  rotuloHhi,
  rotuloRegimeSimples,
  serieMensal,
  simular,
  totais,
  valorParam,
  type AcaoStatus,
  type Alerta,
  type AuditoriaLinha,
  type Cenario,
  type CoberturaLinha,
  type Direcao,
  type ItemResumo,
  type LinhaAbc,
  type Parametro,
  type Parceiro,
  type ParceiroMes,
  type RegimeCnpj,
  type Tratativa,
} from "@/lib/fiscal";
import { gerarPdfFicha, gerarPdfFiscal, nomePdfFiscal, type ContextoPdf, type TipoPdfFiscal } from "@/lib/fiscalPdf";

type Base = {
  parceiros: ParceiroMes[];
  cobertura: CoberturaLinha[];
  auditoria: AuditoriaLinha[];
  parametros: Parametro[];
  regimes: RegimeCnpj[];
  tratativas: Tratativa[];
  acoes: AcaoStatus[];
  atualizado_em: string | null;
};
type DocFiscal = {
  chave: string;
  modelo: string;
  numero: string | null;
  dt_emissao: string | null;
  direcao: Direcao;
  grupo: string;
  cfop_principal: string | null;
  parceiro_cnpj: string | null;
  parceiro_nome: string | null;
  parceiro_uf: string | null;
  vlr_total: number;
  vlr_icms: number | null;
  vlr_ipi: number | null;
  vlr_pis: number | null;
  vlr_cofins: number | null;
  vlr_cbs: number | null;
  vlr_ibs: number | null;
  tem_ibscbs: boolean;
  cancelada: boolean;
  cancelada_fonte: string | null;
  nat_op: string | null;
};
type FiltroDocs = { titulo: string; q: Record<string, string> };

const SECOES = [
  ["01", "dashboard", "Dashboard Executivo"],
  ["02", "fornecedores", "Fornecedores"],
  ["03", "clientes", "Clientes"],
  ["04", "abc", "Curva ABC"],
  ["05", "produtos", "Produtos e NCM"],
  ["06", "cfop", "Análise de CFOP"],
  ["07", "tributaria", "Análise Tributária"],
  ["08", "reforma", "Reforma Tributária 2027"],
  ["09", "simulador", "Simulador Tributário"],
  ["10", "auditoria", "Auditoria Fiscal"],
  ["11", "relatorio", "Relatório Inteligente"],
  ["12", "plano", "Plano de Ação"],
] as const;
type SecaoId = (typeof SECOES)[number][1];

// Link de consulta (somente leitura, pedido do usuário 02/12/2026): o código vai no cabeçalho.
let tokenConsulta: string | null = null;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...(tokenConsulta ? { "x-consulta": tokenConsulta } : {}), ...(init?.headers ?? {}) },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return j as T;
}

async function baixarExcel(nome: string, abas: { nome: string; linhas: Record<string, unknown>[] }[]) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  for (const a of abas) {
    const ws = XLSX.utils.json_to_sheet(a.linhas.length ? a.linhas : [{ Aviso: "Sem dados" }]);
    const cols = Object.keys(a.linhas[0] ?? { Aviso: "" });
    ws["!cols"] = cols.map((c) => ({ wch: Math.min(Math.max(c.length + 2, 12), 50) }));
    ws["!autofilter"] = { ref: ws["!ref"] ?? "A1" };
    XLSX.utils.book_append_sheet(wb, ws, a.nome.slice(0, 31));
  }
  const h = new Date();
  XLSX.writeFile(wb, `inteligencia_fiscal_${nome}_${h.getFullYear()}${String(h.getMonth() + 1).padStart(2, "0")}${String(h.getDate()).padStart(2, "0")}.xlsx`);
}

function baixarArquivo(bytes: Uint8Array, nome: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export default function PainelFiscal({ consulta = null }: { consulta?: string | null }) {
  // consulta = código do link somente leitura (página /consulta); sem login e sem edição.
  const Shell = consulta ? ShellConsulta : AppShell;
  const [permitido, setPermitido] = useState<boolean | null>(null);
  const [base, setBase] = useState<Base | null>(null);
  const [itens, setItens] = useState<ItemResumo[] | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [secao, setSecao] = useState<SecaoId>("dashboard");
  const [cenario, setCenario] = useState<Cenario>("realista");
  const [anualizar, setAnualizar] = useState(false);
  const [drill, setDrill] = useState<FiltroDocs | null>(null);
  const [ficha, setFicha] = useState<Parceiro | null>(null);
  const [editParam, setEditParam] = useState<Parametro | null>(null);
  const [editAlerta, setEditAlerta] = useState<Alerta | null>(null);
  const [editAcao, setEditAcao] = useState<{ id: string; titulo: string } | null>(null);
  const [gerando, setGerando] = useState("");
  const [menuExport, setMenuExport] = useState(false);

  const carregar = useCallback(() => {
    setCarregando(true);
    api<Base>("/api/fiscal")
      .then((b) => {
        setBase(b);
        setErro("");
        return api<{ itens: ItemResumo[] }>("/api/fiscal?itens=1").then((r) => setItens(r.itens));
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    if (consulta) {
      Promise.resolve().then(() => {
        tokenConsulta = consulta;
        setPermitido(true);
        const s = new URLSearchParams(window.location.search).get("s");
        if (SECOES.some(([, v]) => v === s)) setSecao(s as SecaoId);
        carregar();
      });
      return;
    }
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => {
        const ok = podeVerFiscal(data.user?.email);
        setPermitido(ok);
        if (ok) {
          const s = new URLSearchParams(window.location.search).get("s");
          if (SECOES.some(([, v]) => v === s)) setSecao(s as SecaoId);
          carregar();
        } else setCarregando(false);
      });
  }, [carregar, consulta]);

  function irSecao(s: SecaoId) {
    setSecao(s);
    const url = new URL(window.location.href);
    url.searchParams.set("s", s);
    window.history.replaceState(null, "", url);
    window.scrollTo({ top: 0 });
  }

  // ------------------------------------------------------------------ dados derivados
  const ps = useMemo(() => base?.parametros ?? [], [base]);
  const pm = useMemo(() => base?.parceiros ?? [], [base]);
  const regimes = useMemo(() => new Map((base?.regimes ?? []).map((r) => [r.cnpj, r])), [base]);
  const forn = useMemo(() => consolidarParceiros(pm, "entrada"), [pm]);
  const cli = useMemo(() => consolidarParceiros(pm, "saida"), [pm]);
  const limA = valorParam(ps, "abc_a", 80);
  const limB = valorParam(ps, "abc_b", 95);
  const abcForn = useMemo(() => curvaAbc(forn, (p) => p.valor, limA, limB), [forn, limA, limB]);
  const abcCli = useMemo(() => curvaAbc(cli, (p) => p.valor, limA, limB), [cli, limA, limB]);
  const classeF = useMemo(() => new Map(abcForn.map((l) => [l.item.cnpj, l])), [abcForn]);
  const classeC = useMemo(() => new Map(abcCli.map((l) => [l.item.cnpj, l])), [abcCli]);
  const serie = useMemo(() => serieMensal(pm), [pm]);
  const nMeses = useMemo(() => mesesCheios(serie), [serie]);
  const t = useMemo(() => totais(pm), [pm]);
  const baseSim = useMemo(() => baseSimulacao(pm, regimes, nMeses), [pm, regimes, nMeses]);
  const sims = useMemo(
    () => Object.fromEntries(CENARIOS.map((c) => [c, simular(baseSim, ps, c, anualizar)])) as Record<Cenario, ReturnType<typeof simular>>,
    [baseSim, ps, anualizar],
  );
  const aud = useMemo(() => base?.auditoria ?? [], [base]);
  const alertas = useMemo(() => gerarAlertas(aud, ps, forn, regimes), [aud, ps, forn, regimes]);
  const audPorParceiro = useMemo(() => {
    const m = new Map<string, AuditoriaLinha[]>();
    for (const a of aud) if (a.parceiro_cnpj) m.set(a.parceiro_cnpj, [...(m.get(a.parceiro_cnpj) ?? []), a]);
    return m;
  }, [aud]);
  const riscos = useMemo(() => new Map(forn.map((p) => [p.cnpj, riscoFornecedor(p, regimes.get(p.cnpj), audPorParceiro.get(p.cnpj) ?? [])])), [forn, regimes, audPorParceiro]);
  const tratativas = useMemo(() => new Map((base?.tratativas ?? []).map((x) => [x.alerta_id, x])), [base]);
  const acoesStatus = useMemo(() => new Map((base?.acoes ?? []).map((x) => [x.acao_id, x])), [base]);
  const cobertura = useMemo(() => base?.cobertura ?? [], [base]);
  const analise = useMemo(
    () => analisar({ t, forn, cli, abcForn, abcCli, regimes, itens: itens ?? [], alertas, sim: sims[cenario], ps, cobertura }),
    [t, forn, cli, abcForn, abcCli, regimes, itens, alertas, sims, cenario, ps, cobertura],
  );
  const vendasDocs = useMemo(() => pm.filter((r) => r.direcao === "saida" && r.efetivo).reduce((s, r) => s + Number(r.docs), 0), [pm]);
  const vendasDocsIbscbs = useMemo(() => pm.filter((r) => r.direcao === "saida" && r.efetivo).reduce((s, r) => s + Number(r.docs_ibscbs), 0), [pm]);
  const prontidao = useMemo(
    () => prontidao2027({ forn, abcForn, regimes, vendasDocs, vendasDocsIbscbs, cobertura, alertas, tratativas, ps, acoes: analise.acoes, acoesStatus }),
    [forn, abcForn, regimes, vendasDocs, vendasDocsIbscbs, cobertura, alertas, tratativas, ps, analise.acoes, acoesStatus],
  );
  const a27 = useMemo(() => aliquotas2027(ps), [ps]);
  const periodo = serie.length ? `${mesRot(serie[0].mes)} a ${mesRot(serie[serie.length - 1].mes)}` : "2026";

  const ctxPdf = useCallback(
    async (): Promise<ContextoPdf> => {
      const logo = await fetch("/macfab-logo-alta.png")
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? new Uint8Array(b) : null))
        .catch(() => null);
      return { t, forn, cli, abcForn, abcCli, sims, cenario, anualizado: anualizar, alertas, conclusoes: analise.conclusoes, acoes: analise.acoes, acoesStatus, prontidao, ps, riscos, serie, periodo, logo };
    },
    [t, forn, cli, abcForn, abcCli, sims, cenario, anualizar, alertas, analise, acoesStatus, prontidao, ps, riscos, serie, periodo],
  );

  async function pdf(tipo: TipoPdfFiscal) {
    setMenuExport(false);
    setGerando(tipo);
    try {
      baixarArquivo(await gerarPdfFiscal(tipo, await ctxPdf()), nomePdfFiscal(tipo));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando("");
    }
  }

  function infoParceiro(p: Parceiro) {
    const forn_ = p.direcao === "entrada";
    const l = (forn_ ? classeF : classeC).get(p.cnpj);
    const reg = forn_ ? regimeFornecedor(p, regimes) : null;
    const produtos = (itens ?? [])
      .filter((i) => i.parceiro_cnpj === p.cnpj && i.efetivo)
      .reduce((m, i) => {
        const k = `${i.cprod}|${i.xprod}`;
        const x = m.get(k) ?? { nome: i.xprod ?? i.cprod, ncm: i.ncm, valor: 0 };
        x.valor += Number(i.vprod);
        return m.set(k, x);
      }, new Map<string, { nome: string; ncm: string | null; valor: number }>());
    const base27 = p.vprod - p.descontos + p.frete + p.outras - p.icms - (forn_ ? p.ipi + p.pis + p.cofins : 0);
    const taxa = (a27.cbs + a27.ibs) / 100;
    return {
      classe: l?.classe ?? "C",
      posicao: l?.posicao ?? 0,
      participacao: l?.participacao ?? 0,
      regime: forn_ ? rotuloRegimeSimples(reg!) + (regimes.get(p.cnpj)?.ult_regime ? ` (${regimes.get(p.cnpj)!.ult_regime!.toLowerCase()})` : "") : "Cliente",
      risco: forn_ ? riscos.get(p.cnpj) : undefined,
      alertas: alertas.filter((a) => a.parceiro_cnpj === p.cnpj),
      produtos: [...produtos.values()].sort((a, b) => b.valor - a.valor),
      credito2027: forn_ ? (reg === "simples" ? p.valor * (valorParam(ps, `simples_credito_${cenario}`, 0) / 100) : base27 * taxa * (valorParam(ps, `captura_credito_${cenario}`, 100) / 100)) : 0,
      debito2027: forn_ ? 0 : (p.vprod - p.descontos + p.frete + p.outras - p.icms) * taxa,
    };
  }

  async function pdfFicha(p: Parceiro) {
    setGerando("ficha");
    try {
      baixarArquivo(await gerarPdfFicha(await ctxPdf(), p, infoParceiro(p)), nomePdfFiscal("ficha", new Date(), p.nome));
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando("");
    }
  }

  async function excel(tipo: "abc" | "comparativo" | "plano" | "fornecedores" | "clientes" | "auditoria") {
    setMenuExport(false);
    setGerando(`x-${tipo}`);
    try {
      const linhaAbc = (l: LinhaAbc<Parceiro>, forn_: boolean) => ({
        Posição: l.posicao,
        Classe: l.classe,
        CNPJ: cnpjFmt(l.item.cnpj),
        [forn_ ? "Fornecedor" : "Cliente"]: l.item.nome,
        UF: l.item.uf,
        "Valor 2026": r2(l.item.valor),
        Notas: l.item.docs,
        "Ticket médio": r2(l.item.docs ? l.item.valor / l.item.docs : 0),
        "Participação %": r2(l.participacao),
        "Acumulado %": r2(l.acumulado),
        "Meses com operação": l.item.meses.length,
        ...(forn_ ? { Regime: rotuloRegimeSimples(regimeFornecedor(l.item, regimes)), Risco: riscos.get(l.item.cnpj)?.nivel ?? "" } : {}),
        ICMS: r2(l.item.icms),
        IPI: r2(l.item.ipi),
        PIS: r2(l.item.pis),
        COFINS: r2(l.item.cofins),
        CBS: r2(l.item.cbs),
        IBS: r2(l.item.ibs),
      });
      if (tipo === "abc") {
        const qF = curvaAbc(forn, (p) => p.docs, limA, limB);
        const qC = curvaAbc(cli, (p) => p.docs, limA, limB);
        await baixarExcel("curva_abc", [
          { nome: "Fornecedores (valor)", linhas: abcForn.map((l) => linhaAbc(l, true)) },
          { nome: "Fornecedores (nº notas)", linhas: qF.map((l) => ({ ...linhaAbc(l, true), "Medida (notas)": l.medida })) },
          { nome: "Clientes (valor)", linhas: abcCli.map((l) => linhaAbc(l, false)) },
          { nome: "Clientes (nº notas)", linhas: qC.map((l) => ({ ...linhaAbc(l, false), "Medida (notas)": l.medida })) },
        ]);
      }
      if (tipo === "fornecedores") await baixarExcel("fornecedores", [{ nome: "Fornecedores", linhas: abcForn.map((l) => ({ ...linhaAbc(l, true), "Pontos de atenção": riscos.get(l.item.cnpj)?.motivos.join(" | ") ?? "" })) }]);
      if (tipo === "clientes") await baixarExcel("clientes", [{ nome: "Clientes", linhas: abcCli.map((l) => linhaAbc(l, false)) }]);
      if (tipo === "comparativo") {
        const ind: [string, (s: (typeof sims)["realista"]) => number, number | null][] = [
          ["Débito vendas (PIS/COFINS → CBS/IBS)", (s) => s.proj.debitoCbs + s.proj.debitoIbs, sims.realista.hist.debitoPisCofins],
          ["Crédito compras (PIS/COFINS → CBS/IBS)", (s) => s.proj.creditoCbsIbs, sims.realista.hist.creditoPisCofins],
          ["Carga federal sobre consumo", (s) => s.proj.cargaFederal, sims.realista.hist.cargaFederal],
          ["Custo de aquisição", (s) => s.proj.custoAquisicao, sims.realista.hist.custoAquisicao],
          ["Créditos na aquisição", (s) => s.proj.creditosAquisicao, sims.realista.hist.creditosAquisicao],
          ["Custo líquido", (s) => s.proj.custoLiquido, sims.realista.hist.custoLiquido],
          ["Impacto carga federal", (s) => s.impacto.cargaFederal, null],
          ["Impacto margem (preço líquido mantido)", (s) => s.impacto.margemPrecoLiquido, null],
          ["Impacto margem (preço bruto mantido)", (s) => s.impacto.margemPrecoBruto, null],
          ["CBS/IBS líquida por mês", (s) => s.proj.cbsMensalLiquida, null],
          ["Antecipação de caixa (split payment)", (s) => s.proj.caixaSplit, null],
        ];
        await baixarExcel("comparativo_2026_2027", [
          { nome: "Comparativo", linhas: ind.map(([n, f, h]) => ({ Indicador: n, "2026 real (destacado)": h == null ? "" : r2(h), "2027 otimista (projetado)": r2(f(sims.otimista)), "2027 realista (projetado)": r2(f(sims.realista)), "2027 conservador (projetado)": r2(f(sims.conservador)) })) },
          { nome: "Parâmetros", linhas: ps.map((p) => ({ Chave: p.chave, Descrição: p.descricao, Valor: p.valor ?? p.valor_texto, Unidade: p.unidade, Situação: rotSituacao(p.situacao), Fonte: p.fonte, URL: p.url, Consulta: dia(p.consultado_em) })) },
        ]);
      }
      if (tipo === "plano")
        await baixarExcel("plano_acao_2027", [
          { nome: "Plano de ação", linhas: analise.acoes.map((a) => ({ Área: a.area, Problema: a.problema, Recomendação: a.recomendacao, Justificativa: a.justificativa, Prioridade: a.prioridade, Prazo: dia(acoesStatus.get(a.id)?.prazo ?? a.prazo), "Impacto estimado": a.impacto, Status: STATUS_ACAO.find((s) => s.valor === acoesStatus.get(a.id)?.status)?.rotulo ?? "Pendente", Responsável: acoesStatus.get(a.id)?.responsavel ?? "" })) },
          { nome: "Indicador 2027", linhas: prontidao.criterios.map((c) => ({ Critério: c.nome, Peso: c.peso, "Atingido %": r2(c.valor), Pontos: r2(c.atingido), Evidência: c.evidencia, "Como é medido": c.como })) },
        ]);
      if (tipo === "auditoria")
        await baixarExcel("auditoria", [
          { nome: "Alertas", linhas: alertas.map((a) => ({ Prioridade: a.prioridade, Alerta: a.titulo, Descrição: a.descricao, Chave: a.chave ?? "", Parceiro: a.parceiro ?? "", CNPJ: cnpjFmt(a.parceiro_cnpj), "Valor das notas": r2(a.valor), "Impacto estimado": r2(a.impacto), Recomendação: a.recomendacao, Responsável: tratativas.get(a.id)?.responsavel ?? a.responsavel, Status: STATUS_ALERTA.find((s) => s.valor === (tratativas.get(a.id)?.status ?? "aberto"))?.rotulo, "Validação contábil": a.validacaoContabil ? "Sim" : "Não" })) },
        ]);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setGerando("");
    }
  }

  async function salvar(corpo: Record<string, unknown>) {
    await api("/api/fiscal", { method: "PUT", body: JSON.stringify(corpo) });
    const b = await api<Base>("/api/fiscal");
    setBase(b);
  }

  // ------------------------------------------------------------------------- render
  if (permitido === false)
    return (
      <Shell titulo="Inteligência Fiscal">
        <p className="p-10 text-center text-stone-500 dark:text-slate-400">Acesso restrito.</p>
      </Shell>
    );

  const altas = alertas.filter((a) => a.prioridade === "Alta");
  const sim = sims[cenario];

  return (
    <Shell
      titulo="Inteligência Fiscal"
      subtitulo={base?.atualizado_em ? `Planejamento 2027 · XMLs atualizados em ${new Date(base.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}` : carregando ? "carregando…" : "Planejamento tributário 2027"}
      acoes={
        <>
          <div className="relative">
            <button type="button" className={botaoPrimario} disabled={!base || !!gerando} onClick={() => setMenuExport((x) => !x)}>
              {gerando ? "Gerando…" : "⬇"}
              <span className="hidden sm:inline"> Exportar</span>
            </button>
            {menuExport && (
              <div className="absolute right-0 z-40 mt-1 w-72 rounded-xl border border-stone-200 bg-white p-1 text-sm shadow-xl dark:border-slate-700 dark:bg-slate-900">
                {(
                  [
                    ["diretoria", "📊 Consolidado para a diretoria (PDF)"],
                    ["executivo", "📄 Relatório executivo (PDF)"],
                    ["detalhado", "📑 Relatório fiscal detalhado (PDF)"],
                    ["comparativo", "⚖️ Comparativo 2026 x 2027 (PDF)"],
                    ["plano", "✅ Plano de ação 2027 (PDF)"],
                    ["pendencias", "📮 Pendências p/ o escritório (PDF)"],
                  ] as [TipoPdfFiscal, string][]
                ).map(([k, r]) => (
                  <button key={k} type="button" className="block w-full rounded-lg px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-slate-800" onClick={() => pdf(k)}>
                    {r}
                  </button>
                ))}
                <hr className="my-1 border-stone-200 dark:border-slate-700" />
                {(
                  [
                    ["abc", "Curva ABC (Excel)"],
                    ["fornecedores", "Fornecedores (Excel)"],
                    ["clientes", "Clientes (Excel)"],
                    ["comparativo", "Comparativo 2026 x 2027 (Excel)"],
                    ["plano", "Plano de ação (Excel)"],
                    ["auditoria", "Alertas da auditoria (Excel)"],
                  ] as const
                ).map(([k, r]) => (
                  <button key={k} type="button" className="block w-full rounded-lg px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-slate-800" onClick={() => excel(k)}>
                    📗 {r}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" onClick={carregar} className={classeBotaoCabecalho} title="Atualizar">
            ⟳<span className="hidden sm:inline"> Atualizar</span>
          </button>
        </>
      }
    >
      <div className="mx-auto flex w-full max-w-[1400px] gap-4 p-3 sm:p-5">
        {/* Menu das 12 seções */}
        <nav className="sticky top-20 hidden h-fit w-56 shrink-0 flex-col gap-0.5 lg:flex">
          {SECOES.map(([num, id, rot]) => (
            <button
              key={id}
              type="button"
              onClick={() => irSecao(id)}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition ${secao === id ? "bg-green-700 font-bold text-white dark:bg-cyan-600" : "text-stone-700 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800"}`}
            >
              <span className={`text-[10px] font-black ${secao === id ? "text-white/80" : "text-stone-400"}`}>{num}</span>
              {rot}
              {id === "auditoria" && altas.length > 0 && <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{altas.length}</span>}
            </button>
          ))}
        </nav>
        <main className="flex min-w-0 flex-1 flex-col gap-4">
          <select className={`${campo} lg:hidden`} value={secao} onChange={(e) => irSecao(e.target.value as SecaoId)}>
            {SECOES.map(([num, id, rot]) => (
              <option key={id} value={id}>
                {num} - {rot}
              </option>
            ))}
          </select>

          {erro && (
            <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
              {erro}{" "}
              <button type="button" className="underline" onClick={() => setErro("")}>
                fechar
              </button>
            </div>
          )}
          {!base && carregando && <p className="p-10 text-center text-stone-500">Carregando a base fiscal…</p>}

          {base && secao === "dashboard" && (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Kpi valor={moedaCurta(t.compras)} rotulo="Compras efetivas 2026" detalhe="sem remessas/retornos/devoluções" cor="border-l-sky-700" origem="real" onClick={() => setDrill({ titulo: "Compras efetivas 2026", q: { direcao: "entrada", efetivo: "1" } })} />
                <Kpi valor={moedaCurta(t.vendas)} rotulo="Faturamento efetivo 2026" detalhe="vendas + industrialização p/ terceiros" cor="border-l-green-700" origem="real" onClick={() => setDrill({ titulo: "Faturamento efetivo 2026", q: { direcao: "saida", efetivo: "1" } })} />
                <Kpi valor={inteiro(t.docsEntrada)} rotulo="Notas recebidas" detalhe={`${inteiro(t.fornecedores)} fornecedores efetivos`} cor="border-l-sky-500" onClick={() => setDrill({ titulo: "Notas recebidas em 2026", q: { direcao: "entrada" } })} />
                <Kpi valor={inteiro(t.docsSaida)} rotulo="Notas emitidas" detalhe={`${inteiro(t.clientes)} clientes efetivos`} cor="border-l-green-500" onClick={() => setDrill({ titulo: "Notas emitidas em 2026", q: { direcao: "saida" } })} />
                <Kpi valor={moedaCurta(t.trib.icms + t.trib.ipi + t.trib.pis + t.trib.cofins)} rotulo="Tributos destacados nas vendas" detalhe="ICMS + IPI + PIS + COFINS (não é o recolhido)" cor="border-l-amber-500" origem="real" onClick={() => irSecao("tributaria")} />
                <Kpi valor={moedaCurta(sim.proj.creditoCbsIbs)} rotulo="Créditos potenciais CBS/IBS 2027" detalhe={`cenário ${cenario} · sobre as compras de 2026`} cor="border-l-violet-600" origem="projetado" onClick={() => irSecao("simulador")} />
                <Kpi valor={inteiro(altas.length)} rotulo="Alertas fiscais de prioridade alta" detalhe={`${inteiro(alertas.length)} alertas no total`} cor="border-l-red-600" onClick={() => irSecao("auditoria")} />
                <div className={`${cartao} flex flex-col items-center justify-center border-l-4 border-l-emerald-600`}>
                  <button type="button" onClick={() => irSecao("plano")} title="Ver os critérios">
                    <Medidor valor={prontidao.indice} rotulo="preparação para 2027" />
                  </button>
                </div>
              </div>

              <Secao titulo="Evolução mensal das operações efetivas" sub="Clique numa barra para ver as notas do mês" ajuda="Compras e faturamento EFETIVOS: remessas para industrialização, retornos, devoluções e transferências não entram (aparecem na Análise de CFOP).">
                <BarrasMensais
                  meses={serie.map((s) => s.mes)}
                  series={[
                    { nome: "Compras", cor: "bg-sky-700", valores: serie.map((s) => s.compras) },
                    { nome: "Faturamento", cor: "bg-green-600", valores: serie.map((s) => s.vendas) },
                  ]}
                  onClick={(mes, k) => setDrill({ titulo: `${k === 0 ? "Compras" : "Faturamento"} de ${mesRot(mes)}`, q: { direcao: k === 0 ? "entrada" : "saida", efetivo: "1", mes } })}
                />
              </Secao>

              <div className="grid gap-4 lg:grid-cols-2">
                <Secao titulo="Principais fornecedores" sub={`Classe A: ${resumoAbc(abcForn)[0].qtd} fornecedores = ${pctFmt(resumoAbc(abcForn)[0].pctValor)} das compras`}>
                  <BarraH itens={abcForn.slice(0, 8).map((l) => ({ nome: `${l.posicao}º ${l.item.nome}`, valor: l.medida, sub: `${pctFmt(l.participacao)} · ${rotuloRegimeSimples(regimeFornecedor(l.item, regimes))} · risco ${riscos.get(l.item.cnpj)?.nivel.toLowerCase()}`, chave: l.item.cnpj }))} onClick={(c) => setFicha(forn.find((p) => p.cnpj === c) ?? null)} />
                </Secao>
                <Secao titulo="Principais clientes" sub={`Classe A: ${resumoAbc(abcCli)[0].qtd} clientes = ${pctFmt(resumoAbc(abcCli)[0].pctValor)} do faturamento`}>
                  <BarraH itens={abcCli.slice(0, 8).map((l) => ({ nome: `${l.posicao}º ${l.item.nome}`, valor: l.medida, sub: `${pctFmt(l.participacao)} do faturamento · ${l.item.uf ?? ""}`, chave: l.item.cnpj }))} onClick={(c) => setFicha(cli.find((p) => p.cnpj === c) ?? null)} />
                </Secao>
              </div>

              <div className="grid gap-4 lg:grid-cols-3">
                {(
                  [
                    ["Concentração de fornecedores", concentracao(forn.map((p) => p.valor))],
                    ["Concentração de clientes", concentracao(cli.map((p) => p.valor))],
                  ] as const
                ).map(([tit, c]) => (
                  <Secao key={tit} titulo={tit} ajuda="HHI (Herfindahl): abaixo de 1.500 = baixa; 1.500–2.500 = moderada; acima de 2.500 = alta concentração.">
                    <p className="text-2xl font-black text-stone-900 dark:text-white">{inteiro(c.hhi)}</p>
                    <p className="text-sm text-stone-600 dark:text-slate-300">{rotuloHhi(c.hhi)}</p>
                    <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">
                      Maior: {pctFmt(c.top1)} · 3 maiores: {pctFmt(c.top3)} · 5 maiores: {pctFmt(c.top5)}
                    </p>
                  </Secao>
                ))}
                <Secao titulo="Alertas fiscais" sub="Auditoria automática">
                  {(["Alta", "Média", "Baixa"] as const).map((p) => (
                    <button key={p} type="button" onClick={() => irSecao("auditoria")} className="flex w-full items-center justify-between border-b border-stone-100 py-1.5 text-sm dark:border-slate-800">
                      <Selo cor={corPrioridade(p)}>{p}</Selo>
                      <span className="font-bold tabular-nums">{inteiro(alertas.filter((a) => a.prioridade === p).length)}</span>
                    </button>
                  ))}
                </Secao>
              </div>
              <Cobertura cobertura={cobertura} />
            </>
          )}

          {base && secao === "fornecedores" && (
            <SecaoParceiros
              tipo="fornecedor"
              abc={abcForn}
              regimes={regimes}
              riscos={riscos}
              abrir={setFicha}
              excel={() => excel("fornecedores")}
              taxa={(a27.cbs + a27.ibs) / 100}
              ps={ps}
              cenario={cenario}
            />
          )}
          {base && secao === "clientes" && <SecaoParceiros tipo="cliente" abc={abcCli} regimes={regimes} riscos={riscos} abrir={setFicha} excel={() => excel("clientes")} taxa={(a27.cbs + a27.ibs) / 100} ps={ps} cenario={cenario} serie={serie} />}

          {base && secao === "abc" && <SecaoAbc podeEditar={!consulta} forn={forn} cli={cli} limA={limA} limB={limB} ps={ps} salvar={salvar} abrir={setFicha} excel={() => excel("abc")} />}

          {base && secao === "produtos" && <SecaoProdutos itens={itens} drill={setDrill} />}
          {base && secao === "cfop" && <SecaoCfop itens={itens} drill={setDrill} />}
          {base && secao === "tributaria" && <SecaoTributaria t={t} itens={itens} ps={ps} />}

          {base && secao === "reforma" && <SecaoReforma ps={ps} editar={setEditParam} cumulativa={macfabCumulativa(ps)} a27={a27} />}

          {base && secao === "simulador" && (
            <SecaoSimulador sims={sims} cenario={cenario} setCenario={setCenario} anualizar={anualizar} setAnualizar={setAnualizar} ps={ps} editar={setEditParam} meses={nMeses} pdf={() => pdf("comparativo")} excel={() => excel("comparativo")} baseSim={baseSim} />
          )}

          {base && secao === "auditoria" && <SecaoAuditoria alertas={alertas} tratativas={tratativas} editar={setEditAlerta} drill={setDrill} excel={() => excel("auditoria")} cobertura={cobertura} />}

          {base && secao === "relatorio" && (
            <Secao
              titulo="Relatório do analista fiscal"
              sub={`Gerado a partir dos dados reais de ${periodo} · cenário ${cenario} na simulação`}
              acoes={
                <>
                  <button type="button" className={botaoPrimario} onClick={() => pdf("detalhado")} disabled={!!gerando}>
                    📑 PDF detalhado
                  </button>
                  <button type="button" className={botao} onClick={() => pdf("pendencias")} disabled={!!gerando}>
                    📮 Pendências p/ escritório
                  </button>
                </>
              }
              ajuda="Texto montado por regras sobre os números de 2026 (sem IA externa). Indícios não confirmam irregularidade; o que depende do escritório está marcado."
            >
              {!itens && <p className="mb-3 text-xs text-stone-500">Carregando itens para a análise de produtos…</p>}
              <div className="flex flex-col gap-3">
                {analise.conclusoes.map((c) => (
                  <article key={c.id} className="rounded-xl border border-stone-200 p-4 dark:border-slate-800">
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <h3 className="font-bold text-stone-900 dark:text-white">{c.pergunta}</h3>
                      <Selo cor={corPrioridade(c.prioridade)}>Prioridade {c.prioridade.toLowerCase()}</Selo>
                      {c.validarEscritorio && <Selo cor="ambar">validar com o escritório</Selo>}
                    </div>
                    <p className="text-sm text-stone-800 dark:text-slate-200">
                      <b>Diagnóstico:</b> {c.diagnostico}
                    </p>
                    {!!c.evidencias.length && (
                      <ul className="ml-5 mt-1 list-disc text-sm text-stone-600 dark:text-slate-400">
                        {c.evidencias.map((e, i) => (
                          <li key={i}>{e}</li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-1 text-sm text-stone-600 dark:text-slate-400">
                      <b>Justificativa:</b> {c.justificativa}
                    </p>
                    <p className="mt-1 text-sm text-stone-700 dark:text-slate-300">
                      <b>Impacto:</b> {c.impacto}
                    </p>
                    <p className="mt-1 rounded-lg bg-green-50 p-2 text-sm text-green-900 dark:bg-green-500/10 dark:text-green-200">
                      <b>Recomendação:</b> {c.recomendacao}
                    </p>
                  </article>
                ))}
              </div>
            </Secao>
          )}

          {base && secao === "plano" && (
            <>
              <Secao
                titulo="Indicador de preparação para 2027"
                sub="Critérios objetivos, com peso e evidência verificável"
                acoes={
                  <>
                    <button type="button" className={botaoPrimario} onClick={() => pdf("plano")} disabled={!!gerando}>
                      ✅ PDF do plano
                    </button>
                    <button type="button" className={botao} onClick={() => excel("plano")} disabled={!!gerando}>
                      📗 Excel
                    </button>
                  </>
                }
              >
                <div className="flex flex-col items-start gap-4 md:flex-row">
                  <Medidor valor={prontidao.indice} rotulo="preparação para 2027" />
                  <div className="w-full">
                    <Tabela
                      linhas={prontidao.criterios}
                      colunas={[
                        { t: "Critério", r: (c) => <b>{c.nome}</b> },
                        { t: "Peso", r: (c) => c.peso, dir: true },
                        { t: "Atingido", v: (c) => c.valor, r: (c) => <Selo cor={c.valor >= 75 ? "verde" : c.valor >= 50 ? "ambar" : "vermelho"}>{Math.round(c.valor)}%</Selo>, dir: true },
                        { t: "Pontos", r: (c) => c.atingido.toFixed(1).replace(".", ","), dir: true },
                        { t: "Evidência", r: (c) => c.evidencia },
                        { t: "Como é medido", r: (c) => <span className="text-xs text-stone-500 dark:text-slate-400">{c.como}</span> },
                      ]}
                    />
                  </div>
                </div>
              </Secao>
              {AREAS.map((area) => {
                const acoes = analise.acoes.filter((a) => a.area === area);
                if (!acoes.length) return null;
                return (
                  <Secao key={area} titulo={area} sub={`${acoes.length} ação(ões)`}>
                    <Tabela
                      linhas={acoes}
                      colunas={[
                        { t: "Problema / oportunidade", r: (a) => <b>{a.problema}</b> },
                        { t: "Recomendação", r: (a) => <span className="text-sm">{a.recomendacao}</span> },
                        { t: "Justificativa", r: (a) => <span className="text-xs text-stone-500 dark:text-slate-400">{a.justificativa}</span> },
                        { t: "Prioridade", r: (a) => <Selo cor={corPrioridade(a.prioridade)}>{a.prioridade}</Selo> },
                        { t: "Prazo", r: (a) => dia(acoesStatus.get(a.id)?.prazo ?? a.prazo) },
                        { t: "Impacto estimado", r: (a) => <span className="text-xs">{a.impacto}</span> },
                        {
                          t: "Status",
                          r: (a) => (
                            <button type="button" className="text-left" onClick={() => setEditAcao({ id: a.id, titulo: a.problema })}>
                              <Selo cor={({ concluida: "verde", em_andamento: "azul", nao_aplica: "cinza" } as Record<string, string>)[acoesStatus.get(a.id)?.status ?? ""] ?? "vermelho"}>{STATUS_ACAO.find((s) => s.valor === (acoesStatus.get(a.id)?.status ?? "pendente"))?.rotulo}</Selo>
                              {acoesStatus.get(a.id)?.responsavel && <span className="block text-[11px] text-stone-500">{acoesStatus.get(a.id)?.responsavel}</span>}
                            </button>
                          ),
                        },
                      ]}
                    />
                  </Secao>
                );
              })}
            </>
          )}
        </main>
      </div>

      {drill && <ModalDocs filtro={drill} fechar={() => setDrill(null)} />}
      {ficha && <ModalFicha p={ficha} info={infoParceiro(ficha)} fechar={() => setFicha(null)} pdf={() => pdfFicha(ficha)} gerando={gerando === "ficha"} drill={setDrill} />}
      {editParam && !consulta && <ModalParametro p={editParam} fechar={() => setEditParam(null)} salvar={async (c) => (await salvar({ tipo: "parametro", ...c }), setEditParam(null))} />}
      {editAlerta && !consulta && <ModalTratativa a={editAlerta} t={tratativas.get(editAlerta.id)} fechar={() => setEditAlerta(null)} salvar={async (c) => (await salvar({ tipo: "tratativa", alerta_id: editAlerta.id, ...c }), setEditAlerta(null))} drill={setDrill} />}
      {editAcao && !consulta && <ModalAcao titulo={editAcao.titulo} s={acoesStatus.get(editAcao.id)} fechar={() => setEditAcao(null)} salvar={async (c) => (await salvar({ tipo: "acao", acao_id: editAcao.id, ...c }), setEditAcao(null))} />}
    </Shell>
  );
}

// =====================================================================================
// Seções
// =====================================================================================

function Cobertura({ cobertura }: { cobertura: CoberturaLinha[] }) {
  const g = (f: string, tp: Direcao, mods: string[]) => cobertura.filter((c) => c.fonte === f && c.tipo === tp && mods.includes(c.modelo));
  const soma = (l: CoberturaLinha[], k: "total" | "canceladas" | "cruzadas") => l.reduce((s, c) => s + Number(c[k]), 0);
  const linhas = [
    ["NF-e de entrada (fornecedores)", g("xml", "entrada", ["55"]), g("sectra", "entrada", ["55"])],
    ["CT-e de frete", g("xml", "entrada", ["57"]), g("sectra", "entrada", ["57"])],
    ["NF-e emitidas pela MACFAB", g("xml", "saida", ["55"]), g("sectra", "saida", ["55"])],
  ] as const;
  const semChave = cobertura.filter((c) => c.fonte === "sectra" && c.modelo !== "55" && c.modelo !== "57");
  return (
    <Secao titulo="Cobertura da base de 2026" sub="XMLs na base x notas lançadas no Sectra" ajuda="Notas lançadas no Sectra sem XML não entram nas análises. Documentos sem chave (modelos 00, 33, 06, 21, 22, 62) existem só no Sectra.">
      <Tabela
        linhas={[...linhas]}
        colunas={[
          { t: "Documento", r: (l) => <b>{l[0]}</b> },
          { t: "XMLs na base", r: (l) => inteiro(soma(l[1], "total")), dir: true },
          { t: "Canceladas", r: (l) => inteiro(soma(l[1], "canceladas") || soma(l[2], "canceladas")), dir: true },
          { t: "No Sectra (com chave)", r: (l) => inteiro(soma(l[2], "total") - soma(l[2], "canceladas")), dir: true },
          { t: "Sectra com XML", r: (l) => inteiro(soma(l[2], "cruzadas")), dir: true },
          {
            t: "Cobertura",
            r: (l) => {
              const den = soma(l[2], "total") - soma(l[2], "canceladas");
              const v = den ? (soma(l[2], "cruzadas") / den) * 100 : 0;
              return <Selo cor={v >= 95 ? "verde" : v >= 70 ? "ambar" : "vermelho"}>{pctFmt(v, 0)}</Selo>;
            },
            dir: true,
          },
        ]}
      />
      {!!semChave.length && (
        <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">
          Sem chave no Sectra (fora da análise): {semChave.map((c) => `modelo ${c.modelo}: ${inteiro(c.total)} (${moedaCurta(Number(c.valor ?? 0))})`).join(" · ")}
        </p>
      )}
    </Secao>
  );
}

function SecaoParceiros({
  tipo,
  abc,
  regimes,
  riscos,
  abrir,
  excel,
  taxa,
  ps,
  cenario,
  serie,
}: {
  tipo: "fornecedor" | "cliente";
  abc: LinhaAbc<Parceiro>[];
  regimes: Map<string, RegimeCnpj>;
  riscos: Map<string, { nivel: string; motivos: string[]; qualidade: number }>;
  abrir: (p: Parceiro) => void;
  excel: () => void;
  taxa: number;
  ps: Parametro[];
  cenario: Cenario;
  serie?: { mes: string; vendas: number }[];
}) {
  const [fClasse, setFClasse] = useState("");
  const [fRisco, setFRisco] = useState("");
  const [fRegime, setFRegime] = useState("");
  const forn = tipo === "fornecedor";
  const linhas = abc.filter(
    (l) =>
      (!fClasse || l.classe === fClasse) &&
      (!fRisco || riscos.get(l.item.cnpj)?.nivel === fRisco) &&
      (!fRegime || regimeFornecedor(l.item, regimes) === fRegime),
  );
  const cap = valorParam(ps, `captura_credito_${cenario}`, 100) / 100;
  const simplesCred = valorParam(ps, `simples_credito_${cenario}`, 0) / 100;
  const credito = (p: Parceiro) => {
    const reg = regimeFornecedor(p, regimes);
    return reg === "simples" ? p.valor * simplesCred : (p.vprod - p.descontos + p.frete + p.outras - p.icms - p.ipi - p.pis - p.cofins) * taxa * cap;
  };
  const debito = (p: Parceiro) => (p.vprod - p.descontos + p.frete + p.outras - p.icms) * taxa;
  const conc = concentracao(abc.map((l) => l.medida));
  const contRisco = NIVEIS_RISCO.map((n) => [n, abc.filter((l) => riscos.get(l.item.cnpj)?.nivel === n).length] as const);
  const colunas: Coluna<LinhaAbc<Parceiro>>[] = [
    { t: "#", v: (l) => l.posicao, r: (l) => l.posicao, dir: true },
    { t: forn ? "Fornecedor" : "Cliente", v: (l) => l.item.nome, r: (l) => (<><b>{l.item.nome}</b><span className="block text-[11px] text-stone-500">{cnpjFmt(l.item.cnpj)} · {l.item.uf}</span></>) },
    { t: "ABC", v: (l) => l.classe, r: (l) => <Selo cor={corClasse(l.classe)}>{l.classe}</Selo> },
    { t: "Valor 2026", v: (l) => l.medida, r: (l) => moeda(l.medida), dir: true },
    { t: "Notas", v: (l) => l.item.docs, r: (l) => inteiro(l.item.docs), dir: true },
    { t: "Ticket médio", v: (l) => l.item.valor / Math.max(1, l.item.docs), r: (l) => moedaCurta(l.item.valor / Math.max(1, l.item.docs)), dir: true },
    { t: "Part.", v: (l) => l.participacao, r: (l) => pctFmt(l.participacao), dir: true },
    { t: "Acum.", v: (l) => l.acumulado, r: (l) => pctFmt(l.acumulado), dir: true },
    { t: "Meses", v: (l) => l.item.meses.length, r: (l) => `${l.item.meses.length}/12`, dir: true },
  ];
  if (forn)
    colunas.push(
      { t: "Regime", v: (l) => regimeFornecedor(l.item, regimes), r: (l) => <span className="whitespace-nowrap text-xs">{rotuloRegimeSimples(regimeFornecedor(l.item, regimes))}</span> },
      { t: "IBS/CBS", v: (l) => l.item.docs_ibscbs / Math.max(1, l.item.docs), r: (l) => `${l.item.docs_ibscbs}/${l.item.docs}`, dir: true },
      { t: "Tributos destacados", v: (l) => l.item.icms + l.item.ipi + l.item.pis + l.item.cofins, r: (l) => moedaCurta(l.item.icms + l.item.ipi + l.item.pis + l.item.cofins), dir: true },
      { t: "Crédito 2027", v: (l) => credito(l.item), r: (l) => <span title="Projetado — cenário selecionado no simulador">{moedaCurta(credito(l.item))}</span>, dir: true },
      { t: "Risco", v: (l) => NIVEIS_RISCO.indexOf((riscos.get(l.item.cnpj)?.nivel ?? "Informações insuficientes") as never), r: (l) => <Selo cor={corRisco(riscos.get(l.item.cnpj)?.nivel ?? "")} title={riscos.get(l.item.cnpj)?.motivos.join(" · ")}>{riscos.get(l.item.cnpj)?.nivel === "Informações insuficientes" ? "Sem dados" : riscos.get(l.item.cnpj)?.nivel}</Selo> },
    );
  else
    colunas.push(
      { t: "Tributos destacados", v: (l) => l.item.icms + l.item.ipi + l.item.pis + l.item.cofins, r: (l) => moedaCurta(l.item.icms + l.item.ipi + l.item.pis + l.item.cofins), dir: true },
      { t: "Débito CBS/IBS 2027", v: (l) => debito(l.item), r: (l) => <span title="Projetado">{moedaCurta(debito(l.item))}</span>, dir: true },
    );
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi valor={inteiro(abc.length)} rotulo={forn ? "Fornecedores efetivos" : "Clientes efetivos"} cor="border-l-sky-700" />
        <Kpi valor={moedaCurta(abc.reduce((s, l) => s + l.medida, 0))} rotulo={forn ? "Compras efetivas" : "Faturamento efetivo"} cor="border-l-green-700" origem="real" />
        <Kpi valor={pctFmt(conc.top1)} rotulo={`Maior ${forn ? "fornecedor" : "cliente"}`} detalhe={abc[0]?.item.nome} cor="border-l-amber-500" />
        <Kpi valor={inteiro(conc.hhi)} rotulo="Concentração (HHI)" detalhe={rotuloHhi(conc.hhi)} cor="border-l-red-500" />
      </div>
      {forn && (
        <Secao titulo="Classificação de risco fiscal" sub="Independente da Curva ABC: risco de crédito e de informação — não presume irregularidade" ajuda="Alto: cadastro irregular na Receita, regime divergente ou regime normal sem nenhum IBS/CBS destacado. Médio: destaque parcial, Simples (crédito limitado), NCM divergente ou nota sem lançamento. Baixo: regime normal, cadastro ativo e IBS/CBS em todas as notas. Sem dados: sem regime na nota e sem consulta à Receita.">
          <div className="flex flex-wrap gap-2">
            {contRisco.map(([n, q]) => (
              <button key={n} type="button" onClick={() => setFRisco(fRisco === n ? "" : n)} className={`rounded-xl border px-4 py-2 text-left ${fRisco === n ? "border-green-600 ring-1 ring-green-600 dark:border-cyan-500" : "border-stone-200 dark:border-slate-700"}`}>
                <Selo cor={corRisco(n)}>{n === "Informações insuficientes" ? "Informações insuficientes" : `${n} risco`}</Selo>
                <span className="ml-2 text-lg font-black">{q}</span>
              </button>
            ))}
          </div>
        </Secao>
      )}
      {!forn && serie && (
        <Secao titulo="Evolução mensal do faturamento" sub="Faturamento efetivo por mês">
          <BarrasMensais meses={serie.map((s) => s.mes)} series={[{ nome: "Faturamento", cor: "bg-green-600", valores: serie.map((s) => s.vendas) }]} />
        </Secao>
      )}
      <Secao
        titulo={forn ? "Ranking de fornecedores" : "Ranking de clientes"}
        sub="Clique numa linha para abrir a ficha individual"
        acoes={
          <>
            <select className={campo} value={fClasse} onChange={(e) => setFClasse(e.target.value)}>
              <option value="">Todas as classes</option>
              <option value="A">Classe A</option>
              <option value="B">Classe B</option>
              <option value="C">Classe C</option>
            </select>
            {forn && (
              <select className={campo} value={fRegime} onChange={(e) => setFRegime(e.target.value)}>
                <option value="">Todos os regimes</option>
                <option value="normal">Regime normal</option>
                <option value="simples">Simples/MEI</option>
                <option value="desconhecido">Não identificado</option>
              </select>
            )}
            <button type="button" className={botao} onClick={excel}>
              📗 Excel
            </button>
          </>
        }
        ajuda={forn ? "Crédito 2027 = CBS/IBS projetados sobre o valor sem PIS/COFINS/IPI/ICMS (regime normal) ou a premissa de crédito do Simples, no cenário escolhido no simulador. É projeção, não crédito aproveitado." : "Débito CBS/IBS 2027 = alíquotas de 2027 sobre o faturamento de 2026 sem ICMS. Clientes do regime normal tomam esse valor como crédito."}
      >
        <Tabela linhas={linhas} colunas={colunas} busca={(l) => `${l.item.nome} ${l.item.cnpj}`} onLinha={(l) => abrir(l.item)} />
      </Secao>
    </>
  );
}

function SecaoAbc({ forn, cli, limA, limB, ps, salvar, abrir, excel, podeEditar }: { podeEditar: boolean; forn: Parceiro[]; cli: Parceiro[]; limA: number; limB: number; ps: Parametro[]; salvar: (c: Record<string, unknown>) => Promise<void>; abrir: (p: Parceiro) => void; excel: () => void }) {
  const [quem, setQuem] = useState<"fornecedor" | "cliente">("fornecedor");
  const [medida, setMedida] = useState<"valor" | "docs">("valor");
  const [a, setA] = useState(String(limA));
  const [b, setB] = useState(String(limB));
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState("");
  const lista = quem === "fornecedor" ? forn : cli;
  const linhas = useMemo(() => curvaAbc(lista, (p) => (medida === "valor" ? p.valor : p.docs), limA, limB), [lista, medida, limA, limB]);
  const res = resumoAbc(linhas);
  async function gravar() {
    const na = Number(a.replace(",", "."));
    const nb = Number(b.replace(",", "."));
    if (!(na > 0 && na < nb && nb < 100)) return setAviso("Use A < B < 100 (ex.: 80 e 95).");
    setAviso("");
    setSalvando(true);
    try {
      for (const [k, v] of [["abc_a", na], ["abc_b", nb]] as const) {
        const p = ps.find((x) => x.chave === k)!;
        await salvar({ tipo: "parametro", chave: k, valor: v, situacao: p.situacao, fonte: p.fonte, observacao: p.observacao, consultado_em: p.consultado_em });
      }
    } finally {
      setSalvando(false);
    }
  }
  return (
    <>
      <Secao
        titulo="Curva ABC"
        sub="Classe A ≈ primeiros % do acumulado, B = os próximos, C = o restante"
        acoes={
          <>
            <select className={campo} value={quem} onChange={(e) => setQuem(e.target.value as never)}>
              <option value="fornecedor">Fornecedores</option>
              <option value="cliente">Clientes</option>
            </select>
            <select className={campo} value={medida} onChange={(e) => setMedida(e.target.value as never)}>
              <option value="valor">por valor</option>
              <option value="docs">por quantidade de notas</option>
            </select>
            <button type="button" className={botao} onClick={excel}>
              📗 Excel (4 curvas)
            </button>
          </>
        }
      >
        {podeEditar && (
        <div className="mb-3 flex flex-wrap items-end gap-2 text-sm">
          <label className="flex flex-col text-xs text-stone-500">
            Limite A (%)
            <input className={`${campo} w-20`} value={a} onChange={(e) => setA(e.target.value)} />
          </label>
          <label className="flex flex-col text-xs text-stone-500">
            Limite B (%)
            <input className={`${campo} w-20`} value={b} onChange={(e) => setB(e.target.value)} />
          </label>
          <button type="button" className={botao} onClick={gravar} disabled={salvando}>
            {salvando ? "Salvando…" : "Aplicar limites"}
          </button>
          <span className="text-xs text-stone-500">Hoje: A até {limA}% · B até {limB}% · C restante</span>
          {aviso && <span className="text-xs font-bold text-red-600">{aviso}</span>}
        </div>
        )}
        <div className="mb-3 grid grid-cols-3 gap-3">
          {res.map((r) => (
            <div key={r.classe} className={`${cartao} border-l-4 ${r.classe === "A" ? "border-l-green-700" : r.classe === "B" ? "border-l-sky-600" : "border-l-stone-400"}`}>
              <p className="text-lg font-black">Classe {r.classe}</p>
              <p className="text-sm">
                {inteiro(r.qtd)} {quem === "fornecedor" ? "fornecedores" : "clientes"} ({pctFmt(r.pctQtd)})
              </p>
              <p className="text-xs text-stone-500">{medida === "valor" ? moeda(r.valor) : `${inteiro(r.valor)} notas`} · {pctFmt(r.pctValor)} do total</p>
            </div>
          ))}
        </div>
        <Pareto dados={linhas.map((l) => ({ nome: l.item.nome, participacao: l.participacao, acumulado: l.acumulado, classe: l.classe }))} limA={limA} limB={limB} rotulo={`${quem === "fornecedor" ? "fornecedores" : "clientes"} por ${medida === "valor" ? "valor" : "nº de notas"}`} />
      </Secao>
      <Secao titulo="Tabela da curva" sub="Clique para abrir a ficha">
        <Tabela
          linhas={linhas}
          busca={(l) => `${l.item.nome} ${l.item.cnpj}`}
          onLinha={(l) => abrir(l.item)}
          colunas={[
            { t: "#", v: (l) => l.posicao, r: (l) => l.posicao, dir: true },
            { t: "Nome", v: (l) => l.item.nome, r: (l) => <b>{l.item.nome}</b> },
            { t: "Classe", v: (l) => l.classe, r: (l) => <Selo cor={corClasse(l.classe)}>{l.classe}</Selo> },
            { t: medida === "valor" ? "Valor" : "Notas", v: (l) => l.medida, r: (l) => (medida === "valor" ? moeda(l.medida) : inteiro(l.medida)), dir: true },
            { t: "Part.", v: (l) => l.participacao, r: (l) => pctFmt(l.participacao, 2), dir: true },
            { t: "Acumulado", v: (l) => l.acumulado, r: (l) => pctFmt(l.acumulado), dir: true },
            { t: medida === "valor" ? "Notas" : "Valor", r: (l) => (medida === "valor" ? inteiro(l.item.docs) : moedaCurta(l.item.valor)), dir: true },
          ]}
        />
      </Secao>
    </>
  );
}

function agrupar(itens: ItemResumo[], chave: (i: ItemResumo) => string, rot: (i: ItemResumo) => string) {
  const m = new Map<string, { k: string; rot: string; vprod: number; qtd: number; docs: number; itens: number; icms: number; ipi: number; pis: number; cofins: number; cbs: number; ibs: number; parceiros: Set<string>; ncms: Set<string>; cfops: Set<string>; csts: Set<string>; ucom: string | null }>();
  for (const i of itens) {
    const k = chave(i);
    const x = m.get(k) ?? { k, rot: rot(i), vprod: 0, qtd: 0, docs: 0, itens: 0, icms: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0, parceiros: new Set(), ncms: new Set(), cfops: new Set(), csts: new Set(), ucom: i.ucom };
    x.vprod += Number(i.vprod);
    x.qtd += Number(i.qtd ?? 0);
    x.docs += Number(i.docs);
    x.itens += Number(i.itens);
    x.icms += Number(i.icms);
    x.ipi += Number(i.ipi);
    x.pis += Number(i.pis);
    x.cofins += Number(i.cofins);
    x.cbs += Number(i.cbs);
    x.ibs += Number(i.ibs);
    if (i.parceiro_nome) x.parceiros.add(i.parceiro_nome);
    if (i.ncm) x.ncms.add(i.ncm);
    if (i.cfop) x.cfops.add(i.cfop);
    for (const c of (i.csts_icms ?? "").split(",").filter(Boolean)) x.csts.add(c);
    m.set(k, x);
  }
  return [...m.values()].sort((a, b) => b.vprod - a.vprod);
}

function SecaoProdutos({ itens, drill }: { itens: ItemResumo[] | null; drill: (f: FiltroDocs) => void }) {
  const [dir, setDir] = useState<Direcao>("entrada");
  const [visao, setVisao] = useState<"produto" | "ncm">("ncm");
  const [soEfetivo, setSoEfetivo] = useState(true);
  if (!itens) return <p className="p-10 text-center text-stone-500">Carregando itens…</p>;
  const base = itens.filter((i) => i.direcao === dir && (!soEfetivo || i.efetivo));
  const grupos = visao === "ncm" ? agrupar(base, (i) => i.ncm ?? "-", (i) => i.ncm ?? "-") : agrupar(base, (i) => `${dir === "entrada" ? i.parceiro_cnpj : ""}|${i.cprod}`, (i) => i.xprod ?? i.cprod);
  const total = grupos.reduce((s, g) => s + g.vprod, 0);
  const ncmMulti = visao === "produto" ? grupos.filter((g) => g.ncms.size > 1).length : 0;
  return (
    <>
      <Secao
        titulo={`${dir === "entrada" ? "Compras" : "Vendas"} por ${visao === "ncm" ? "NCM" : "produto"}`}
        sub={`${inteiro(grupos.length)} ${visao === "ncm" ? "NCMs" : "produtos"} · ${moeda(total)} em produtos`}
        acoes={
          <>
            <select className={campo} value={dir} onChange={(e) => setDir(e.target.value as Direcao)}>
              <option value="entrada">Compras (entradas)</option>
              <option value="saida">Vendas (saídas)</option>
            </select>
            <select className={campo} value={visao} onChange={(e) => setVisao(e.target.value as never)}>
              <option value="ncm">por NCM</option>
              <option value="produto">por produto</option>
            </select>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={soEfetivo} onChange={(e) => setSoEfetivo(e.target.checked)} /> só operações efetivas
            </label>
          </>
        }
        ajuda={visao === "produto" && ncmMulti ? `${ncmMulti} produto(s) aparecem com mais de um NCM — veja a Auditoria Fiscal.` : "Clique numa linha para ver as notas. Nas compras, o produto é o código do fornecedor; nas vendas, o código da MACFAB."}
      >
        <div className="mb-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase text-stone-500">10 maiores</p>
            <BarraH itens={grupos.slice(0, 10).map((g) => ({ nome: visao === "ncm" ? `NCM ${g.rot}` : g.rot, valor: g.vprod, sub: `${pctFmt((g.vprod / Math.max(1, total)) * 100)} · ${[...g.parceiros].slice(0, 2).join(", ")}${g.parceiros.size > 2 ? "…" : ""}` }))} />
          </div>
          <div>
            <p className="mb-2 text-xs font-bold uppercase text-stone-500">Maior impacto tributário destacado</p>
            <BarraH itens={[...grupos].sort((a, b) => b.icms + b.ipi + b.pis + b.cofins - (a.icms + a.ipi + a.pis + a.cofins)).slice(0, 10).map((g) => ({ nome: visao === "ncm" ? `NCM ${g.rot}` : g.rot, valor: g.icms + g.ipi + g.pis + g.cofins, sub: `ICMS ${moedaCurta(g.icms)} · IPI ${moedaCurta(g.ipi)} · PIS/COFINS ${moedaCurta(g.pis + g.cofins)}` }))} />
          </div>
        </div>
        <Tabela
          linhas={grupos}
          busca={(g) => `${g.rot} ${[...g.ncms].join(" ")} ${[...g.parceiros].join(" ")}`}
          onLinha={(g) => drill({ titulo: visao === "ncm" ? `Notas com NCM ${g.rot}` : `Notas com ${g.rot}`, q: { direcao: dir, ...(visao === "ncm" ? { ncm: g.k } : { ncm: [...g.ncms][0] ?? "" }) } })}
          colunas={[
            { t: visao === "ncm" ? "NCM" : "Produto", v: (g) => g.rot, r: (g) => <b className="text-sm">{g.rot}</b> },
            ...(visao === "produto" ? [{ t: "NCM", r: (g: (typeof grupos)[number]) => <span className={g.ncms.size > 1 ? "font-bold text-red-600" : ""}>{[...g.ncms].join(", ")}</span> }] : []),
            { t: "Valor", v: (g) => g.vprod, r: (g) => moeda(g.vprod), dir: true },
            { t: "%", v: (g) => g.vprod, r: (g) => pctFmt((g.vprod / Math.max(1, total)) * 100), dir: true },
            { t: "Qtd", v: (g) => g.qtd, r: (g) => `${g.qtd.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} ${g.ucom ?? ""}`, dir: true },
            { t: "Notas", v: (g) => g.docs, r: (g) => inteiro(g.docs), dir: true },
            { t: dir === "entrada" ? "Fornecedores" : "Clientes", v: (g) => g.parceiros.size, r: (g) => <span className="text-xs" title={[...g.parceiros].join(", ")}>{g.parceiros.size === 1 ? [...g.parceiros][0] : `${g.parceiros.size} parceiros`}</span> },
            { t: "CFOP", r: (g) => <span className="text-xs">{[...g.cfops].slice(0, 4).join(", ")}</span> },
            { t: "ICMS", v: (g) => g.icms, r: (g) => moedaCurta(g.icms), dir: true },
            { t: "IPI", v: (g) => g.ipi, r: (g) => moedaCurta(g.ipi), dir: true },
            { t: "PIS+COFINS", v: (g) => g.pis + g.cofins, r: (g) => moedaCurta(g.pis + g.cofins), dir: true },
            { t: "CBS+IBS", v: (g) => g.cbs + g.ibs, r: (g) => moedaCurta(g.cbs + g.ibs), dir: true },
          ]}
        />
      </Secao>
    </>
  );
}

function SecaoCfop({ itens, drill }: { itens: ItemResumo[] | null; drill: (f: FiltroDocs) => void }) {
  if (!itens) return <p className="p-10 text-center text-stone-500">Carregando itens…</p>;
  const g = agrupar(itens, (i) => `${i.direcao}|${i.cfop}`, (i) => i.cfop ?? "-");
  const info = new Map(itens.map((i) => [`${i.direcao}|${i.cfop}`, i]));
  const porGrupo = new Map<string, { dir: Direcao; grupo: string; efetivo: boolean; v: number }>();
  for (const i of itens) {
    const k = `${i.direcao}|${i.grupo}`;
    const x = porGrupo.get(k) ?? { dir: i.direcao, grupo: i.grupo, efetivo: i.efetivo, v: 0 };
    x.v += Number(i.vprod);
    porGrupo.set(k, x);
  }
  return (
    <>
      <Secao titulo="Operações por tipo (classificação pelo CFOP)" sub="Remessas, retornos, devoluções e transferências não contam como compra ou faturamento" ajuda="Entradas usam o CFOP informado pelo fornecedor na nota dele (5xxx/6xxx); saídas, o CFOP da MACFAB.">
        <div className="grid gap-4 md:grid-cols-2">
          {(["entrada", "saida"] as const).map((d) => (
            <div key={d}>
              <p className="mb-2 text-xs font-bold uppercase text-stone-500">{d === "entrada" ? "Entradas" : "Saídas"}</p>
              <ul className="flex flex-col gap-1 text-sm">
                {[...porGrupo.values()]
                  .filter((x) => x.dir === d)
                  .sort((a, b) => b.v - a.v)
                  .map((x) => (
                    <li key={x.grupo}>
                      <button type="button" className="flex w-full justify-between gap-2 rounded px-1 py-0.5 hover:bg-stone-100 dark:hover:bg-slate-800" onClick={() => drill({ titulo: rotuloGrupo(x.grupo, d), q: { direcao: d, grupo: x.grupo } })}>
                        <span>
                          {rotuloGrupo(x.grupo, d)} {x.efetivo ? <Selo cor="verde">efetivo</Selo> : <Selo>não conta</Selo>}
                        </span>
                        <span className="tabular-nums">{moeda(x.v)}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </div>
      </Secao>
      <Secao titulo="CFOPs utilizados" sub="Clique para ver as notas">
        <Tabela
          linhas={g}
          busca={(x) => x.rot}
          onLinha={(x) => drill({ titulo: `Notas com CFOP ${x.rot}`, q: { direcao: x.k.split("|")[0], cfop: x.rot } })}
          colunas={[
            { t: "Direção", r: (x) => (x.k.startsWith("entrada") ? "Entrada" : "Saída") },
            { t: "CFOP", v: (x) => x.rot, r: (x) => <b>{x.rot}</b> },
            { t: "Operação", r: (x) => rotuloGrupo(info.get(x.k)?.grupo ?? "outros", (x.k.split("|")[0] as Direcao) ?? "entrada") },
            { t: "Valor", v: (x) => x.vprod, r: (x) => moeda(x.vprod), dir: true },
            { t: "Notas", v: (x) => x.docs, r: (x) => inteiro(x.docs), dir: true },
            { t: "ICMS", v: (x) => x.icms, r: (x) => moedaCurta(x.icms), dir: true },
            { t: "IPI", v: (x) => x.ipi, r: (x) => moedaCurta(x.ipi), dir: true },
            { t: "PIS+COFINS", v: (x) => x.pis + x.cofins, r: (x) => moedaCurta(x.pis + x.cofins), dir: true },
            { t: "CBS+IBS", v: (x) => x.cbs + x.ibs, r: (x) => moedaCurta(x.cbs + x.ibs), dir: true },
            { t: "CST ICMS", r: (x) => <span className="text-xs">{[...x.csts].join(", ")}</span> },
          ]}
        />
      </Secao>
    </>
  );
}

function SecaoTributaria({ t, itens, ps }: { t: ReturnType<typeof totais>; itens: ItemResumo[] | null; ps: Parametro[] }) {
  const linhas = (["icms", "st", "ipi", "pis", "cofins", "cbs", "ibs"] as const).map((k) => ({
    k,
    nome: { icms: "ICMS", st: "ICMS-ST", ipi: "IPI", pis: "PIS", cofins: "COFINS", cbs: "CBS (teste 2026)", ibs: "IBS (teste 2026)" }[k],
    compras: t.tribCompras[k],
    vendas: t.trib[k],
  }));
  const icmsCst = itens ? agrupar(itens.filter((i) => i.direcao === "saida" && i.efetivo), (i) => i.csts_icms ?? "-", (i) => i.csts_icms ?? "-") : [];
  const reg = ps.find((p) => p.chave === "macfab_pis_cofins");
  return (
    <>
      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">
        <b>Destacado ≠ recolhido ≠ crédito aproveitado.</b> Os valores abaixo são os informados nos XMLs. O tributo efetivamente recolhido e os créditos aproveitados dependem da apuração do escritório.
      </div>
      <Secao titulo="Tributos destacados em 2026 (operações efetivas)">
        <Tabela
          linhas={linhas}
          colunas={[
            { t: "Tributo", r: (l) => <b>{l.nome}</b> },
            { t: "Nas compras", v: (l) => l.compras, r: (l) => moeda(l.compras), dir: true },
            { t: "% compras", r: (l) => pctFmt((l.compras / Math.max(1, t.compras)) * 100, 2), dir: true },
            { t: "Nas vendas", v: (l) => l.vendas, r: (l) => moeda(l.vendas), dir: true },
            { t: "% vendas", r: (l) => pctFmt((l.vendas / Math.max(1, t.vendas)) * 100, 2), dir: true },
          ]}
        />
      </Secao>
      {reg && (
        <Secao titulo="Regime de PIS/COFINS detectado nas notas da MACFAB" sub={reg.fonte ?? ""}>
          <p className="text-sm">
            <Selo cor={corSituacao(reg.situacao)}>{rotSituacao(reg.situacao)}</Selo> {reg.valor_texto}
          </p>
          <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">{reg.observacao}</p>
        </Secao>
      )}
      <Secao titulo="ICMS nas vendas por CST/CSOSN" sub="Combinações de CST encontradas nos itens vendidos">
        {!itens ? (
          <p className="text-sm text-stone-500">Carregando…</p>
        ) : (
          <Tabela
            linhas={icmsCst}
            colunas={[
              { t: "CST ICMS", r: (g) => <b>{g.rot}</b> },
              { t: "Valor dos produtos", v: (g) => g.vprod, r: (g) => moeda(g.vprod), dir: true },
              { t: "ICMS", v: (g) => g.icms, r: (g) => moeda(g.icms), dir: true },
              { t: "Carga ICMS", r: (g) => pctFmt((g.icms / Math.max(1, g.vprod)) * 100, 2), dir: true },
              { t: "NCMs", r: (g) => inteiro(g.ncms.size), dir: true },
              { t: "CFOPs", r: (g) => <span className="text-xs">{[...g.cfops].join(", ")}</span> },
            ]}
          />
        )}
      </Secao>
    </>
  );
}

function SecaoReforma({ ps, editar, cumulativa, a27 }: { ps: Parametro[]; editar: (p: Parametro) => void; cumulativa: boolean; a27: ReturnType<typeof aliquotas2027> }) {
  const grupos: [string, string, string][] = [
    ["legislacao", "Regras legais de 2027", "Cada regra com fonte, data da consulta, vigência e situação. Atualize aqui quando sair a resolução do Senado ou nova regulamentação — o código não precisa mudar."],
    ["empresa", "Dados da MACFAB", "Informações detectadas nos XMLs que mudam a simulação."],
    ["premissa", "Premissas da simulação", "Hipóteses editáveis por cenário. Não são regra legal."],
    ["configuracao", "Configurações", "Parâmetros das análises."],
  ];
  const linhaTempo: [string, string][] = [
    ["2026", "Ano de teste: CBS 0,9% e IBS 0,1% destacados nas notas, compensáveis. PIS/COFINS/ICMS/IPI seguem normais."],
    ["2027", `CBS integral (${pctFmt(a27.cbs)}${a27.provisorio ? ", provisório" : ""}), PIS/COFINS extintos, IPI zero (exceto ZFM), IBS ${pctFmt(a27.ibs)}. ICMS e ISS seguem.`],
    ["2028", "Igual a 2027 (IBS 0,1%)."],
    ["2029–2032", "ICMS e ISS reduzidos gradualmente; IBS sobe na mesma proporção."],
    ["2033", "Fim do ICMS e do ISS; IBS e CBS integrais."],
  ];
  return (
    <>
      <Secao titulo="Reforma Tributária — o que muda em 2027" sub="Cronograma de transição (EC 132/2023 e LC 214/2025)">
        <ol className="relative ml-3 border-l-2 border-green-700 dark:border-cyan-600">
          {linhaTempo.map(([ano, txt]) => (
            <li key={ano} className="mb-3 ml-4">
              <span className="absolute -left-[7px] mt-1 h-3 w-3 rounded-full bg-green-700 dark:bg-cyan-600" />
              <b className={ano === "2027" ? "text-green-700 dark:text-cyan-400" : ""}>{ano}</b> <span className="text-sm text-stone-700 dark:text-slate-300">— {txt}</span>
            </li>
          ))}
        </ol>
        {cumulativa && (
          <div className="mt-3 rounded-lg border border-violet-300 bg-violet-50 p-3 text-sm text-violet-900 dark:border-violet-700 dark:bg-violet-950/30 dark:text-violet-200">
            <b>Ponto central para a MACFAB:</b> as notas indicam PIS/COFINS cumulativos (Lucro Presumido) — hoje sem crédito nas compras. Em 2027 a CBS é não cumulativa para todos os regimes (exceto Simples): a MACFAB passa a debitar {pctFmt(a27.cbs)} nas vendas e a tomar crédito da CBS/IBS destacada nas compras. Confirmar o regime com o escritório.
          </div>
        )}
      </Secao>
      {grupos.map(([g, tit, sub]) => {
        const l = ps.filter((p) => p.grupo === g);
        if (!l.length) return null;
        return (
          <Secao key={g} titulo={tit} sub={sub}>
            <Tabela
              linhas={l}
              onLinha={editar}
              colunas={[
                { t: "Regra / premissa", r: (p) => <b className="text-sm">{p.descricao}</b> },
                { t: "Valor", r: (p) => (p.valor != null ? <b className="whitespace-nowrap">{String(p.valor).replace(".", ",")} {p.unidade}</b> : <span className="text-xs">{p.valor_texto}</span>) },
                { t: "Situação", r: (p) => <Selo cor={corSituacao(p.situacao)}>{rotSituacao(p.situacao)}</Selo> },
                { t: "Vigência", r: (p) => (p.vigencia_inicio ? `${dia(p.vigencia_inicio)}${p.vigencia_fim ? ` a ${dia(p.vigencia_fim)}` : " em diante"}` : "—") },
                {
                  t: "Fonte",
                  r: (p) => (
                    <span className="text-xs">
                      {p.url ? (
                        <a href={p.url} target="_blank" rel="noreferrer" className="text-green-700 underline dark:text-cyan-400" onClick={(e) => e.stopPropagation()}>
                          {p.fonte}
                        </a>
                      ) : (
                        p.fonte
                      )}
                      {p.consultado_em && <span className="block text-stone-500">consulta {dia(p.consultado_em)}</span>}
                    </span>
                  ),
                },
                { t: "Obs.", r: (p) => <span className="text-xs text-stone-500 dark:text-slate-400">{p.observacao}</span> },
              ]}
            />
          </Secao>
        );
      })}
      <p className="text-xs text-stone-500 dark:text-slate-400">Clique numa linha para editar. Cada alteração registra quem mudou e quando.</p>
    </>
  );
}

function SecaoSimulador({
  sims,
  cenario,
  setCenario,
  anualizar,
  setAnualizar,
  ps,
  editar,
  meses,
  pdf,
  excel,
  baseSim,
}: {
  sims: Record<Cenario, ReturnType<typeof simular>>;
  cenario: Cenario;
  setCenario: (c: Cenario) => void;
  anualizar: boolean;
  setAnualizar: (b: boolean) => void;
  ps: Parametro[];
  editar: (p: Parametro) => void;
  meses: number;
  pdf: () => void;
  excel: () => void;
  baseSim: ReturnType<typeof baseSimulacao>;
}) {
  const s = sims[cenario];
  const a = aliquotas2027(ps);
  const linhas: [string, number | null, (x: ReturnType<typeof simular>) => number, boolean?][] = [
    ["Débito nas vendas (PIS/COFINS → CBS/IBS)", s.hist.debitoPisCofins, (x) => x.proj.debitoCbs + x.proj.debitoIbs],
    ["Crédito nas compras (PIS/COFINS → CBS/IBS)", s.hist.creditoPisCofins, (x) => x.proj.creditoCbsIbs],
    ["   · de fornecedores do regime normal", null, (x) => x.proj.creditoNormal],
    ["   · de fornecedores do Simples", null, (x) => x.proj.creditoSimples],
    ["IPI líquido (vendas − compras)", Math.max(0, s.hist.ipiVendas - s.hist.ipiCompras), () => 0],
    ["Carga federal sobre consumo", s.hist.cargaFederal, (x) => x.proj.cargaFederal, true],
    ["Custo de aquisição (bruto)", s.hist.custoAquisicao, (x) => x.proj.custoAquisicao],
    ["Créditos na aquisição (ICMS, IPI, PIS/COFINS → ICMS, CBS/IBS)", s.hist.creditosAquisicao, (x) => x.proj.creditosAquisicao],
    ["Custo líquido após créditos", s.hist.custoLiquido, (x) => x.proj.custoLiquido, true],
    ["Impacto na carga federal", null, (x) => x.impacto.cargaFederal, true],
    ["Impacto no custo líquido", null, (x) => x.impacto.custoLiquido],
    ["Impacto na margem — preço líquido de tributos mantido", null, (x) => x.impacto.margemPrecoLiquido, true],
    ["Impacto na margem — preço bruto mantido (MACFAB absorve)", null, (x) => x.impacto.margemPrecoBruto, true],
    ["CBS/IBS líquida a recolher por mês", null, (x) => x.proj.cbsMensalLiquida],
    ["Caixa: antecipação pelo split payment (efeito único)", null, (x) => x.proj.caixaSplit],
  ];
  const prem = ps.filter((p) => p.grupo === "premissa");
  return (
    <>
      <Secao
        titulo="Simulador tributário 2026 x 2027"
        sub={`As mesmas operações efetivas de 2026 (${meses} meses completos) com as regras de 2027 · CBS ${pctFmt(a.cbs)}${a.provisorio ? " (provisório)" : ""} + IBS ${pctFmt(a.ibs)}`}
        acoes={
          <>
            <label className="flex items-center gap-1 text-sm">
              <input type="checkbox" checked={anualizar} onChange={(e) => setAnualizar(e.target.checked)} /> anualizar (×12/{meses})
            </label>
            <button type="button" className={botaoPrimario} onClick={pdf}>
              ⚖️ PDF
            </button>
            <button type="button" className={botao} onClick={excel}>
              📗 Excel
            </button>
          </>
        }
        ajuda="2026 = destacado nas notas (REAL). 2027 = projeção (PROJETADO): preço dos fornecedores sem PIS/COFINS/IPI mantido e CBS/IBS por fora; base do débito = venda sem ICMS. A margem é medida sobre o faturamento (sem custo de produção)."
      >
        <div className="mb-3 flex flex-wrap gap-2">
          {CENARIOS.map((c) => (
            <button key={c} type="button" onClick={() => setCenario(c)} className={`rounded-xl border px-4 py-2 text-left text-sm ${cenario === c ? "border-green-600 bg-green-50 font-bold ring-1 ring-green-600 dark:border-cyan-500 dark:bg-cyan-500/10" : "border-stone-200 dark:border-slate-700"}`}>
              <span className="capitalize">{c}</span>
              <span className={`block text-lg font-black ${sims[c].impacto.cargaFederal > 0 ? "text-red-600" : "text-green-700"}`}>{moedaCurta(sims[c].impacto.cargaFederal)}</span>
              <span className="text-[11px] text-stone-500">variação da carga federal</span>
            </button>
          ))}
        </div>
        <div className="overflow-auto rounded-lg border border-stone-200 dark:border-slate-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-stone-100 text-xs uppercase text-stone-600 dark:bg-slate-800 dark:text-slate-300">
                <th className="px-3 py-2 text-left">Indicador</th>
                <th className="px-3 py-2 text-right">
                  2026 <Origem tipo="real" />
                </th>
                {CENARIOS.map((c) => (
                  <th key={c} className={`px-3 py-2 text-right ${c === cenario ? "bg-green-100 dark:bg-cyan-500/10" : ""}`}>
                    2027 {c} <Origem tipo="projetado" />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {linhas.map(([rot, hist, f, neg]) => (
                <tr key={rot} className={`border-t border-stone-100 dark:border-slate-800 ${neg ? "font-bold" : ""}`}>
                  <td className="whitespace-pre px-3 py-1.5">{rot}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{hist == null ? "—" : moeda(hist)}</td>
                  {CENARIOS.map((c) => (
                    <td key={c} className={`px-3 py-1.5 text-right tabular-nums ${c === cenario ? "bg-green-50 dark:bg-cyan-500/5" : ""}`}>
                      {moeda(f(sims[c]))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-stone-500 dark:text-slate-400">
          Impacto em % do faturamento (cenário {cenario}): carga {pctFmt(s.impacto.cargaPctVendas, 2)} · margem com preço líquido {pctFmt(s.impacto.margemPrecoLiquidoPct, 2)} · margem com preço bruto {pctFmt(s.impacto.margemPrecoBrutoPct, 2)}. Compras: regime normal {moedaCurta(baseSim.comprasNormal.total)}, Simples {moedaCurta(baseSim.comprasSimples.total)}, não identificado {moedaCurta(baseSim.comprasDesconhecido.total)}.
        </p>
      </Secao>
      <Secao titulo="Premissas (editáveis)" sub="Clique para alterar — a simulação recalcula na hora">
        <div className="grid gap-2 md:grid-cols-3">
          {CENARIOS.map((c) => (
            <div key={c} className="rounded-xl border border-stone-200 p-3 dark:border-slate-700">
              <p className="mb-1 font-bold capitalize">{c}</p>
              {prem
                .filter((p) => p.chave.endsWith(`_${c}`))
                .map((p) => (
                  <button key={p.chave} type="button" onClick={() => editar(p)} className="flex w-full justify-between gap-2 border-t border-stone-100 py-1 text-left text-xs hover:bg-stone-50 dark:border-slate-800 dark:hover:bg-slate-800">
                    <span>{p.descricao.replace(/ — (otimista|realista|conservador)$/, "")}</span>
                    <b className="whitespace-nowrap">
                      {String(p.valor).replace(".", ",")} {p.unidade}
                    </b>
                  </button>
                ))}
            </div>
          ))}
        </div>
      </Secao>
    </>
  );
}

function SecaoAuditoria({ alertas, tratativas, editar, drill, excel, cobertura }: { alertas: Alerta[]; tratativas: Map<string, Tratativa>; editar: (a: Alerta) => void; drill: (f: FiltroDocs) => void; excel: () => void; cobertura: CoberturaLinha[] }) {
  const [fTipo, setFTipo] = useState("");
  const [fPrior, setFPrior] = useState("");
  const [fStatus, setFStatus] = useState("aberto");
  const [fArea, setFArea] = useState("");
  const tipos = [...new Map(alertas.map((a) => [a.tipo, a.titulo])).entries()];
  const lista = alertas.filter(
    (a) => (!fTipo || a.tipo === fTipo) && (!fPrior || a.prioridade === fPrior) && (!fArea || (tratativas.get(a.id)?.responsavel ?? a.responsavel) === fArea) && (!fStatus || (tratativas.get(a.id)?.status ?? "aberto") === fStatus),
  );
  const resumo = tipos.map(([k, tit]) => {
    const l = alertas.filter((a) => a.tipo === k);
    return { k, tit, q: l.length, v: l.reduce((s, a) => s + a.valor, 0), imp: l.reduce((s, a) => s + a.impacto, 0), alta: l.filter((a) => a.prioridade === "Alta").length };
  });
  return (
    <>
      <Secao titulo="Auditoria fiscal inteligente" sub="Regras automáticas sobre os XMLs de 2026 e as notas do Sectra — indícios para revisão, não conclusão de irregularidade" acoes={<button type="button" className={botao} onClick={excel}>📗 Excel</button>}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {resumo
            .sort((a, b) => b.alta - a.alta || b.q - a.q)
            .map((r) => (
              <button key={r.k} type="button" onClick={() => setFTipo(fTipo === r.k ? "" : r.k)} className={`rounded-xl border p-3 text-left ${fTipo === r.k ? "border-green-600 ring-1 ring-green-600 dark:border-cyan-500" : "border-stone-200 dark:border-slate-700"}`}>
                <p className="text-sm font-bold">{r.tit}</p>
                <p className="text-xs text-stone-500">
                  {inteiro(r.q)} ocorrência(s){r.alta ? ` · ${r.alta} alta(s)` : ""} · {moedaCurta(r.v)} em notas{r.imp ? ` · crédito em risco ≈ ${moedaCurta(r.imp)}` : ""}
                </p>
              </button>
            ))}
        </div>
      </Secao>
      <Secao
        titulo="Alertas"
        sub={`${inteiro(lista.length)} de ${inteiro(alertas.length)} · clique para registrar a tratativa`}
        acoes={
          <>
            <select className={campo} value={fPrior} onChange={(e) => setFPrior(e.target.value)}>
              <option value="">Todas as prioridades</option>
              <option>Alta</option>
              <option>Média</option>
              <option>Baixa</option>
            </select>
            <select className={campo} value={fArea} onChange={(e) => setFArea(e.target.value)}>
              <option value="">Todas as áreas</option>
              {AREAS.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            <select className={campo} value={fStatus} onChange={(e) => setFStatus(e.target.value)}>
              <option value="">Todos os status</option>
              {STATUS_ALERTA.map((s) => (
                <option key={s.valor} value={s.valor}>
                  {s.rotulo}
                </option>
              ))}
            </select>
          </>
        }
      >
        <Tabela
          linhas={lista}
          busca={(a) => `${a.titulo} ${a.descricao} ${a.parceiro ?? ""} ${a.chave ?? ""}`}
          onLinha={editar}
          colunas={[
            { t: "Prior.", v: (a) => ({ Alta: 0, Média: 1, Baixa: 2 })[a.prioridade], r: (a) => <Selo cor={corPrioridade(a.prioridade)}>{a.prioridade}</Selo> },
            { t: "Alerta", v: (a) => a.titulo, r: (a) => (<><b className="text-sm">{a.titulo}</b><span className="block text-xs text-stone-600 dark:text-slate-400">{a.descricao}</span></>) },
            {
              t: "Nota",
              r: (a) =>
                a.chave ? (
                  <button type="button" className="font-mono text-[10px] text-green-700 underline dark:text-cyan-400" onClick={(e) => (e.stopPropagation(), drill({ titulo: "Documento do alerta", q: { chaves: a.chave! } }))}>
                    …{a.chave.slice(25, 34)}
                  </button>
                ) : (
                  "—"
                ),
            },
            { t: "Parceiro", v: (a) => a.parceiro ?? "", r: (a) => <span className="text-xs">{a.parceiro ?? "—"}</span> },
            { t: "Valor", v: (a) => a.valor, r: (a) => moedaCurta(a.valor), dir: true },
            { t: "Impacto", v: (a) => a.impacto, r: (a) => <span title={a.impactoTexto}>{a.impacto ? moedaCurta(a.impacto) : <span className="text-xs text-stone-500">{a.impactoTexto}</span>}</span>, dir: true },
            { t: "Recomendação", r: (a) => <span className="text-xs">{a.recomendacao}</span> },
            { t: "Responsável", r: (a) => tratativas.get(a.id)?.responsavel ?? a.responsavel },
            { t: "Status", r: (a) => <Selo cor={({ resolvido: "verde", em_analise: "azul", descartado: "cinza" } as Record<string, string>)[tratativas.get(a.id)?.status ?? ""] ?? "vermelho"}>{STATUS_ALERTA.find((s) => s.valor === (tratativas.get(a.id)?.status ?? "aberto"))?.rotulo}</Selo> },
          ]}
        />
      </Secao>
      <Cobertura cobertura={cobertura} />
    </>
  );
}

// =====================================================================================
// Modais
// =====================================================================================

function ModalDocs({ filtro, fechar }: { filtro: FiltroDocs; fechar: () => void }) {
  const [docs, setDocs] = useState<DocFiscal[] | null>(null);
  const [total, setTotal] = useState(0);
  const [erro, setErro] = useState("");
  useEffect(() => {
    const q = new URLSearchParams({ docs: "1", ...filtro.q });
    api<{ documentos: DocFiscal[]; total: number }>(`/api/fiscal?${q}`)
      .then((r) => (setDocs(r.documentos), setTotal(r.total)))
      .catch((e: Error) => setErro(e.message));
  }, [filtro]);
  const soma = (docs ?? []).filter((d) => !d.cancelada).reduce((s, d) => s + Number(d.vlr_total), 0);
  return (
    <Modal titulo={filtro.titulo} sub="Documentos fiscais que originaram o número (rastreabilidade)" fechar={fechar} largo>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
      {!docs && !erro && <p className="text-sm text-stone-500">Carregando…</p>}
      {docs && (
        <>
          <p className="mb-2 text-sm">
            <b>{inteiro(docs.length)}</b> documento(s){total > docs.length ? ` (mostrando ${docs.length} de ${total})` : ""} · soma {moeda(soma)} (sem canceladas)
          </p>
          <Tabela
            linhas={docs}
            busca={(d) => `${d.numero} ${d.parceiro_nome} ${d.chave} ${d.cfop_principal}`}
            colunas={[
              { t: "Emissão", v: (d) => d.dt_emissao ?? "", r: (d) => dia(d.dt_emissao) },
              { t: "Nº", v: (d) => Number(d.numero), r: (d) => d.numero },
              { t: "Operação", r: (d) => <span className="text-xs">{rotuloGrupo(d.grupo, d.direcao)}</span> },
              { t: "Parceiro", v: (d) => d.parceiro_nome ?? "", r: (d) => (<><span className="text-sm">{d.parceiro_nome}</span><span className="block text-[10px] text-stone-500">{cnpjFmt(d.parceiro_cnpj)}</span></>) },
              { t: "CFOP", r: (d) => d.cfop_principal },
              { t: "Valor", v: (d) => Number(d.vlr_total), r: (d) => moeda(d.vlr_total), dir: true },
              { t: "ICMS", v: (d) => Number(d.vlr_icms), r: (d) => moedaCurta(Number(d.vlr_icms ?? 0)), dir: true },
              { t: "IPI", v: (d) => Number(d.vlr_ipi), r: (d) => moedaCurta(Number(d.vlr_ipi ?? 0)), dir: true },
              { t: "PIS+COF.", v: (d) => Number(d.vlr_pis) + Number(d.vlr_cofins), r: (d) => moedaCurta(Number(d.vlr_pis ?? 0) + Number(d.vlr_cofins ?? 0)), dir: true },
              { t: "CBS+IBS", v: (d) => Number(d.vlr_cbs) + Number(d.vlr_ibs), r: (d) => (d.tem_ibscbs ? moedaCurta(Number(d.vlr_cbs ?? 0) + Number(d.vlr_ibs ?? 0)) : <Selo cor="ambar">sem grupo</Selo>), dir: true },
              { t: "Situação", r: (d) => (d.cancelada ? <Selo cor="vermelho" title={d.cancelada_fonte ?? ""}>cancelada</Selo> : <Selo cor="verde">autorizada</Selo>) },
              { t: "Chave", r: (d) => <span className="font-mono text-[10px] text-stone-500">{d.chave}</span> },
            ]}
          />
        </>
      )}
    </Modal>
  );
}

function ModalFicha({ p, info, fechar, pdf, gerando, drill }: { p: Parceiro; info: ReturnType<PaginaFiscalInfo>; fechar: () => void; pdf: () => void; gerando: boolean; drill: (f: FiltroDocs) => void }) {
  const forn = p.direcao === "entrada";
  return (
    <Modal titulo={p.nome} sub={`${forn ? "Fornecedor" : "Cliente"} · ${cnpjFmt(p.cnpj)} · ${p.uf ?? ""}`} fechar={fechar} largo>
      <div className="mb-3 flex flex-wrap gap-2">
        <button type="button" className={botaoPrimario} onClick={pdf} disabled={gerando}>
          {gerando ? "Gerando…" : "📄 PDF da ficha"}
        </button>
        <button type="button" className={botao} onClick={() => drill({ titulo: `Notas de ${p.nome}`, q: { parceiro: p.cnpj } })}>
          🔎 Ver as notas
        </button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi valor={moedaCurta(p.valor)} rotulo={forn ? "Comprado em 2026" : "Faturado em 2026"} detalhe={`${inteiro(p.docs)} notas · ticket ${moedaCurta(p.valor / Math.max(1, p.docs))}`} cor="border-l-sky-700" origem="real" />
        <Kpi valor={`${info.classe} · ${info.posicao}º`} rotulo="Curva ABC" detalhe={`${pctFmt(info.participacao)} do total`} cor="border-l-green-700" />
        <Kpi valor={`${p.meses.length}/12`} rotulo="Frequência" detalhe="meses com operação" cor="border-l-amber-500" />
        {forn ? (
          <Kpi valor={info.risco?.nivel === "Informações insuficientes" ? "Sem dados" : (info.risco?.nivel ?? "—")} rotulo="Risco fiscal" detalhe={`qualidade da informação ${info.risco?.qualidade ?? 0}/100`} cor="border-l-red-500" />
        ) : (
          <Kpi valor={moedaCurta(info.debito2027)} rotulo="Débito CBS/IBS 2027" detalhe="sobre este faturamento" cor="border-l-violet-600" origem="projetado" />
        )}
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-2 text-sm">
          <p>
            <b>Regime:</b> {info.regime}
          </p>
          <p>
            <b>Notas com IBS/CBS:</b> {p.docs_ibscbs} de {p.docs}
          </p>
          <p>
            <b>Tributos destacados:</b> ICMS {moeda(p.icms)} · IPI {moeda(p.ipi)} · PIS {moeda(p.pis)} · COFINS {moeda(p.cofins)} · CBS {moeda(p.cbs)} · IBS {moeda(p.ibs)}
          </p>
          {forn && (
            <p>
              <b>Crédito potencial CBS/IBS 2027:</b> {moeda(info.credito2027)} <Origem tipo="projetado" />
            </p>
          )}
          <p>
            <b>Operações:</b> {Object.entries(p.grupos).map(([g, v]) => `${rotuloGrupo(g, p.direcao)} ${moedaCurta(v)}`).join(" · ")}
          </p>
          {info.risco && (
            <div>
              <b>Pontos de atenção para 2027:</b>
              <ul className="ml-5 list-disc text-stone-700 dark:text-slate-300">
                {info.risco.motivos.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <div>
          <BarrasMensais meses={p.meses} series={[{ nome: forn ? "Compras" : "Faturamento", cor: forn ? "bg-sky-700" : "bg-green-600", valores: p.meses.map((m) => p.por_mes[m]) }]} />
        </div>
      </div>
      {!!info.produtos.length && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-bold uppercase text-stone-500">Principais produtos</p>
          <Tabela linhas={info.produtos.slice(0, 30)} porPagina={10} colunas={[{ t: "Produto", r: (x) => x.nome }, { t: "NCM", r: (x) => x.ncm ?? "—" }, { t: "Valor", r: (x) => moeda(x.valor), dir: true }]} />
        </div>
      )}
      {!!info.alertas.length && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-bold uppercase text-stone-500">Alertas da auditoria ({info.alertas.length})</p>
          <Tabela linhas={info.alertas} porPagina={10} colunas={[{ t: "Prior.", r: (a) => <Selo cor={corPrioridade(a.prioridade)}>{a.prioridade}</Selo> }, { t: "Alerta", r: (a) => a.titulo }, { t: "Detalhe", r: (a) => <span className="text-xs">{a.descricao}</span> }]} />
        </div>
      )}
      <p className="mt-3 text-xs text-stone-500 dark:text-slate-400">A classificação de risco aponta necessidade de revisão de informação — não presume inadimplência ou irregularidade.</p>
    </Modal>
  );
}
type PaginaFiscalInfo = (p: Parceiro) => {
  classe: string;
  posicao: number;
  participacao: number;
  regime: string;
  risco?: { nivel: import("@/lib/fiscal").NivelRisco; motivos: string[]; qualidade: number };
  alertas: Alerta[];
  produtos: { nome: string; ncm: string | null; valor: number }[];
  credito2027: number;
  debito2027: number;
};

function ModalParametro({ p, fechar, salvar }: { p: Parametro; fechar: () => void; salvar: (c: Record<string, unknown>) => Promise<void> }) {
  const [f, setF] = useState({
    valor: p.valor == null ? "" : String(p.valor).replace(".", ","),
    valor_texto: p.valor_texto ?? "",
    situacao: p.situacao,
    fonte: p.fonte ?? "",
    url: p.url ?? "",
    consultado_em: p.consultado_em ?? new Date().toISOString().slice(0, 10),
    vigencia_inicio: p.vigencia_inicio ?? "",
    vigencia_fim: p.vigencia_fim ?? "",
    observacao: p.observacao ?? "",
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal titulo={p.descricao} sub={`Parâmetro ${p.chave}${p.atualizado_por ? ` · última alteração por ${p.atualizado_por.split("@")[0]} em ${dia(p.atualizado_em)}` : ""}`} fechar={fechar}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col text-xs text-stone-500">
          Valor {p.unidade ? `(${p.unidade})` : ""}
          <input className={campo} value={f.valor} onChange={set("valor")} placeholder="vazio = só texto" />
        </label>
        <label className="flex flex-col text-xs text-stone-500">
          Situação
          <select className={campo} value={f.situacao} onChange={set("situacao")}>
            <option value="vigente">Vigente (texto legal publicado)</option>
            <option value="provisorio">Provisório (ato pendente)</option>
            <option value="a_confirmar">A confirmar</option>
            <option value="premissa">Premissa</option>
          </select>
        </label>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-2">
          Texto da regra
          <input className={campo} value={f.valor_texto} onChange={set("valor_texto")} />
        </label>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-2">
          Fonte
          <input className={campo} value={f.fonte} onChange={set("fonte")} />
        </label>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-2">
          Link da fonte
          <input className={campo} value={f.url} onChange={set("url")} placeholder="https://" />
        </label>
        <label className="flex flex-col text-xs text-stone-500">
          Data da consulta
          <input type="date" className={campo} value={f.consultado_em} onChange={set("consultado_em")} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col text-xs text-stone-500">
            Vigência de
            <input type="date" className={campo} value={f.vigencia_inicio} onChange={set("vigencia_inicio")} />
          </label>
          <label className="flex flex-col text-xs text-stone-500">
            até
            <input type="date" className={campo} value={f.vigencia_fim} onChange={set("vigencia_fim")} />
          </label>
        </div>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-2">
          Observação
          <textarea className={campo} rows={2} value={f.observacao} onChange={set("observacao")} />
        </label>
      </div>
      {erro && <p className="mt-2 text-sm text-red-600">{erro}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={botao} onClick={fechar}>
          Cancelar
        </button>
        <button
          type="button"
          className={botaoPrimario}
          disabled={salvando}
          onClick={async () => {
            setSalvando(true);
            setErro("");
            try {
              await salvar({ chave: p.chave, ...f, valor: f.valor.trim() === "" ? null : Number(f.valor.replace(/\./g, "").replace(",", ".")) });
            } catch (e) {
              setErro((e as Error).message);
              setSalvando(false);
            }
          }}
        >
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </Modal>
  );
}

function ModalTratativa({ a, t, fechar, salvar, drill }: { a: Alerta; t?: Tratativa; fechar: () => void; salvar: (c: Record<string, unknown>) => Promise<void>; drill: (f: FiltroDocs) => void }) {
  const [status, setStatus] = useState<string>(t?.status ?? "aberto");
  const [resp, setResp] = useState(t?.responsavel ?? a.responsavel);
  const [obs, setObs] = useState(t?.observacao ?? "");
  const [salvando, setSalvando] = useState(false);
  return (
    <Modal titulo={a.titulo} sub={`Prioridade ${a.prioridade.toLowerCase()}${a.validacaoContabil ? " · depende de validação contábil" : ""}`} fechar={fechar}>
      <p className="text-sm">{a.descricao}</p>
      <p className="mt-1 text-sm">
        <b>Parceiro:</b> {a.parceiro ?? "—"} {a.parceiro_cnpj ? `(${cnpjFmt(a.parceiro_cnpj)})` : ""} · <b>Valor:</b> {moeda(a.valor)}
        {a.impacto ? (
          <>
            {" "}
            · <b>Impacto potencial:</b> {moeda(a.impacto)} ({a.impactoTexto})
          </>
        ) : null}
      </p>
      {a.chave && (
        <button type="button" className="mt-1 font-mono text-xs text-green-700 underline dark:text-cyan-400" onClick={() => drill({ titulo: "Documento do alerta", q: { chaves: a.chave! } })}>
          {a.chave}
        </button>
      )}
      <p className="mt-2 rounded-lg bg-green-50 p-2 text-sm text-green-900 dark:bg-green-500/10 dark:text-green-200">
        <b>Recomendação:</b> {a.recomendacao}
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col text-xs text-stone-500">
          Status
          <select className={campo} value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUS_ALERTA.map((s) => (
              <option key={s.valor} value={s.valor}>
                {s.rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-stone-500">
          Responsável
          <input className={campo} value={resp} onChange={(e) => setResp(e.target.value)} list="areas-fiscal" />
          <datalist id="areas-fiscal">
            {AREAS.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
        </label>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-2">
          Observação da tratativa
          <textarea className={campo} rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>
      </div>
      {t?.atualizado_por && <p className="mt-1 text-xs text-stone-500">Última atualização: {t.atualizado_por.split("@")[0]} em {dia(t.atualizado_em)}</p>}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={botao} onClick={fechar}>
          Cancelar
        </button>
        <button type="button" className={botaoPrimario} disabled={salvando} onClick={async () => (setSalvando(true), await salvar({ status, responsavel: resp, observacao: obs }).catch(() => setSalvando(false)))}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </Modal>
  );
}

function ModalAcao({ titulo, s, fechar, salvar }: { titulo: string; s?: AcaoStatus; fechar: () => void; salvar: (c: Record<string, unknown>) => Promise<void> }) {
  const [status, setStatus] = useState<string>(s?.status ?? "pendente");
  const [resp, setResp] = useState(s?.responsavel ?? "");
  const [prazo, setPrazo] = useState(s?.prazo ?? "");
  const [obs, setObs] = useState(s?.observacao ?? "");
  const [salvando, setSalvando] = useState(false);
  return (
    <Modal titulo={titulo} sub="Status da ação no plano 2027" fechar={fechar}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col text-xs text-stone-500">
          Status
          <select className={campo} value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUS_ACAO.map((x) => (
              <option key={x.valor} value={x.valor}>
                {x.rotulo}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col text-xs text-stone-500">
          Responsável
          <input className={campo} value={resp} onChange={(e) => setResp(e.target.value)} />
        </label>
        <label className="flex flex-col text-xs text-stone-500">
          Prazo (vazio = sugerido)
          <input type="date" className={campo} value={prazo} onChange={(e) => setPrazo(e.target.value)} />
        </label>
        <label className="flex flex-col text-xs text-stone-500 sm:col-span-3">
          Observação
          <textarea className={campo} rows={3} value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={botao} onClick={fechar}>
          Cancelar
        </button>
        <button type="button" className={botaoPrimario} disabled={salvando} onClick={async () => (setSalvando(true), await salvar({ status, responsavel: resp, prazo, observacao: obs }).catch(() => setSalvando(false)))}>
          {salvando ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </Modal>
  );
}
