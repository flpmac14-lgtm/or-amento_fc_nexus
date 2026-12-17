"use client";

// Janela "Relatório de prioridade" — pedido do usuário (17/12/2026): escolhe o
// setor (Caldeiraria, Solda, Usinagem, Jato ou Pintura) e abre o relatório em
// A4 paisagem com os pedidos na ordem da coluna Prioridade (1º, 2º…),
// foto em destaque (app/follow-up/prioridade/page.tsx).

import { useEffect, useMemo, useState } from "react";
import { SETORES_PRIORIDADE, itensPrioridade } from "@/lib/followUp";
import type { ItemFollowUp } from "@/lib/types";

const classeCampo =
  "w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-sm text-stone-900 dark:text-slate-100 outline-none focus:border-green-600 dark:focus:border-cyan-500";

export default function FollowUpRelatorioPrioridade({ itens, onFechar }: { itens: ItemFollowUp[]; onFechar: () => void }) {
  const [setor, setSetor] = useState(SETORES_PRIORIDADE[0].valor);
  const [cliente, setCliente] = useState("");
  const [porFolha, setPorFolha] = useState("6");

  const clientes = useMemo(
    () =>
      [...new Set(itens.filter((i) => i.prioridade).map((i) => i.cliente ?? ""))]
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b, "pt-BR")),
    [itens],
  );
  const contagem = useMemo(
    () => Object.fromEntries(SETORES_PRIORIDADE.map((s) => [s.valor, itensPrioridade(itens, s.valor, cliente).length])),
    [itens, cliente],
  );

  useEffect(() => {
    function tecla(e: KeyboardEvent) {
      if (e.key === "Escape") onFechar();
    }
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onFechar]);

  function gerar() {
    const qs = new URLSearchParams({ setor, folha: porFolha });
    if (cliente) qs.set("cliente", cliente);
    window.open(`/follow-up/prioridade?${qs}`, "_blank");
    onFechar();
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onClick={onFechar}>
      <div
        className="flex w-full max-w-md flex-col gap-4 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h2 className="text-lg font-bold text-stone-900 dark:text-white">Relatório de prioridade</h2>
          <p className="text-sm text-stone-600 dark:text-slate-400">
            Pedidos com número na coluna Prioridade, na ordem 1º, 2º, 3º… Só entram os que ainda não estão 100% no setor.
            Sai em folha A4 paisagem, com a foto em destaque.
          </p>
        </div>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs text-stone-500 dark:text-slate-400">Setor</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {SETORES_PRIORIDADE.map((s) => (
              <label
                key={s.valor}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${
                  setor === s.valor
                    ? "border-orange-500 bg-orange-50 font-semibold text-orange-900 dark:border-orange-400 dark:bg-orange-950/40 dark:text-orange-200"
                    : "border-stone-300 text-stone-700 hover:border-orange-400 dark:border-slate-700 dark:text-slate-300"
                }`}
              >
                <span className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="setor-prioridade"
                    value={s.valor}
                    checked={setor === s.valor}
                    onChange={() => setSetor(s.valor)}
                    className="accent-orange-500"
                  />
                  {s.nome}
                </span>
                <span className="font-mono text-xs text-stone-500 dark:text-slate-400">{contagem[s.valor]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex flex-col gap-1 text-xs text-stone-500 dark:text-slate-400">
          Cliente
          <select value={cliente} onChange={(e) => setCliente(e.target.value)} className={classeCampo}>
            <option value="">Todos os clientes</option>
            {clientes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-stone-500 dark:text-slate-400">
          Pedidos por folha
          <select value={porFolha} onChange={(e) => setPorFolha(e.target.value)} className={classeCampo}>
            <option value="4">4 por folha (foto bem grande)</option>
            <option value="6">6 por folha</option>
          </select>
        </label>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onFechar}
            className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-1.5 text-sm text-stone-700 dark:text-slate-300"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={gerar}
            disabled={!contagem[setor]}
            title={contagem[setor] ? "" : "Nenhum pedido com prioridade pendente nesse setor"}
            className="rounded-lg bg-green-600 dark:bg-cyan-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-green-700 dark:hover:bg-cyan-500 disabled:opacity-50"
          >
            Gerar relatório
          </button>
        </div>
      </div>
    </div>
  );
}
