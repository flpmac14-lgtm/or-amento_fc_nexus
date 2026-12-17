"use client";

// Relatório de prioridade por setor — pedido do usuário (17/12/2026): os pedidos
// com a coluna Prioridade preenchida (1º, 2º…), de um setor (Caldeiraria,
// Solda, Usinagem, Jato ou Pintura), sempre em folha A4 paisagem, didático,
// com a FOTO em destaque e só as informações que importam pro chão de fábrica.
// Só entram os pedidos que ainda não estão 100% na etapa do setor.
// Parâmetros: ?setor=solda&cliente=W1&folha=4|6

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { renderBrandIcon } from "@/app/brand-icon";
import { listarFollowUp, urlImagemFollowUp } from "@/lib/api";
import { nomeClienteRelatorio } from "@/lib/clientes";
import { formatarDataBr, formatarNumero } from "@/lib/format";
import { ETAPAS, ROTULO_PRAZO, SETORES_PRIORIDADE, itensPrioridade, normalizarBusca, situacaoPrazo } from "@/lib/followUp";
import type { ItemFollowUp } from "@/lib/types";

const COR_PRAZO: Record<string, string> = {
  atrasado: "bg-red-600 text-white",
  hoje: "bg-orange-500 text-white",
  proximo: "bg-amber-300 text-amber-950",
  no_prazo: "bg-green-100 text-green-900",
  sem_prazo: "bg-stone-200 text-stone-700",
};

// Mesma regra do Relatório por obra: Fornecedor / Terceirizado vazio (ou "macfab") = Macfab.
function localFabricacao(i: ItemFollowUp): string {
  const f = (i.fornecedor ?? "").trim();
  return !f || normalizarBusca(f).startsWith("macfa") ? "Macfab" : f;
}

function corEtapa(v: number | null): string {
  if (v === null || v <= 0) return "bg-white text-stone-400";
  if (v >= 100) return "bg-green-600 text-white";
  return "bg-amber-300 text-amber-950";
}

