"use client";

// Reforma Tributária (IBS/CBS) — pedido do usuário (01/12/2026): prontidão dos
// fornecedores pelo destaque do grupo IBS/CBS nos XMLs recebidos, cobrança,
// conferência com o Sectra, importação de XML e relatórios. Só o flpmac14.
// Dados: /api/reforma (tabelas rt_*, migration 0081), alimentadas por
// scripts/sincronizar_reforma.py e pelo upload desta tela (lê o XML no navegador).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ShellConsulta from "@/components/ShellConsulta";
import AppShell, { classeAbaSublinhada, classeBotaoCabecalho } from "@/components/AppShell";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import {
  NAO_DESTACA,
  PARCIAL,
  PRONTO,
  SIMPLES,
  SITUACOES,
  STATUS_COBRANCA,
  lerXml,
  linhasRegime,
  podeVerReforma,
  sha256Hex,
  type Acompanhamento,
  type DocXml,
  type Fornecedor,
  type RegimeOficial,
  type RespostaReforma,
  type Situacao,
} from "@/lib/reforma";
import { gerarPdfReforma, nomePdfReforma, textoWhatsAppReforma, type DocSemErp, type TipoPdfReforma } from "@/lib/reformaPdf";

type Aba = "geral" | "fornecedores" | "cobrar" | "sectra" | "importar" | "relatorios" | "automacoes";
const ABAS: [Aba, string][] = [
  ["geral", "Visão geral"],
  ["fornecedores", "Fornecedores"],
  ["cobrar", "A cobrar"],
  ["sectra", "Conferência Sectra"],
  ["importar", "Importar XML"],
  ["relatorios", "Relatórios"],
  ["automacoes", "Automações"],
];

type DocLinha = DocXml & { no_sectra: boolean | null };

const moeda = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const inteiro = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR");
const dia = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
const mesRot = (m: string) => {
  const [a, mm] = m.split("-");
  return `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(mm) - 1]}/${a.slice(2)}`;
};
const cnpjFmt = (c: string | null) =>
  c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : (c ?? "—");
const rotStatus = (s: string) => STATUS_COBRANCA.find((x) => x.valor === s)?.rotulo ?? s;

const COR_SIT: Record<Situacao, string> = {
  [NAO_DESTACA]: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  [PARCIAL]: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  [SIMPLES]: "bg-stone-200 text-stone-700 dark:bg-slate-700 dark:text-slate-200",
  [PRONTO]: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  "Sem documentos em 2026": "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
};
const BARRA_SIT: Record<Situacao, string> = {
  [NAO_DESTACA]: "bg-red-500",
  [PARCIAL]: "bg-amber-500",
  [SIMPLES]: "bg-stone-400",
  [PRONTO]: "bg-green-600",
  "Sem documentos em 2026": "bg-sky-500",
};
const COR_STATUS: Record<string, string> = {
  pendente: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  contatado: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  aguardando: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  resolvido: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  nao_aplica: "bg-stone-200 text-stone-700 dark:bg-slate-700 dark:text-slate-200",
};

const cartao = "rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900";
const th = "sticky top-0 z-10 bg-stone-100 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-stone-600 dark:bg-slate-800 dark:text-slate-300";
const td = "border-t border-stone-100 px-3 py-2 align-top dark:border-slate-800";
const campo =
  "rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";

function Selo({ s }: { s: Situacao }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${COR_SIT[s]}`}>{s}</span>;
}
function SeloStatus({ s }: { s: string }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${COR_STATUS[s] ?? ""}`}>{rotStatus(s)}</span>;
}
function Kpi({ valor, rotulo, cor = "" }: { valor: string; rotulo: string; cor?: string }) {
  return (
    <div className={`${cartao} border-l-4 ${cor || "border-l-stone-400"}`}>
      <p className="text-2xl font-black text-stone-900 dark:text-white">{valor}</p>
      <p className="text-xs text-stone-500 dark:text-slate-400">{rotulo}</p>
    </div>
  );
}
function Secao({ titulo, sub, children }: { titulo: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className={cartao}>
      <h2 className="text-sm font-bold uppercase tracking-wide text-stone-700 dark:text-slate-300">{titulo}</h2>
      {sub && <p className="mb-3 text-xs text-stone-500 dark:text-slate-400">{sub}</p>}
      {!sub && <div className="mb-3" />}
      {children}
    </section>
  );
}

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
    ws["!cols"] = cols.map((c) => ({ wch: Math.min(Math.max(c.length + 2, 12), 45) }));
    ws["!autofilter"] = { ref: ws["!ref"] ?? "A1" };
    XLSX.utils.book_append_sheet(wb, ws, a.nome.slice(0, 31));
  }
  const agora = new Date();
  const carimbo = `${agora.getFullYear()}${String(agora.getMonth() + 1).padStart(2, "0")}${String(agora.getDate()).padStart(2, "0")}`;
  XLSX.writeFile(wb, `reforma_${nome}_${carimbo}.xlsx`);
}

const linhaForn = (f: Fornecedor) => ({
  Situação: f.situacao,
  CNPJ: cnpjFmt(f.cnpj),
  Fornecedor: f.nome,
  UF: f.uf,
  Regime: f.regime,
  "Notas 2026": f.docs_2026,
  "Com IBS/CBS": f.com_grupo,
  "Sem IBS/CBS": f.sem_grupo,
  "Valor 2026": f.valor_2026,
  "CBS 2026": f.cbs_2026,
  CSTs: f.csts,
  "Última nota": dia(f.ultimo),
  "Última sem IBS/CBS": dia(f.ultimo_sem_grupo),
  Cobrar: f.cobrar ? "sim" : "não",
  "Status cobrança": rotStatus(f.acompanhamento.status),
  Responsável: f.acompanhamento.responsavel ?? "",
  Contato: f.acompanhamento.contato ?? "",
  Observação: f.acompanhamento.observacao ?? "",
});

