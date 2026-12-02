"use client";

// Peças visuais da Inteligência Fiscal (02/12/2026): mesmo visual da aba Reforma.
import { useMemo, useState } from "react";

export const cartao = "rounded-xl border border-stone-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900";
export const th = "sticky top-0 z-10 bg-stone-100 px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-stone-600 dark:bg-slate-800 dark:text-slate-300";
export const td = "border-t border-stone-100 px-3 py-2 align-top dark:border-slate-800";
export const campo = "rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-sm text-stone-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
export const botao =
  "inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
export const botaoPrimario =
  "inline-flex items-center gap-1.5 rounded-lg bg-green-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-green-800 disabled:opacity-50 dark:bg-cyan-600 dark:hover:bg-cyan-700";

export const moeda = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const moedaCurta = (v: number) => {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  return a >= 1e6 ? `${s}R$ ${(a / 1e6).toFixed(2).replace(".", ",")} mi` : a >= 1e3 ? `${s}R$ ${Math.round(a / 1e3).toLocaleString("pt-BR")} mil` : `${s}${moeda(a)}`;
};
export const inteiro = (v: number | null | undefined) => Math.round(v ?? 0).toLocaleString("pt-BR");
export const pctFmt = (v: number, casas = 1) => `${v.toFixed(casas).replace(".", ",")}%`;
export const dia = (s: string | null | undefined) => (s ? s.slice(0, 10).split("-").reverse().join("/") : "—");
export const mesRot = (m: string) => `${["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"][Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)}`;
export const cnpjFmt = (c: string | null | undefined) =>
  c && c.length === 14 ? c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : (c ?? "—");

