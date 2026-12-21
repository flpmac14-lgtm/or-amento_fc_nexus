"use client";

// Perfil de parâmetros — pedido do usuário (21/12/2026): aplica de uma vez um
// conjunto de taxas (caldeiraria h/kg e R$/h, pintura, corte, transporte…) no
// orçamento aberto, e salva as taxas atuais como perfil novo. Ver
// lib/perfisParametros.ts e app/api/orcamento-perfis.
import { useEffect, useMemo, useState } from "react";
import {
  PERFIS_FIXOS,
  PERFIL_PADRAO_ID,
  ROTULOS_PARAMETRO,
  parametrosDoResultado,
  type ChavePerfil,
  type PerfilParametros,
} from "@/lib/perfisParametros";
import { formatarNumero } from "@/lib/format";

interface Props {
  perfilAtivo: string | null;
  parametrosAtuais: Record<string, number | null> | undefined;
  onAplicar: (perfil: PerfilParametros) => Promise<void>;
}

const BOTAO =
  "rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium text-stone-800 dark:text-slate-200 transition-colors hover:border-green-600/50 dark:hover:border-cyan-500/50 disabled:cursor-not-allowed disabled:opacity-50";

export default function PainelPerfilParametros({ perfilAtivo, parametrosAtuais, onAplicar }: Props) {
  const [salvos, setSalvos] = useState<PerfilParametros[]>([]);
  // null = segue o perfil em uso no orçamento aberto.
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [nomeNovo, setNomeNovo] = useState("");

  async function buscarSalvos(): Promise<PerfilParametros[]> {
    const r = await fetch("/api/orcamento-perfis");
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro ?? `Falha ao carregar os perfis (${r.status}).`);
    return (j.perfis ?? []).map((p: PerfilParametros) => ({ ...p, fixo: false }));
  }

  async function carregar() {
    setSalvos(await buscarSalvos());
  }

  useEffect(() => {
    let vivo = true;
    buscarSalvos()
      .then((lista) => vivo && setSalvos(lista))
      .catch((e) => vivo && setErro(e instanceof Error ? e.message : "Falha ao carregar os perfis."));
    return () => {
      vivo = false;
    };
  }, []);

  const todos = useMemo(() => [...PERFIS_FIXOS, ...salvos], [salvos]);
  // Ao abrir um orçamento com perfil, ele já aparece escolhido na lista.
  const idEscolhido = escolhido ?? todos.find((p) => p.nome === perfilAtivo)?.id ?? PERFIL_PADRAO_ID;
  const perfil = todos.find((p) => p.id === idEscolhido) ?? PERFIS_FIXOS[0];

  async function aplicar() {
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      await onAplicar(perfil);
      setAviso(`Perfil "${perfil.nome}" aplicado.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao aplicar o perfil.");
    } finally {
      setOcupado(false);
    }
  }

  async function salvarAtual() {
    const nome = nomeNovo.trim();
    if (!nome) {
      setErro("Dê um nome ao perfil.");
      return;
    }
    if (PERFIS_FIXOS.some((p) => p.nome.toLowerCase() === nome.toLowerCase())) {
      setErro("Esse nome é de um perfil fixo — escolha outro.");
      return;
    }
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch("/api/orcamento-perfis", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, parametros: parametrosDoResultado(parametrosAtuais) }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro ?? `Falha ao salvar (${r.status}).`);
      await carregar();
      setEscolhido(j.perfil.id);
      setNomeNovo("");
      setSalvando(false);
      setAviso(`Perfil "${nome}" salvo com as taxas atuais.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao salvar o perfil.");
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (perfil.fixo) return;
    setOcupado(true);
    setErro(null);
    setAviso(null);
    try {
      const r = await fetch(`/api/orcamento-perfis?id=${encodeURIComponent(perfil.id)}`, { method: "DELETE" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro ?? `Falha ao excluir (${r.status}).`);
      setEscolhido(PERFIL_PADRAO_ID);
      await carregar();
      setAviso(`Perfil "${perfil.nome}" excluído.`);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Falha ao excluir o perfil.");
    } finally {
      setOcupado(false);
    }
  }

  const chaves = Object.keys(perfil.parametros) as ChavePerfil[];

  return (
    <section className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold text-stone-900 dark:text-white">Perfil de parâmetros</h2>
        <span className="text-xs text-stone-500 dark:text-slate-400">
          Em uso: <strong className="text-stone-800 dark:text-slate-200">{perfilAtivo ?? "Padrão do sistema"}</strong>
        </span>
      </div>
      <p className="mt-1 text-xs text-stone-500 dark:text-slate-500">
        Aplica de uma vez as taxas de um tipo de peça. Peso, área de pintura, usinagem, croquis e contingência continuam
        nos cartões do Cálculo manual.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <select
          value={idEscolhido}
          onChange={(e) => setEscolhido(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-stone-900 dark:text-slate-100 sm:flex-none sm:w-96"
        >
          {PERFIS_FIXOS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nome}
            </option>
          ))}
          {salvos.length > 0 && (
            <optgroup label="Salvos">
              {salvos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button
          type="button"
          onClick={aplicar}
          disabled={ocupado}
          className="rounded-lg bg-green-600 px-4 py-2 text-sm font-bold text-white hover:bg-green-500 disabled:opacity-50 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
        >
          {ocupado ? "Aplicando…" : "Aplicar"}
        </button>
        <button type="button" onClick={() => setSalvando((s) => !s)} disabled={ocupado} className={BOTAO}>
          Salvar taxas atuais como perfil
        </button>
        {!perfil.fixo && (
          <button type="button" onClick={excluir} disabled={ocupado} className={`${BOTAO} text-red-600 dark:text-red-400`}>
            Excluir perfil
          </button>
        )}
      </div>

      {salvando && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={nomeNovo}
            onChange={(e) => setNomeNovo(e.target.value)}
            placeholder="nome do perfil (ex.: Estrutura leve Andritz)"
            className="min-w-0 flex-1 rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-stone-900 dark:text-slate-100 sm:flex-none sm:w-96"
          />
          <button type="button" onClick={salvarAtual} disabled={ocupado} className={BOTAO}>
            Salvar
          </button>
          <span className="text-xs text-stone-500 dark:text-slate-500">
            Guarda as taxas que estão no &quot;Custo por processo&quot; agora (mesmo nome = atualiza).
          </span>
        </div>
      )}

      {perfil.descricao && <p className="mt-3 text-xs text-stone-600 dark:text-slate-400">{perfil.descricao}</p>}
      {chaves.length > 0 && (
        <ul className="mt-2 grid grid-cols-1 gap-x-6 gap-y-0.5 text-xs text-stone-600 dark:text-slate-400 sm:grid-cols-2 lg:grid-cols-3">
          {chaves.map((c) => (
            <li key={c}>
              {ROTULOS_PARAMETRO[c]}: <strong className="text-stone-800 dark:text-slate-200">{formatarNumero(perfil.parametros[c] ?? 0)}</strong>
            </li>
          ))}
        </ul>
      )}

      {aviso && <p className="mt-2 text-xs text-green-700 dark:text-cyan-300">{aviso}</p>}
      {erro && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{erro}</p>}
    </section>
  );
}
