"use client";

// Aba Corte (laser) — pedido explícito do usuário: o operador do corte a
// laser acha o programa pelo número (o "Nº do programa" que o projetista
// põe na Croqui de corte) e marca com UM TOQUE: Cortando, Finalizado ou
// Falta material. Tem que ser fácil até no celular, com o mínimo de
// digitação: teclado numérico, botões grandes, programas recentes em
// "cartões" pra só tocar. Quem marcou e quando fica gravado (app/corte.py).
// Programa manual (pedido do usuário): se o número ainda não está na Croqui
// de corte, o operador lança e marca assim mesmo; quando o projetista puser
// o número na Croqui, as peças se juntam sozinhas (mesmo número).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  listarProgramasCorte,
  marcarProgramaCorte,
  salvarNriCorte,
  salvarOrdemCorte,
  trocarMaquinaCorte,
} from "@/lib/api";
import { rotuloCliente } from "@/lib/clientes";
import { MAQUINAS, infoMaquina, maquinaPadrao } from "@/lib/maquinaCorte";
import { formatarNumero } from "@/lib/format";
import { emailParaLogin } from "@/lib/loginInterno";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import type { MaquinaCorte, MarcaCorte, ProgramaCorte } from "@/lib/types";
import CorteHistorico from "@/components/CorteHistorico";
import { NumeroPrograma, usePdfsCorte } from "@/components/PdfPrograma";
import { useLimparComF4 } from "@/lib/atalhoLimpar";
import { repetirComAbaVisivel } from "@/lib/repetir";

const RECARREGAR_A_CADA_MS = 2 * 60 * 1000;
// "Recentes" = liberados pelo projetista nos últimos dias e ainda não finalizados.
const DIAS_RECENTES = 30;

// MACs (obras) das peças do programa — pedido do usuário: aparecer em cada programa.
function rotuloMac(mac: string | null): string | null {
  const m = mac?.trim();
  if (!m) return null;
  return /^mac/i.test(m) ? m : `MAC ${m}`;
}

function rotuloPeca(i: { mac: string | null; cliente: string | null }): string | null {
  const mac = rotuloMac(i.mac);
  if (!mac) return null;
  const cliente = rotuloCliente(i.cliente);
  return cliente ? `${mac} (${cliente})` : mac;
}

function clientesDe(p: ProgramaCorte): string[] {
  return [...new Set(p.itens.map((i) => rotuloCliente(i.cliente)).filter((c): c is string => !!c))].sort();
}

function soMacsDe(p: ProgramaCorte): string[] {
  return [...new Set(p.itens.map((i) => rotuloMac(i.mac)).filter((m): m is string => !!m))].sort();
}

function macsDe(p: ProgramaCorte): string[] {
  return [...new Set(p.itens.map(rotuloPeca).filter((m): m is string => !!m))].sort();
}

type Filtro = "recentes" | "cortando" | "falta" | "finalizados" | "todos";

// Busca por outros campos além do nº do programa (pedido do usuário):
// desenho, MAC, pedido etc. — procura nas peças de cada programa e soma
// aos filtros de situação (Para cortar, Cortando…).
type Campo = "programa" | "desenho" | "mac" | "pedido" | "descricao" | "mp" | "cliente" | "nri";

const CAMPOS: { campo: Campo; rotulo: string; dica: string }[] = [
  { campo: "programa", rotulo: "Programa", dica: "Digite o número" },
  { campo: "desenho", rotulo: "Desenho", dica: "Nº do desenho" },
  { campo: "mac", rotulo: "MAC", dica: "Nº da MAC (obra)" },
  { campo: "pedido", rotulo: "Pedido", dica: "Nº do pedido" },
  { campo: "descricao", rotulo: "Descrição", dica: "Parte da descrição da peça" },
  { campo: "mp", rotulo: "MP", dica: "Matéria-prima (ex.: CH 1/4)" },
  { campo: "cliente", rotulo: "Cliente", dica: "Código do cliente (A1, W1…)" },
  { campo: "nri", rotulo: "NRI", dica: "Nº do NRI" },
];

// Compara sem acento, maiúscula, espaço, ponto ou traço: "DES-12.3" acha "des123".
function normalizar(t: string | null | undefined): string {
  return (t ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9/]/g, "");
}

