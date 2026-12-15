"use client";

// Aba FOLLOW UP — pedido explícito do usuário: módulo nativo baseado na aba
// "Gerencia" (importada uma vez do .xlsb). Agora é "filha" do Controle de
// obras: pedidos ST = A novos e os campos de PROCV (prazo, cliente, MAC...)
// chegam sozinhos a cada 15 min e são travados; os campos de
// acompanhamento (etapas, coleta, fornecedor...) são editados aqui e salvos
// na hora (ver services/calc_engine/app/follow_up_mae.py).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { baixarExcelFollowUp, editarItemFollowUp, listarFollowUp, removerImagemFollowUp, urlImagemFollowUp } from "@/lib/api";
import { formatarDataBr, formatarMoeda, formatarNumero } from "@/lib/format";
import { emailParaLogin } from "@/lib/loginInterno";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import {
  CAMPOS_DA_MAE,
  CAMPOS_EDITAVEIS,
  ETAPAS,
  ROTULO_PRAZO,
  compararValores,
  corGrupoPintura,
  faltaMaterial,
  montarContextoRegras,
  normalizarBusca,
  situacaoEtapa,
  situacaoPrazo,
  type SituacaoEtapa,
  type SituacaoPrazo,
} from "@/lib/followUp";
import type { ItemFollowUp, RespostaFollowUp } from "@/lib/types";
import FollowUpDetalhe, { BarraEtapa, GaleriaImagens, SeloPrazo, SeloStatus } from "@/components/FollowUpDetalhe";
import { CelulaEditavel, IconeCadeado, valorParaEdicao } from "@/components/FollowUpEdicao";
import FollowUpAnexarImagem from "@/components/FollowUpAnexarImagem";
import FollowUpCarteiraWeir from "@/components/FollowUpCarteiraWeir";
import FollowUpCelular from "@/components/FollowUpCelular";
import { CelulaCompra, distribuirCompras, resumoCompra, useComprasFollowUp } from "@/components/FollowUpCompras";
import { CelulaNotasFaturadas, notasFaturadasDoItem, resumoNotasFaturadas, useNotasFaturadas } from "@/components/FollowUpNotasFaturadas";
import FollowUpRelatorioAlivio from "@/components/FollowUpRelatorioAlivio";
import FollowUpRelatorioColeta from "@/components/FollowUpRelatorioColeta";
import FollowUpRelatorioObra from "@/components/FollowUpRelatorioObra";
import FollowUpRelatorioRomaneio from "@/components/FollowUpRelatorioRomaneio";
import FollowUpSino from "@/components/FollowUpSino";
import { useLimparComF4 } from "@/lib/atalhoLimpar";
import { repetirComAbaVisivel } from "@/lib/repetir";

// Os pedidos novos da Controle de obras chegam a cada 15 min no servidor.
const RECARREGAR_A_CADA_MS = 5 * 60 * 1000;

type TipoColuna = "foto" | "codigo" | "texto" | "numero" | "prazo" | "etapa" | "status" | "coleta" | "moeda" | "peso" | "edicao" | "material" | "compra" | "nf_faturada";

interface Coluna {
  campo: keyof ItemFollowUp | "foto" | "compra" | "nf_faturada";
  rotulo: string;
  tipo: TipoColuna;
  principal: boolean;
  largura?: string;
  // Coluna estreita (rótulo curto, filtro pequeno) — pedido do usuário: Cliente e
  // Qtd menores pra caber o avanço das etapas na tela cheia.
  curto?: string;
  // Largura máxima (corta o texto e mostra inteiro ao passar o mouse) —
  // pedido do usuário: MAC e Desenho menores também.
  maxW?: string;
  centro?: boolean;
}

const COLUNAS: Coluna[] = [
  { campo: "foto", rotulo: "Foto", tipo: "foto", principal: true },
  { campo: "po", rotulo: "PO", tipo: "codigo", principal: true },
  { campo: "prazo_contratual", rotulo: "Prazo", tipo: "prazo", principal: true },
  { campo: "cliente", rotulo: "Cliente", tipo: "texto", principal: true, curto: "Cli", centro: true },
  { campo: "quantidade", rotulo: "Qtd", tipo: "numero", principal: true, curto: "Qtd", centro: true },
  { campo: "mac", rotulo: "MAC", tipo: "codigo", principal: true, curto: "MAC", maxW: "max-w-[5.5rem]" },
  { campo: "desenho", rotulo: "Desenho", tipo: "codigo", principal: true, curto: "Des.", maxW: "max-w-[6.5rem]" },
  { campo: "descricao", rotulo: "Descrição", tipo: "texto", principal: true, largura: "min-w-[16rem]" },
  ...ETAPAS.map((e) => ({ campo: e.campo, rotulo: e.rotulo, tipo: "etapa" as const, principal: true })),
  // Estreita (pedido do usuário): texto longo corta e aparece inteiro ao passar o mouse.
  { campo: "coleta", rotulo: "Coleta", tipo: "coleta", principal: true, maxW: "max-w-[6rem]" },
  // Tique F.Material — pedido do usuário (08/10): esperando material pra fabricar; marcado = linha vermelha.
  { campo: "falta_material", rotulo: "F.Material", tipo: "material", principal: true, centro: true },
  // Tique M.Chegou — pedido do usuário (21/10): o material chegou do fornecedor; a linha deixa de ficar vermelha.
  { campo: "material_chegou", rotulo: "M.Chegou", tipo: "material", principal: true, centro: true },
  // Pedido do usuário: Obs. Felipe/Marcelo logo depois da Coleta, sempre visível.
  { campo: "obs_felipe_marcelo", rotulo: "Obs. Felipe / Marcelo", tipo: "texto", principal: true, maxW: "max-w-[12rem]" },
  // Pedido do usuário (17/10): OBS da Controle de obras (antes "Obs. Alisson") vira Obs. Diretoria, ao lado da Obs. Felipe.
  { campo: "obs_alisson", rotulo: "Obs. Diretoria", tipo: "texto", principal: true, maxW: "max-w-[12rem]" },
  // Pedido do usuário (15/10): META da Controle de obras logo depois da Obs. Felipe / Marcelo.
  { campo: "meta", rotulo: "Meta", tipo: "texto", principal: true, maxW: "max-w-[8rem]" },
  { campo: "status", rotulo: "Status", tipo: "status", principal: true },
  // Pedido do usuário (08/10): Fornecedor / terceirizado logo depois do Status, sempre visível.
  { campo: "fornecedor", rotulo: "Fornecedor / Terceirizado", tipo: "texto", principal: true, maxW: "max-w-[10rem]" },
  // Pedido do usuário (26/10/2026): NFs de saída que já faturaram o item (Sectra), antes da Compra / Retorno.
  { campo: "nf_faturada", rotulo: "NF faturada", tipo: "nf_faturada", principal: true },
  // Pedido do usuário (24/10/2026): pedido de compra e NFs de entrada (retorno) do Sectra, pelo desenho.
  { campo: "compra", rotulo: "Compra / Retorno", tipo: "compra", principal: true },
  // Colunas de pintura sempre visíveis — pedido do usuário. Plano de pintura é
  // longo: corta e mostra inteiro ao passar o mouse.
  // Pedido do usuário (17/10): Tipagem sempre visível, logo antes da cor.
  { campo: "tipagem", rotulo: "Tipagem", tipo: "codigo", principal: true },
  { campo: "cor2", rotulo: "COR2", tipo: "texto", principal: true },
  { campo: "cor_2", rotulo: "COR-2", tipo: "texto", principal: true },
  { campo: "plano_pintura", rotulo: "Plano de pintura", tipo: "texto", principal: true, maxW: "max-w-[16rem]" },
  { campo: "orcamento_terceirizado_unid", rotulo: "Orç. terceirizado unid", tipo: "moeda", principal: false },
  { campo: "orcamento_custo_macfab_unid", rotulo: "Custo Macfab unid", tipo: "moeda", principal: false },
  { campo: "st", rotulo: "ST", tipo: "codigo", principal: false },
  { campo: "nf", rotulo: "NF", tipo: "codigo", principal: false },
  { campo: "peso_unid", rotulo: "Peso unid", tipo: "peso", principal: false },
  { campo: "peso_total", rotulo: "Peso total", tipo: "peso", principal: false },
  { campo: "ano", rotulo: "Ano", tipo: "numero", principal: false },
  { campo: "preco_previsto", rotulo: "Preço previsto", tipo: "moeda", principal: false },
  // Última coluna — pedido do usuário: quem editou a linha por último, com data e hora.
  { campo: "editado_em", rotulo: "Última edição", tipo: "edicao", principal: true },
];

interface Filtros {
  busca: string;
  cliente: string;
  mac: string;
  po: string;
  prazo: SituacaoPrazo | "";
  prazoDe: string;
  prazoAte: string;
  status: string;
  tipagem: string;
  fornecedor: string;
  ano: string;
  st: string;
  pintura: string; // número do grupo de pintura
}