const linhaDoc = (d: DocLinha) => ({
  Emissão: dia(d.dt_emissao),
  Modelo: d.modelo === "57" ? "CT-e" : "NF-e",
  Número: d.numero,
  Chave: d.chave,
  CNPJ: cnpjFmt(d.emit_cnpj),
  Emitente: d.emit_nome,
  Valor: Number(d.vlr_total ?? 0),
  "IBS/CBS": d.tem_ibscbs ? "sim" : "não",
  CST: d.cst_ibscbs ?? "",
  cClassTrib: d.cclasstrib ?? "",
  "Base IBS/CBS": d.vlr_base_ibscbs == null ? "" : Number(d.vlr_base_ibscbs),
  CBS: d.vlr_cbs == null ? "" : Number(d.vlr_cbs),
  IBS: d.vlr_ibs == null ? "" : Number(d.vlr_ibs),
  "No Sectra": d.no_sectra == null ? "sem sincronização" : d.no_sectra ? "sim" : "não",
});

export default function PainelReforma({ consulta = null }: { consulta?: string | null }) {
  const [permitido, setPermitido] = useState<boolean | null>(null);
  const [dados, setDados] = useState<RespostaReforma | null>(null);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(true);
  const [aba, setAba] = useState<Aba>("geral");
  const [busca, setBusca] = useState("");
  const [filtroSit, setFiltroSit] = useState("");
  const [filtroReg, setFiltroReg] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("");
  const [aberto, setAberto] = useState<Fornecedor | null>(null);
  const [semErp, setSemErp] = useState<{ erp_sincronizado: boolean; documentos: DocLinha[] } | null>(null);
  const [baixando, setBaixando] = useState("");
  // consulta = código do link somente leitura (página /consulta); sem login e sem edição.
  const Shell = consulta ? ShellConsulta : AppShell;
  const abas = consulta ? ABAS.filter(([v]) => v !== "importar" && v !== "automacoes") : ABAS;

  const carregar = useCallback(() => {
    setCarregando(true);
    api<RespostaReforma>("/api/reforma")
      .then((r) => {
        setDados(r);
        setErro("");
      })
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    if (consulta) {
      Promise.resolve().then(() => {
        tokenConsulta = consulta;
        setPermitido(true);
        const a = new URLSearchParams(window.location.search).get("aba");
        if (a && a !== "importar" && a !== "automacoes" && ABAS.some(([v]) => v === a)) setAba(a as Aba);
        carregar();
      });
      return;
    }
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => {
        const ok = podeVerReforma(data.user?.email);
        setPermitido(ok);
        if (ok) {
          const a = new URLSearchParams(window.location.search).get("aba");
          if (ABAS.some(([v]) => v === a)) setAba(a as Aba);
          carregar();
        } else setCarregando(false);
      });
  }, [carregar, consulta]);

  function irAba(a: Aba) {
    setAba(a);
    const url = new URL(window.location.href);
    url.searchParams.set("aba", a);
    window.history.replaceState(null, "", url);
  }

  useEffect(() => {
    if (aba === "sectra" && !semErp && permitido)
      api<{ erp_sincronizado: boolean; documentos: DocLinha[] }>("/api/reforma?sem_erp=1")
        .then(setSemErp)
        .catch((e: Error) => setErro(e.message));
  }, [aba, semErp, permitido]);

  const forn = useMemo(() => dados?.fornecedores ?? [], [dados]);
  const regimes = useMemo(() => [...new Set(forn.map((f) => f.regime))].sort(), [forn]);
  const listaForn = useMemo(() => {
    const q = busca.trim().toLowerCase().replace(/[.\/-]/g, "");
    return forn.filter(
      (f) =>
        (!filtroSit || f.situacao === filtroSit) &&
        (!filtroReg || f.regime === filtroReg) &&
        (!q || (f.nome ?? "").toLowerCase().includes(q) || f.cnpj.includes(q)),
    );
  }, [forn, busca, filtroSit, filtroReg]);
  const listaCobrar = useMemo(
    () => forn.filter((f) => f.cobrar && (!filtroStatus || f.acompanhamento.status === filtroStatus)),
    [forn, filtroStatus],
  );

  function salvouAcomp(cnpj: string, a: Acompanhamento) {
    setDados((d) => (d ? { ...d, fornecedores: d.fornecedores.map((f) => (f.cnpj === cnpj ? { ...f, acompanhamento: a } : f)) } : d));
    setAberto(null);
  }

  async function buscarRegimes(): Promise<RegimeOficial[]> {
    const r = await api<{ regimes: RegimeOficial[] }>("/api/reforma?regime=1");
    if (!r.regimes.length) throw new Error("O regime dos fornecedores ainda não foi consultado pelo script local.");
    return r.regimes;
  }

  async function relatorio(tipo: "cobranca" | "prontidao" | "mensal" | "sem-erp" | "regime") {
    if (!dados) return;
    setBaixando(tipo);
    try {
      if (tipo === "cobranca") await baixarExcel("cobranca", [{ nome: "Fornecedores a cobrar", linhas: forn.filter((f) => f.cobrar).map(linhaForn) }]);
      if (tipo === "mensal")
        await baixarExcel("mensal", [
          {
            nome: "Resumo mensal 2026",
            linhas: dados.por_mes.map((m) => ({
              Mês: mesRot(m.mes),
              Notas: m.docs,
              "Com IBS/CBS": m.com_grupo,
              "% com IBS/CBS": m.docs ? Math.round((m.com_grupo / m.docs) * 1000) / 10 : 0,
              "Valor das notas": m.valor,
              CBS: m.cbs,
              IBS: m.ibs,
            })),
          },
        ]);
      if (tipo === "prontidao") {
        const r = await api<{ documentos: DocLinha[] }>("/api/reforma?documentos=1");
        await baixarExcel("prontidao", [
          { nome: "Prontidão fornecedores", linhas: forn.map(linhaForn) },
          { nome: "Notas 2026", linhas: r.documentos.map(linhaDoc) },
        ]);
      }
      if (tipo === "regime") {
        const brData = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "");
        await baixarExcel("regime_fornecedores", [
          {
            nome: "Regime fornecedores",
            linhas: linhasRegime(forn, await buscarRegimes()).map(({ f, r, regime, atencao }) => ({
              CNPJ: cnpjFmt(f.cnpj),
              Fornecedor: r?.razao ?? f.nome,
              UF: r?.uf ?? f.uf,
              "Notas 2026": f.docs_2026,
              "Valor 2026": f.valor_2026,
              "Regime atual (Receita)": regime,
              "Optante Simples desde": r?.simples || r?.mei ? brData(r?.simples_desde) : "",
              "Ano do Real/Presumido": regime === "Lucro Real" || regime === "Lucro Presumido" ? r?.ult_regime_ano : "",
              "Situação cadastral": r?.situacao ?? "",
              "Regime na nota (XML)": f.regime,
              "Destaca IBS/CBS": f.com_grupo === 0 ? "Não" : f.sem_grupo === 0 ? "Sim" : "Em parte",
              Atenção: atencao,
              "Consultado em": brData(r?.consultado_em),
            })),
          },
        ]);
      }
      if (tipo === "sem-erp") {
        const r = await api<{ erp_sincronizado: boolean; documentos: DocLinha[] }>("/api/reforma?sem_erp=1");
        if (!r.erp_sincronizado) throw new Error("As entradas do Sectra ainda não foram sincronizadas pelo script local.");
        await baixarExcel("xml_sem_lancamento", [{ nome: "XML sem lançamento", linhas: r.documentos.map(linhaDoc) }]);
      }
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBaixando("");
    }
  }

  const t = dados?.totais;
  const contSit = useMemo(() => {
    const m = new Map<string, { qtd: number; valor: number }>();
    for (const f of forn) {
      const x = m.get(f.situacao) ?? { qtd: 0, valor: 0 };
      x.qtd++;
      x.valor += f.valor_2026;
      m.set(f.situacao, x);
    }
    return m;
  }, [forn]);
  const ultImport = dados?.importacoes.find((i) => i.tipo === "xml");

  // PDF pra diretoria / Compras (pedido do usuário, 01/12/2026). Celular: abre o
  // Compartilhar com o PDF anexado (WhatsApp aparece). PC: baixa o PDF e, se for
  // pra WhatsApp, abre o WhatsApp Web com o resumo em texto pra anexar o arquivo.
  async function pdf(tipo: TipoPdfReforma, whatsapp: boolean) {
    if (!dados) return;
    setBaixando(`pdf-${tipo}`);
    try {
      let semErpDocs: DocSemErp[] | null = null;
      if (tipo === "sem-erp") {
        const r = await api<{ erp_sincronizado: boolean; documentos: DocSemErp[] }>("/api/reforma?sem_erp=1");
        if (!r.erp_sincronizado) throw new Error("As entradas do Sectra ainda não foram sincronizadas pelo script local.");
        semErpDocs = r.documentos;
      }
      const listaRegimes = tipo === "regime" ? await buscarRegimes() : null;
      const logo = await fetch("/macfab-logo-alta.png")
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((b) => (b ? new Uint8Array(b) : null))
        .catch(() => null);
      const bytes = await gerarPdfReforma(tipo, dados, { logo, semErp: semErpDocs, regimes: listaRegimes });
      const arquivo = new File([bytes as BlobPart], nomePdfReforma(tipo), { type: "application/pdf" });
      const texto = textoWhatsAppReforma(tipo, dados);
      if (whatsapp && navigator.canShare?.({ files: [arquivo] })) {
        try {
          await navigator.share({ files: [arquivo], title: arquivo.name, text: texto });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
        }
      }
      const url = URL.createObjectURL(arquivo);
      const a = document.createElement("a");
      a.href = url;
      a.download = arquivo.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      if (whatsapp) window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener");
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setBaixando("");
    }
  }

  if (permitido === false)
    return (
      <Shell titulo="Reforma Tributária">
        <p className="p-10 text-center text-stone-500 dark:text-slate-400">Acesso restrito.</p>
      </Shell>
    );

  return (
    <Shell
      titulo="Reforma Tributária"
      subtitulo={
        ultImport
          ? `IBS/CBS · último XML importado ${new Date(ultImport.executado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
          : carregando
            ? "carregando…"
            : "IBS/CBS · CBS integral em 2027"
      }
      acoes={
        <>
          <button
            type="button"
            onClick={() => pdf("diretoria", true)}
            disabled={!dados || !!baixando}
            className="inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-50 dark:bg-cyan-600 dark:hover:bg-cyan-700"
            title="Gera o relatório da diretoria em PDF e abre o WhatsApp"
          >
            {baixando === "pdf-diretoria" ? "Gerando…" : "📄"}
            <span className="hidden sm:inline"> PDF diretoria</span>
          </button>
          <button type="button" onClick={carregar} className={classeBotaoCabecalho} title="Atualizar">
            ⟳<span className="hidden sm:inline"> Atualizar</span>
          </button>
        </>
      }
    >
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-4 p-3 sm:p-5">
        <nav className="sticky top-14 z-20 -mx-3 flex overflow-x-auto border-b border-stone-200 bg-stone-50/95 px-3 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95 sm:mx-0">
          {abas.map(([v, r]) => (
            <button key={v} type="button" onClick={() => irAba(v)} className={classeAbaSublinhada(aba === v)}>
              {r}
              {v === "cobrar" && t?.a_cobrar ? (
                <span className="ml-1.5 rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{t.a_cobrar}</span>
              ) : null}
            </button>
          ))}
        </nav>

        {erro && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300">
            {erro}{" "}
            <button type="button" className="underline" onClick={() => setErro("")}>
              fechar
            </button>
          </div>
        )}

        {dados && t && t.docs_2026 === 0 && aba !== "importar" && aba !== "automacoes" && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
            Ainda não há XML de 2026 importado. Use a aba <b>Importar XML</b> ou configure a pasta no script local (aba Automações).
          </p>
        )}

        {/* VISÃO GERAL */}
        {dados && t && aba === "geral" && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
              <Kpi valor={inteiro(t.docs_2026)} rotulo={`notas recebidas em 2026 · ${inteiro(t.fornecedores_2026)} fornecedores`} cor="border-l-sky-500" />
              <Kpi
                valor={`${t.docs_2026 ? Math.round((t.com_grupo_2026 / t.docs_2026) * 100) : 0}%`}
                rotulo={`das notas com IBS/CBS (${t.valor_2026 ? Math.round((t.valor_com_grupo_2026 / t.valor_2026) * 100) : 0}% do valor)`}
                cor="border-l-green-600"
              />
              <Kpi valor={inteiro(contSit.get(PRONTO)?.qtd)} rotulo="fornecedores já destacam IBS/CBS" cor="border-l-green-600" />
              <Kpi valor={inteiro(t.a_cobrar)} rotulo="fornecedores a cobrar" cor="border-l-red-500" />
              <Kpi valor={moeda(t.cbs_2026)} rotulo={`CBS destacada em 2026 · IBS ${moeda(t.ibs_2026)}`} />
              <Kpi
                valor={t.erp_sincronizado ? inteiro(t.sem_erp_2026) : "—"}
                rotulo={t.erp_sincronizado ? "XMLs sem entrada no Sectra" : "Sectra ainda não sincronizado"}
                cor="border-l-amber-500"
              />
            </div>

            <Secao titulo="Notas de fornecedores por mês (2026)" sub="Verde = com grupo IBS/CBS · vermelho = sem · número em cima = % com IBS/CBS">
              <div className="flex h-56 items-end gap-1.5 overflow-x-auto pt-5">
                {(() => {
                  const max = Math.max(1, ...dados.por_mes.map((m) => m.docs));
                  return dados.por_mes.map((m) => (
                    <div key={m.mes} className="flex min-w-10 flex-1 flex-col items-center gap-1" title={`${mesRot(m.mes)}: ${m.docs} notas, ${m.com_grupo} com IBS/CBS`}>
                      <span className="text-[11px] font-bold text-stone-600 dark:text-slate-300">{m.docs ? Math.round((m.com_grupo / m.docs) * 100) : 0}%</span>
                      <div className="flex w-full max-w-12 flex-col-reverse overflow-hidden rounded-t" style={{ height: `${(m.docs / max) * 150}px` }}>
                        <div className="bg-green-600 dark:bg-green-500" style={{ height: `${m.docs ? (m.com_grupo / m.docs) * 100 : 0}%` }} />
                        <div className="flex-1 bg-red-400 dark:bg-red-500/80" />
                      </div>
                      <span className="text-[11px] text-stone-500 dark:text-slate-400">{mesRot(m.mes)}</span>
                    </div>
                  ));
                })()}
              </div>
            </Secao>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <div className="lg:col-span-2">
                <Secao titulo="Fornecedores por situação" sub="Quantidade e valor comprado em 2026">
                  <div className="mb-3 flex h-4 w-full overflow-hidden rounded-full">
                    {SITUACOES.filter((s) => contSit.get(s)).map((s) => (
                      <div key={s} className={BARRA_SIT[s]} style={{ width: `${(contSit.get(s)!.qtd / Math.max(1, forn.length)) * 100}%` }} title={s} />
                    ))}
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        <th className={th}>Situação</th>
                        <th className={`${th} text-right`}>Fornecedores</th>
                        <th className={`${th} text-right`}>Valor 2026</th>
                        <th className={`${th} text-right`}>% do valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SITUACOES.filter((s) => contSit.get(s)).map((s) => (
                        <tr key={s}>
                          <td className={td}>
                            <Selo s={s} />
                          </td>
                          <td className={`${td} text-right`}>{inteiro(contSit.get(s)!.qtd)}</td>
                          <td className={`${td} text-right`}>{moeda(contSit.get(s)!.valor)}</td>
                          <td className={`${td} text-right`}>{t.valor_2026 ? ((contSit.get(s)!.valor / t.valor_2026) * 100).toFixed(1).replace(".", ",") : 0}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Secao>
              </div>
              <Secao titulo="CST / cClassTrib mais usados">
                <table className="w-full text-sm">
                  <tbody>
                    {dados.cst.map((c) => (
                      <tr key={c.cst}>
                        <td className={td}>{c.cst}</td>
                        <td className={`${td} text-right font-semibold`}>{inteiro(c.docs)}</td>
                      </tr>
                    ))}
                    {!dados.cst.length && (
                      <tr>
                        <td className={`${td} text-stone-500`}>Sem notas com IBS/CBS</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </Secao>
            </div>
          </>
        )}

        {/* FORNECEDORES */}
        {dados && aba === "fornecedores" && (
          <section className={cartao}>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nome ou CNPJ" className={`${campo} min-w-56`} />
              <select value={filtroSit} onChange={(e) => setFiltroSit(e.target.value)} className={campo}>
                <option value="">Todas as situações</option>
                {SITUACOES.slice(0, 4).map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select value={filtroReg} onChange={(e) => setFiltroReg(e.target.value)} className={campo}>
                <option value="">Todos os regimes</option>
                {regimes.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
              <span className="text-xs text-stone-500 dark:text-slate-400">{listaForn.length} fornecedores · clique pra ver as notas</span>
            </div>
            <div className="max-h-[65vh] overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {["Situação", "Fornecedor", "UF", "Regime", "Notas 2026", "Com IBS/CBS", "Valor 2026", "CBS 2026", "Última nota", "Cobrança"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {listaForn.map((f) => (
                    <tr key={f.cnpj} onClick={() => setAberto(f)} className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60">
                      <td className={td}>
                        <Selo s={f.situacao} />
                        {f.parcial_corrigido && <span className="ml-1 text-green-700 dark:text-green-400" title="As notas mais recentes já vêm com IBS/CBS">✔</span>}
                      </td>
                      <td className={td}>
                        <p className="font-semibold text-stone-900 dark:text-white">{f.nome}</p>
                        <p className="text-xs text-stone-500 dark:text-slate-400">{cnpjFmt(f.cnpj)}</p>
                      </td>
                      <td className={td}>{f.uf}</td>
                      <td className={td}>{f.regime}</td>
                      <td className={`${td} text-right`}>{inteiro(f.docs_2026)}</td>
                      <td className={`${td} text-right`}>{inteiro(f.com_grupo)}</td>
                      <td className={`${td} whitespace-nowrap text-right`}>{moeda(f.valor_2026)}</td>
                      <td className={`${td} whitespace-nowrap text-right`}>{moeda(f.cbs_2026)}</td>
                      <td className={td}>{dia(f.ultimo)}</td>
                      <td className={td}>{(f.cobrar || f.acompanhamento.atualizado_em) && <SeloStatus s={f.acompanhamento.status} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* A COBRAR */}
        {dados && aba === "cobrar" && (
          <section className={cartao}>
            <p className="mb-3 rounded-lg border-l-4 border-amber-500 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              Fornecedores de <b>regime normal</b> que não destacam IBS/CBS, mais os que destacam só em parte e cuja <b>nota mais recente</b> ainda veio
              sem o grupo. Clique no fornecedor pra registrar o contato. Quem passa a destacar sai sozinho da lista na próxima importação.
            </p>
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <select value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} className={campo}>
                <option value="">Todos os status</option>
                {STATUS_COBRANCA.map((s) => (
                  <option key={s.valor} value={s.valor}>
                    {s.rotulo}
                  </option>
                ))}
              </select>
              <button type="button" className={classeBotaoCabecalho} onClick={() => relatorio("cobranca")} disabled={!!baixando}>
                ⬇ Excel da lista de cobrança
              </button>
            </div>
            <div className="max-h-[65vh] overflow-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    {["Fornecedor", "Situação", "Notas sem IBS/CBS", "Última sem IBS/CBS", "Valor 2026", "Status", "Responsável", "Observação"].map((h) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {listaCobrar.map((f) => (
                    <tr key={f.cnpj} onClick={() => setAberto(f)} className="cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60">
                      <td className={td}>
                        <p className="font-semibold text-stone-900 dark:text-white">{f.nome}</p>
                        <p className="text-xs text-stone-500 dark:text-slate-400">
                          {cnpjFmt(f.cnpj)} · {f.regime} · {f.uf}
                        </p>
                      </td>
                      <td className={td}>
                        <Selo s={f.situacao} />
                      </td>
                      <td className={`${td} text-right`}>
                        {inteiro(f.sem_grupo)} de {inteiro(f.docs_2026)}
                      </td>
                      <td className={td}>{dia(f.ultimo_sem_grupo)}</td>
                      <td className={`${td} whitespace-nowrap text-right`}>{moeda(f.valor_2026)}</td>
                      <td className={td}>
                        <SeloStatus s={f.acompanhamento.status} />
                      </td>
                      <td className={td}>{f.acompanhamento.responsavel}</td>
                      <td className={`${td} max-w-64`}>{f.acompanhamento.observacao}</td>
                    </tr>
                  ))}
                  {!listaCobrar.length && (
                    <tr>
                      <td className={`${td} text-stone-500`} colSpan={8}>
                        Nenhum fornecedor nessa condição.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* CONFERÊNCIA SECTRA */}
        {aba === "sectra" && (
          <Secao
            titulo="XMLs de 2026 sem entrada no Sectra"
            sub="Podem ser notas não lançadas, recusadas ou ainda em trânsito. As entradas (FN_NFE, filial 1) vêm do script local, 1x por hora."
          >
            {!semErp && <p className="text-sm text-stone-500">Carregando…</p>}
            {semErp && !semErp.erp_sincronizado && (
              <p className="text-sm text-amber-700 dark:text-amber-300">As entradas do Sectra ainda não chegaram. Veja a aba Automações.</p>
            )}
            {semErp?.erp_sincronizado && (
              <>
                <p className="mb-2 text-sm font-semibold">{inteiro(semErp.documentos.length)} XMLs sem lançamento</p>
                <div className="max-h-[60vh] overflow-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr>
                        {["Emissão", "Tipo", "Número", "Fornecedor", "Valor", "Finalidade", "Chave"].map((h) => (
                          <th key={h} className={th}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {semErp.documentos.map((d) => (
                        <tr key={d.chave}>
                          <td className={td}>{dia(d.dt_emissao)}</td>
                          <td className={td}>{d.modelo === "57" ? "CT-e" : "NF-e"}</td>
                          <td className={td}>{d.numero}</td>
                          <td className={td}>
                            {d.emit_nome}
                            <p className="text-xs text-stone-500">{cnpjFmt(d.emit_cnpj)}</p>
                          </td>
                          <td className={`${td} whitespace-nowrap text-right`}>{moeda(Number(d.vlr_total ?? 0))}</td>
                          <td className={td}>{d.finalidade}</td>
                          <td className={`${td} font-mono text-[11px]`}>{d.chave}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Secao>
        )}

        {/* IMPORTAR */}
        {aba === "importar" && !consulta && <Importar terminou={carregar} importacoes={dados?.importacoes ?? []} />}

        {/* RELATÓRIOS */}
        {dados && aba === "relatorios" && (
          <>
          <h2 className="text-sm font-bold uppercase tracking-wide text-stone-700 dark:text-slate-300">Para enviar (PDF)</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            {(
              [
                ["diretoria", "Relatório para a diretoria", "2 páginas: números principais, leitura rápida, evolução mês a mês, situação dos fornecedores, quem cobrar e próximos passos.", true],
                ["cobranca", "Fornecedores a cobrar", "Lista pra Compras/Comercial com situação, notas sem o grupo IBS/CBS, valor e status do contato.", false],
                ["sem-erp", "Notas sem entrada no Sectra", "Notas recebidas em 2026 sem lançamento no ERP — pro Fiscal conferir.", false],
                ["regime", "Regime dos fornecedores", "Regime de cada um no cadastro da Receita (Simples, Lucro Real, Presumido), quem pede ação e o Simples a confirmar pra 2027.", false],
              ] as const
            ).map(([tipo, titulo, texto, destaque]) => (
              <div key={tipo} className={`${cartao} flex flex-col gap-2 ${destaque ? "border-green-600 ring-1 ring-green-600/30 dark:border-cyan-500 dark:ring-cyan-500/30" : ""}`}>
                <h3 className="font-bold text-stone-900 dark:text-white">📄 {titulo}</h3>
                <p className="flex-1 text-sm text-stone-500 dark:text-slate-400">{texto}</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => pdf(tipo, true)}
                    disabled={!!baixando}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-sm font-bold text-white hover:brightness-95 disabled:opacity-50"
                  >
                    {baixando === `pdf-${tipo}` ? "Gerando…" : "Enviar no WhatsApp"}
                  </button>
                  <button type="button" onClick={() => pdf(tipo, false)} disabled={!!baixando} className={classeBotaoCabecalho}>
                    ⬇ Baixar PDF
                  </button>
                </div>
              </div>
            ))}
          </div>
          <h2 className="mt-2 text-sm font-bold uppercase tracking-wide text-stone-700 dark:text-slate-300">Para analisar (Excel)</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {(
              [
                ["cobranca", "Fornecedores a cobrar", "Lista pronta pra Compras e Comercial, com status do contato, responsável e observação."],
                ["prontidao", "Prontidão completa", "Todos os fornecedores com nota em 2026, mais uma aba com cada nota (CST, cClassTrib, base, CBS, IBS e se está no Sectra)."],
                ["mensal", "Resumo mensal", "Notas por mês, % com IBS/CBS e totais de CBS e IBS destacados — pra acompanhar a evolução até 2027."],
                ["sem-erp", "XML sem lançamento no Sectra", "Notas recebidas sem entrada no ERP. Precisa das entradas sincronizadas pelo script local."],
                ["regime", "Regime dos fornecedores", "Regime atual na Receita de cada fornecedor, data de opção pelo Simples, situação do CNPJ e o que fazer com cada um."],
              ] as const
            ).map(([tipo, titulo, texto]) => (
              <div key={tipo} className={`${cartao} flex flex-col gap-2`}>
                <h3 className="font-bold text-stone-900 dark:text-white">{titulo}</h3>
                <p className="flex-1 text-sm text-stone-500 dark:text-slate-400">{texto}</p>
                <button type="button" className={`${classeBotaoCabecalho} self-start`} onClick={() => relatorio(tipo)} disabled={!!baixando}>
                  {baixando === tipo ? "Gerando…" : "⬇ Baixar Excel"}
                </button>
              </div>
            ))}
          </div>
          <p className="text-xs text-stone-500 dark:text-slate-400">
            No celular o botão verde abre o Compartilhar com o PDF já anexado (escolha o WhatsApp). No computador o PDF é baixado e o WhatsApp Web abre com o resumo — é só anexar o arquivo.
          </p>
          </>
        )}

        {/* AUTOMAÇÕES */}
        {dados && aba === "automacoes" && (
          <Secao titulo="Automações">
            {(() => {
              const xmlScript = dados.importacoes.find((i) => i.tipo === "xml" && i.origem === "script-local");
              const erp = dados.importacoes.find((i) => i.tipo === "erp");
              const quando = (s: string) => new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
              const itens: [boolean, string, string][] = [
                [
                  !!xmlScript,
                  "Importação automática dos XMLs",
                  `${xmlScript ? `Ativa · última vez ${quando(xmlScript.executado_em)}. ` : "Aguardando a 1ª execução. "}O ciclo de 15 min (sincronizar_controle_obras) lê a pasta REFORMA_XML_PASTA do .env do calc_engine e grava só os arquivos novos.`,
                ],
                [
                  !!erp,
                  "Entradas do Sectra (FN_NFE, filial 1)",
                  `${erp ? `Ativa · última gravação ${quando(erp.executado_em)} (${inteiro(erp.novos)} notas). ` : "Aguardando a 1ª execução. "}Consulta 1x por hora com o login só leitura e só grava se mudou — alimenta a Conferência Sectra.`,
                ],
                [true, "Lista de cobrança recalculada sozinha", "Quando um fornecedor passa a destacar IBS/CBS na nota mais recente, ele sai da lista A cobrar."],
                [
                  false,
                  "Conciliação com a Receita Federal (API apuracao-cbs)",
                  "Aguardando a credencial do Receita Integra, pedida ao escritório de contabilidade. O cliente da API já está pronto no painel avulso e entra aqui quando a credencial chegar.",
                ],
              ];
              return (
                <ul className="divide-y divide-stone-100 dark:divide-slate-800">
                  {itens.map(([ok, titulo, texto]) => (
                    <li key={titulo} className="flex gap-3 py-3">
                      <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold ${ok ? "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300" : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"}`}>
                        {ok ? "✔" : "…"}
                      </span>
                      <div>
                        <p className="font-semibold text-stone-900 dark:text-white">{titulo}</p>
                        <p className="text-sm text-stone-500 dark:text-slate-400">{texto}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              );
            })()}
          </Secao>
        )}
      </main>

      {aberto && <ModalFornecedor f={aberto} fechar={() => setAberto(null)} salvou={salvouAcomp} somenteLeitura={!!consulta} />}
    </Shell>
  );
}