function combina(p: ProgramaCorte, campo: Campo, termo: string): boolean {
  const t = normalizar(termo);
  if (!t) return true;
  const tem = (v: string | null | undefined) => normalizar(v).includes(t);
  switch (campo) {
    case "programa":
      return p.programa.startsWith(termo);
    case "nri":
      return tem(p.nri);
    case "mp":
      return p.mps.some(tem) || p.itens.some((i) => tem(i.mp));
    case "mac": {
      const semMac = t.replace(/^mac/, "");
      return p.itens.some((i) => normalizar(i.mac).replace(/^mac/, "").includes(semMac));
    }
    case "cliente":
      return p.itens.some((i) => tem(i.cliente) || tem(rotuloCliente(i.cliente)));
    default:
      return p.itens.some((i) => tem(i[campo]));
  }
}

const MARCAS: {
  marca: MarcaCorte;
  rotulo: string;
  icone: string;
  ligado: string;
  desligado: string;
}[] = [
  {
    marca: "cortando",
    rotulo: "Cortando",
    icone: "▶",
    ligado: "bg-amber-400 text-stone-900 border-amber-500",
    desligado: "border-amber-400 text-amber-700 dark:text-amber-300",
  },
  {
    marca: "finalizado",
    rotulo: "Finalizado",
    icone: "✔",
    ligado: "bg-green-600 text-white border-green-700",
    desligado: "border-green-600 text-green-700 dark:text-green-400",
  },
  {
    marca: "falta_material",
    rotulo: "Falta material",
    icone: "⚠",
    ligado: "bg-red-600 text-white border-red-700",
    desligado: "border-red-500 text-red-600 dark:text-red-400",
  },
];

function programaManual(programa: string): ProgramaCorte {
  return {
    programa,
    itens: [],
    liberado_em: null,
    manual: true,
    mps: [],
    pecas: 0,
    projetistas: [],
    cortando_em: null,
    cortando_por: null,
    finalizado_em: null,
    finalizado_por: null,
    falta_material_em: null,
    falta_material_por: null,
    nri: null,
    nri_por: null,
    nri_em: null,
    maquina: maquinaPadrao(programa),
    maquina_trocada: false,
    maquina_por: null,
    ordem: null,
    nao_cortar: false,
    ordem_por: null,
    ordem_em: null,
  };
}

function situacao(p: ProgramaCorte): { texto: string; classe: string } {
  if (p.finalizado_em)
    return { texto: "Finalizado", classe: "bg-green-600 text-white" };
  if (p.falta_material_em)
    return { texto: "Falta material", classe: "bg-red-600 text-white" };
  if (p.cortando_em)
    return { texto: "Cortando", classe: "bg-amber-400 text-stone-900" };
  return {
    texto: "A cortar",
    classe: "bg-stone-200 text-stone-700 dark:bg-slate-700 dark:text-slate-200",
  };
}

