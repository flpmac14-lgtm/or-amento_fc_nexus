"use client";

// Croqui de corte — pedido explícito do usuário: "filha" do Material de
// compra (aba MACLM), como o Follow up é da Controle de obras. Importada da
// aba "Croqui 2" do "Croqui de corte rev 01.1.xlsb"; agora é editada aqui.
// Fixas (PROCV pelo Pedido, travadas): Mac, Descrição, Desenho, MP, L, Pos,
// QT, QT_1, QTT, UN. Editáveis: Status, Projetista, Nº do programa,
// Observação — Status "Fazendo" grava Dt.Fazendo, "Pausado" Dt.Pausado e
// "Feito" Dt.Feito (no servidor, ver services/calc_engine/app/croqui_corte.py).
// Tempo (pedido do usuário, 08/10): quanto ficou Fazendo até Feito / Pausado,
// só na jornada; João e Honório corrigem ou apagam essas datas (✏️ / 🗑️ na
// Última edição).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  editarItemCroquiCorte,
  editarLoteCroquiCorte,
  editarTemposCroquiCorte,
  excluirTemposCroquiCorte,
  listarCroquiCorte,
  listarNotificacoesCroquiCorte,
} from "@/lib/api";
import { perfilModulo } from "@/lib/acesso";
import { usuarioEfetivo } from "@/lib/verComo";
import { duracao } from "@/lib/painel";
import { formatarNumero } from "@/lib/format";
import { compararValores, normalizarBusca } from "@/lib/followUp";
import { emailParaLogin } from "@/lib/loginInterno";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import type { ImagemFollowUp, ItemCroquiCorte } from "@/lib/types";
import { CelulaEditavel, IconeCadeado } from "@/components/FollowUpEdicao";
import FollowUpSino from "@/components/FollowUpSino";
import { NumeroPrograma, usePdfsCorte } from "@/components/PdfPrograma";
import { useLimparComF4 } from "@/lib/atalhoLimpar";
import { repetirComAbaVisivel } from "@/lib/repetir";
import { COR_STATUS, fotosDe, tempoMin, type FotosRef } from "@/lib/croquiCorte";
import { urlImagemFollowUp } from "@/lib/api";
import { GaleriaImagens } from "@/components/FollowUpDetalhe";
import CroquiApontar from "@/components/CroquiApontar";
import CroquiRelatorioEdicoes from "@/components/CroquiRelatorioEdicoes";
import { podeVerFinanceiro } from "@/lib/financeiro";
import { contaPcp } from "@/lib/pcp";

// Modo Apontar (cartões + lote, pedido do usuário 19/11/2026) × Planilha.
const CHAVE_MODO = "fcnexus.croquicorte.modo";
const CHAVE_LARGURAS = "fcnexus.croquicorte.larguras";
type Modo = "apontar" | "planilha";

const RECARREGAR_A_CADA_MS = 5 * 60 * 1000;

// Colunas que dá pra "puxar" como no Excel (arrastar o quadradinho do canto).
const PUXAVEIS = new Set<Campo>(["status", "projetista", "n_programa", "observacao"]);

type Campo = keyof ItemCroquiCorte;
type Tipo = "codigo" | "texto" | "numero" | "datahora" | "status" | "lista" | "editavel" | "edicao" | "programa" | "tempo";

interface Coluna {
  campo: Campo;
  rotulo: string;
  tipo: Tipo;
  fixa?: boolean;
  maxW?: string;
  // Coluna mínima (até 4 algarismos): sem cadeado no cabeçalho e menos espaço.
  estreita?: boolean;
  // Largura ajustável arrastando a borda do cabeçalho (duplo clique volta ao automático).
  redimensionavel?: boolean;
}

// Mesma ordem da aba Croqui 2 + quem editou por último.
const COLUNAS: Coluna[] = [
  { campo: "pedido", rotulo: "Pedido", tipo: "codigo" },
  // Larguras enxutas (pedido do usuário): ver até o Projetista sem rolar; o
  // texto cortado aparece inteiro ao passar o mouse.
  { campo: "mac", rotulo: "Mac", tipo: "codigo", fixa: true, maxW: "max-w-[5.5rem]" },
  // MAC2 = coluna K da MACLM, do lado da Mac (pedido do usuário, 25/11/2026).
  { campo: "mac2", rotulo: "Mac2", tipo: "codigo", fixa: true, maxW: "max-w-[5.5rem]" },
  { campo: "descricao", rotulo: "Descrição", tipo: "texto", fixa: true, maxW: "max-w-[11rem]" },
  // Desenho inteiro e com largura ajustável (pedido do usuário, 26/11/2026).
  { campo: "desenho", rotulo: "Desenho", tipo: "codigo", fixa: true, redimensionavel: true },
  // DesenhoCJ (coluna S) e Código (coluna X) da MACLM — pedido do usuário, 26/11/2026.
  { campo: "desenho_cj", rotulo: "DesenhoCJ", tipo: "codigo", fixa: true, redimensionavel: true },
  { campo: "codigo", rotulo: "Código", tipo: "codigo", fixa: true, redimensionavel: true },
  { campo: "mp", rotulo: "MP", tipo: "texto", fixa: true, maxW: "max-w-[6rem]" },
  { campo: "l", rotulo: "L", tipo: "texto", fixa: true, maxW: "max-w-[2.25rem]", estreita: true },
  // Pos inteira, sem cortar (pedido do usuário: igual vem do Material de compra, ex. 001.001.003).
  { campo: "pos", rotulo: "Pos", tipo: "codigo", fixa: true },
  { campo: "status", rotulo: "Status", tipo: "status" },
  // Pedido do usuário: Nº do programa logo depois do Status.
  { campo: "n_programa", rotulo: "Nº do programa", tipo: "programa" },
  // Validação de dados (pedido do usuário): lista só com os projetistas.
  { campo: "projetista", rotulo: "Projetista", tipo: "lista" },
  { campo: "observacao", rotulo: "Observação", tipo: "editavel", maxW: "max-w-[14rem]" },
  { campo: "dt_fazendo", rotulo: "Dt.Fazendo", tipo: "datahora" },
  { campo: "dt_pausado", rotulo: "Dt.Pausado", tipo: "datahora" },
  { campo: "dt_feito", rotulo: "Dt.Feito", tipo: "datahora" },
  // Tempo Fazendo → Feito / Pausado (ou até agora), só a jornada.
  { campo: "tempo_anterior_min", rotulo: "Tempo", tipo: "tempo" },
  { campo: "qt", rotulo: "QT", tipo: "numero", fixa: true },
  { campo: "qt_1", rotulo: "QT_1", tipo: "numero", fixa: true },
  { campo: "qtt", rotulo: "QTT", tipo: "numero", fixa: true },
  { campo: "un", rotulo: "UN", tipo: "texto", fixa: true },
  { campo: "editado_em", rotulo: "Última edição", tipo: "edicao" },
];