// Padrão = o que a planilha mostra: a segmentação da aba Gerencia deixa só
// ST = "A" visível (os "E" ficam ocultos) — com isso o Peso Total bate com
// o SUBTOTAL da célula G1.
const FILTROS_PADRAO: Filtros = {
  busca: "",
  cliente: "",
  mac: "",
  po: "",
  prazo: "",
  prazoDe: "",
  prazoAte: "",
  status: "",
  tipagem: "",
  fornecedor: "",
  ano: "",
  st: "A",
  pintura: "",
};
// Pedido do usuário: sempre ordenado pelo prazo, do mais próximo ao mais
// adiante (sem prazo no fim).
const ORDEM_PADRAO: { campo: Coluna["campo"]; desc: boolean } = { campo: "prazo_contratual", desc: false };
const FILTROS_VAZIOS: Filtros = { ...FILTROS_PADRAO, st: "" };

// Compactos — pedido do usuário (22/10/2026): filtros e botões menores no PC.
const classeCampo =
  "w-full rounded-md border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs text-stone-900 dark:text-slate-100 outline-none focus:border-green-600 dark:focus:border-cyan-500";
const classeBotao =
  "inline-flex items-center gap-1 rounded-md border border-stone-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-stone-700 dark:text-slate-300 hover:border-green-600/50 dark:hover:border-cyan-500/50 disabled:opacity-40";
const CHAVE_VER_FILTROS = "fcnexus-followup-ver-filtros";
const classeFiltroColuna =
  "w-full min-w-[4rem] rounded border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-1 text-xs font-normal normal-case tracking-normal text-stone-800 dark:text-slate-200 outline-none focus:border-green-600 dark:focus:border-cyan-500";

// Colunas congeladas na rolagem horizontal: Foto e PO — pedido do usuário.
// Foto tem largura fixa (4rem = miniatura 3rem + padding) pra o PO encostar nela.
function fixa(campo: Coluna["campo"], fundo: string): string {
  if (campo === "foto") return `sticky left-0 w-16 min-w-16 max-w-16 ${fundo}`;
  if (campo === "po") return `sticky left-16 ${fundo}`;
  return "";
}

function valorCampo(item: ItemFollowUp, campo: Coluna["campo"]): unknown {
  if (campo === "foto") return item.imagens.length;
  if (campo === "compra" || campo === "nf_faturada") return null; // vem de fora do item (ver valorOrdem no FollowUp)
  if (campo === "coleta") return item.coleta_data ?? item.coleta;
  // Meta é texto: as datas (dd/mm/aa ou dd/mm/aaaa) ordenam como data.
  if (campo === "meta") {
    const m = /^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/.exec((item.meta ?? "").trim());
    return m ? `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${m[2]}-${m[1]}` : item.meta;
  }
  return item[campo];
}

// Chave do filtro da Coleta: "d:AAAA-MM-DD" pra data, "t:texto" pra texto, "" se vazia.
function valorFiltroColeta(item: ItemFollowUp): string {
  if (item.coleta_data) return `d:${item.coleta_data}`;
  const texto = (item.coleta ?? "").trim();
  return texto ? `t:${texto}` : "";
}