function quando(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// comHistorico: a aba "Histórico de serviço" (pedido do usuário) — pra quem
// acompanha; o operador (perfil corte) fica só com os programas.
export default function Corte({
  comHistorico = true,
}: {
  comHistorico?: boolean;
}) {
  // PDF do programa na pasta de corte (pedido do usuário) — components/PdfPrograma.tsx.
  const { pdfsDe, abrir: abrirPdf } = usePdfsCorte();
  // Pedido do usuário: quem está apontando dá duplo clique no programa pra ver
  // o PDF. Com PDF, 1 clique abre o programa só depois de um instante (dá
  // tempo do 2º clique); sem PDF, abre na hora como antes.
  const esperaClique = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cliqueCartao(programa: string, detalhe: number) {
    if (!pdfsDe(programa).length) return setAbertoNum(programa);
    if (esperaClique.current) clearTimeout(esperaClique.current);
    if (detalhe > 1) return; // 2º clique: quem age é o onDoubleClick
    esperaClique.current = setTimeout(() => {
      esperaClique.current = null;
      setAbertoNum(programa);
    }, 280);
  }
  function duploCliqueCartao(programa: string) {
    if (esperaClique.current) clearTimeout(esperaClique.current);
    esperaClique.current = null;
    abrirPdf(programa);
  }
  const [tela, setTela] = useState<"programas" | "historico">("programas");
  const [salvo, setSalvo] = useState("");
  const [programas, setProgramas] = useState<ProgramaCorte[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [usuario, setUsuario] = useState<string | null>(null);
  const [numero, setNumero] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("recentes");
  const [campo, setCampo] = useState<Campo>("programa");
  const porPrograma = campo === "programa";
  // Busca por desenho/MAC/pedido…: só os programas com alguma peça que combina.
  const buscados = useMemo(
    () =>
      numero && !porPrograma
        ? programas.filter((p) => combina(p, campo, numero))
        : programas,
    [programas, numero, campo, porPrograma],
  );
  const [abertoNum, setAbertoNum] = useState<string | null>(null);
  const [salvando, setSalvando] = useState<MarcaCorte | null>(null);
  const [agora, setAgora] = useState(0);
  // NRI (pedido do usuário): anotado no apontamento; grava no "Salvar".
  const [nri, setNri] = useState("");
  // Ordem de corte (pedido do usuário): bolinha no canto do cartão — toca,
  // digita 1, 2, 3… e grava no Enter (ou ao sair do campo). Vazio apaga.
  const [ordemEditando, setOrdemEditando] = useState<string | null>(null);
  const [ordemValor, setOrdemValor] = useState("");

  useEffect(() => {
    let ativo = true;
    function buscar() {
      listarProgramasCorte()
        .then((l) => {
          if (!ativo) return;
          setProgramas(l);
          setAgora(Date.now());
          setErro("");
        })
        .catch((e: Error) => ativo && setErro(e.message))
        .finally(() => ativo && setCarregando(false));
    }
    buscar();
    const pararRecarga = repetirComAbaVisivel(buscar, RECARREGAR_A_CADA_MS);
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(
        ({ data }) =>
          ativo &&
          data.user?.email &&
          setUsuario(emailParaLogin(data.user.email)),
      );
    return () => {
      ativo = false;
      pararRecarga();
    };
  }, []);

  const porNumero = useMemo(
    () => new Map(programas.map((p) => [p.programa, p])),
    [programas],
  );
  const aberto = abertoNum ? (porNumero.get(abertoNum) ?? null) : null;
  const nriSalvo = aberto?.nri ?? "";
  // Ao abrir outro programa (ou o NRI gravado mudar), o campo começa com o NRI já gravado.
  const [nriDe, setNriDe] = useState("");
  const chaveNri = `${abertoNum ?? ""}|${nriSalvo}`;
  if (nriDe !== chaveNri) {
    setNriDe(chaveNri);
    setNri(nriSalvo);
  }

  const contagem = useMemo(() => {
    const limite = agora - DIAS_RECENTES * 86400000;
    const c = {
      recentes: 0,
      cortando: 0,
      falta: 0,
      finalizados: 0,
      todos: buscados.length,
    };
    for (const p of buscados) {
      if (p.finalizado_em) c.finalizados++;
      else {
        if (p.cortando_em) c.cortando++;
        if (p.falta_material_em) c.falta++;
        if (
          p.cortando_em ||
          p.falta_material_em ||
          p.manual ||
          (p.liberado_em && new Date(p.liberado_em).getTime() >= limite)
        )
          c.recentes++;
      }
    }
    return c;
  }, [buscados, agora]);

  const lista = useMemo(() => {
    // O que está cortando sempre no topo (pedido do usuário); depois os que
    // têm ordem de corte (1º, 2º…); o resto segue a ordem do servidor
    // (programa mais novo primeiro).
    // X (não é para cortar) vai pro fim.
    const peso = (p: ProgramaCorte) =>
      situacao(p).texto === "Cortando" ? -1 : p.nao_cortar ? 2e9 : (p.ordem ?? 1e9);
    const cortandoPrimeiro = (l: ProgramaCorte[]) =>
      [...l].sort((a, b) => peso(a) - peso(b) || 0);
    if (numero && porPrograma)
      return cortandoPrimeiro(
        programas.filter((p) => p.programa.startsWith(numero)).slice(0, 60),
      );
    const limite = agora - DIAS_RECENTES * 86400000;
    return cortandoPrimeiro(buscados.filter((p) => {
      if (filtro === "todos") return true;
      if (filtro === "finalizados") return !!p.finalizado_em;
      if (p.finalizado_em) return false;
      if (filtro === "cortando") return !!p.cortando_em;
      if (filtro === "falta") return !!p.falta_material_em;
      return (
        !!p.cortando_em ||
        !!p.falta_material_em ||
        p.manual ||
        (!!p.liberado_em && new Date(p.liberado_em).getTime() >= limite)
      );
    }));
  }, [programas, buscados, porPrograma, numero, filtro, agora]);

  function digitar(valor: string) {
    if (!porPrograma) return setNumero(valor);
    const so = valor.replace(/\D/g, "");
    setNumero(so);
    // Número completo (nenhum outro programa começa com ele): abre direto.
    if (
      so &&
      porNumero.has(so) &&
      !programas.some((p) => p.programa !== so && p.programa.startsWith(so))
    )
      setAbertoNum(so);
  }

  // "Salvar" — pedido do usuário: cada toque já grava; aqui confere com o
  // servidor, avisa e fecha o painel.
  async function salvarEFechar(numeroProg: string) {
    setSalvando("cortando");
    setErro("");
    try {
      if (nri !== nriSalvo) await salvarNriCorte(numeroProg, nri, usuario);
      const l = await listarProgramasCorte();
      setProgramas(l);
      setSalvo(
        `✓ Programa ${numeroProg} salvo às ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`,
      );
      setAbertoNum(null);
      setNumero("");
      setTimeout(() => setSalvo(""), 4000);
    } catch (e) {
      setErro(`Não consegui confirmar com o servidor: ${(e as Error).message}`);
    } finally {
      setSalvando(null);
    }
  }

  // Número que ainda não existe: cria só na tela; grava no servidor ao marcar.
  function lancarManual(n: string) {
    if (!porNumero.has(n)) setProgramas((l) => [programaManual(n), ...l]);
    setAbertoNum(n);
  }

  useLimparComF4("corte", () => {
    setNumero("");
    setFiltro("recentes");
    setCampo("programa");
  });

  function editarOrdem(p: ProgramaCorte) {
    setOrdemEditando(p.programa);
    setOrdemValor(p.nao_cortar ? "X" : p.ordem ? String(p.ordem) : "");
  }

  async function salvarOrdem(p: ProgramaCorte) {
    setOrdemEditando(null);
    // X = não é para cortar (pedido do usuário): bolinha com X vermelho.
    const ordem = ordemValor === "X" ? "X" : ordemValor ? Number(ordemValor) || null : null;
    if (ordem === "X" ? p.nao_cortar : !p.nao_cortar && ordem === p.ordem) return;
    setErro("");
    try {
      const atualizado = await salvarOrdemCorte(p.programa, ordem, usuario);
      setProgramas((l) =>
        l.map((x) => (x.programa === atualizado.programa ? atualizado : x)),
      );
    } catch (e) {
      setErro((e as Error).message);
    }
  }

  // Às vezes um corta o programa do outro (pedido do usuário).
  async function trocarMaquina(p: ProgramaCorte, maquina: MaquinaCorte) {
    setSalvando("cortando");
    setErro("");
    try {
      const atualizado = await trocarMaquinaCorte(p.programa, maquina, usuario);
      setProgramas((l) =>
        l.map((x) => (x.programa === atualizado.programa ? atualizado : x)),
      );
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(null);
    }
  }

  async function marcar(p: ProgramaCorte, marca: MarcaCorte) {
    const valor = !p[`${marca}_em`];
    setSalvando(marca);
    setErro("");
    try {
      const atualizado = await marcarProgramaCorte(
        p.programa,
        marca,
        valor,
        usuario,
      );
      setProgramas((l) =>
        l.map((x) => (x.programa === atualizado.programa ? atualizado : x)),
      );
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setSalvando(null);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
      {comHistorico && (
        <div className="flex w-fit gap-1 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-1 text-sm">
          {(
            [
              ["programas", "Programas"],
              ["historico", "Histórico de serviço"],
            ] as const
          ).map(([t, r]) => (
            <button
              key={t}
              type="button"
              onClick={() => setTela(t)}
              className={`rounded-md px-4 py-1.5 font-medium ${
                tela === t
                  ? "bg-green-600 dark:bg-cyan-500 text-white dark:text-slate-950"
                  : "text-stone-600 dark:text-slate-400"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      )}
      {tela === "historico" ? (
        <CorteHistorico />
      ) : (
        <>
          {salvo && (
            <div className="rounded-xl border-2 border-green-600 bg-green-50 dark:bg-green-950/40 p-3 text-center text-lg font-bold text-green-700 dark:text-green-300">
              {salvo}
            </div>
          )}
          <div className="rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-3 sm:p-4">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-sm font-semibold text-stone-700 dark:text-slate-300">
                Buscar por
              </span>
              {CAMPOS.map((c) => (
                <button
                  key={c.campo}
                  type="button"
                  onClick={() => {
                    setCampo(c.campo);
                    setNumero("");
                  }}
                  className={`rounded-lg border px-3 py-1 text-sm font-semibold ${
                    campo === c.campo
                      ? "border-sky-600 bg-sky-600 text-white dark:border-cyan-500 dark:bg-cyan-600"
                      : "border-stone-300 text-stone-600 dark:border-slate-600 dark:text-slate-300"
                  }`}
                >
                  {c.rotulo}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-1">
              <span className="sr-only">
                {CAMPOS.find((c) => c.campo === campo)?.rotulo}
              </span>
              <div className="flex gap-2">
                <input
                  value={numero}
                  onChange={(e) => digitar(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && numero && porPrograma)
                      if (porNumero.has(numero)) setAbertoNum(numero);
                      else lancarManual(numero);
                  }}
                  inputMode={porPrograma ? "numeric" : "text"}
                  pattern={porPrograma ? "[0-9]*" : undefined}
                  autoComplete="off"
                  placeholder={CAMPOS.find((c) => c.campo === campo)?.dica}
                  className="h-16 min-w-0 flex-1 rounded-xl border-2 border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-4 font-mono text-3xl font-bold text-stone-900 dark:text-white outline-none focus:border-green-600 dark:focus:border-cyan-400"
                />
                {numero && (
                  <button
                    type="button"
                    onClick={() => setNumero("")}
                    aria-label="Limpar"
                    className="h-16 w-16 shrink-0 rounded-xl border-2 border-stone-300 dark:border-slate-600 text-2xl text-stone-600 dark:text-slate-300"
                  >
                    ✕
                  </button>
                )}
              </div>
            </label>
            {(!numero || !porPrograma) && (
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
                {(
                  [
                    ["recentes", `Para cortar (${contagem.recentes})`],
                    ["cortando", `Cortando (${contagem.cortando})`],
                    ["falta", `Falta material (${contagem.falta})`],
                    ["finalizados", `Finalizados (${contagem.finalizados})`],
                    ["todos", `Todos (${contagem.todos})`],
                  ] as [Filtro, string][]
                ).map(([f, rotulo]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setFiltro(f)}
                    className={`shrink-0 rounded-full border-2 px-4 py-2 text-sm font-semibold ${
                      filtro === f
                        ? "border-green-600 bg-green-600 text-white dark:border-cyan-500 dark:bg-cyan-600"
                        : "border-stone-300 text-stone-700 dark:border-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {rotulo}
                  </button>
                ))}
              </div>
            )}
          </div>

          {erro && (
            <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
              {erro}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {MAQUINAS.map((m) => {
              const daMaquina = lista.filter(
                (p) => p.maquina === m.maquina,
              );
              const pecas = daMaquina.reduce((t, p) => t + (p.pecas || 0), 0);
              return (
                <section
                  key={m.maquina}
                  className={`flex flex-col gap-2 rounded-xl border-2 ${m.borda} bg-white/60 dark:bg-slate-900/30 p-2 sm:p-3`}
                >
                  <div className="flex items-baseline justify-between gap-2 px-1">
                    <h2 className={`text-xl font-extrabold ${m.titulo}`}>
                      {m.icone} {m.rotulo}{" "}
                      <span className="font-mono">({daMaquina.length})</span>
                    </h2>
                    <span className="text-xs text-stone-500 dark:text-slate-400">
                      {m.regra} · {formatarNumero(pecas, 0)} peça(s)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {daMaquina.map((p) => {
                      const s = situacao(p);
                      return (
                        <div key={p.programa} className="relative min-w-0">
                        {ordemEditando === p.programa ? (
                          <input
                            autoFocus
                            value={ordemValor}
                            onChange={(e) =>
                              setOrdemValor(
                                /x/i.test(e.target.value)
                                  ? "X"
                                  : e.target.value.replace(/\D/g, "").slice(0, 3),
                              )
                            }
                            onBlur={() => salvarOrdem(p)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") e.currentTarget.blur();
                              if (e.key === "Escape") setOrdemEditando(null);
                            }}
                            autoComplete="off"
                            aria-label={`Ordem de corte do programa ${p.programa}`}
                            className="absolute right-1.5 top-1.5 z-10 h-11 w-11 rounded-full border-2 border-green-600 bg-white text-center font-mono text-lg font-extrabold text-stone-900 outline-none dark:border-cyan-400 dark:bg-slate-950 dark:text-white"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => editarOrdem(p)}
                            title={
                              p.nao_cortar
                                ? `Não é para cortar${p.ordem_por ? ` · por ${p.ordem_por}` : ""} — toque para mudar`
                                : p.ordem
                                ? `${p.ordem}º a cortar${p.ordem_por ? ` · por ${p.ordem_por}` : ""} — toque para mudar`
                                : "Toque para pôr a ordem de corte (1, 2, 3…) ou X = não cortar"
                            }
                            aria-label={`Ordem de corte do programa ${p.programa}`}
                            className={`absolute right-1.5 top-1.5 z-10 flex h-11 w-11 items-center justify-center rounded-full font-mono font-extrabold active:scale-95 ${
                              p.nao_cortar
                                ? "bg-red-600 text-2xl text-white shadow"
                                : p.ordem
                                ? "bg-green-700 text-lg text-white shadow dark:bg-cyan-500 dark:text-slate-950"
                                : "border-2 border-dashed border-stone-300 text-sm text-stone-400 dark:border-slate-600 dark:text-slate-500"
                            }`}
                          >
                            {p.nao_cortar ? "✕" : p.ordem ? `${p.ordem}º` : "#"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => cliqueCartao(p.programa, e.detail)}
                          onDoubleClick={() => duploCliqueCartao(p.programa)}
                          title={
                            pdfsDe(p.programa).length
                              ? "Toque para apontar · duplo clique abre o PDF"
                              : undefined
                          }
                          className="flex h-full w-full min-w-0 flex-col gap-1 rounded-xl border-2 border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 pr-14 text-left active:scale-[0.98] hover:border-green-600 dark:hover:border-cyan-500"
                        >
                          <span className="font-mono text-2xl font-bold leading-tight text-stone-900 dark:text-white">
                            <NumeroPrograma programa={p.programa} />
                          </span>
                          <span className="flex flex-wrap gap-1">
                            <span
                              className={`w-fit rounded px-2 py-0.5 text-xs font-bold ${s.classe}`}
                            >
                              {s.texto}
                            </span>
                            {p.nri && (
                              <span className="w-fit rounded border border-stone-400 px-2 py-0.5 font-mono text-xs font-bold text-stone-700 dark:border-slate-500 dark:text-slate-200">
                                NRI {p.nri}
                              </span>
                            )}
                            {p.maquina_trocada && (
                      <span className="w-fit rounded border border-violet-500 px-2 py-0.5 text-xs font-bold text-violet-700 dark:text-violet-300">
                        ↔ trocado
                      </span>
                    )}
                    {p.manual && (
                              <span className="w-fit rounded border border-sky-500 px-2 py-0.5 text-xs font-bold text-sky-700 dark:text-sky-300">
                                Manual
                              </span>
                            )}
                          </span>
                          {clientesDe(p).length > 0 && (
                            <span className="break-words text-sm font-extrabold leading-tight text-green-800 dark:text-cyan-300">
                              {clientesDe(p).join(" · ")}
                            </span>
                          )}
                          {soMacsDe(p).length > 0 && (
                            <span className="break-words text-[11px] font-semibold leading-tight text-stone-700 dark:text-slate-300">
                              {soMacsDe(p).join(" · ")}
                            </span>
                          )}
                          <span className="truncate text-[11px] text-stone-600 dark:text-slate-400">
                            {p.manual
                              ? "ainda não está na Croqui"
                              : p.mps.join(" · ") || "—"}
                          </span>
                          <span className="text-[11px] text-stone-500 dark:text-slate-500">
                            {formatarNumero(p.pecas, 0)} peça(s) ·{" "}
                            {p.itens.length} item(ns)
                          </span>
                        </button>
                        </div>
                      );
                    })}
                  </div>
                  {daMaquina.length === 0 && !carregando && (
                    <p className="py-4 text-center text-sm text-stone-500 dark:text-slate-400">
                      Nada aqui.
                    </p>
                  )}
                </section>
              );
            })}
          </div>
          {numero && porPrograma && !porNumero.has(numero) && !carregando && (
            <button
              type="button"
              onClick={() => lancarManual(numero)}
              className="mx-auto flex w-full max-w-md flex-col items-center gap-1 rounded-2xl border-4 border-dashed border-sky-500 bg-sky-50 px-4 py-4 text-sky-800 active:scale-[0.98] dark:bg-sky-950/40 dark:text-sky-200"
            >
              <span className="text-2xl font-extrabold">
                + Lançar programa {numero} manualmente
              </span>
              <span className="text-xs">
                Ainda não está na Croqui de corte. Marque o status agora; as
                peças aparecem quando o projetista colocar o número lá.
              </span>
            </button>
          )}
          {lista.length === 0 && (
            <p className="py-10 text-center text-stone-500 dark:text-slate-400">
              {carregando
                ? "Carregando… (o servidor pode levar até 1 minuto para acordar)"
                : numero && porPrograma
                  ? `Nenhum programa começando com ${numero}.`
                  : numero
                  ? `Nenhum programa com ${CAMPOS.find((c) => c.campo === campo)?.rotulo} "${numero}" neste filtro — tente "Todos".`
                  : "Nenhum programa aqui."}
            </p>
          )}
        </>
      )}

      {aberto && (
        <div
          className="fixed inset-0 z-[70] flex items-stretch justify-center bg-black/60 sm:items-center sm:p-4"
          onClick={() => setAbertoNum(null)}
        >
          <div
            className="flex h-full w-full flex-col overflow-y-auto bg-stone-50 dark:bg-slate-950 sm:h-auto sm:max-h-[92vh] sm:max-w-3xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-stone-200 dark:border-slate-800 bg-stone-50 dark:bg-slate-950 p-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-slate-400">
                  Programa ·{" "}
                  <span className={infoMaquina(aberto.maquina).titulo}>
                    {infoMaquina(aberto.maquina).icone}{" "}
                    {infoMaquina(aberto.maquina).rotulo}
                  </span>
                  {aberto.nao_cortar && (
                    <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-white">✕ não é para cortar</span>
                  )}
                  {aberto.ordem && (
                    <span className="ml-2 rounded-full bg-green-700 px-2 py-0.5 text-white dark:bg-cyan-500 dark:text-slate-950">
                      {aberto.ordem}º a cortar
                    </span>
                  )}
                </p>
                <p
                  className="font-mono text-5xl font-extrabold leading-none text-stone-900 dark:text-white"
                  onDoubleClick={() => abrirPdf(aberto.programa)}
                  title={
                    pdfsDe(aberto.programa).length
                      ? "Duplo clique abre o PDF"
                      : undefined
                  }
                >
                  <NumeroPrograma programa={aberto.programa} />
                </p>
                {pdfsDe(aberto.programa).length > 0 && (
                  <button
                    type="button"
                    onClick={() => abrirPdf(aberto.programa)}
                    className="mt-2 rounded-xl border-2 border-blue-600 bg-blue-50 px-4 py-2 text-lg font-bold text-blue-700 active:scale-[0.98] dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-300"
                  >
                    📄 Abrir PDF do programa
                  </button>
                )}
                {aberto.manual ? (
                  <p className="mt-2 max-w-md rounded-lg border border-sky-400 bg-sky-50 px-2 py-1 text-sm text-sky-800 dark:bg-sky-950/40 dark:text-sky-200">
                    <strong>Lançado manualmente</strong> — ainda não está na
                    Croqui de corte. Quando o projetista colocar esse número lá,
                    as peças aparecem aqui sozinhas.
                  </p>
                ) : (
                  <p className="mt-2 text-sm text-stone-700 dark:text-slate-300">
                    <strong>{aberto.mps.join(" · ") || "—"}</strong>
                  </p>
                )}
                {macsDe(aberto).length > 0 && (
                  <p className="text-base font-bold text-stone-800 dark:text-slate-200">
                    {macsDe(aberto).join(" · ")}
                  </p>
                )}
                <p className="text-sm text-stone-600 dark:text-slate-400">
                  {formatarNumero(aberto.pecas, 0)} peça(s) ·{" "}
                  {aberto.itens.length} item(ns)
                  {aberto.projetistas.length > 0 &&
                    ` · projetista ${aberto.projetistas.join(", ")}`}
                  {aberto.liberado_em &&
                    ` · liberado ${quando(aberto.liberado_em)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAbertoNum(null)}
                className="h-14 shrink-0 rounded-xl border-2 border-stone-300 dark:border-slate-600 px-4 text-lg font-semibold text-stone-700 dark:text-slate-200"
              >
                ✕ Fechar
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
              {MARCAS.map((m) => {
                const ligado = !!aberto[`${m.marca}_em`];
                const por = aberto[`${m.marca}_por`];
                return (
                  <button
                    key={m.marca}
                    type="button"
                    disabled={salvando !== null}
                    onClick={() => marcar(aberto, m.marca)}
                    className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-4 px-3 py-3 text-2xl font-extrabold transition active:scale-[0.97] disabled:opacity-60 ${
                      ligado
                        ? m.ligado
                        : `bg-white dark:bg-slate-900 ${m.desligado}`
                    }`}
                  >
                    <span>
                      {ligado ? "☑" : "☐"} {m.icone} {m.rotulo}
                    </span>
                    <span className="text-xs font-medium opacity-90">
                      {salvando === m.marca
                        ? "salvando…"
                        : ligado
                          ? `${por ?? ""} · ${quando(aberto[`${m.marca}_em`])}`
                          : "toque para marcar"}
                    </span>
                  </button>
                );
              })}
            </div>

            {(() => {
              const outra = MAQUINAS.find((m) => m.maquina !== aberto.maquina)!;
              return (
                <div className="px-4 pb-3">
                  <button
                    type="button"
                    disabled={salvando !== null}
                    onClick={() => trocarMaquina(aberto, outra.maquina)}
                    className={`h-14 w-full rounded-2xl border-4 bg-white text-lg font-extrabold active:scale-[0.98] disabled:opacity-60 dark:bg-slate-900 ${outra.borda} ${outra.titulo}`}
                  >
                    ↔ Alterar para {outra.icone} {outra.rotulo}
                  </button>
                  {aberto.maquina_trocada && (
                    <p className="mt-1 text-center text-xs text-stone-500 dark:text-slate-400">
                      Trocado para {infoMaquina(aberto.maquina).rotulo}
                      {aberto.maquina_por ? ` por ${aberto.maquina_por}` : ""} (pela regra seria{" "}
                      {infoMaquina(maquinaPadrao(aberto.programa)).rotulo})
                    </p>
                  )}
                </div>
              );
            })()}

            <label className="flex flex-col gap-1 px-4 pb-3">
              <span className="text-sm font-semibold text-stone-700 dark:text-slate-300">
                Nº do NRI
                {aberto.nri && aberto.nri_por && (
                  <span className="ml-2 font-normal text-stone-500 dark:text-slate-500">
                    gravado por {aberto.nri_por} · {quando(aberto.nri_em)}
                  </span>
                )}
              </span>
              <input
                value={nri}
                onChange={(e) => setNri(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && salvando === null)
                    salvarEFechar(aberto.programa);
                }}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                placeholder="Digite o número do NRI"
                className="h-20 w-full rounded-2xl border-4 border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-950 px-4 font-mono text-4xl font-bold text-stone-900 dark:text-white outline-none focus:border-green-600 dark:focus:border-cyan-400"
              />
            </label>

            <div className="px-4 pb-3">
              <button
                type="button"
                disabled={salvando !== null}
                onClick={() => salvarEFechar(aberto.programa)}
                className="h-16 w-full rounded-2xl bg-green-700 text-2xl font-extrabold text-white active:scale-[0.98] disabled:opacity-60 dark:bg-cyan-600"
              >
                💾 Salvar
              </button>
            </div>

            <div className="flex flex-col gap-2 px-4 pb-6">
              <p className="text-sm font-semibold text-stone-700 dark:text-slate-300">
                Peças do programa
              </p>
              {aberto.itens.map((i) => (
                <div
                  key={i.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-lg font-bold text-stone-900 dark:text-white">
                      {i.desenho ?? "—"}
                    </p>
                    <p className="truncate text-sm text-stone-700 dark:text-slate-300">
                      {i.descricao}
                    </p>
                    <p className="truncate text-xs text-stone-500 dark:text-slate-500">
                      {rotuloPeca(i) ? `${rotuloPeca(i)} · ` : ""}{i.pedido} · {i.mp ?? "—"}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-3xl font-extrabold text-stone-900 dark:text-white">
                      {formatarNumero(i.qtt ?? 0, 0)}
                    </p>
                    <p className="text-xs text-stone-500 dark:text-slate-500">
                      {i.un ?? "PÇ"}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