const classeCampo =
  "w-full rounded-lg border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-sm text-stone-900 dark:text-slate-100 outline-none focus:border-green-600 dark:focus:border-cyan-500";
const classeFiltroColuna =
  "w-full min-w-[2rem] rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-xs font-normal normal-case tracking-normal text-stone-800 dark:text-slate-200 outline-none focus:border-green-600 dark:focus:border-cyan-500";

function dataHora(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function exibir(item: ItemCroquiCorte, col: Coluna): string {
  if (col.tipo === "tempo") {
    const m = tempoMin(item);
    return m === null ? "" : duracao(m);
  }
  const v = item[col.campo];
  if (v === null || v === undefined) return "";
  if (col.tipo === "datahora") return dataHora(v as string);
  if (col.tipo === "edicao") return `${item.editado_por ?? ""} ${dataHora(item.editado_em)}`.trim();
  if (col.tipo === "numero" && typeof v === "number") return formatarNumero(v, Number.isInteger(v) ? 0 : 2);
  return String(v);
}

// Nº do programa + subprogramas — pedido do usuário: um mesmo corte pode gerar
// vários programas; o "+" acrescenta outro na mesma linha. Fica tudo no mesmo
// campo separado por vírgula ("380, 381"), que a aba Corte (app/corte.py) já
// separa em um programa por número — cada um com as peças desta linha.
function CelulaProgramas({ valor, salvar }: { valor: string; salvar: (novo: string) => Promise<void> }) {
  const partes = valor.split(",").map((p) => p.trim()).filter(Boolean);
  const [novo, setNovo] = useState<string | null>(null);
  // Pedido do usuário: como no Excel, nº com PDF na pasta de corte = link (duplo clique abre).
  const { pdfsDe, abrir } = usePdfsCorte();

  function gravar(lista: string[]) {
    return salvar(lista.map((p) => p.trim()).filter(Boolean).join(", "));
  }
  function confirmarNovo() {
    const n = (novo ?? "").trim();
    setNovo(null);
    if (n) void gravar([...partes, n]).catch(() => {});
  }

  if (partes.length === 0) {
    return (
      <CelulaEditavel
        valor=""
        tipo="texto"
        exibicao={<span className="text-xs text-stone-300 dark:text-slate-600">+</span>}
        salvar={(v) => gravar([v])}
      />
    );
  }
  return (
    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      {partes.map((p, k) => (
        <div
          key={`${k}-${p}`}
          className={k === 0 ? "" : "rounded bg-stone-100 px-1 dark:bg-slate-800"}
          title={k === 0 ? undefined : "Subprograma — apague o número para tirar"}
        >
          <CelulaEditavel
            valor={p}
            tipo="texto"
            exibicao={<NumeroPrograma programa={p} className="text-xs" />}
            salvar={(v) => gravar(partes.map((x, j) => (j === k ? v : x)))}
            aoDuploClique={pdfsDe(p).length ? () => abrir(p) : undefined}
          />
        </div>
      ))}
      {novo !== null ? (
        <input
          autoFocus
          inputMode="numeric"
          value={novo}
          onChange={(e) => setNovo(e.target.value.replace(/\D/g, ""))}
          onBlur={confirmarNovo}
          onKeyDown={(e) => {
            if (e.key === "Enter") confirmarNovo();
            if (e.key === "Escape") setNovo(null);
          }}
          placeholder="nº"
          className="w-14 rounded border border-green-600 bg-white px-1 py-0.5 text-xs text-stone-900 outline-none dark:border-cyan-500 dark:bg-slate-900 dark:text-slate-100"
        />
      ) : (
        <button
          type="button"
          onClick={() => setNovo("")}
          title="Adicionar subprograma (mesmo corte gerou mais de um programa)"
          className="rounded px-1 text-sm font-bold leading-none text-green-600 hover:bg-green-100 hover:text-green-700 dark:text-green-400 dark:hover:bg-green-950 dark:hover:text-green-300"
        >
          +
        </button>
      )}
    </div>
  );
}

export default function CroquiCorte({ telaCheia = false }: { telaCheia?: boolean }) {
  const [itens, setItens] = useState<ItemCroquiCorte[]>([]);
  const [opcoesStatus, setOpcoesStatus] = useState<string[]>([]);
  const [opcoesProjetista, setOpcoesProjetista] = useState<string[]>(["João", "Honório"]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [editadoPor, setEditadoPor] = useState<string | null>(null);
  // ✏️ / 🗑️ das datas — pedido do usuário: só o João e o Honório (e quem tem acesso total).
  const [podeCorrigir, setPodeCorrigir] = useState(false);
  // Relatório de edições do João e do Honório — só flpmac14 (pedido do usuário, 26/11/2026).
  const [souAdmin, setSouAdmin] = useState(false);
  const [relatorioAberto, setRelatorioAberto] = useState(false);
  const [corrigindo, setCorrigindo] = useState<{ item: ItemCroquiCorte; excluir: boolean } | null>(null);
  // Tempo de quem está Fazendo anda sozinho na tela.
  const [, setTique] = useState(0);
  const [busca, setBusca] = useState("");
  const [status, setStatus] = useState("");
  const [projetista, setProjetista] = useState("");
  const [filtrosColuna, setFiltrosColuna] = useState<Record<string, string>>({});
  const [ordem, setOrdem] = useState<{ campo: Campo; desc: boolean } | null>(null);
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(100);
  // "Salvar tudo" — pedido do usuário, igual ao do Follow up.
  const pendentes = useRef(new Set<Promise<unknown>>());
  const falhas = useRef(new Set<string>());
  const [salvandoTudo, setSalvandoTudo] = useState(false);
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  // Puxar como no Excel: índices (na página) de onde começou e até onde foi.
  const [arraste, setArraste] = useState<{ campo: Campo; valor: string | null; de: number; ate: number } | null>(null);
  const tabela = useRef<HTMLDivElement>(null);
  const [fotos, setFotos] = useState<FotosRef | null>(null);
  const [galeria, setGaleria] = useState<{ imagens: ImagemFollowUp[]; indice: number; titulo: string } | null>(null);
  const [modo, setModo] = useState<Modo>("planilha");
  // Larguras das colunas ajustáveis (px), lembradas neste navegador.
  const [larguras, setLarguras] = useState<Record<string, number>>({});

  function salvarLarguras(novo: Record<string, number>) {
    setLarguras(novo);
    try {
      localStorage.setItem(CHAVE_LARGURAS, JSON.stringify(novo));
    } catch {
      // sem persistência
    }
  }

  function iniciarAjuste(e: React.MouseEvent, campo: string) {
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement as HTMLElement;
    const x0 = e.clientX;
    const w0 = th.getBoundingClientRect().width;
    let atual = w0;
    const mover = (ev: MouseEvent) => {
      atual = Math.max(70, Math.round(w0 + ev.clientX - x0));
      setLarguras((l) => ({ ...l, [campo]: atual }));
    };
    const soltar = () => {
      window.removeEventListener("mousemove", mover);
      window.removeEventListener("mouseup", soltar);
      document.body.classList.remove("cursor-col-resize", "select-none");
      setLarguras((l) => {
        const novo = { ...l, [campo]: atual };
        try {
          localStorage.setItem(CHAVE_LARGURAS, JSON.stringify(novo));
        } catch {
          // sem persistência
        }
        return novo;
      });
    };
    document.body.classList.add("cursor-col-resize", "select-none");
    window.addEventListener("mousemove", mover);
    window.addEventListener("mouseup", soltar);
  }

  function estiloLargura(c: Coluna): React.CSSProperties | undefined {
    const w = c.redimensionavel ? larguras[c.campo] : undefined;
    return w ? { width: w, minWidth: w, maxWidth: w } : undefined;
  }

  function trocarModo(m: Modo) {
    setModo(m);
    try {
      localStorage.setItem(CHAVE_MODO, m);
    } catch {
      // sem persistência
    }
  }

  // Foto trocada no Follow up aparece aqui também (pedido do usuário 07/11/2026): relê a cada 3 min com a aba visível.
  useEffect(() => {
    let versao = "";
    function buscarFotos() {
      fetch(`/api/follow-up/croqui-fotos?v=${encodeURIComponent(versao)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j || j.inalterado) return;
          versao = j.versao ?? "";
          setFotos(j as FotosRef);
        })
        .catch(() => {}); // sem foto não impede a tela
    }
    buscarFotos();
    return repetirComAbaVisivel(buscarFotos, 180000);
  }, []);

  useEffect(() => {
    let ativo = true;
    function buscar() {
      listarCroquiCorte()
        .then((r) => {
          if (!ativo) return;
          setItens(r.itens);
          setOpcoesStatus(r.status_opcoes);
          setOpcoesProjetista(r.projetista_opcoes ?? ["João", "Honório"]);
          setErro("");
        })
        .catch((e: Error) => ativo && setErro(e.message))
        .finally(() => ativo && setCarregando(false));
    }
    buscar();
    const pararRecarga = repetirComAbaVisivel(buscar, RECARREGAR_A_CADA_MS);
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => {
        if (!ativo || !data.user) return;
        if (data.user.email) setEditadoPor(emailParaLogin(data.user.email));
        const perfil = perfilModulo(usuarioEfetivo(data.user));
        setPodeCorrigir(perfil === "total" || perfil === "projeto" || perfil === "follow_up");
        setSouAdmin(podeVerFinanceiro(usuarioEfetivo(data.user).email) || contaPcp(usuarioEfetivo(data.user)));
        // João e Honório abrem no modo Apontar; quem já escolheu, fica na escolha.
        let salvo: string | null = null;
        try {
          setLarguras(JSON.parse(localStorage.getItem(CHAVE_LARGURAS) ?? "{}") as Record<string, number>);
        } catch {
          // sem persistência
        }
        try {
          salvo = localStorage.getItem(CHAVE_MODO);
        } catch {
          // sem persistência
        }
        setModo(salvo === "apontar" || salvo === "planilha" ? salvo : perfil === "projeto" ? "apontar" : "planilha");
      });
    const tique = setInterval(() => setTique((t) => t + 1), 60 * 1000);
    return () => {
      ativo = false;
      pararRecarga();
      clearInterval(tique);
    };
  }, []);

  function acompanhar<T>(envio: Promise<T>, chave: string): Promise<T> {
    pendentes.current.add(envio);
    setAviso(null);
    return envio
      .then((r) => {
        falhas.current.delete(chave);
        return r;
      })
      .catch((e: Error) => {
        falhas.current.add(chave);
        throw e;
      })
      .finally(() => pendentes.current.delete(envio));
  }

  function trocarItens(novos: ItemCroquiCorte[]) {
    const m = new Map(novos.map((i) => [i.id, i]));
    setItens((lista) => lista.map((i) => m.get(i.id) ?? i));
  }

  async function salvar(item: ItemCroquiCorte, campo: string, valor: string) {
    const atualizado = await acompanhar(editarItemCroquiCorte(item.id, { [campo]: valor }, editadoPor), `${item.pedido} — ${campo}`);
    trocarItens([atualizado]);
  }

  // Modo Apontar: grava várias linhas de uma vez (mesmo endpoint do arraste).
  async function aplicarLote(ids: string[], alteracoes: Record<string, string | null>, rotulo: string) {
    try {
      const novos = await acompanhar(editarLoteCroquiCorte(ids, alteracoes, editadoPor), `${ids.length} linha(s) — ${rotulo}`);
      trocarItens(novos);
      const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setAviso({ ok: true, texto: `✓ ${rotulo}: ${ids.length} peça(s) — ${hora}` });
    } catch (e) {
      setAviso({ ok: false, texto: `Não salvou (${rotulo}): ${(e as Error).message}` });
      throw e;
    }
  }

  async function salvarTudo() {
    setSalvandoTudo(true);
    setAviso(null);
    (document.activeElement as HTMLElement | null)?.blur?.(); // o campo em edição salva ao perder o foco
    await new Promise((r) => setTimeout(r, 50));
    await Promise.allSettled([...pendentes.current]);
    try {
      const r = await listarCroquiCorte();
      setItens(r.itens);
      const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setAviso(
        falhas.current.size === 0
          ? { ok: true, texto: `✓ Tudo salvo — ${hora}` }
          : { ok: false, texto: `${falhas.current.size} campo(s) não salvaram: ${[...falhas.current].join("; ")}` },
      );
    } catch (e) {
      setAviso({ ok: false, texto: `Não consegui confirmar com o servidor: ${(e as Error).message}` });
    } finally {
      setSalvandoTudo(false);
    }
  }

  const projetistas = useMemo(
    () => [...new Set(itens.map((i) => i.projetista).filter((p): p is string => !!p))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [itens],
  );

  const filtrados = useMemo(() => {
    const termo = normalizarBusca(busca);
    const ativos = Object.entries(filtrosColuna).filter(([, v]) => v.trim());
    const lista = itens.filter((i) => {
      if (status === "__vazio" ? i.status : status && i.status !== status) return false;
      if (projetista === "__vazio" ? i.projetista : projetista && i.projetista !== projetista) return false;
      if (termo) {
        const alvo = normalizarBusca(
          [i.pedido, i.mac, i.mac2, i.descricao, i.desenho, i.desenho_cj, i.codigo, i.mp, i.n_programa, i.observacao].filter(Boolean).join(" "),
        );
        if (!alvo.includes(termo)) return false;
      }
      for (const [campo, f] of ativos) {
        const col = COLUNAS.find((c) => c.campo === campo)!;
        if (!normalizarBusca(exibir(i, col)).includes(normalizarBusca(f))) return false;
      }
      return true;
    });
    if (ordem) {
      const agora = new Date();
      const valor = (i: ItemCroquiCorte) => (ordem.campo === "tempo_anterior_min" ? tempoMin(i, agora) : i[ordem.campo]);
      lista.sort((a, b) => {
        const va = valor(a);
        const vb = valor(b);
        const vazio = (x: unknown) => x === null || x === undefined || x === "";
        if (vazio(va) || vazio(vb)) return compararValores(va, vb);
        return ordem.desc ? -compararValores(va, vb) : compararValores(va, vb);
      });
    }
    return lista;
  }, [itens, busca, status, projetista, filtrosColuna, ordem]);

  const contagem = useMemo(() => {
    const c = { semStatus: 0, fazendo: 0, pausado: 0, feito: 0 };
    for (const i of filtrados) {
      if (!i.status) c.semStatus++;
      else if (i.status === "Fazendo") c.fazendo++;
      else if (i.status === "Pausado") c.pausado++;
      else if (i.status === "Feito") c.feito++;
    }
    return c;
  }, [filtrados]);

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas - 1);
  const visiveis = filtrados.slice(paginaAtual * porPagina, (paginaAtual + 1) * porPagina);

  // Soltou o mouse: grava o valor da célula de origem em todas as linhas do intervalo.
  useEffect(() => {
    if (!arraste) return;
    const a = arraste;
    function soltar() {
      setArraste(null);
      const [ini, fim] = a.de <= a.ate ? [a.de, a.ate] : [a.ate, a.de];
      const alvo = visiveis.slice(ini, fim + 1).filter((_, k) => ini + k !== a.de);
      if (!alvo.length) return;
      const ids = alvo.map((i) => i.id);
      // Mostra na hora; o servidor devolve as linhas (com as datas de Fazendo/Feito).
      setItens((lista) => lista.map((i) => (ids.includes(i.id) ? { ...i, [a.campo]: a.valor } : i)));
      // Salva na hora ao soltar (pedido do usuário: como no Excel) e avisa.
      acompanhar(editarLoteCroquiCorte(ids, { [a.campo]: a.valor ?? "" }, editadoPor), `${ids.length} linhas — ${a.campo}`)
        .then((novos) => {
          trocarItens(novos);
          const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
          setAviso({ ok: true, texto: `✓ ${ids.length} linha(s) salvas — ${hora}` });
        })
        .catch((e: Error) => setAviso({ ok: false, texto: `Não salvou o arraste: ${e.message}` }));
    }
    window.addEventListener("mouseup", soltar);
    return () => window.removeEventListener("mouseup", soltar);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao arraste
  }, [arraste]);

  function naFaixa(indice: number, campo: Campo): boolean {
    if (!arraste || arraste.campo !== campo) return false;
    const [ini, fim] = arraste.de <= arraste.ate ? [arraste.de, arraste.ate] : [arraste.ate, arraste.de];
    return indice >= ini && indice <= fim;
  }
  const temFiltro = busca || status || projetista || Object.values(filtrosColuna).some((v) => v);

  function limparFiltros() {
    setBusca("");
    setStatus("");
    setProjetista("");
    setFiltrosColuna({});
    setPagina(0);
  }
  useLimparComF4("croqui", limparFiltros);

  function celula(item: ItemCroquiCorte, col: Coluna) {
    if (col.tipo === "status") {
      const cor = item.status ? COR_STATUS[item.status] : undefined;
      return (
        <select
          value={item.status ?? ""}
          onChange={(e) => {
            salvar(item, "status", e.target.value).catch((err: Error) => setErro(err.message));
          }}
          title="Fazendo grava a data e hora em Dt.Fazendo; Feito grava em Dt.Feito"
          className="rounded border border-stone-300 dark:border-slate-600 px-1 py-0.5 text-xs font-semibold text-stone-900 dark:text-slate-100"
          style={cor ? { backgroundColor: `color-mix(in srgb, ${cor} 55%, white)`, color: "#1c1917" } : undefined}
        >
          <option value="">—</option>
          {[...new Set([...opcoesStatus, ...(item.status ? [item.status] : [])])].map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      );
    }
    if (col.tipo === "lista") {
      return (
        <select
          value={item.projetista ?? ""}
          onChange={(e) => {
            salvar(item, "projetista", e.target.value).catch((err: Error) => setErro(err.message));
          }}
          className="rounded border border-stone-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-1 py-0.5 text-xs text-stone-900 dark:text-slate-100"
        >
          <option value="">—</option>
          {[...new Set([...opcoesProjetista, ...(item.projetista ? [item.projetista] : [])])].map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      );
    }
    if (col.tipo === "editavel") {
      const v = (item[col.campo] as string | null) ?? "";
      return (
        <CelulaEditavel
          valor={v}
          tipo="texto"
          exibicao={v ? <span className="text-xs">{v}</span> : <span className="text-xs text-stone-300 dark:text-slate-600">+</span>}
          salvar={(novo) => salvar(item, col.campo, novo)}
        />
      );
    }
    if (col.tipo === "programa") {
      return <CelulaProgramas valor={item.n_programa ?? ""} salvar={(novo) => salvar(item, "n_programa", novo)} />;
    }
    if (col.tipo === "tempo") {
      const m = tempoMin(item);
      if (m === null) return <span className="text-xs text-stone-300 dark:text-slate-600">—</span>;
      return (
        <span
          className={`font-mono font-semibold ${item.status === "Fazendo" ? "text-amber-600 dark:text-amber-400" : ""}`}
          title={
            item.status === "Fazendo"
              ? "Fazendo agora — conta até agora (só a jornada: seg–sex 7:30–17:18, sem o almoço 12–13)"
              : "Tempo Fazendo até Feito / Pausado (só a jornada: seg–sex 7:30–17:18, sem o almoço 12–13)"
          }
        >
          {duracao(m)}
        </span>
      );
    }
    if (col.tipo === "edicao") {
      return (
        <span className="flex items-center gap-1.5">
          {item.editado_em ? (
            <span className="block whitespace-nowrap text-[11px] leading-tight">
              <span className="font-semibold">{item.editado_por ?? "—"}</span>
              <span className="block font-mono text-stone-500 dark:text-slate-400">{dataHora(item.editado_em)}</span>
            </span>
          ) : (
            <span className="text-xs text-stone-300 dark:text-slate-600">—</span>
          )}
          {podeCorrigir && (
            <>
              <button
                type="button"
                onClick={() => setCorrigindo({ item, excluir: false })}
                title="Editar o dia e a hora de Fazendo / Pausado / Feito"
                aria-label={`Editar datas do pedido ${item.pedido}`}
                className="rounded px-0.5 text-xs leading-none opacity-60 hover:bg-stone-100 hover:opacity-100 dark:hover:bg-slate-800"
              >
                ✏️
              </button>
              <button
                type="button"
                onClick={() => setCorrigindo({ item, excluir: true })}
                title="Excluir as datas de Fazendo / Pausado / Feito (o status fica)"
                aria-label={`Excluir datas do pedido ${item.pedido}`}
                className="rounded px-0.5 text-xs leading-none opacity-60 hover:bg-red-50 hover:opacity-100 dark:hover:bg-red-950/40"
              >
                🗑️
              </button>
            </>
          )}
        </span>
      );
    }
    if (col.campo === "pedido" && item.fora_da_mae) {
      return (
        <span title="Esse PO+IT+POS não existe mais no Material de compra (MACLM) — provavelmente foi corrigido lá">
          {exibir(item, col)} <span className="text-red-600 dark:text-red-400">⚠</span>
        </span>
      );
    }
    return exibir(item, col);
  }

  const seletorModo = (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex rounded-lg border border-stone-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900">
        {(
          [
            { v: "apontar", r: "👆 Apontar" },
            { v: "planilha", r: "📋 Planilha" },
          ] as const
        ).map((m) => (
          <button
            key={m.v}
            type="button"
            onClick={() => trocarModo(m.v)}
            className={`rounded-md px-3 py-1.5 text-sm font-semibold ${
              modo === m.v ? "bg-green-600 text-white dark:bg-cyan-500 dark:text-slate-950" : "text-stone-600 hover:bg-stone-100 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            {m.r}
          </button>
        ))}
      </div>
      {aviso && (
        <span className={`text-sm ${aviso.ok ? "text-green-700 dark:text-cyan-300" : "text-red-600 dark:text-red-400"}`}>{aviso.texto}</span>
      )}
    </div>
  );

  if (modo === "apontar") {
    return (
      <div className="flex flex-col gap-3">
        {seletorModo}
        {erro && (
          <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">{erro}</div>
        )}
        {carregando && !itens.length ? (
          <p className="py-10 text-center text-sm text-stone-500 dark:text-slate-400">Carregando… (o servidor pode levar até 1 minuto para acordar)</p>
        ) : (
          <CroquiApontar
            itens={itens}
            opcoesStatus={opcoesStatus}
            opcoesProjetista={opcoesProjetista}
            fotos={fotos}
            editadoPor={editadoPor}
            aplicar={aplicarLote}
            abrirGaleria={(imagens, titulo) => setGaleria({ imagens, indice: 0, titulo })}
          />
        )}
        {galeria && (
          <GaleriaImagens
            imagens={galeria.imagens}
            indice={galeria.indice}
            titulo={galeria.titulo}
            onIndice={(indice) => setGaleria((g) => (g ? { ...g, indice } : g))}
            onFechar={() => setGaleria(null)}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {seletorModo}
      <div className={`${telaCheia ? "hidden" : ""} rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-4`}>
        <h2 className="text-lg font-bold text-stone-900 dark:text-white">Croqui de corte</h2>
        <p className="mt-0.5 text-sm text-stone-600 dark:text-slate-400">
          Filha do <strong>Material de compra</strong>: pedidos ST = A novos entram sozinhos (a cada 15 min) e as colunas{" "}
          <IconeCadeado /> vêm da MACLM pelo Pedido — não são editáveis. Status, Projetista, Nº do programa e Observação: edite na
          célula, salva sozinho. No Nº do programa, o <strong>+</strong> acrescenta subprogramas na mesma linha (cada um aparece
          na aba Corte). Status <strong>Fazendo</strong> grava a data e hora em Dt.Fazendo; <strong>Pausado</strong>, em
          Dt.Pausado; <strong>Feito</strong>, em Dt.Feito — e a coluna <strong>Tempo</strong> mostra quanto ficou Fazendo (só a
          jornada). Para corrigir ou apagar essas datas, use ✏️ / 🗑️ na Última edição. Para repetir um valor em várias linhas, arraste o quadradinho do canto da célula (como no Excel).
        </p>
      </div>

      {erro && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      <div className={`${telaCheia ? "hidden" : "grid"} grid-cols-2 gap-3 lg:grid-cols-5`}>
        {[
          { r: "Linhas", v: filtrados.length, d: `de ${itens.length}` },
          { r: "Sem status", v: contagem.semStatus, d: "a fazer" },
          { r: "Fazendo", v: contagem.fazendo, d: "em andamento", cor: "text-amber-600 dark:text-amber-400" },
          { r: "Pausado", v: contagem.pausado, d: "parados", cor: "text-orange-600 dark:text-orange-400" },
          { r: "Feito", v: contagem.feito, d: "concluídos", cor: "text-green-700 dark:text-cyan-300" },
        ].map((k) => (
          <div key={k.r} className="rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-3">
            <p className="text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-slate-500">{k.r}</p>
            <p className={`font-mono text-2xl font-bold ${k.cor ?? "text-stone-900 dark:text-white"}`}>{k.v}</p>
            <p className="text-[11px] text-stone-500 dark:text-slate-500">{k.d}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-3">
        <input
          type="search"
          value={busca}
          onChange={(e) => {
            setBusca(e.target.value);
            setPagina(0);
          }}
          placeholder="Pesquisar pedido, Mac, descrição, desenho, MP, programa ou observação…"
          className={`${classeCampo} min-w-[16rem] flex-1`}
        />
        <label className="flex flex-col gap-1 text-xs text-stone-500 dark:text-slate-400">
          Status
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPagina(0);
            }}
            className={classeCampo}
          >
            <option value="">Todos</option>
            <option value="__vazio">Sem status</option>
            {opcoesStatus.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-stone-500 dark:text-slate-400">
          Projetista
          <select
            value={projetista}
            onChange={(e) => {
              setProjetista(e.target.value);
              setPagina(0);
            }}
            className={classeCampo}
          >
            <option value="">Todos</option>
            <option value="__vazio">Sem projetista</option>
            {projetistas.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={limparFiltros}
          disabled={!temFiltro}
          title="Limpar filtros (F4)"
          className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-1.5 text-sm text-stone-700 dark:text-slate-300 hover:border-red-400 disabled:opacity-40"
        >
          Limpar filtros <kbd className="ml-1 rounded border border-stone-300 dark:border-slate-600 px-1 font-mono text-[10px] text-stone-500 dark:text-slate-400">F4</kbd>
        </button>
        <button
          type="button"
          onClick={salvarTudo}
          disabled={salvandoTudo}
          title="Cada campo já salva sozinho — este botão confirma tudo: termina o campo em edição, espera os envios e recarrega do servidor"
          className="rounded-lg bg-green-600 dark:bg-cyan-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-700 dark:hover:bg-cyan-500 disabled:opacity-50"
        >
          {salvandoTudo ? "Salvando…" : "Salvar tudo"}
        </button>
        {souAdmin && (
          <button
            type="button"
            onClick={() => setRelatorioAberto(true)}
            title="Últimas edições do João e do Honório (só você vê)"
            className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-1.5 text-sm text-stone-700 dark:text-slate-300 hover:border-green-600 dark:hover:border-cyan-500"
          >
            Relatório de edições
          </button>
        )}
        {relatorioAberto && <CroquiRelatorioEdicoes itens={itens} fechar={() => setRelatorioAberto(false)} />}
        {aviso && (
          <span className={`text-sm ${aviso.ok ? "text-green-700 dark:text-cyan-300" : "text-red-600 dark:text-red-400"}`}>
            {aviso.texto}
          </span>
        )}
        {/* Sininho — pedido do usuário: mesmo critério do Follow up, só pedidos ativos (ST = A) novos. */}
        <FollowUpSino
          carregar={listarNotificacoesCroquiCorte}
          chaveVisto="fcnexus.croquicorte.notificacoes.vistoAte"
          titulo="Pedidos novos do Material de compra"
          dica="Pedidos ativos (ST = A) novos que entraram na Croqui de corte (atualiza a cada 15 min)"
          vazio="Nenhum ainda. Aparecem aqui os pedidos ativos novos que o Material de compra trouxer (15 min)."
          onAbrirItem={(id) => {
            const item = itens.find((i) => i.id === id);
            if (!item) return;
            // Mostra só esse pedido na tabela.
            setBusca(item.pedido);
            setStatus("");
            setProjetista("");
            setFiltrosColuna({});
            setPagina(0);
          }}
        />
      </div>

      <div
        ref={tabela}
        onMouseMove={(e) => {
          // Arrastando perto da borda: rola a tabela sozinha (como no Excel).
          if (!arraste || !tabela.current) return;
          const r = tabela.current.getBoundingClientRect();
          if (e.clientY > r.bottom - 40) tabela.current.scrollTop += 18;
          else if (e.clientY < r.top + 70) tabela.current.scrollTop -= 18;
        }}
        className={`${telaCheia ? "max-h-[calc(100vh-9.5rem)]" : "max-h-[70vh]"} overflow-auto rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 ${
          arraste ? "cursor-crosshair select-none" : ""
        }`}
      >
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-stone-100 dark:bg-slate-900 text-left text-[11px] uppercase tracking-wide text-stone-600 dark:text-slate-400">
            <tr>
              <th rowSpan={2} className="sticky left-0 z-20 w-16 min-w-16 max-w-16 border-b border-stone-200 bg-stone-100 px-1 pt-2 pb-1 font-semibold dark:border-slate-800 dark:bg-slate-900">
                Foto
              </th>
              {COLUNAS.map((c, i) => (
                <th
                  key={c.campo}
                  style={estiloLargura(c)}
                  className={`border-b border-stone-200 dark:border-slate-800 ${c.estreita ? "px-0.5" : "px-1.5"} pt-2 pb-1 font-semibold ${
                    i === 0 ? "sticky left-16 z-20 bg-stone-100 dark:bg-slate-900" : ""
                  } ${c.redimensionavel ? "relative" : ""}`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setOrdem((o) => (o?.campo !== c.campo ? { campo: c.campo, desc: false } : o.desc ? null : { campo: c.campo, desc: true }));
                      setPagina(0);
                    }}
                    title={c.fixa ? `${c.rotulo} — vem do Material de compra (PROCV pelo Pedido), não editável` : undefined}
                    className="inline-flex items-center gap-1 whitespace-nowrap uppercase hover:text-green-700 dark:hover:text-cyan-300"
                  >
                    {c.rotulo}
                    {c.fixa && !c.estreita && <IconeCadeado />}
                    <span className="text-[10px]">{ordem?.campo === c.campo ? (ordem.desc ? "▼" : "▲") : ""}</span>
                  </button>
                  {c.redimensionavel && (
                    <span
                      role="separator"
                      aria-orientation="vertical"
                      onMouseDown={(e) => iniciarAjuste(e, c.campo)}
                      onDoubleClick={() => {
                        const novo = { ...larguras };
                        delete novo[c.campo];
                        salvarLarguras(novo);
                      }}
                      title="Arraste pra ajustar a largura · duplo clique volta ao automático"
                      className="absolute -right-1 top-0 bottom-0 z-30 w-3 cursor-col-resize after:absolute after:left-1/2 after:top-1.5 after:bottom-1.5 after:w-0.5 after:-translate-x-1/2 after:rounded after:bg-stone-300 hover:after:bg-green-600 dark:after:bg-slate-600 dark:hover:after:bg-cyan-400"
                    />
                  )}
                </th>
              ))}
            </tr>
            <tr>
              {COLUNAS.map((c, i) => (
                <th
                  key={c.campo}
                  style={estiloLargura(c)}
                  className={`border-b border-stone-200 dark:border-slate-800 ${c.estreita ? "px-0.5" : "px-1.5"} pb-1.5 ${
                    i === 0 ? "sticky left-16 z-20 bg-stone-100 dark:bg-slate-900" : ""
                  }`}
                >
                  <input
                    value={filtrosColuna[c.campo] ?? ""}
                    onChange={(e) => {
                      setFiltrosColuna((f) => ({ ...f, [c.campo]: e.target.value }));
                      setPagina(0);
                    }}
                    placeholder="filtrar"
                    aria-label={`Filtrar ${c.rotulo}`}
                    className={`${classeFiltroColuna} ${c.estreita ? "!min-w-0 !px-0.5" : ""}`}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((item, indice) => (
              <tr
                key={item.id}
                onMouseEnter={() => arraste && setArraste((a) => (a ? { ...a, ate: indice } : a))}
                className="text-stone-800 dark:text-slate-200 hover:bg-green-50 dark:hover:bg-cyan-950/30"
              >
                <td className="sticky left-0 z-[1] w-16 min-w-16 max-w-16 border-b border-stone-100 bg-white px-1 py-0.5 align-middle dark:border-slate-800/80 dark:bg-slate-900">
                  {(() => {
                    // Igual à coluna Foto do Follow up (miniatura, nº de imagens, galeria) — só olhar.
                    const imagens = fotosDe(fotos, item);
                    if (!imagens.length) return null;
                    const titulo = `${item.pedido} — ${item.descricao ?? ""}`;
                    return (
                      <button
                        type="button"
                        onClick={() => setGaleria({ imagens, indice: 0, titulo })}
                        title={imagens.length > 1 ? `${imagens.length} imagens` : "Ver imagem"}
                        className="relative block h-10 w-12 overflow-hidden rounded border border-stone-200 dark:border-slate-700 bg-white hover:border-green-600 dark:hover:border-cyan-500"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element -- imagem servida pelo calc_engine */}
                        <img src={urlImagemFollowUp(imagens[0].sha256)} alt="" loading="lazy" className="h-full w-full object-contain" />
                        {imagens.length > 1 && (
                          <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 text-[10px] font-bold text-white">{imagens.length}</span>
                        )}
                      </button>
                    );
                  })()}
                </td>
                {COLUNAS.map((c, i) => (
                  <td
                    key={c.campo}
                    className={`group/celula border-b border-stone-100 dark:border-slate-800/80 ${c.estreita ? "px-0.5 text-center" : "px-2"} py-1 align-middle text-xs ${
                      PUXAVEIS.has(c.campo) ? "relative" : ""
                    } ${naFaixa(indice, c.campo) ? "outline-2 -outline-offset-2 outline-dashed outline-green-600 dark:outline-cyan-400" : ""} ${
                      i === 0 ? "sticky left-16 z-[1] bg-white dark:bg-slate-900 font-mono" : ""
                    } ${c.tipo === "codigo" || c.tipo === "numero" ? "font-mono" : ""} ${c.tipo === "numero" ? "text-right" : ""} ${
                      // Coluna ajustada mais estreita que o texto: quebra a linha em vez de cortar (sempre inteiro).
                      estiloLargura(c) ? "whitespace-normal break-all" : "whitespace-nowrap"
                    } ${c.campo === "desenho" ? "font-semibold text-stone-900 dark:text-slate-100" : ""}`}
                    style={estiloLargura(c)}
                    title={c.maxW ? exibir(item, c) : undefined}
                  >
                    {c.maxW ? <div className={`${c.maxW} truncate`}>{celula(item, c)}</div> : celula(item, c)}
                    {PUXAVEIS.has(c.campo) && !arraste && (
                      <span
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setArraste({ campo: c.campo, valor: (item[c.campo] as string | null) ?? null, de: indice, ate: indice });
                        }}
                        title="Arraste para copiar este valor para as linhas de baixo ou de cima (como no Excel)"
                        className="absolute bottom-0 right-0 hidden h-2.5 w-2.5 cursor-crosshair border border-white bg-green-600 group-hover/celula:block dark:bg-cyan-400"
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={COLUNAS.length + 1} className="px-3 py-10 text-center text-stone-500 dark:text-slate-500">
                  {carregando ? "Carregando… (o servidor pode levar até 1 minuto para acordar)" : "Nenhuma linha com esses filtros."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {galeria && (
        <GaleriaImagens
          imagens={galeria.imagens}
          indice={galeria.indice}
          titulo={galeria.titulo}
          onIndice={(indice) => setGaleria((g) => (g ? { ...g, indice } : g))}
          onFechar={() => setGaleria(null)}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600 dark:text-slate-400">
        <span>
          {filtrados.length === 0
            ? "0 linhas"
            : `Mostrando ${paginaAtual * porPagina + 1}–${Math.min((paginaAtual + 1) * porPagina, filtrados.length)} de ${filtrados.length}`}
        </span>
        <div className="flex items-center gap-2">
          <select
            value={porPagina}
            onChange={(e) => {
              setPorPagina(Number(e.target.value));
              setPagina(0);
            }}
            className="rounded border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1"
          >
            {[50, 100, 200, 500].map((n) => (
              <option key={n} value={n}>
                {n} por página
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setPagina(Math.max(0, paginaAtual - 1))}
            disabled={paginaAtual === 0}
            className="rounded border border-stone-300 dark:border-slate-700 px-2 py-1 disabled:opacity-40"
          >
            ‹ Anterior
          </button>
          <span>
            {paginaAtual + 1} / {totalPaginas}
          </span>
          <button
            type="button"
            onClick={() => setPagina(Math.min(totalPaginas - 1, paginaAtual + 1))}
            disabled={paginaAtual >= totalPaginas - 1}
            className="rounded border border-stone-300 dark:border-slate-700 px-2 py-1 disabled:opacity-40"
          >
            Próxima ›
          </button>
        </div>
      </div>
      {corrigindo && (
        <CorrigirTempos
          key={corrigindo.item.id}
          item={corrigindo.item}
          excluir={corrigindo.excluir}
          editadoPor={editadoPor}
          fechar={() => setCorrigindo(null)}
          salvo={(novo) => {
            trocarItens([novo]);
            setCorrigindo(null);
            const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
            setAviso({ ok: true, texto: `✓ Datas do pedido ${novo.pedido} salvas — ${hora}` });
          }}
        />
      )}
    </div>
  );
}

// ISO → valor do <input type="datetime-local"> no horário do aparelho.
function paraCampo(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function deCampo(v: string): string | null {
  return v ? new Date(v).toISOString() : null;
}

// ✏️ / 🗑️ da Última edição — pedido do usuário (08/10): o João e o Honório
// corrigem o dia e a hora de Fazendo / Pausado / Feito (ou apagam) e o tempo
// recalcula pela mesma regra (só a jornada).
function CorrigirTempos({
  item,
  excluir,
  editadoPor,
  fechar,
  salvo,
}: {
  item: ItemCroquiCorte;
  excluir: boolean;
  editadoPor: string | null;
  fechar: () => void;
  salvo: (novo: ItemCroquiCorte) => void;
}) {
  const [fazendo, setFazendo] = useState(paraCampo(item.dt_fazendo));
  const [pausado, setPausado] = useState(paraCampo(item.dt_pausado));
  const [feito, setFeito] = useState(paraCampo(item.dt_feito));
  const [anterior, setAnterior] = useState(String(item.tempo_anterior_min ?? 0));
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && !enviando && fechar();
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [enviando, fechar]);

  const previa: ItemCroquiCorte = {
    ...item,
    dt_fazendo: deCampo(fazendo),
    dt_pausado: deCampo(pausado),
    dt_feito: deCampo(feito),
    tempo_anterior_min: Math.max(0, Math.round(Number(anterior) || 0)),
  };
  const tempo = tempoMin(previa);

  async function enviar(acao: () => Promise<ItemCroquiCorte>) {
    setEnviando(true);
    setErro("");
    try {
      salvo(await acao());
    } catch (e) {
      setErro((e as Error).message);
      setEnviando(false);
    }
  }

  const campos: { rotulo: string; valor: string; set: (v: string) => void; cor: string }[] = [
    { rotulo: "Fazendo", valor: fazendo, set: setFazendo, cor: COR_STATUS.Fazendo },
    { rotulo: "Pausado", valor: pausado, set: setPausado, cor: COR_STATUS.Pausado },
    { rotulo: "Feito", valor: feito, set: setFeito, cor: COR_STATUS.Feito },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={() => !enviando && fechar()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Datas do pedido ${item.pedido}`}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-xl"
      >
        <h3 className="text-base font-bold text-stone-900 dark:text-white">
          {excluir ? "Excluir datas" : "Editar datas"} — <span className="font-mono">{item.pedido}</span>
        </h3>
        <p className="mt-0.5 text-xs text-stone-500 dark:text-slate-400">
          {item.mac ?? ""} {item.descricao ? `· ${item.descricao}` : ""} · Status: <strong>{item.status ?? "—"}</strong>
        </p>

        {excluir ? (
          <p className="mt-4 text-sm text-stone-700 dark:text-slate-300">
            Apaga o dia e a hora de <strong>Fazendo</strong>, <strong>Pausado</strong> e <strong>Feito</strong> e o tempo desta
            linha. O status, o programa e o resto ficam como estão.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            {campos.map((c) => (
              <label key={c.rotulo} className="flex flex-col gap-1 text-xs font-semibold text-stone-700 dark:text-slate-300">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm border border-stone-300" style={{ backgroundColor: c.cor }} />
                  {c.rotulo}
                </span>
                <span className="flex gap-1">
                  <input type="datetime-local" value={c.valor} onChange={(e) => c.set(e.target.value)} className={classeCampo} />
                  {c.valor && (
                    <button
                      type="button"
                      onClick={() => c.set("")}
                      title={`Limpar ${c.rotulo}`}
                      className="rounded border border-stone-300 dark:border-slate-700 px-2 text-stone-500 hover:text-red-600"
                    >
                      ✕
                    </button>
                  )}
                </span>
              </label>
            ))}
            <label className="flex flex-col gap-1 text-xs font-semibold text-stone-700 dark:text-slate-300">
              Tempo de antes de pausar (min)
              <input
                type="number"
                min={0}
                value={anterior}
                onChange={(e) => setAnterior(e.target.value)}
                className={classeCampo}
                title="Minutos já feitos antes do último Fazendo (Fazendo → Pausado → Fazendo soma aqui sozinho)"
              />
            </label>
            <p className="rounded bg-stone-50 dark:bg-slate-800/60 px-3 py-2 text-sm text-stone-700 dark:text-slate-300">
              Tempo: <strong className="font-mono">{tempo === null ? "—" : duracao(tempo)}</strong>
              <span className="block text-[11px] text-stone-500 dark:text-slate-400">
                só a jornada (seg–sex 7:30–17:18, sem o almoço 12–13)
                {item.status === "Fazendo" ? " · ainda Fazendo, conta até agora" : ""}
              </span>
            </p>
          </div>
        )}

        {erro && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{erro}</p>}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={fechar}
            disabled={enviando}
            className="rounded-lg border border-stone-300 dark:border-slate-700 px-3 py-1.5 text-sm text-stone-700 dark:text-slate-300"
          >
            Cancelar
          </button>
          {excluir ? (
            <button
              type="button"
              disabled={enviando}
              onClick={() => enviar(() => excluirTemposCroquiCorte(item.id, editadoPor))}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {enviando ? "Excluindo…" : "🗑️ Excluir"}
            </button>
          ) : (
            <button
              type="button"
              disabled={enviando}
              onClick={() =>
                enviar(() =>
                  editarTemposCroquiCorte(
                    item.id,
                    {
                      dt_fazendo: previa.dt_fazendo,
                      dt_pausado: previa.dt_pausado,
                      dt_feito: previa.dt_feito,
                      tempo_anterior_min: previa.tempo_anterior_min,
                    },
                    editadoPor,
                  ),
                )
              }
              className="rounded-lg bg-green-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-50 dark:bg-cyan-600 dark:hover:bg-cyan-500"
            >
              {enviando ? "Salvando…" : "💾 Salvar"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