// "29/09/2026 14:05" — hora local de quem está vendo.
function formatarDataHora(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

function unicos(itens: ItemFollowUp[], campo: keyof ItemFollowUp): string[] {
  const s = new Set<string>();
  for (const i of itens) {
    const v = i[campo];
    if (v !== null && v !== undefined && v !== "") s.add(String(v));
  }
  return [...s].sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
}

// telaCheia: modo "só os dados" (ver ModuloFollowUp) — some o texto do topo e os indicadores.
// alvoCards: lugar no topo (ao lado das abas, na tela cheia) onde vão os cards
// de ativos e de cada cliente.
/**
 * Arrasto da alça pro lado? Vale o eixo em que o mouse andou mais (como no
 * Excel). Se for pro lado, devolve as colunas que recebem o valor: as
 * editáveis do mesmo tipo da origem entre a coluna de origem e a do mouse
 * (pula as de outro tipo — não põe data em checkbox). Pra cima/baixo: null.
 */
function camposDoLado(a: { campo: string; origem: number; fim: number; colOrigem: number; colFim: number; campos: string[] }): string[] | null {
  if (Math.abs(a.colFim - a.colOrigem) <= Math.abs(a.fim - a.origem)) return null;
  const tipo = CAMPOS_EDITAVEIS[a.campo];
  const [de, ate] = a.colOrigem < a.colFim ? [a.colOrigem + 1, a.colFim] : [a.colFim, a.colOrigem - 1];
  return a.campos.slice(de, ate + 1).filter((c) => CAMPOS_EDITAVEIS[c] === tipo);
}

export default function FollowUp({
  telaCheia = false,
  alvoCards = null,
  alvoSino = null,
}: {
  telaCheia?: boolean;
  alvoCards?: HTMLElement | null;
  alvoSino?: HTMLElement | null;
}) {
  const [dados, setDados] = useState<RespostaFollowUp | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [editadoPor, setEditadoPor] = useState<string | null>(null);

  const [filtros, setFiltros] = useState<Filtros>(FILTROS_PADRAO);
  const [filtrosColuna, setFiltrosColuna] = useState<Record<string, string>>({});
  const [ordem, setOrdem] = useState<{ campo: Coluna["campo"]; desc: boolean } | null>(ORDEM_PADRAO);
  const [todasColunas, setTodasColunas] = useState(false);
  const [verPintura, setVerPintura] = useState(false); // grupos de pintura igual recolhidos
  const [mostrarAusentes, setMostrarAusentes] = useState(false);
  // Filtros (cliente, status, prazo…) recolhidos por padrão no PC; lembra a escolha.
  // (o módulo só monta no navegador, depois do login — dá pra ler o localStorage direto)
  const [verFiltros, setVerFiltros] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_VER_FILTROS) === "1";
    } catch {
      return false; // sem localStorage: começa recolhido
    }
  });
  function alternarVerFiltros() {
    setVerFiltros((v) => {
      try {
        localStorage.setItem(CHAVE_VER_FILTROS, v ? "0" : "1");
      } catch {
        // sem persistência
      }
      return !v;
    });
  }
  const [pagina, setPagina] = useState(0);
  const [porPagina, setPorPagina] = useState(50);
  const [itemAberto, setItemAberto] = useState<ItemFollowUp | null>(null);
  const { itens: compras, macs: comprasMac } = useComprasFollowUp();
  const notasFaturadas = useNotasFaturadas();
  const [galeria, setGaleria] = useState<{ item: ItemFollowUp; indice: number } | null>(null);
  // Janela "colar imagem" (coluna Foto) — item que vai receber a imagem.
  const [anexarPara, setAnexarPara] = useState<ItemFollowUp | null>(null);
  // Qual Excel está sendo gerado: com a foto de cada pedido ou só a tabela.
  const [exportando, setExportando] = useState<"foto" | "tabela" | null>(null);
  const [relatorioColeta, setRelatorioColeta] = useState(false);
  const [relatorioAlivio, setRelatorioAlivio] = useState(false);
  const [relatorioRomaneio, setRelatorioRomaneio] = useState(false);
  // Relatório por obra: aberto pela barra (vazio) ou pelo card (com o item).
  const [relatorioObra, setRelatorioObra] = useState<{ item: ItemFollowUp | null } | null>(null);
  // "Salvar tudo" — pedido do usuário: mesmo com cada campo salvando sozinho,
  // um botão que confirma tudo (fecha o campo em edição, espera os envios em
  // andamento, recarrega do servidor e avisa se algo não salvou).
  const pendentes = useRef(new Set<Promise<unknown>>());
  const falhas = useRef(new Set<string>());
  const [salvandoTudo, setSalvandoTudo] = useState(false);
  const [avisoSalvo, setAvisoSalvo] = useState<{ ok: boolean; texto: string } | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true);
    setErro("");
    listarFollowUp()
      .then(setDados)
      .catch((e: Error) => setErro(e.message))
      .finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    // Carga inicial (carregando já começa true) + recarga periódica — só
    // atualiza estado no retorno. Campo em edição não se perde: cada célula
    // guarda o próprio rascunho.
    let ativo = true;
    function buscar() {
      listarFollowUp()
        .then((r) => ativo && setDados(r))
        .catch((e: Error) => ativo && setErro(e.message))
        .finally(() => ativo && setCarregando(false));
    }
    buscar();
    const pararRecarga = repetirComAbaVisivel(buscar, RECARREGAR_A_CADA_MS);
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => ativo && data.user?.email && setEditadoPor(emailParaLogin(data.user.email)));
    return () => {
      ativo = false;
      pararRecarga();
    };
  }, []);

  // Salva um campo de acompanhamento e troca o item pelo que o servidor
  // devolveu (Status recalculado lá, com a mesma fórmula da planilha).
  // Troca o item em todo lugar em que aparece (lista, painel, galeria).
  const aplicarItem = useCallback((atualizado: ItemFollowUp) => {
    // Anexar/remover imagem devolve também os itens do mesmo desenho (replicados).
    const { replicados, ...principal } = atualizado;
    if (replicados?.length) {
      const porId = new Map(replicados.map((r) => [r.id, r]));
      setDados((d) => (d ? { ...d, itens: d.itens.map((i) => porId.get(i.id) ?? i) } : d));
    }
    atualizado = principal;
    setDados((d) => (d ? { ...d, itens: d.itens.map((i) => (i.id === atualizado.id ? atualizado : i)) } : d));
    setItemAberto((aberto) => (aberto?.id === atualizado.id ? atualizado : aberto));
    setGaleria((g) => {
      if (!g || g.item.id !== atualizado.id) return g;
      if (atualizado.imagens.length === 0) return null;
      return { item: atualizado, indice: Math.min(g.indice, atualizado.imagens.length - 1) };
    });
  }, []);

  // Um PATCH só com um ou mais campos do mesmo item (o arrasto pro lado manda vários juntos).
  const salvarCampos = useCallback(
    async (item: ItemFollowUp, alteracoes: Record<string, string>) => {
      const chave = `PO ${item.po} — ${Object.keys(alteracoes).join(", ")}`;
      const envio = editarItemFollowUp(item.id, alteracoes, editadoPor);
      pendentes.current.add(envio);
      setAvisoSalvo(null);
      try {
        aplicarItem(await envio);
        falhas.current.delete(chave);
      } catch (e) {
        falhas.current.add(chave);
        throw e;
      } finally {
        pendentes.current.delete(envio);
      }
    },
    [editadoPor, aplicarItem],
  );
  const salvarCampo = useCallback(
    (item: ItemFollowUp, campo: string, valor: string) => salvarCampos(item, { [campo]: valor }),
    [salvarCampos],
  );

  // Arrastar pra copiar (alça do Excel) — pedido do usuário (21/10/2026): o
  // quadradinho no canto da célula editável; arrasta pra cima/baixo e, ao
  // soltar, o valor vai pras mesmas colunas dos pedidos do meio e já salva.
  // Pedido do usuário (15/12/2026): também pro lado — copia pras colunas
  // editáveis do mesmo tipo na mesma linha (ex.: ENG → COR → MON… em 100).
  // Como no Excel, vale o eixo em que o mouse andou mais.
  // linhas/campos = as linhas e colunas da tela na hora em que começou a arrastar.
  const [arrasto, setArrasto] = useState<{
    campo: string;
    valor: string;
    origem: number;
    fim: number;
    colOrigem: number;
    colFim: number;
    linhas: ItemFollowUp[];
    campos: string[];
  } | null>(null);
  const emArrasto = !!arrasto;
  const arrastoAtual = useRef(arrasto); // onde o mouse parou, pra hora de soltar
  useEffect(() => {
    arrastoAtual.current = arrasto;
  }, [arrasto]);

  useEffect(() => {
    if (!emArrasto) return;
    document.body.style.userSelect = "none";
    async function soltar() {
      const fim = arrastoAtual.current;
      setArrasto(null);
      document.body.style.userSelect = "";
      if (!fim) return;
      const lateral = camposDoLado(fim);
      if (lateral) {
        if (lateral.length === 0) return;
        const item = fim.linhas[fim.origem];
        setAvisoSalvo({ ok: true, texto: `Copiando para ${lateral.length} coluna(s)…` });
        try {
          await salvarCampos(item, Object.fromEntries(lateral.map((c) => [c, fim.valor])));
          setAvisoSalvo({ ok: true, texto: `✓ Copiado e salvo em ${lateral.length} coluna(s) do PO ${item.po}` });
        } catch {
          setAvisoSalvo({ ok: false, texto: `Erro ao copiar no PO ${item.po} — confira e tente de novo` });
        }
        return;
      }
      if (fim.fim === fim.origem) return;
      const [de, ate] = fim.origem < fim.fim ? [fim.origem + 1, fim.fim] : [fim.fim, fim.origem - 1];
      const alvos = fim.linhas.slice(de, ate + 1);
      const campo = fim.campo;
      const valor = fim.valor;
      setAvisoSalvo({ ok: true, texto: `Copiando para ${alvos.length} pedido(s)…` });
      let falhou = 0;
      // Poucos de cada vez pra não afogar o servidor.
      for (let n = 0; n < alvos.length; n += 5) {
        const r = await Promise.allSettled(alvos.slice(n, n + 5).map((i) => salvarCampo(i, campo, valor)));
        falhou += r.filter((x) => x.status === "rejected").length;
      }
      setAvisoSalvo(
        falhou
          ? { ok: false, texto: `${alvos.length - falhou} salvo(s), ${falhou} com erro — confira e tente de novo` }
          : { ok: true, texto: `✓ Copiado e salvo em ${alvos.length} pedido(s)` },
      );
    }
    window.addEventListener("mouseup", soltar, { once: true });
    return () => {
      window.removeEventListener("mouseup", soltar);
      document.body.style.userSelect = "";
    };
  }, [emArrasto, salvarCampo, salvarCampos]);

  function valorParaCopiar(item: ItemFollowUp, campo: string): string {
    const tipo = CAMPOS_EDITAVEIS[campo];
    if (tipo === "booleano") return item[campo as "falta_material" | "material_chegou"] ? "true" : "false";
    const bruto = campo === "coleta" ? item.coleta : (item[campo as keyof ItemFollowUp] as number | string | null);
    return valorParaEdicao(bruto, tipo);
  }

  function noArrasto(indice: number, campo: string): boolean {
    if (!arrasto) return false;
    const lateral = camposDoLado(arrasto);
    if (lateral) return indice === arrasto.origem && lateral.includes(campo);
    if (arrasto.campo !== campo || indice === arrasto.origem) return false;
    return indice >= Math.min(arrasto.origem, arrasto.fim) && indice <= Math.max(arrasto.origem, arrasto.fim);
  }

  async function salvarTudo() {
    setSalvandoTudo(true);
    setAvisoSalvo(null);
    // Tira o foco do campo em edição: o onBlur dele dispara o envio.
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r, 50));
    await Promise.allSettled([...pendentes.current]);
    try {
      setDados(await listarFollowUp());
      const hora = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      setAvisoSalvo(
        falhas.current.size === 0
          ? { ok: true, texto: `✓ Tudo salvo — ${hora}` }
          : { ok: false, texto: `${falhas.current.size} campo(s) não salvaram: ${[...falhas.current].join("; ")}` },
      );
    } catch (e) {
      setAvisoSalvo({ ok: false, texto: `Não consegui confirmar com o servidor: ${(e as Error).message}` });
    } finally {
      setSalvandoTudo(false);
    }
  }

  const itens = useMemo(() => dados?.itens ?? [], [dados]);
  // Peças de cada NF de entrada repartidas entre os POs do mesmo desenho (FollowUpCompras).
  const comprasItens = useMemo(() => distribuirCompras(itens, compras, comprasMac), [itens, compras, comprasMac]);
  const importacao = dados?.importacao ?? null;
  const ctx = useMemo(() => montarContextoRegras(importacao, itens), [importacao, itens]);
  const corBarra = importacao?.barra_etapas?.cor ?? "#63C384";
  const maxBarra = importacao?.barra_etapas?.max ?? 100;

  const base = useMemo(
    () => (mostrarAusentes ? itens : itens.filter((i) => i.presente_na_ultima_importacao)),
    [itens, mostrarAusentes],
  );

  const opcoes = useMemo(
    () => ({
      cliente: unicos(base, "cliente"),
      mac: unicos(base, "mac"),
      po: unicos(base, "po"),
      status: unicos(base, "status"),
      tipagem: unicos(base, "tipagem"),
      fornecedor: unicos(base, "fornecedor"),
      ano: unicos(base, "ano"),
      st: unicos(base, "st"),
    }),
    [base],
  );

  // Grupos de pintura com 2+ pedidos na lista — só esses ganham cor e botão.
  // Opções do filtro da Coleta: as datas preenchidas (em ordem) e depois os textos.
  // Pedido do usuário (29/10/2026): com o filtro ST (ex.: A = ativo), só as
  // coletas dos pedidos desse ST aparecem na lista; e com um cliente escolhido,
  // só as coletas dele.
  const opcoesColeta = useMemo(() => {
    const m = new Map<string, { rotulo: string; n: number }>();
    for (const i of base) {
      if (filtros.st && i.st !== filtros.st) continue;
      if (filtros.cliente && i.cliente !== filtros.cliente) continue;
      const chave = valorFiltroColeta(i);
      if (!chave) continue;
      const atual = m.get(chave);
      if (atual) atual.n++;
      else m.set(chave, { rotulo: i.coleta_data ? formatarDataBr(i.coleta_data) : (i.coleta ?? "").trim(), n: 1 });
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, "pt-BR"));
  }, [base, filtros.st, filtros.cliente]);

  const gruposPintura = useMemo(() => {
    const m = new Map<number, { indice: number; n: number; exemplo: ItemFollowUp }>();
    for (const i of base) {
      if (!i.grupo_pintura) continue;
      const g = m.get(i.grupo_pintura);
      if (g) g.n++;
      else m.set(i.grupo_pintura, { indice: i.grupo_pintura, n: 1, exemplo: i });
    }
    return [...m.values()].filter((g) => g.n >= 2).sort((a, b) => b.n - a.n || a.indice - b.indice);
  }, [base]);
  const coresGrupo = useMemo(
    () => new Map(gruposPintura.map((g) => [g.indice, corGrupoPintura(g.indice)])),
    [gruposPintura],
  );

  const filtrados = useMemo(() => {
    const busca = normalizarBusca(filtros.busca);
    const contem = (v: unknown, termo: string) => normalizarBusca(String(v ?? "")).includes(normalizarBusca(termo));
    const colunasAtivas = Object.entries(filtrosColuna).filter(([, v]) => v.trim() !== "");
    const lista = base.filter((i) => {
      if (busca) {
        const alvo = normalizarBusca([i.po, i.mac, i.desenho, i.descricao, i.nf].filter(Boolean).join(" "));
        if (!alvo.includes(busca)) return false;
      }
      if (filtros.cliente && i.cliente !== filtros.cliente) return false;
      if (filtros.mac && !contem(i.mac, filtros.mac)) return false;
      if (filtros.po && !contem(i.po, filtros.po)) return false;
      if (filtros.tipagem && !contem(i.tipagem, filtros.tipagem)) return false;
      if (filtros.status && i.status !== filtros.status) return false;
      if (filtros.fornecedor && i.fornecedor !== filtros.fornecedor) return false;
      if (filtros.ano && String(i.ano ?? "") !== filtros.ano) return false;
      if (filtros.st && i.st !== filtros.st) return false;
      if (filtros.pintura && String(i.grupo_pintura ?? "") !== filtros.pintura) return false;
      if (filtros.prazo && situacaoPrazo(i.prazo_contratual) !== filtros.prazo) return false;
      if (filtros.prazoDe && (!i.prazo_contratual || i.prazo_contratual < filtros.prazoDe)) return false;
      if (filtros.prazoAte && (!i.prazo_contratual || i.prazo_contratual > filtros.prazoAte)) return false;
      for (const [campo, termo] of colunasAtivas) {
        const col = COLUNAS.find((c) => c.campo === campo);
        if (!col) continue;
        if (col.tipo === "etapa") {
          if (situacaoEtapa(i[col.campo as keyof ItemFollowUp] as number | null) !== (termo as SituacaoEtapa)) return false;
        } else if (col.tipo === "foto") {
          if ((termo === "com") !== i.imagens.length > 0) return false;
        } else if (col.tipo === "material") {
          if ((termo === "sim") !== !!i[col.campo as "falta_material" | "material_chegou"]) return false;
        } else if (col.tipo === "edicao") {
          if (!contem(`${i.editado_por ?? ""} ${formatarDataHora(i.editado_em)}`, termo)) return false;
        } else if (col.tipo === "prazo") {
          if (!contem(formatarDataBr(i.prazo_contratual), termo)) return false;
        } else if (col.tipo === "coleta") {
          // Pedido do usuário: achar as coletas vazias pra marcar a data.
          // E também cada data / texto que já foi preenchido (opções "d:…" / "t:…").
          const vazia = !(i.coleta ?? "").trim() && !i.coleta_data;
          if (termo === "vazia" || termo === "preenchida") {
            if ((termo === "vazia") !== vazia) return false;
          } else if (termo !== valorFiltroColeta(i)) {
            return false;
          }
        } else if (col.tipo === "compra") {
          if (!contem(resumoCompra(comprasItens[i.id]), termo)) return false;
        } else if (col.tipo === "nf_faturada") {
          if (!contem(resumoNotasFaturadas(notasFaturadasDoItem(i, notasFaturadas)), termo)) return false;
        } else if (col.campo === "meta") {
          if (!contem(i.meta, termo)) return false; // filtra pelo texto da planilha, não pela chave de ordenação
        } else if (!contem(valorCampo(i, col.campo), termo)) {
          return false;
        }
      }
      return true;
    });
    if (ordem) {
      lista.sort((a, b) => {
        const valorOrdem = (i: ItemFollowUp) =>
          ordem.campo === "compra"
            ? resumoCompra(comprasItens[i.id]) || null
            : ordem.campo === "nf_faturada"
              ? resumoNotasFaturadas(notasFaturadasDoItem(i, notasFaturadas)) || null
              : valorCampo(i, ordem.campo);
        const va = valorOrdem(a);
        const vb = valorOrdem(b);
        const vazioA = va === null || va === undefined || va === "";
        const vazioB = vb === null || vb === undefined || vb === "";
        const r = vazioA || vazioB ? compararValores(va, vb) // vazios sempre no fim
          : ordem.desc ? -compararValores(va, vb) : compararValores(va, vb);
        // Empate (ex.: mesmo cliente) → prazo, do mais próximo ao mais adiante.
        return r || compararValores(a.prazo_contratual, b.prazo_contratual);
      });
    }
    return lista;
  }, [base, filtros, filtrosColuna, ordem, comprasItens, notasFaturadas]);

  const indicadores = useMemo(() => {
    let peso = 0;
    let prontos = 0;
    let atrasados = 0;
    let vencendo = 0;
    for (const i of filtrados) {
      peso += i.peso_total ?? 0;
      const pronto = normalizarBusca(i.status ?? "") === "pronto";
      if (pronto) prontos++;
      const s = situacaoPrazo(i.prazo_contratual);
      if (!pronto && s === "atrasado") atrasados++;
      if (!pronto && (s === "hoje" || s === "proximo")) vencendo++;
    }
    return { peso, prontos, atrasados, vencendo };
  }, [filtrados]);

  // Cards do topo — pedido do usuário: quantos ativos (ST = A) e um card por
  // cliente. Contam todos os ativos, sem os filtros; clicar filtra o cliente.
  const ativosPorCliente = useMemo(() => {
    const ativos = base.filter((i) => i.st === "A");
    const m = new Map<string, number>();
    for (const i of ativos) m.set(i.cliente ?? "—", (m.get(i.cliente ?? "—") ?? 0) + 1);
    return { total: ativos.length, clientes: [...m.entries()].sort((a, b) => b[1] - a[1]) };
  }, [base]);

  const colunas = todasColunas ? COLUNAS : COLUNAS.filter((c) => c.principal);
  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / porPagina));
  const paginaAtual = Math.min(pagina, totalPaginas - 1);
  const visiveis = filtrados.slice(paginaAtual * porPagina, (paginaAtual + 1) * porPagina);
  // Quantos filtros do painel recolhível estão em uso (a busca fica sempre à vista).
  const filtrosRapidosAtivos = (Object.keys(FILTROS_VAZIOS) as (keyof Filtros)[]).filter(
    (k) => k !== "busca" && filtros[k] !== FILTROS_VAZIOS[k],
  ).length;
  const filtrosAlterados =
    JSON.stringify(filtros) !== JSON.stringify(FILTROS_VAZIOS) || Object.values(filtrosColuna).some((v) => v);

  // Qualquer mudança de filtro/ordem volta pra 1ª página. Pedido do usuário:
  // filtrou → volta pra ordem do prazo (mais próximo ao mais adiante).
  function setFiltro<K extends keyof Filtros>(chave: K, valor: Filtros[K]) {
    setFiltros((f) => ({ ...f, [chave]: valor }));
    setOrdem(ORDEM_PADRAO);
    setPagina(0);
  }

  function setFiltroColuna(campo: string, valor: string) {
    setFiltrosColuna((f) => ({ ...f, [campo]: valor }));
    setOrdem(ORDEM_PADRAO);
    setPagina(0);
  }

  // Excel com o que está na tela: mesmos filtros e ordem (todas as páginas).
  async function exportarExcel(comFotos: boolean) {
    setExportando(comFotos ? "foto" : "tabela");
    setErro("");
    try {
      await baixarExcelFollowUp(filtrados.map((i) => i.id), comFotos);
    } catch (e) {
      setErro((e as Error).message);
    } finally {
      setExportando(null);
    }
  }

  function limparFiltros() {
    setFiltros(FILTROS_VAZIOS);
    setFiltrosColuna({});
    setOrdem(ORDEM_PADRAO);
    setPagina(0);
  }
  useLimparComF4("followup", limparFiltros);

  function alternarOrdem(campo: Coluna["campo"]) {
    // Terceiro clique volta pro padrão (prazo, do mais próximo ao mais adiante).
    setOrdem((o) => (o?.campo !== campo ? { campo, desc: false } : o.desc ? ORDEM_PADRAO : { campo, desc: true }));
    setPagina(0);
  }

  function renderCelula(item: ItemFollowUp, col: Coluna) {
    if (col.tipo === "material") {
      const campo = col.campo as "falta_material" | "material_chegou";
      const chegou = campo === "material_chegou";
      return (
        <input
          type="checkbox"
          checked={!!item[campo]}
          onChange={(e) => {
            const marcado = e.target.checked;
            aplicarItem({ ...item, [campo]: marcado }); // pinta na hora
            salvarCampo(item, campo, marcado ? "true" : "false").catch((err: Error) => {
              aplicarItem(item);
              setErro(err.message);
            });
          }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          title={
            chegou
              ? item.material_chegou
                ? "Material chegou do fornecedor — clique pra tirar"
                : "Marcar: o material chegou do fornecedor (a linha deixa de ficar vermelha)"
              : item.falta_material
                ? "Falta material pra fabricar — clique pra tirar"
                : "Marcar: falta material pra fabricar (linha fica vermelha)"
          }
          aria-label={`${chegou ? "Material chegou" : "Falta material"} — PO ${item.po}`}
          className={`h-3.5 w-3.5 cursor-pointer ${chegou ? "accent-green-600" : "accent-red-600"}`}
        />
      );
    }
    const tipoEdicao = CAMPOS_EDITAVEIS[col.campo];
    if (!tipoEdicao) return renderValor(item, col);
    const bruto = col.campo === "coleta" ? item.coleta : (item[col.campo as keyof ItemFollowUp] as number | string | null);
    return (
      <CelulaEditavel
        valor={valorParaEdicao(bruto, tipoEdicao)}
        tipo={tipoEdicao}
        exibicao={
          bruto === null || bruto === "" ? (
            col.tipo === "etapa" ? (
              renderValor(item, col)
            ) : (
              <span className="text-xs text-stone-300 dark:text-slate-600">+</span>
            )
          ) : (
            renderValor(item, col)
          )
        }
        salvar={(v) => salvarCampo(item, col.campo, v)}
      />
    );
  }

  function renderValor(item: ItemFollowUp, col: Coluna) {
    switch (col.tipo) {
      case "foto": {
        const primeira = item.imagens[0];
        if (!primeira)
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setAnexarPara(item);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              title="Anexar imagem — cole com Ctrl+V"
              className="flex h-10 w-12 items-center justify-center rounded border border-dashed border-stone-300 dark:border-slate-700 text-lg text-stone-400 dark:text-slate-500 hover:border-green-600 hover:text-green-600 dark:hover:border-cyan-500 dark:hover:text-cyan-400"
            >
              +
            </button>
          );
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setGaleria({ item, indice: 0 });
            }}
            onDoubleClick={(e) => e.stopPropagation()}
            className="relative block h-10 w-12 overflow-hidden rounded border border-stone-200 dark:border-slate-700 bg-white hover:border-green-600 dark:hover:border-cyan-500"
            title={item.imagens.length > 1 ? `${item.imagens.length} imagens` : "Ver imagem"}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- imagem servida pelo calc_engine */}
            <img src={urlImagemFollowUp(primeira.sha256)} alt="" loading="lazy" className="h-full w-full object-contain" />
            {item.imagens.length > 1 && (
              <span className="absolute bottom-0 right-0 rounded-tl bg-black/70 px-1 text-[10px] font-bold text-white">
                {item.imagens.length}
              </span>
            )}
          </button>
        );
      }
      case "etapa":
        return (
          <BarraEtapa valor={item[col.campo as keyof ItemFollowUp] as number | null} cor={corBarra} max={maxBarra} compacta />
        );
      case "status":
        return <SeloStatus item={item} ctx={ctx} compacto />;
      case "prazo":
        return <SeloPrazo prazo={item.prazo_contratual} compacto />;
      case "edicao":
        return item.editado_em ? (
          <span className="block whitespace-nowrap text-[11px] leading-tight">
            <span className="font-semibold">{item.editado_por ?? "—"}</span>
            <span className="block font-mono text-stone-500 dark:text-slate-400">{formatarDataHora(item.editado_em)}</span>
          </span>
        ) : (
          <span className="text-xs text-stone-300 dark:text-slate-600">—</span>
        );
      case "compra":
        return <CelulaCompra compra={comprasItens[item.id]} />;
      case "nf_faturada":
        return <CelulaNotasFaturadas notas={notasFaturadasDoItem(item, notasFaturadas)} qtd={item.quantidade} />;
      case "coleta":
        return item.coleta_data ? (
          <span className="font-mono text-xs">{formatarDataBr(item.coleta_data)}</span>
        ) : (
          <span className="text-xs">{item.coleta ?? ""}</span>
        );
      case "moeda": {
        const v = item[col.campo as keyof ItemFollowUp] as number | null;
        return v === null ? "" : <span className="font-mono text-xs">{formatarMoeda(v)}</span>;
      }
      case "peso": {
        const v = item[col.campo as keyof ItemFollowUp] as number | null;
        return v === null ? "" : <span className="font-mono text-xs">{formatarNumero(v, 2)}</span>;
      }
      case "codigo":
        return <span className="font-mono text-xs">{String(item[col.campo as keyof ItemFollowUp] ?? "")}</span>;
      default: {
        const v = item[col.campo as keyof ItemFollowUp];
        return <span className="text-xs">{v === null || v === undefined ? "" : String(v)}</span>;
      }
    }
  }

  // Só as colunas de pintura ganham cor: a do grupo (mesmo Plano + COR2 +
  // COR-2) — as cores da planilha foram tiradas a pedido do usuário.
  function estiloCelula(item: ItemFollowUp, col: Coluna): React.CSSProperties | undefined {
    if (col.campo !== "cor2" && col.campo !== "cor_2" && col.campo !== "plano_pintura") return undefined;
    const cor = item.grupo_pintura ? coresGrupo.get(item.grupo_pintura) : undefined;
    if (!cor) return undefined;
    // Via sombra interna (e não background), igual antes: tom suave, legível
    // nos dois temas.
    return { boxShadow: `inset 0 0 0 999px color-mix(in srgb, ${cor} 40%, transparent)` };
  }

  return (
    <div className="flex flex-col gap-3">
      {erro && (
        <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 text-sm text-red-700 dark:text-red-300">
          {erro}
        </div>
      )}

      {alvoSino &&
        createPortal(
          <FollowUpSino
            onAbrirItem={(id) => {
              const item = itens.find((i) => i.id === id);
              if (item) setItemAberto(item);
            }}
            semFoto={(id) => itens.find((i) => i.id === id)?.imagens.length === 0}
            onColarFoto={(id) => {
              const item = itens.find((i) => i.id === id);
              if (item) setAnexarPara(item);
            }}
          />,
          alvoSino,
        )}

      {alvoCards &&
        createPortal(
          <>
            <button
              type="button"
              onClick={() => setFiltro("cliente", "")}
              title="Pedidos ativos (ST = A) — clique para ver todos os clientes"
              className="inline-flex shrink-0 items-baseline gap-1.5 whitespace-nowrap rounded-full border border-green-600/50 bg-white px-2.5 py-0.5 dark:border-cyan-500/50 dark:bg-slate-900"
            >
              <span className="text-[10px] font-medium uppercase tracking-wide text-stone-500 dark:text-slate-400">Ativos</span>
              <span className="font-mono text-sm font-bold text-green-700 dark:text-cyan-300">{ativosPorCliente.total}</span>
            </button>
            {ativosPorCliente.clientes.map(([cliente, n]) => {
              const ativo = filtros.cliente === cliente;
              return (
                <button
                  key={cliente}
                  type="button"
                  onClick={() => setFiltro("cliente", ativo || cliente === "—" ? "" : cliente)}
                  title={`${n} pedidos ativos de ${cliente} — clique para filtrar`}
                  className={`inline-flex shrink-0 items-baseline gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 ${
                    ativo
                      ? "border-green-600 bg-green-50 dark:border-cyan-400 dark:bg-cyan-950/40"
                      : "border-stone-200 bg-white hover:border-green-600/50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-cyan-500/50"
                  }`}
                >
                  <span className="max-w-[9rem] truncate text-[10px] font-medium uppercase tracking-wide text-stone-500 dark:text-slate-400">
                    {cliente}
                  </span>
                  <span className="font-mono text-sm font-bold text-stone-900 dark:text-white">{n}</span>
                </button>
              );
            })}
          </>,
          alvoCards,
        )}

      {/* Celular — pedido do usuário (22/10/2026): cartões pra pesquisar e ver o status, e os relatórios. */}
      <div className="md:hidden">
        <FollowUpCelular
          itens={filtrados}
          total={itens.length}
          carregando={carregando}
          busca={filtros.busca}
          cliente={filtros.cliente}
          status={filtros.status}
          prazo={filtros.prazo}
          opcoesCliente={opcoes.cliente}
          opcoesStatus={opcoes.status}
          indicadores={indicadores}
          ctx={ctx}
          corBarra={corBarra}
          maxBarra={maxBarra}
          filtrosAlterados={filtrosAlterados}
          onBusca={(v) => setFiltro("busca", v)}
          onCliente={(v) => setFiltro("cliente", v)}
          onStatus={(v) => setFiltro("status", v)}
          onPrazo={(v) => setFiltro("prazo", v)}
          onLimpar={limparFiltros}
          onAbrir={setItemAberto}
          onRelatorioColeta={() => setRelatorioColeta(true)}
          onRelatorioObra={() => setRelatorioObra({ item: null })}
          onRelatorioAlivio={() => setRelatorioAlivio(true)}
          onRelatorioRomaneio={() => setRelatorioRomaneio(true)}
        />
      </div>

      {/* PC — pedido do usuário (22/10/2026): topo enxuto pra sobrar tela pro Follow up. */}
      <div className="hidden flex-col gap-2 md:flex">
      {/* Indicadores numa faixa fina — recalculados sobre os registros filtrados */}
      <div className={`${telaCheia ? "hidden" : "flex"} flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 px-3 py-1.5 text-xs`}>
        {[
          { rotulo: "Peso total", valor: `${formatarNumero(indicadores.peso, 2)} kg`, dica: "dos registros filtrados", cor: "text-green-700 dark:text-cyan-300" },
          { rotulo: "Registros", valor: `${filtrados.length} de ${base.length}`, dica: "filtrados / total" },
          { rotulo: "Prontos", valor: String(indicadores.prontos), dica: "Status = Pronto" },
          { rotulo: "Atrasados", valor: String(indicadores.atrasados), dica: "prazo vencido e não pronto", cor: "text-red-600 dark:text-red-400" },
          { rotulo: "Vencendo", valor: String(indicadores.vencendo), dica: "hoje ou em até 7 dias, não pronto", cor: "text-amber-600 dark:text-amber-400" },
        ].map((k) => (
          <span key={k.rotulo} className="inline-flex items-baseline gap-1.5" title={k.dica}>
            <span className="font-medium uppercase tracking-wide text-stone-500 dark:text-slate-500">{k.rotulo}</span>
            <span className={`font-mono text-sm font-bold ${k.cor ?? "text-stone-900 dark:text-white"}`}>{k.valor}</span>
          </span>
        ))}
        <span
          className="ml-auto cursor-help text-stone-400 dark:text-slate-500"
          title="Pedidos novos com ST = A da Controle de obras entram sozinhos (a cada 15 min), junto com os campos que vêm por PROCV (cadeado) — esses não são editáveis. Etapas, coleta, fornecedor, orçamentos, obs. Felipe/Marcelo e preço previsto: clique na célula para editar; salva sozinho. Dois cliques na linha abrem o card do item."
        >
          ⓘ Como funciona
        </span>
        <button type="button" onClick={carregar} disabled={carregando} className={classeBotao}>
          {carregando ? "Carregando…" : "↻ Recarregar"}
        </button>
      </div>

      {/* Filtros rápidos */}
      <div className="flex flex-col gap-2 rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="search"
            value={filtros.busca}
            onChange={(e) => setFiltro("busca", e.target.value)}
            placeholder="Pesquisar PO, MAC, desenho, descrição ou NF…"
            className={`${classeCampo} !py-1 !text-sm min-w-[14rem] max-w-md flex-1`}
          />
          <button
            type="button"
            onClick={alternarVerFiltros}
            aria-expanded={verFiltros}
            title="Mostrar/esconder os filtros (cliente, status, prazo, ST…)"
            className={`${classeBotao} ${filtrosRapidosAtivos ? "!border-green-600 !text-green-700 dark:!border-cyan-400 dark:!text-cyan-300" : ""}`}
          >
            Filtros{filtrosRapidosAtivos ? ` (${filtrosRapidosAtivos})` : ""} {verFiltros ? "▴" : "▾"}
          </button>
          <button
            type="button"
            onClick={limparFiltros}
            disabled={!filtrosAlterados}
            title="Limpar filtros (F4)"
            className={`${classeBotao} hover:!border-red-400`}
          >
            Limpar <kbd className="ml-1 rounded border border-stone-300 dark:border-slate-600 px-1 font-mono text-[10px] text-stone-500 dark:text-slate-400">F4</kbd>
          </button>
          <span className="mx-1 h-5 w-px bg-stone-200 dark:bg-slate-700" />
          <MenuSuspenso rotulo={exportando ? "Gerando Excel…" : `Excel (${filtrados.length})`} desativado={exportando !== null || filtrados.length === 0}>
            {(fechar) => (
              <>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    void exportarExcel(true);
                  }}
                  dica="Registros filtrados (todas as páginas e colunas), com a foto de cada pedido"
                >
                  Exportar Excel com foto
                </ItemMenu>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    void exportarExcel(false);
                  }}
                  dica="Sem a Foto e sem as etapas (ENG a PIN), em tabela neutra (sem cores, filtro no cabeçalho)"
                >
                  Excel sem foto
                </ItemMenu>
              </>
            )}
          </MenuSuspenso>
          <MenuSuspenso rotulo="Relatórios" desativado={itens.length === 0}>
            {(fechar) => (
              <>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    setRelatorioColeta(true);
                  }}
                  dica="Pedidos de um cliente com coleta numa data — A4 paisagem, agrupado por pintura"
                >
                  Relatório de coleta
                </ItemMenu>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    setRelatorioObra({ item: null });
                  }}
                  dica="Resumo de uma obra (por PO ou por MAC) numa folha A4"
                >
                  Relatório por obra
                </ItemMenu>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    setRelatorioAlivio(true);
                  }}
                  dica="Pedidos com “alívio de tensão” na Obs. Felipe/Marcelo — A4 paisagem, agrupado por MAC"
                >
                  Relatório de alívio de tensão
                </ItemMenu>
                <ItemMenu
                  onClick={() => {
                    fechar();
                    setRelatorioRomaneio(true);
                  }}
                  dica="Itens de pedidos ou MACs com as notas fiscais do Sectra (fracionado = 1111/1112), quantidade e peso"
                >
                  Romaneio
                </ItemMenu>
              </>
            )}
          </MenuSuspenso>
          <FollowUpCarteiraWeir />
          <button
            type="button"
            onClick={salvarTudo}
            disabled={salvandoTudo}
            title="Cada campo já salva sozinho — este botão confirma tudo: termina o campo em edição, espera os envios e recarrega do servidor"
            className="rounded-md bg-green-600 dark:bg-cyan-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-green-700 dark:hover:bg-cyan-500 disabled:opacity-50"
          >
            {salvandoTudo ? "Salvando…" : "Salvar tudo"}
          </button>
          {avisoSalvo && (
            <span
              className={`text-xs ${avisoSalvo.ok ? "text-green-700 dark:text-cyan-300" : "text-red-600 dark:text-red-400"}`}
            >
              {avisoSalvo.texto}
            </span>
          )}
        </div>
        {verFiltros && (
        <>
        <div className="grid grid-cols-4 gap-1.5 xl:grid-cols-8">
          <Seletor rotulo="Cliente" valor={filtros.cliente} opcoes={opcoes.cliente} onChange={(v) => setFiltro("cliente", v)} />
          <CampoLista rotulo="MAC" id="fu-mac" valor={filtros.mac} opcoes={opcoes.mac} onChange={(v) => setFiltro("mac", v)} />
          <CampoLista rotulo="PO" id="fu-po" valor={filtros.po} opcoes={opcoes.po} onChange={(v) => setFiltro("po", v)} />
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-slate-400">
            Prazo
            <select
              value={filtros.prazo}
              onChange={(e) => setFiltro("prazo", e.target.value as SituacaoPrazo | "")}
              className={classeCampo}
            >
              <option value="">Todos</option>
              {(Object.keys(ROTULO_PRAZO) as SituacaoPrazo[]).map((s) => (
                <option key={s} value={s}>
                  {ROTULO_PRAZO[s]}
                </option>
              ))}
            </select>
          </label>
          <Seletor rotulo="Status" valor={filtros.status} opcoes={opcoes.status} onChange={(v) => setFiltro("status", v)} />
          <CampoLista
            rotulo="Tipagem"
            id="fu-tipagem"
            valor={filtros.tipagem}
            opcoes={opcoes.tipagem}
            onChange={(v) => setFiltro("tipagem", v)}
          />
          <Seletor
            rotulo="Fornecedor"
            valor={filtros.fornecedor}
            opcoes={opcoes.fornecedor}
            onChange={(v) => setFiltro("fornecedor", v)}
          />
          <Seletor rotulo="Ano" valor={filtros.ano} opcoes={opcoes.ano} onChange={(v) => setFiltro("ano", v)} />
        </div>
        <div className="flex flex-wrap items-end gap-1.5">
          <Seletor
            rotulo="ST"
            valor={filtros.st}
            opcoes={opcoes.st}
            onChange={(v) => setFiltro("st", v)}
            dica="Padrão A = o que a segmentação da planilha mostra"
          />
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-slate-400">
            Prazo de
            <input type="date" value={filtros.prazoDe} onChange={(e) => setFiltro("prazoDe", e.target.value)} className={classeCampo} />
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-slate-400">
            até
            <input type="date" value={filtros.prazoAte} onChange={(e) => setFiltro("prazoAte", e.target.value)} className={classeCampo} />
          </label>
          {/* Pintura igual fica recolhida (pedido do usuário: menos poluído, mais obras na tela). */}
          {gruposPintura.length > 0 && (
            <button
              type="button"
              onClick={() => setVerPintura((v) => !v)}
              title="Mostrar/esconder os grupos de pintura igual (mesmo plano + COR2 + COR-2)"
              className={`rounded-md border px-2.5 py-1 text-xs ${
                filtros.pintura
                  ? "border-green-600 bg-green-50 text-green-800 dark:border-cyan-400 dark:bg-cyan-950/40 dark:text-cyan-200"
                  : "border-stone-300 text-stone-700 hover:border-green-600/50 dark:border-slate-700 dark:text-slate-300 dark:hover:border-cyan-500/50"
              }`}
            >
              🎨 Pintura igual ({gruposPintura.length}){filtros.pintura ? " · filtrando" : ""} {verPintura ? "▴" : "▾"}
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3 text-xs text-stone-600 dark:text-slate-400">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={todasColunas} onChange={(e) => setTodasColunas(e.target.checked)} />
              Todas as colunas
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={mostrarAusentes} onChange={(e) => {
                  setMostrarAusentes(e.target.checked);
                  setPagina(0);
                }} />
              Incluir itens que saíram da planilha
            </label>
          </div>
        </div>
        {gruposPintura.length > 0 && verPintura && (
          <div className="flex flex-col gap-1 text-xs text-stone-500 dark:text-slate-400">
            <span>
              Pintura igual (mesmo plano + COR2 + COR-2) — clique para filtrar o grupo
              {filtros.pintura && (
                <button
                  type="button"
                  onClick={() => setFiltro("pintura", "")}
                  className="ml-2 text-green-700 underline dark:text-cyan-300"
                >
                  mostrar todos
                </button>
              )}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {gruposPintura.map((g) => {
                const ativo = filtros.pintura === String(g.indice);
                const e = g.exemplo;
                return (
                  <button
                    key={g.indice}
                    type="button"
                    onClick={() => setFiltro("pintura", ativo ? "" : String(g.indice))}
                    className={`h-6 min-w-7 rounded border-2 px-1 font-mono text-[11px] font-bold text-black/75 ${
                      ativo ? "border-stone-900 dark:border-white" : "border-transparent"
                    } ${filtros.pintura && !ativo ? "opacity-40" : ""}`}
                    style={{ backgroundColor: coresGrupo.get(g.indice) }}
                    title={`${g.n} pedidos
COR2: ${e.cor2 ?? "—"}
COR-2: ${e.cor_2 ?? "—"}
Plano: ${e.plano_pintura ?? "—"}`}
                  >
                    {g.n}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        </>
        )}
      </div>

      {/* Tabela — no PC ocupa a tela até o rodapé (pedido do usuário: ampliar o Follow up). */}
      <div className={`${telaCheia ? "max-h-[calc(100vh-9.5rem)]" : "max-h-[calc(100vh-12.5rem)] min-h-[20rem]"} overflow-auto rounded-lg border border-stone-200 dark:border-slate-800 bg-white dark:bg-slate-900/40`}>
        <table className="w-max min-w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-10 bg-stone-100 dark:bg-slate-900 text-left text-[11px] uppercase tracking-wide text-stone-600 dark:text-slate-400">
            <tr>
              {colunas.map((col) => (
                <th
                  key={col.campo}
                  className={`border-b border-stone-200 dark:border-slate-800 ${col.curto ? "px-1" : "px-2"} pt-2 pb-1 font-semibold ${
                    fixa(col.campo, "z-20 bg-stone-100 dark:bg-slate-900")
                  } ${col.tipo === "etapa" ? "text-center" : ""}`}
                >
                  {col.tipo === "foto" ? (
                    col.rotulo
                  ) : (
                    <button
                      type="button"
                      onClick={() => alternarOrdem(col.campo)}
                      className="inline-flex items-center gap-1 whitespace-nowrap uppercase hover:text-green-700 dark:hover:text-cyan-300"
                      title={
                        CAMPOS_DA_MAE.has(col.campo)
                          ? `${col.rotulo} — vem da Controle de obras (PROCV pelo PO), não editável`
                          : col.tipo === "etapa"
                            ? `${ETAPAS.find((e) => e.campo === col.campo)?.nome} — clique na célula para editar`
                            : CAMPOS_EDITAVEIS[col.campo]
                              ? "Clique na célula para editar"
                              : undefined
                      }
                    >
                      {col.curto ?? col.rotulo}
                      {CAMPOS_DA_MAE.has(col.campo) && !col.curto && <IconeCadeado />}
                      <span className="text-[10px]">{ordem?.campo === col.campo ? (ordem.desc ? "▼" : "▲") : ""}</span>
                    </button>
                  )}
                </th>
              ))}
            </tr>
            <tr>
              {colunas.map((col) => (
                <th
                  key={col.campo}
                  className={`border-b border-stone-200 dark:border-slate-800 ${col.curto ? "px-0.5" : "px-1.5"} pb-1.5 ${
                    fixa(col.campo, "z-20 bg-stone-100 dark:bg-slate-900")
                  }`}
                >
                  {col.tipo === "etapa" ? (
                    <select
                      value={filtrosColuna[col.campo] ?? ""}
                      onChange={(e) => setFiltroColuna(col.campo, e.target.value)}
                      className={classeFiltroColuna}
                      aria-label={`Filtrar ${col.rotulo}`}
                    >
                      <option value="">Todas</option>
                      <option value="concluida">100%</option>
                      <option value="parcial">Parcial</option>
                      <option value="pendente">Pendente</option>
                    </select>
                  ) : col.tipo === "coleta" ? (
                    <select
                      value={filtrosColuna.coleta ?? ""}
                      onChange={(e) => setFiltroColuna("coleta", e.target.value)}
                      className={`${classeFiltroColuna} !w-[5.5rem] !min-w-0`}
                      aria-label="Filtrar coleta"
                    >
                      <option value="">Todas</option>
                      <option value="vazia">Vazias</option>
                      <option value="preenchida">Preenchidas</option>
                      {opcoesColeta.map(([chave, o]) => (
                        <option key={chave} value={chave}>
                          {o.rotulo.length > 28 ? `${o.rotulo.slice(0, 27)}…` : o.rotulo} ({o.n})
                        </option>
                      ))}
                    </select>
                  ) : col.tipo === "material" ? (
                    <select
                      value={filtrosColuna[col.campo] ?? ""}
                      onChange={(e) => setFiltroColuna(col.campo, e.target.value)}
                      className={`${classeFiltroColuna} !min-w-0 !px-0.5`}
                      aria-label={col.campo === "material_chegou" ? "Filtrar material chegou" : "Filtrar falta de material"}
                    >
                      <option value="">Todas</option>
                      <option value="sim">Marcadas</option>
                      <option value="nao">Sem</option>
                    </select>
                  ) : col.tipo === "foto" ? (
                    <select
                      value={filtrosColuna.foto ?? ""}
                      onChange={(e) => setFiltroColuna("foto", e.target.value)}
                      className={`${classeFiltroColuna} !min-w-0 !px-0.5`}
                      aria-label="Filtrar por foto"
                    >
                      <option value="">Todas</option>
                      <option value="com">Com</option>
                      <option value="sem">Sem</option>
                    </select>
                  ) : (
                    <input
                      value={filtrosColuna[col.campo] ?? ""}
                      onChange={(e) => setFiltroColuna(col.campo, e.target.value)}
                      placeholder={col.curto ? "" : "filtrar"}
                      className={col.curto ? `${classeFiltroColuna} ${col.centro ? "!w-9" : "!w-16"} !min-w-0 !px-1` : classeFiltroColuna}
                      aria-label={`Filtrar ${col.rotulo}`}
                    />
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visiveis.map((item, indice) => {
              const destaque = item.grupo_pintura ? coresGrupo.get(item.grupo_pintura) : undefined;
              return (
                <tr
                  key={item.id}
                  // Pedido do usuário: 1 clique edita a célula; o card do item só com 2 cliques.
                  onDoubleClick={() => setItemAberto(item)}
                  title="Dois cliques para abrir o card do item"
                  className={`cursor-pointer ${
                    faltaMaterial(item)
                      ? "bg-red-100 text-red-900 hover:bg-red-200 dark:bg-red-950/60 dark:text-red-100 dark:hover:bg-red-900/60 [&>td]:!bg-red-100 dark:[&>td]:!bg-red-950"
                      : "text-stone-800 dark:text-slate-200 hover:bg-green-50 dark:hover:bg-cyan-950/30"
                  } ${item.presente_na_ultima_importacao ? "" : "opacity-50"}`}
                >
                  {colunas.map((col, indiceCol) => (
                    <td
                      key={col.campo}
                      onMouseEnter={
                        arrasto
                          ? () =>
                              setArrasto((a) =>
                                a && (a.fim !== indice || a.colFim !== indiceCol) ? { ...a, fim: indice, colFim: indiceCol } : a,
                              )
                          : undefined
                      }
                      style={estiloCelula(item, col)}
                      className={`border-b border-stone-100 dark:border-slate-800/80 ${col.tipo === "etapa" || col.curto ? "px-1" : "px-2"} py-1.5 align-middle ${col.largura ?? ""} ${
                        fixa(col.campo, "z-[1] bg-white dark:bg-slate-900")
                      } ${col.curto ? "whitespace-nowrap" : ""} ${col.centro ? "text-center" : ""} ${col.maxW ? `${col.maxW} truncate` : ""} ${col.campo === "descricao" ? "max-w-[22rem] truncate" : ""} ${
                        CAMPOS_EDITAVEIS[col.campo] ? "group/celula relative" : ""
                      } ${noArrasto(indice, col.campo) ? "outline outline-2 -outline-offset-2 outline-dashed outline-green-600 dark:outline-cyan-400" : ""}`}
                      title={
                        col.campo === "descricao"
                          ? item.descricao ?? ""
                          : col.maxW
                            ? String(item[col.campo as keyof ItemFollowUp] ?? "")
                            : undefined
                      }
                    >
                      {col.campo === "po" && destaque ? (
                        <span className="flex items-center gap-1.5">
                          <span className="h-4 w-1 shrink-0 rounded" style={{ backgroundColor: destaque }} />
                          {renderCelula(item, col)}
                        </span>
                      ) : (
                        renderCelula(item, col)
                      )}
                      {CAMPOS_EDITAVEIS[col.campo] && (
                        <span
                          role="presentation"
                          title="Arraste pra cima, pra baixo ou pro lado pra copiar este valor (salva ao soltar)"
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setArrasto({
                              campo: col.campo,
                              valor: valorParaCopiar(item, col.campo),
                              origem: indice,
                              fim: indice,
                              colOrigem: indiceCol,
                              colFim: indiceCol,
                              linhas: visiveis,
                              campos: colunas.map((c) => c.campo),
                            });
                          }}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className={`absolute bottom-0 right-0 z-[2] h-2 w-2 cursor-crosshair bg-green-600 dark:bg-cyan-400 ${
                            arrasto?.campo === col.campo && arrasto.origem === indice && arrasto.colOrigem === indiceCol ? "block" : "hidden group-hover/celula:block"
                          }`}
                        />
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={colunas.length} className="px-3 py-10 text-center text-stone-500 dark:text-slate-500">
                  {carregando
                    ? "Carregando… (o servidor pode levar até 1 minuto para acordar)"
                    : itens.length === 0
                      ? "Nenhum registro — clique em “Importar / Atualizar Follow Up”."
                      : "Nenhum registro com esses filtros."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Paginação */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600 dark:text-slate-400">
        <span>
          {filtrados.length === 0
            ? "0 registros"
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
            {[25, 50, 100, 200].map((n) => (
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
      </div>

      {itemAberto && (
        <FollowUpDetalhe
          item={itemAberto}
          compra={comprasItens[itemAberto.id]}
          ctx={ctx}
          corBarra={corBarra}
          maxBarra={maxBarra}
          onFechar={() => setItemAberto(null)}
          onSalvarCampo={(campo, valor) => salvarCampo(itemAberto, campo, valor)}
          onAnexarImagem={() => setAnexarPara(itemAberto)}
          onRelatorioObra={() => setRelatorioObra({ item: itemAberto })}
          autor={editadoPor}
          onAbrirImagem={(indice) => setGaleria({ item: itemAberto, indice })}
        />
      )}

      {galeria && (
        <GaleriaImagens
          imagens={galeria.item.imagens}
          indice={galeria.indice}
          titulo={`PO ${galeria.item.po} — ${galeria.item.descricao ?? ""}`}
          onIndice={(indice) => setGaleria((g) => (g ? { ...g, indice } : g))}
          onFechar={() => setGaleria(null)}
          onAdicionar={() => setAnexarPara(galeria.item)}
          onRemover={async (img) => aplicarItem(await removerImagemFollowUp(img.id, editadoPor))}
        />
      )}

      {relatorioColeta && <FollowUpRelatorioColeta itens={itens} onFechar={() => setRelatorioColeta(false)} />}
      {relatorioAlivio && <FollowUpRelatorioAlivio itens={itens} onFechar={() => setRelatorioAlivio(false)} />}
      {relatorioRomaneio && <FollowUpRelatorioRomaneio itens={itens} onFechar={() => setRelatorioRomaneio(false)} />}
      {relatorioObra && (
        <FollowUpRelatorioObra itens={itens} itemInicial={relatorioObra.item} onFechar={() => setRelatorioObra(null)} />
      )}

      {anexarPara && (
        <FollowUpAnexarImagem
          item={anexarPara}
          enviadaPor={editadoPor}
          onEnviada={(atualizado) => {
            aplicarItem(atualizado);
            // Se a galeria estava aberta nesse item, mostra a imagem nova (entra na frente — 0066).
            const principal = { ...atualizado, replicados: undefined };
            setGaleria((g) => (g && g.item.id === principal.id ? { item: principal, indice: 0 } : g));
          }}
          onFechar={() => setAnexarPara(null)}
        />
      )}
    </div>
  );
}

function Seletor({
  rotulo,
  valor,
  opcoes,
  onChange,
  dica,
}: {
  rotulo: string;
  valor: string;
  opcoes: string[];
  onChange: (v: string) => void;
  dica?: string;
}) {
  return (
    <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-slate-400" title={dica}>
      {rotulo}
      <select value={valor} onChange={(e) => onChange(e.target.value)} className={classeCampo}>
        <option value="">Todos</option>
        {opcoes.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function CampoLista({
  rotulo,
  id,
  valor,
  opcoes,
  onChange,
}: {
  rotulo: string;
  id: string;
  valor: string;
  opcoes: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-0.5 text-[11px] text-stone-500 dark:text-slate-400">
      {rotulo}
      <input list={id} value={valor} onChange={(e) => onChange(e.target.value)} placeholder="Todos" className={classeCampo} />
      <datalist id={id}>
        {opcoes.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
    </label>
  );
}

// Menu suspenso dos botões do topo (Excel, Relatórios) — junta vários botões
// num só pra ocupar menos espaço (pedido do usuário, 22/10/2026).
function MenuSuspenso({
  rotulo,
  desativado = false,
  children,
}: {
  rotulo: string;
  desativado?: boolean;
  children: (fechar: () => void) => React.ReactNode;
}) {
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    function fora(e: MouseEvent) {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") setAberto(false);
    }
    document.addEventListener("mousedown", fora);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      window.removeEventListener("keydown", esc);
    };
  }, [aberto]);
  return (
    <div ref={caixa} className="relative">
      <button
        type="button"
        onClick={() => setAberto((a) => !a)}
        disabled={desativado}
        aria-expanded={aberto}
        className="inline-flex items-center gap-1 rounded-md border border-green-600/60 dark:border-cyan-500/60 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-medium text-green-700 dark:text-cyan-300 hover:bg-green-50 dark:hover:bg-cyan-950/30 disabled:opacity-40"
      >
        {rotulo} <span className="text-[10px]">{aberto ? "▴" : "▾"}</span>
      </button>
      {aberto && (
        <div className="absolute left-0 top-full z-30 mt-1 flex min-w-[15rem] flex-col rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1 shadow-lg">
          {children(() => setAberto(false))}
        </div>
      )}
    </div>
  );
}

function ItemMenu({ onClick, dica, children }: { onClick: () => void; dica?: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex flex-col px-3 py-1.5 text-left text-sm text-stone-800 dark:text-slate-200 hover:bg-green-50 dark:hover:bg-cyan-950/30"
    >
      {children}
      {dica && <span className="text-[11px] text-stone-500 dark:text-slate-400">{dica}</span>}
    </button>
  );
}