const COR_SELO: Record<string, string> = {
  verde: "bg-green-100 text-green-800 dark:bg-green-500/15 dark:text-green-300",
  vermelho: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  ambar: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  azul: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300",
  cinza: "bg-stone-200 text-stone-700 dark:bg-slate-700 dark:text-slate-200",
  roxo: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300",
};
export function Selo({ cor = "cinza", children, title }: { cor?: keyof typeof COR_SELO | string; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${COR_SELO[cor] ?? COR_SELO.cinza}`}>
      {children}
    </span>
  );
}
export const corPrioridade = (p: string) => (p === "Alta" ? "vermelho" : p === "Média" ? "ambar" : "cinza");
export const corRisco = (r: string) => (r === "Alto" ? "vermelho" : r === "Médio" ? "ambar" : r === "Baixo" ? "verde" : "cinza");
export const corClasse = (c: string) => (c === "A" ? "verde" : c === "B" ? "azul" : "cinza");
export const corSituacao = (s: string) => (s === "vigente" ? "verde" : s === "provisorio" ? "ambar" : s === "premissa" ? "roxo" : "vermelho");
export const rotSituacao = (s: string) => ({ vigente: "Vigente", provisorio: "Provisório", a_confirmar: "A confirmar", premissa: "Premissa" })[s] ?? s;

/** Marca visual: valor REAL (das notas) ou PROJETADO (simulação). */
export function Origem({ tipo }: { tipo: "real" | "projetado" | "estimado" }) {
  return tipo === "real" ? (
    <Selo cor="verde" title="Valor destacado nos XMLs de 2026">REAL</Selo>
  ) : tipo === "projetado" ? (
    <Selo cor="roxo" title="Projeção com parâmetros e premissas — não é valor real">PROJETADO</Selo>
  ) : (
    <Selo cor="ambar" title="Estimativa — validar com o escritório">ESTIMADO</Selo>
  );
}

export function Kpi({ valor, rotulo, detalhe, cor = "border-l-stone-400", onClick, origem }: { valor: string; rotulo: string; detalhe?: string; cor?: string; onClick?: () => void; origem?: "real" | "projetado" | "estimado" }) {
  const C = onClick ? "button" : "div";
  return (
    <C
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={`${cartao} border-l-4 ${cor} text-left ${onClick ? "cursor-pointer transition hover:shadow-md hover:ring-1 hover:ring-green-600/30 dark:hover:ring-cyan-500/30" : ""}`}
      title={onClick ? "Clique para ver os documentos" : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xl font-black text-stone-900 dark:text-white sm:text-2xl">{valor}</p>
        {origem && <Origem tipo={origem} />}
      </div>
      <p className="text-xs font-semibold text-stone-600 dark:text-slate-300">{rotulo}</p>
      {detalhe && <p className="text-[11px] text-stone-500 dark:text-slate-400">{detalhe}</p>}
    </C>
  );
}

export function Secao({ titulo, sub, acoes, children, ajuda }: { titulo: string; sub?: string; acoes?: React.ReactNode; children: React.ReactNode; ajuda?: string }) {
  return (
    <section className={cartao}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold uppercase tracking-wide text-stone-700 dark:text-slate-300">{titulo}</h2>
          {sub && <p className="text-xs text-stone-500 dark:text-slate-400">{sub}</p>}
        </div>
        {acoes && <div className="flex flex-wrap gap-2">{acoes}</div>}
      </div>
      {children}
      {ajuda && <p className="mt-3 rounded-lg bg-stone-50 p-2 text-xs text-stone-600 dark:bg-slate-800/60 dark:text-slate-400">💡 {ajuda}</p>}
    </section>
  );
}

export type Coluna<T> = { t: string; v?: (r: T) => number | string | null; r: (r: T) => React.ReactNode; dir?: boolean; w?: string };

/** Tabela com ordenação por coluna, busca e paginação. */
export function Tabela<T>({ colunas, linhas, busca, porPagina = 50, onLinha, vazio = "Nada para mostrar." }: { colunas: Coluna<T>[]; linhas: T[]; busca?: (r: T) => string; porPagina?: number; onLinha?: (r: T) => void; vazio?: string }) {
  const [ord, setOrd] = useState<{ i: number; asc: boolean } | null>(null);
  const [q, setQ] = useState("");
  const [pag, setPag] = useState(0);
  const filtradas = useMemo(() => {
    const termo = q.trim().toLowerCase();
    let l = termo && busca ? linhas.filter((r) => busca(r).toLowerCase().includes(termo)) : linhas;
    if (ord && colunas[ord.i]?.v) {
      const f = colunas[ord.i].v!;
      l = [...l].sort((a, b) => {
        const x = f(a);
        const y = f(b);
        const c = typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""), "pt-BR");
        return ord.asc ? c : -c;
      });
    }
    return l;
  }, [linhas, q, ord, colunas, busca]);
  const paginas = Math.max(1, Math.ceil(filtradas.length / porPagina));
  const atual = Math.min(pag, paginas - 1);
  const vis = filtradas.slice(atual * porPagina, atual * porPagina + porPagina);
  return (
    <div className="flex flex-col gap-2">
      {busca && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${campo} w-64`} placeholder="Buscar…" value={q} onChange={(e) => (setQ(e.target.value), setPag(0))} />
          <span className="text-xs text-stone-500 dark:text-slate-400">{inteiro(filtradas.length)} linha(s)</span>
        </div>
      )}
      <div className="max-h-[65vh] overflow-auto rounded-lg border border-stone-200 dark:border-slate-800">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {colunas.map((c, i) => (
                <th key={c.t + i} className={`${th} ${c.dir ? "text-right" : ""} ${c.w ?? ""} ${c.v ? "cursor-pointer select-none hover:text-stone-900 dark:hover:text-white" : ""}`} onClick={() => c.v && setOrd((o) => (o?.i === i ? { i, asc: !o.asc } : { i, asc: false }))}>
                  {c.t}
                  {ord?.i === i ? (ord.asc ? " ▲" : " ▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {vis.map((r, k) => (
              <tr key={k} onClick={onLinha ? () => onLinha(r) : undefined} className={`${onLinha ? "cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-800/60" : ""} text-stone-800 dark:text-slate-200`}>
                {colunas.map((c, i) => (
                  <td key={i} className={`${td} ${c.dir ? "text-right tabular-nums" : ""}`}>
                    {c.r(r)}
                  </td>
                ))}
              </tr>
            ))}
            {!vis.length && (
              <tr>
                <td className={`${td} text-center text-stone-500`} colSpan={colunas.length}>
                  {vazio}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {paginas > 1 && (
        <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-slate-400">
          <button type="button" className={botao} disabled={atual === 0} onClick={() => setPag(atual - 1)}>
            ‹
          </button>
          página {atual + 1} de {paginas}
          <button type="button" className={botao} disabled={atual >= paginas - 1} onClick={() => setPag(atual + 1)}>
            ›
          </button>
        </div>
      )}
    </div>
  );
}

/** Pareto: barras (participação) + linha do acumulado, com as faixas A/B. */
export function Pareto({ dados, limA, limB, rotulo }: { dados: { nome: string; participacao: number; acumulado: number; classe: string }[]; limA: number; limB: number; rotulo: string }) {
  const max = 40;
  const d = dados.slice(0, max);
  const W = 720;
  const H = 230;
  const pad = { l: 34, r: 34, t: 10, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const bw = d.length ? iw / d.length : 0;
  const maxP = Math.max(1, ...d.map((x) => x.participacao));
  const y = (v: number) => pad.t + ih - (v / 100) * ih;
  const yb = (v: number) => pad.t + ih - (v / maxP) * ih;
  const cor = (c: string) => (c === "A" ? "#15803d" : c === "B" ? "#0284c7" : "#a8a29e");
  const linha = d.map((x, i) => `${pad.l + i * bw + bw / 2},${y(x.acumulado)}`).join(" ");
  return (
    <figure className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="min-w-[560px] text-stone-500 dark:text-slate-400" role="img" aria-label={`Gráfico de Pareto — ${rotulo}`}>
        {[limA, limB].map((l) => (
          <g key={l}>
            <line x1={pad.l} x2={W - pad.r} y1={y(l)} y2={y(l)} stroke="currentColor" strokeDasharray="3 3" strokeOpacity="0.5" />
            <text x={W - pad.r + 3} y={y(l) + 3} fontSize="9" fill="currentColor">
              {l}%
            </text>
          </g>
        ))}
        {d.map((x, i) => (
          <rect key={i} x={pad.l + i * bw + bw * 0.12} y={yb(x.participacao)} width={bw * 0.76} height={pad.t + ih - yb(x.participacao)} fill={cor(x.classe)} rx="1.5">
            <title>{`${i + 1}º ${x.nome}: ${x.participacao.toFixed(1)}% (acumulado ${x.acumulado.toFixed(1)}%) — classe ${x.classe}`}</title>
          </rect>
        ))}
        <polyline points={linha} fill="none" stroke="#f59e0b" strokeWidth="2" />
        {d.map((x, i) => (
          <circle key={i} cx={pad.l + i * bw + bw / 2} cy={y(x.acumulado)} r="2.2" fill="#f59e0b" />
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="currentColor" />
        <text x={pad.l - 4} y={pad.t + 8} fontSize="9" textAnchor="end" fill="currentColor">
          {maxP.toFixed(0)}%
        </text>
        <text x={pad.l} y={H - 8} fontSize="9" fill="currentColor">
          {d.length < dados.length ? `${d.length} maiores de ${dados.length} — ${rotulo}` : rotulo}
        </text>
      </svg>
      <figcaption className="mt-1 flex flex-wrap gap-3 text-xs text-stone-500 dark:text-slate-400">
        <span>
          <span className="mr-1 inline-block h-2 w-3 rounded-sm bg-green-700" />A
        </span>
        <span>
          <span className="mr-1 inline-block h-2 w-3 rounded-sm bg-sky-600" />B
        </span>
        <span>
          <span className="mr-1 inline-block h-2 w-3 rounded-sm bg-stone-400" />C
        </span>
        <span>
          <span className="mr-1 inline-block h-0.5 w-4 bg-amber-500 align-middle" />% acumulado (eixo 0–100%)
        </span>
      </figcaption>
    </figure>
  );
}

/** Barras mensais lado a lado (até 2 séries). */
export function BarrasMensais({ meses, series, onClick }: { meses: string[]; series: { nome: string; cor: string; valores: number[] }[]; onClick?: (mes: string, serie: number) => void }) {
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  return (
    <div>
      <div className="flex h-48 items-end gap-1.5 overflow-x-auto pb-1">
        {meses.map((m, i) => (
          <div key={m} className="flex min-w-[42px] flex-1 flex-col items-center gap-1">
            <div className="flex h-40 w-full items-end justify-center gap-0.5">
              {series.map((s, k) => (
                <button
                  key={k}
                  type="button"
                  onClick={onClick ? () => onClick(m, k) : undefined}
                  className={`w-full max-w-[18px] rounded-t ${s.cor} ${onClick ? "hover:opacity-80" : "cursor-default"}`}
                  style={{ height: `${Math.max(1, (s.valores[i] / max) * 100)}%` }}
                  title={`${s.nome} — ${mesRot(m)}: ${moeda(s.valores[i])}`}
                />
              ))}
            </div>
            <span className="text-[10px] text-stone-500 dark:text-slate-400">{mesRot(m)}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex flex-wrap gap-3 text-xs text-stone-500 dark:text-slate-400">
        {series.map((s) => (
          <span key={s.nome}>
            <span className={`mr-1 inline-block h-2 w-3 rounded-sm ${s.cor}`} />
            {s.nome}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Barra horizontal simples (ranking). */
export function BarraH({ itens, onClick }: { itens: { nome: string; valor: number; sub?: string; chave?: string }[]; onClick?: (chave: string) => void }) {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <ul className="flex flex-col gap-1.5">
      {itens.map((i) => (
        <li key={i.nome + (i.chave ?? "")}>
          <button type="button" onClick={onClick && i.chave ? () => onClick(i.chave!) : undefined} className={`w-full text-left ${onClick ? "hover:opacity-80" : "cursor-default"}`}>
            <div className="flex justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-stone-700 dark:text-slate-200">{i.nome}</span>
              <span className="shrink-0 tabular-nums text-stone-600 dark:text-slate-300">{moedaCurta(i.valor)}</span>
            </div>
            <div className="mt-0.5 h-2 rounded bg-stone-100 dark:bg-slate-800">
              <div className="h-2 rounded bg-green-700 dark:bg-cyan-600" style={{ width: `${(i.valor / max) * 100}%` }} />
            </div>
            {i.sub && <p className="text-[10px] text-stone-500 dark:text-slate-400">{i.sub}</p>}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Medidor semicircular (indicador de preparação). */
export function Medidor({ valor, rotulo }: { valor: number; rotulo: string }) {
  const v = Math.max(0, Math.min(100, valor));
  const a = Math.PI * (1 - v / 100);
  const x = 60 + 48 * Math.cos(a);
  const y = 60 - 48 * Math.sin(a);
  const cor = v >= 75 ? "#15803d" : v >= 50 ? "#f59e0b" : "#dc2626";
  return (
    <svg viewBox="0 0 120 72" className="w-40" role="img" aria-label={`${rotulo}: ${v.toFixed(0)}%`}>
      <path d="M12 60 A48 48 0 0 1 108 60" fill="none" stroke="currentColor" strokeOpacity="0.15" strokeWidth="10" strokeLinecap="round" className="text-stone-500" />
      <path d={`M12 60 A48 48 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)}`} fill="none" stroke={cor} strokeWidth="10" strokeLinecap="round" />
      <text x="60" y="56" textAnchor="middle" fontSize="20" fontWeight="800" fill={cor}>
        {v.toFixed(0)}%
      </text>
      <text x="60" y="70" textAnchor="middle" fontSize="7.5" className="fill-stone-500 dark:fill-slate-400">
        {rotulo}
      </text>
    </svg>
  );
}

export function Modal({ titulo, sub, fechar, children, largo }: { titulo: string; sub?: string; fechar: () => void; children: React.ReactNode; largo?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:p-8" onClick={fechar}>
      <div className={`${cartao} w-full ${largo ? "max-w-6xl" : "max-w-3xl"} shadow-xl`} onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-stone-900 dark:text-white">{titulo}</h3>
            {sub && <p className="text-xs text-stone-500 dark:text-slate-400">{sub}</p>}
          </div>
          <button type="button" className={botao} onClick={fechar}>
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