function Importar({ terminou, importacoes }: { terminou: () => void; importacoes: RespostaReforma["importacoes"] }) {
  const [progresso, setProgresso] = useState<{ feito: number; total: number } | null>(null);
  const [resultado, setResultado] = useState<{ lidos: number; novos: number; atualizados: number; ignorados: number; erros: string[][] } | null>(null);
  const [sobre, setSobre] = useState(false);
  const inpArq = useRef<HTMLInputElement>(null);
  const inpPasta = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inpPasta.current?.setAttribute("webkitdirectory", "");
  }, []);

  async function enviar(lista: FileList | null) {
    const arqs = [...(lista ?? [])].filter((f) => /\.xml$/i.test(f.name));
    if (!arqs.length) {
      setResultado({ lidos: 0, novos: 0, atualizados: 0, ignorados: 0, erros: [["—", "nenhum arquivo .xml selecionado"]] });
      return;
    }
    const LOTE = 200;
    const tot = { lidos: 0, novos: 0, atualizados: 0, ignorados: 0, erros: [] as string[][] };
    setResultado(null);
    setProgresso({ feito: 0, total: arqs.length });
    for (let i = 0; i < arqs.length; i += LOTE) {
      const documentos: DocXml[] = [];
      const erros: string[][] = [];
      const fatia = arqs.slice(i, i + LOTE);
      for (const f of fatia) {
        try {
          if (f.size > 5 * 1024 * 1024) throw new Error("arquivo grande demais");
          const buf = await f.arrayBuffer();
          const d = lerXml(new TextDecoder("utf-8").decode(buf));
          documentos.push({ ...d, arquivo: f.name, sha256: await sha256Hex(buf) });
        } catch (e) {
          erros.push([f.name, (e as Error).message]);
        }
      }
      try {
        const r = await api<{ lidos: number; novos: number; atualizados: number; ignorados: number; erros: string[][] }>("/api/reforma/xml", {
          method: "POST",
          body: JSON.stringify({ documentos, erros, lidos: fatia.length }),
        });
        tot.lidos += r.lidos;
        tot.novos += r.novos;
        tot.atualizados += r.atualizados;
        tot.ignorados += r.ignorados;
        tot.erros.push(...r.erros);
      } catch (e) {
        tot.erros.push([`lote ${i / LOTE + 1}`, (e as Error).message]);
      }
      setProgresso({ feito: Math.min(i + LOTE, arqs.length), total: arqs.length });
    }
    setResultado(tot);
    setProgresso(null);
    if (inpArq.current) inpArq.current.value = "";
    if (inpPasta.current) inpPasta.current.value = "";
    terminou();
  }

  return (
    <>
      <section className={cartao}>
        <p className="mb-3 text-sm text-stone-600 dark:text-slate-300">
          Envie os XMLs de NF-e e CT-e <b>recebidos</b> pela MACFAB. Pode mandar a pasta inteira: o que já foi importado é ignorado, e notas
          emitidas pela própria MACFAB ou de outras empresas são recusadas com o motivo. A leitura é feita aqui no navegador; só os dados fiscais
          sobem.
        </p>
        <div
          onClick={() => inpArq.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setSobre(true);
          }}
          onDragLeave={() => setSobre(false)}
          onDrop={(e) => {
            e.preventDefault();
            setSobre(false);
            enviar(e.dataTransfer.files);
          }}
          className={`cursor-pointer rounded-xl border-2 border-dashed p-10 text-center transition-colors ${sobre ? "border-green-600 bg-green-50 dark:border-cyan-400 dark:bg-cyan-950/30" : "border-stone-300 dark:border-slate-700"}`}
        >
          <p className="text-3xl">📄</p>
          <p className="font-semibold text-stone-800 dark:text-slate-200">Arraste os XMLs aqui, ou clique pra escolher</p>
          <p className="text-xs text-stone-500">Pra uma pasta inteira, use o botão abaixo</p>
        </div>
        <input ref={inpArq} type="file" multiple accept=".xml" className="hidden" onChange={(e) => enviar(e.target.files)} />
        <input ref={inpPasta} type="file" multiple className="hidden" onChange={(e) => enviar(e.target.files)} />
        <button type="button" className={`${classeBotaoCabecalho} mt-3`} onClick={() => inpPasta.current?.click()} disabled={!!progresso}>
          📁 Escolher pasta
        </button>

        {progresso && (
          <div className="mt-4">
            <div className="h-2.5 overflow-hidden rounded-full bg-stone-200 dark:bg-slate-800">
              <div className="h-full bg-green-600 transition-all dark:bg-cyan-500" style={{ width: `${(progresso.feito / progresso.total) * 100}%` }} />
            </div>
            <p className="mt-1 text-sm text-stone-600 dark:text-slate-300">
              Enviando {inteiro(progresso.feito)} de {inteiro(progresso.total)} arquivos…
            </p>
          </div>
        )}
        {resultado && (
          <div className="mt-4 text-sm">
            <p>
              <b>Concluído:</b> {inteiro(resultado.lidos)} lidos · <b>{inteiro(resultado.novos)} novos</b> · {inteiro(resultado.atualizados)} atualizados ·{" "}
              {inteiro(resultado.ignorados)} já existiam · {inteiro(resultado.erros.length)} recusados
            </p>
            {resultado.erros.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-stone-600 dark:text-slate-300">Ver recusados</summary>
                <ul className="mt-1 max-h-60 overflow-auto text-xs text-stone-600 dark:text-slate-400">
                  {resultado.erros.slice(0, 500).map((e, i) => (
                    <li key={i}>
                      <span className="font-mono">{e[0]}</span> — {e[1]}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}
      </section>

      <Secao titulo="Últimas importações">
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                {["Quando", "Tipo", "Origem", "Lidos", "Novos", "Atualizados", "Já existiam", "Recusados"].map((h) => (
                  <th key={h} className={th}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {importacoes.map((i, k) => (
                <tr key={k}>
                  <td className={td}>{new Date(i.executado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                  <td className={td}>{i.tipo === "erp" ? "Entradas Sectra" : "XML"}</td>
                  <td className={td}>{i.origem}</td>
                  <td className={`${td} text-right`}>{inteiro(i.lidos)}</td>
                  <td className={`${td} text-right`}>{inteiro(i.novos)}</td>
                  <td className={`${td} text-right`}>{inteiro(i.atualizados)}</td>
                  <td className={`${td} text-right`}>{inteiro(i.ignorados)}</td>
                  <td className={`${td} text-right`}>{inteiro(i.erros)}</td>
                </tr>
              ))}
              {!importacoes.length && (
                <tr>
                  <td className={`${td} text-stone-500`} colSpan={8}>
                    Nenhuma importação ainda.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Secao>
    </>
  );
}

function ModalFornecedor({ f, fechar, salvou, somenteLeitura = false }: { f: Fornecedor; fechar: () => void; salvou: (cnpj: string, a: Acompanhamento) => void; somenteLeitura?: boolean }) {
  const [docs, setDocs] = useState<DocLinha[] | null>(null);
  const [form, setForm] = useState({
    status: f.acompanhamento.status as string,
    responsavel: f.acompanhamento.responsavel ?? "",
    contato: f.acompanhamento.contato ?? "",
    data_contato: f.acompanhamento.data_contato ?? "",
    observacao: f.acompanhamento.observacao ?? "",
  });
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    api<{ documentos: DocLinha[] }>(`/api/reforma?cnpj=${f.cnpj}`)
      .then((r) => setDocs(r.documentos))
      .catch((e: Error) => setErro(e.message));
  }, [f.cnpj]);

  async function salvar() {
    setSalvando(true);
    try {
      const r = await api<{ acompanhamento: Acompanhamento }>("/api/reforma", {
        method: "PUT",
        body: JSON.stringify({ cnpj: f.cnpj, ...form, data_contato: form.data_contato || null }),
      });
      salvou(f.cnpj, r.acompanhamento);
    } catch (e) {
      setErro((e as Error).message);
      setSalvando(false);
    }
  }

  const lab = "mb-1 block text-xs font-semibold text-stone-600 dark:text-slate-400";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:p-8" onClick={fechar}>
      <div className="w-full max-w-5xl rounded-xl bg-white shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 rounded-t-xl bg-[#1e3a5f] px-4 py-3 text-white">
          <div>
            <p className="font-bold">{f.nome}</p>
            <p className="text-xs text-white/70">
              {cnpjFmt(f.cnpj)} · {f.uf} · {f.regime}
            </p>
          </div>
          <button type="button" onClick={fechar} className="text-xl text-white/70 hover:text-white" aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="flex flex-col gap-4 p-4">
          <p className="text-sm text-stone-700 dark:text-slate-300">
            <Selo s={f.situacao} /> &nbsp;2026: {inteiro(f.docs_2026)} notas, {inteiro(f.com_grupo)} com IBS/CBS, {moeda(f.valor_2026)} · CST {f.csts || "—"}
          </p>
          {erro && <p className="text-sm text-red-600">{erro}</p>}
          <fieldset disabled={somenteLeitura} className="min-w-0 rounded-lg border border-stone-200 p-3 dark:border-slate-700">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-stone-600 dark:text-slate-300">Acompanhamento da cobrança</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <label>
                <span className={lab}>Status</span>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={`${campo} w-full`}>
                  {STATUS_COBRANCA.map((s) => (
                    <option key={s.valor} value={s.valor}>
                      {s.rotulo}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span className={lab}>Responsável</span>
                <input value={form.responsavel} onChange={(e) => setForm({ ...form, responsavel: e.target.value })} className={`${campo} w-full`} />
              </label>
              <label>
                <span className={lab}>Contato (nome, e-mail, tel.)</span>
                <input value={form.contato} onChange={(e) => setForm({ ...form, contato: e.target.value })} className={`${campo} w-full`} />
              </label>
              <label>
                <span className={lab}>Data do contato</span>
                <input type="date" value={form.data_contato} onChange={(e) => setForm({ ...form, data_contato: e.target.value })} className={`${campo} w-full`} />
              </label>
              <label className="sm:col-span-4">
                <span className={lab}>Observação</span>
                <textarea rows={2} value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} className={`${campo} w-full`} />
              </label>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-xs text-stone-500">
                {f.acompanhamento.atualizado_em
                  ? `Atualizado por ${f.acompanhamento.atualizado_por} em ${new Date(f.acompanhamento.atualizado_em).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}`
                  : ""}
              </span>
              <button
                type="button"
                onClick={salvar}
                disabled={salvando}
                className={`${somenteLeitura ? "hidden " : ""}rounded-lg bg-green-700 px-4 py-1.5 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-50 dark:bg-cyan-600`}
              >
                {salvando ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </fieldset>
          <div className="max-h-[45vh] overflow-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  {["Emissão", "Tipo", "Número", "Valor", "IBS/CBS", "CST", "cClassTrib", "CBS", "IBS", "Sectra"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {!docs && (
                  <tr>
                    <td className={`${td} text-stone-500`} colSpan={10}>
                      Carregando…
                    </td>
                  </tr>
                )}
                {docs?.map((d) => (
                  <tr key={d.chave}>
                    <td className={td}>{dia(d.dt_emissao)}</td>
                    <td className={td}>{d.modelo === "57" ? "CT-e" : "NF-e"}</td>
                    <td className={td}>{d.numero}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>{moeda(Number(d.vlr_total ?? 0))}</td>
                    <td className={td}>
                      {d.tem_ibscbs ? <span className="font-bold text-green-700 dark:text-green-400">sim</span> : <span className="font-bold text-red-600">não</span>}
                    </td>
                    <td className={td}>{d.cst_ibscbs}</td>
                    <td className={td}>{d.cclasstrib}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>{d.vlr_cbs != null ? moeda(Number(d.vlr_cbs)) : ""}</td>
                    <td className={`${td} whitespace-nowrap text-right`}>{d.vlr_ibs != null ? moeda(Number(d.vlr_ibs)) : ""}</td>
                    <td className={td}>{d.no_sectra == null ? "—" : d.no_sectra ? "✔" : <span className="font-semibold text-amber-600">não lançada</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