function Cartao({ item, setor, grande }: { item: ItemFollowUp; setor: (typeof SETORES_PRIORIDADE)[number] | undefined; grande: boolean }) {
  const foto = item.imagens[0];
  const avanco = setor ? (item[setor.etapa] ?? 0) : null;
  const prazo = situacaoPrazo(item.prazo_contratual);
  const local = localFabricacao(item);
  const pintura = setor?.valor === "pintura" || setor?.valor === "jato";
  const imagem = (
    <div className={`relative flex items-center justify-center overflow-hidden rounded border border-stone-300 bg-white ${grande ? "h-full w-[58%] shrink-0" : "min-h-[30mm] w-full flex-1"}`}>
      {foto ? (
        // eslint-disable-next-line @next/next/no-img-element -- imagem servida pelo calc_engine
        <img src={urlImagemFollowUp(foto.sha256)} alt="" className="h-full w-full object-contain" />
      ) : (
        <span className="text-[10px] text-stone-400">sem foto</span>
      )}
      <span className="absolute left-1 top-1 flex h-[11mm] min-w-[11mm] items-center justify-center rounded-full border-2 border-white bg-orange-500 px-1 font-mono text-[17px] font-black text-white shadow">
        {item.prioridade}º
      </span>
    </div>
  );
  return (
    <article className={`flex h-full break-inside-avoid gap-2 overflow-hidden rounded-md border-2 border-stone-400 p-1.5 ${grande ? "flex-row" : "flex-col"}`}>
      {imagem}
      <div className={`flex min-w-0 flex-col gap-1 leading-tight ${grande ? "flex-1 text-[11px]" : "flex-none text-[9.5px]"}`}>
        <div className="flex items-baseline justify-between gap-1">
          <span className={`font-mono font-bold ${grande ? "text-[16px]" : "text-[13px]"}`}>{item.po}</span>
          <span className="truncate text-[10px] font-semibold text-stone-600">{nomeClienteRelatorio(item.cliente ?? "")}</span>
        </div>
        <p className={`font-semibold uppercase text-stone-900 ${grande ? "text-[14px] line-clamp-4" : "text-[10.5px] line-clamp-2"}`}>{item.descricao}</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 font-mono">
          <span>
            <b className="font-sans text-stone-500">MAC </b>
            {item.mac}
          </span>
          <span className="truncate">
            <b className="font-sans text-stone-500">Des. </b>
            {item.desenho}
          </span>
          <span>
            <b className="font-sans text-stone-500">Qtd </b>
            <b className="text-[11px]">{item.quantidade ?? "—"}</b>
          </span>
          <span>
            <b className="font-sans text-stone-500">Peso </b>
            {item.peso_total !== null ? `${formatarNumero(item.peso_total, 1)} kg` : "—"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <span className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${COR_PRAZO[prazo]}`}>
            Prazo {item.prazo_contratual ? formatarDataBr(item.prazo_contratual) : "—"}
          </span>
          <span className="text-[8.5px] text-stone-500">{ROTULO_PRAZO[prazo]}</span>
        </div>
        {setor && avanco !== null && (
          <div className="flex items-center gap-1.5">
            <span className="w-[16mm] shrink-0 text-[9px] font-bold uppercase">{setor.nome}</span>
            <div className="relative h-[4mm] flex-1 overflow-hidden rounded border border-stone-400 bg-white">
              <div className="h-full bg-orange-400" style={{ width: `${Math.min(100, avanco)}%` }} />
              <span className="absolute inset-0 flex items-center justify-center text-[9px] font-bold">{avanco}% feito</span>
            </div>
          </div>
        )}
        <div className="flex gap-px">
          {ETAPAS.map((e) => {
            const v = item[e.campo];
            return (
              <span
                key={e.campo}
                title={e.nome}
                className={`flex flex-1 flex-col items-center rounded-sm border border-stone-300 py-px text-[7px] leading-none ${corEtapa(v)} ${setor?.etapa === e.campo ? "ring-2 ring-orange-500" : ""}`}
              >
                <b>{e.rotulo}</b>
                <span>{v === null ? "–" : `${v}`}</span>
              </span>
            );
          })}
        </div>
        {pintura && (item.plano_pintura || item.cor2 || item.cor_2) && (
          <p className="line-clamp-2 rounded bg-sky-50 px-1 text-[8.5px]">
            <b>Pintura:</b> {[item.plano_pintura, item.cor2, item.cor_2].filter(Boolean).join(" · ")}
          </p>
        )}
        {local !== "Macfab" && (
          <p className="rounded bg-amber-100 px-1 text-[8.5px] font-semibold text-amber-900">Terceirizado: {local}</p>
        )}
        {item.falta_material && !item.material_chegou && (
          <p className="rounded bg-red-100 px-1 text-[8.5px] font-bold text-red-800">⚠ Falta material</p>
        )}
        {item.obs_felipe_marcelo && (
          <p className={`text-[8.5px] text-stone-700 ${grande ? "line-clamp-4" : "line-clamp-2"}`}>
            <b>Obs.:</b> {item.obs_felipe_marcelo}
          </p>
        )}
      </div>
    </article>
  );
}

function Relatorio() {
  const params = useSearchParams();
  const [setorValor, setSetorValor] = useState(params.get("setor") ?? SETORES_PRIORIDADE[0].valor);
  const [cliente, setCliente] = useState(params.get("cliente") ?? "");
  const [porFolha, setPorFolha] = useState(params.get("folha") === "4" ? 4 : 6);
  const [todos, setTodos] = useState<ItemFollowUp[] | null>(null);
  const [erro, setErro] = useState("");
  const [geradoEm] = useState(() => new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }));
  const setor = SETORES_PRIORIDADE.find((s) => s.valor === setorValor);

  useEffect(() => {
    let ativo = true;
    listarFollowUp()
      .then((r) => ativo && setTodos(r.itens))
      .catch((e: Error) => ativo && setErro(e.message));
    return () => {
      ativo = false;
    };
  }, []);

  useEffect(() => {
    document.title = `Prioridade - ${setor?.nome ?? ""}${cliente ? ` - ${cliente}` : ""}`;
  }, [setor, cliente]);

  const itens = useMemo(() => itensPrioridade(todos ?? [], setorValor, cliente), [todos, setorValor, cliente]);
  const clientes = useMemo(
    () => [...new Set((todos ?? []).filter((i) => i.prioridade).map((i) => i.cliente ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [todos],
  );
  const folhas = useMemo(() => {
    const f: ItemFollowUp[][] = [];
    for (let n = 0; n < itens.length; n += porFolha) f.push(itens.slice(n, n + porFolha));
    return f;
  }, [itens, porFolha]);

  if (erro) return <p className="p-8 text-red-600">{erro}</p>;
  if (!todos) return <p className="p-8 text-stone-500">Carregando relatório… (o servidor pode levar até 1 minuto para acordar)</p>;

  const classeCampo = "rounded-lg border border-stone-400 bg-white px-2 py-1.5 text-sm text-stone-800";
  const peso = itens.reduce((s, i) => s + (i.peso_total ?? 0), 0);
  const atrasados = itens.filter((i) => situacaoPrazo(i.prazo_contratual) === "atrasado").length;

  return (
    <div className="min-h-screen bg-stone-200 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[297mm] flex-wrap items-center justify-end gap-2 px-4 print:hidden">
        <select value={setorValor} onChange={(e) => setSetorValor(e.target.value)} className={`mr-auto ${classeCampo} font-semibold`} aria-label="Setor">
          {SETORES_PRIORIDADE.map((s) => (
            <option key={s.valor} value={s.valor}>
              {s.nome}
            </option>
          ))}
        </select>
        <select value={cliente} onChange={(e) => setCliente(e.target.value)} className={classeCampo} aria-label="Cliente">
          <option value="">Todos os clientes</option>
          {clientes.map((c) => (
            <option key={c} value={c}>
              {nomeClienteRelatorio(c)}
            </option>
          ))}
        </select>
        <select value={porFolha} onChange={(e) => setPorFolha(Number(e.target.value))} className={classeCampo} aria-label="Pedidos por folha">
          <option value={4}>4 por folha</option>
          <option value={6}>6 por folha</option>
        </select>
        <button type="button" onClick={() => window.print()} className="rounded-lg bg-green-700 px-4 py-2 text-sm font-bold text-white hover:bg-green-600">
          Imprimir / Salvar PDF
        </button>
        <button type="button" onClick={() => window.close()} className="rounded-lg border border-stone-400 bg-white px-4 py-2 text-sm text-stone-700 hover:bg-stone-100">
          Fechar
        </button>
      </div>

      {folhas.length === 0 && (
        <main className="folha-coleta mx-auto max-w-[297mm] bg-white p-[8mm] text-center text-stone-500 shadow-lg">
          Nenhum pedido com prioridade pendente em {setor?.nome ?? "—"}
          {cliente ? ` do cliente ${nomeClienteRelatorio(cliente)}` : ""}. Coloque o número na coluna Prioridade do Follow up.
        </main>
      )}

      {folhas.map((folha, n) => (
        <main
          key={n}
          className="folha-coleta mx-auto mb-6 flex h-[210mm] w-[297mm] flex-col gap-2 bg-white p-[8mm] text-stone-900 shadow-lg break-after-page print:mb-0 print:h-[194mm] print:w-auto print:p-0 print:shadow-none"
        >
          <header className="flex shrink-0 items-center justify-between gap-4 border-b-4 border-orange-500 pb-1.5">
            <div className="flex items-baseline gap-3">
              <h1 className="text-[22px] font-black uppercase tracking-wide">
                Prioridade · <span className="text-orange-600">{setor?.nome}</span>
              </h1>
              {cliente && <span className="text-sm font-semibold text-stone-600">{nomeClienteRelatorio(cliente)}</span>}
            </div>
            <div className="flex gap-4 text-right text-[10px] text-stone-500">
              <p>
                Pedidos <span className="block font-mono text-sm font-bold text-stone-900">{itens.length}</span>
              </p>
              <p>
                Atrasados <span className={`block font-mono text-sm font-bold ${atrasados ? "text-red-600" : "text-stone-900"}`}>{atrasados}</span>
              </p>
              <p>
                Peso total <span className="block font-mono text-sm font-bold text-stone-900">{formatarNumero(peso, 0)} kg</span>
              </p>
              <p>
                Gerado em <span className="block font-medium text-stone-700">{geradoEm}</span>
              </p>
              <p>
                Folha <span className="block font-mono text-sm font-bold text-stone-900">{n + 1}/{folhas.length}</span>
              </p>
            </div>
          </header>

          <section
            className="grid min-h-0 flex-1 gap-2"
            style={{
              gridTemplateColumns: `repeat(${porFolha === 4 ? 2 : 3}, minmax(0, 1fr))`,
              gridTemplateRows: "repeat(2, minmax(0, 1fr))",
            }}
          >
            {folha.map((i) => (
              <Cartao key={i.id} item={i} setor={setor} grande={porFolha === 4} />
            ))}
          </section>

          <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-stone-300 pt-1 text-[8px] text-stone-500">
            <span>
              Ordem pela coluna Prioridade do Follow up (1º primeiro; empate = prazo mais próximo). Etapas: verde = 100%, amarelo =
              em andamento, branco = não começou; contorno laranja = etapa deste setor. Quando o setor chega a 100%, o pedido sai
              do relatório.
            </span>
            <span className="flex shrink-0 items-center gap-1 italic">
              {renderBrandIcon(12)} Desenvolvido por FC Nexus
            </span>
          </footer>
        </main>
      ))}
    </div>
  );
}

export default function RelatorioPrioridade() {
  return (
    <Suspense fallback={<p className="p-8 text-stone-500">Carregando relatório…</p>}>
      <Relatorio />
    </Suspense>
  );
}
