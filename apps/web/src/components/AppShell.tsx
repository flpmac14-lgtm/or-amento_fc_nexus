"use client";

// Casca das páginas internas — pedido do usuário: mesmo padrão de cabeçalho e
// navegação do "FC Nexus ERP" (rev 02), que ficou bom no PC e no celular:
//   - barra lateral escura com logo, usuário e o menu em seções;
//   - cabeçalho fino em cima: ☰, título da página, ações da página, tema;
//   - no celular o menu fica escondido e abre por cima (fecha ao tocar fora
//     ou num item); no PC dá pra recolher (fica lembrado).
// Só layout: cada página continua com as mesmas funções. O menu mostra só o
// que cada conta já podia abrir (o bloqueio de verdade segue no proxy.ts).

import type { User } from "@supabase/supabase-js";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ThemeToggle from "@/components/ThemeToggle";
import {
  EVENTO_ABA_MUDOU,
  EVENTO_IR_PARA_ABA,
  ROTA_FOLLOW_UP,
  abaDoEndereco,
  hrefAba,
  veOrdensExtra,
  visoesDoPerfil,
  comDestaque,
  recebimentoEmDestaque,
  type ValorVisao,
} from "@/lib/abasFollowUp";
import { acessoSoFollowUp, perfilModulo, podeSolicitarHoraExtra, podeVerFornecedores, podeVerQualidade, podeVerRegistro } from "@/lib/acesso";
import { ROTA_CANAL_ESCUTA, podeVerCanalEscuta } from "@/lib/canalEscuta";
import { perfilFinanceiro, podeVerFinanceiro } from "@/lib/financeiro";
import { ROTA_REFORMA, podeVerReforma } from "@/lib/reforma";
import { ROTA_FISCAL, podeVerFiscal } from "@/lib/fiscal";
import { emailParaLogin } from "@/lib/loginInterno";
import { ROTA_TAREFAS, podeVerTarefas } from "@/lib/tarefas";
import { ROTA_AGENDA, podeVerAgenda } from "@/lib/agenda";
import AgendaAviso from "@/components/AgendaAviso";
import { ROTA_DOCUMENTOS, podeVerDocumentos } from "@/lib/documentos";
import { ROTA_PINTURA, podeVerPintura } from "@/lib/pintura";
import { podeAnalisarPit } from "@/lib/pit";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import { EVENTO_VER_COMO, gravarVerComo, lerVerComo, usuarioEfetivo, type VerComo } from "@/lib/verComo";

const CHAVE_RECOLHIDO = "fcnexus-menu-recolhido";
const CHAVE_SUBMENU = "fcnexus-submenu-followup";

type Icone = "orcamento" | "followup" | "painel" | "financeiro" | "usuarios" | "escuta" | "tarefas" | "agenda" | "documentos" | "producao" | "pintura" | "sair";

function IconeMenu({ nome, className = "h-5 w-5" }: { nome: Icone; className?: string }) {
  const p = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {nome === "orcamento" && (
        <g {...p}>
          <path d="M4 19V5a1 1 0 0 1 1-1h9l6 6v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" />
          <path d="M14 4v5a1 1 0 0 0 1 1h5M8 13h8M8 16.5h5" />
        </g>
      )}
      {nome === "followup" && (
        <g {...p}>
          <path d="M9 5h11M9 12h11M9 19h11" />
          <path d="m3.5 5 1.2 1.2L7 4M3.5 12l1.2 1.2L7 11M3.5 19l1.2 1.2L7 18" />
        </g>
      )}
      {nome === "painel" && (
        <g {...p}>
          <rect x="3.5" y="3.5" width="7" height="8" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="5" rx="1.5" />
          <rect x="13.5" y="11.5" width="7" height="9" rx="1.5" />
          <rect x="3.5" y="14.5" width="7" height="6" rx="1.5" />
        </g>
      )}
      {nome === "financeiro" && (
        <g {...p}>
          <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
        </g>
      )}
      {nome === "usuarios" && (
        <g {...p}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" />
        </g>
      )}
      {nome === "documentos" && (
        <g {...p}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
          <path d="M8 13h8M8 16h5" />
        </g>
      )}
      {nome === "pintura" && (
        <g {...p}>
          <rect x="3" y="3.5" width="15" height="6" rx="1.5" />
          <path d="M18 6.5h2.5v5H11v3" />
          <rect x="9.5" y="14.5" width="3" height="6.5" rx="1" />
        </g>
      )}
      {nome === "tarefas" && (
        <g {...p}>
          <rect x="3" y="4" width="5" height="16" rx="1.5" />
          <rect x="9.5" y="4" width="5" height="11" rx="1.5" />
          <rect x="16" y="4" width="5" height="7" rx="1.5" />
        </g>
      )}
      {nome === "agenda" && (
        <g {...p}>
          <rect x="3.5" y="5" width="17" height="15" rx="2" />
          <path d="M3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2" />
        </g>
      )}
      {nome === "escuta" && (
        <g {...p}>
          <path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12Z" />
          <path d="M8.5 10.5h7M8.5 13.5h4.5" />
        </g>
      )}
      {nome === "producao" && (
        <g {...p}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1" />
        </g>
      )}
      {nome === "sair" && (
        <g {...p}>
          <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />
        </g>
      )}
    </svg>
  );
}

// Marca do FC Nexus — pedido do usuário: "FC" e mais futurista. Monograma
// geométrico em neon ciano→verde (as cores de destaque do app) com brilho,
// moldura octogonal chanfrada e o ponto de conexão ("rede").
function MarcaNexus() {
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10 shrink-0 transition-transform group-hover:scale-105" aria-hidden="true">
      <defs>
        <linearGradient id="marca-fundo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#0b1626" />
          <stop offset="1" stopColor="#0d2b3e" />
        </linearGradient>
        <linearGradient id="marca-neon" x1="6" y1="8" x2="34" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#67e8f9" />
          <stop offset="0.5" stopColor="#22d3ee" />
          <stop offset="1" stopColor="#4ade80" />
        </linearGradient>
        <filter id="marca-brilho" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="0.9" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <path d="M8 1.5H32L38.5 8V32L32 38.5H8L1.5 32V8Z" fill="url(#marca-fundo)" stroke="url(#marca-neon)" strokeWidth="1.2" />
      <g filter="url(#marca-brilho)" fill="none" stroke="url(#marca-neon)" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 29.5V13.5L11.5 11H19M9 20H17" />
        <path d="M31.5 11H25.5L22.5 14V26.5L25.5 29.5H31.5" />
      </g>
      <circle cx="31.5" cy="20.2" r="1.8" fill="#4ade80" filter="url(#marca-brilho)" />
    </svg>
  );
}

interface ItemMenu {
  href: string;
  rotulo: string;
  icone: Icone;
  // Abas de dentro (pedido do usuário: Follow up / Produção abre as sub-abas no menu).
  subitens?: { valor: ValorVisao; rotulo: string }[];
  // Aba do Follow up que virou item próprio do menu (ex.: Ordens de produção).
  aba?: ValorVisao;
}

interface Conta {
  login: string;
  perfil: string;
  itens: { secao: string; itens: ItemMenu[] }[];
}

const ROTULO_PERFIL: Record<string, string> = {
  total: "ACESSO TOTAL",
  follow_up: "FOLLOW UP",
  projeto: "PROJETO",
  corte: "CORTE",
  usinagem: "USINAGEM",
  qualidade: "QUALIDADE",
  consulta: "CONSULTA",
  pintura: "PINTURA",
  financeiro: "FINANCEIRO",
  financeiro_consulta: "FINANCEIRO (CONSULTA)",
  almoxarifado: "ALMOXARIFADO",
};

// real = a conta logada; o menu é montado "como" a conta escolhida no Ver como (só o admin).
function montarMenu(real: User): Conta {
  const user = usuarioEfetivo(real);
  // Perfil "financeiro" (gabriele): só o painel Financeiro no menu.
  if (perfilFinanceiro(user)) {
    return {
      login: emailParaLogin(user.email ?? ""),
      perfil: "financeiro",
      itens: [
        {
          secao: "Principal",
          itens: [
            { href: "/financeiro", rotulo: "Financeiro", icone: "financeiro" },
            // Inteligência Fiscal também pra gabriele (pedido do usuário, 02/12/2026).
            // Reforma Tributária também pra gabriele (pedido do usuário, 02/12/2026).
            ...(podeVerReforma(user.email) ? [{ href: ROTA_REFORMA, rotulo: "Reforma Tributária", icone: "financeiro" } as ItemMenu] : []),
            ...(podeVerFiscal(user.email) ? [{ href: ROTA_FISCAL, rotulo: "Inteligência Fiscal", icone: "financeiro" } as ItemMenu] : []),
          ],
        },
        // Canal de Escuta também pra gabriele (pedido do usuário, 05/11/2026).
        ...(podeVerCanalEscuta(user.email)
          ? [{ secao: "Administração", itens: [{ href: ROTA_CANAL_ESCUTA, rotulo: "Canal de Escuta", icone: "escuta" } as ItemMenu] }]
          : []),
      ],
    };
  }
  const perfil = perfilModulo(user);
  const restrita = acessoSoFollowUp(user);
  const secoes: Conta["itens"] = [];
  const principal: ItemMenu[] = [];
  // Estrutura do sistema (diagrama pra baixar em PDF) — no topo, só o flpmac14 (pedido do usuário, 28/10/2026).
  if (podeVerFinanceiro(real.email)) principal.push({ href: "/estrutura", rotulo: "Estrutura do sistema", icone: "painel" });
  if (!restrita || perfil === "follow_up") principal.push({ href: "/visao-geral", rotulo: "Visão Geral", icone: "painel" });
  if (podeVerFinanceiro(user.email)) principal.push({ href: "/financeiro", rotulo: "Financeiro", icone: "financeiro" });
  // Reforma Tributária (IBS/CBS, prontidão dos fornecedores): só o flpmac14 — pedido do usuário (01/12/2026).
  if (podeVerReforma(user.email)) principal.push({ href: ROTA_REFORMA, rotulo: "Reforma Tributária", icone: "financeiro" });
  if (podeVerFiscal(user.email)) principal.push({ href: ROTA_FISCAL, rotulo: "Inteligência Fiscal", icone: "financeiro" });
  // Tarefas (Kanban pessoal): só o flpmac14 — pedido do usuário (09/11/2026).
  if (podeVerTarefas(user.email)) principal.push({ href: ROTA_TAREFAS, rotulo: "Tarefas", icone: "tarefas" });
  // Agenda (lembretes por dia, avisa no dia): só o flpmac14 — pedido do usuário (19/11/2026).
  if (podeVerAgenda(user.email)) principal.push({ href: ROTA_AGENDA, rotulo: "Agenda", icone: "agenda" });
  // Pintura (estoque de tinta, entradas/saídas, vai ter tinta?): flpmac14 e o felipe (perfil pintura) — pedido do usuário (17/11/2026).
  if (podeVerPintura(user)) principal.push({ href: ROTA_PINTURA, rotulo: "Pintura", icone: "pintura" });
  // Documentos (pastas + PDFs): flpmac14 e lailto, cada um com as suas — pedido do usuário (11 e 12/11/2026).
  if (podeVerDocumentos(user.email)) principal.push({ href: ROTA_DOCUMENTOS, rotulo: "Documentos", icone: "documentos" });
  const visoes = comDestaque(
    visoesDoPerfil(perfil, perfil === "follow_up", podeVerQualidade(user), podeSolicitarHoraExtra(user), podeVerFornecedores(user), veOrdensExtra(user.email), podeAnalisarPit(user.email)),
    recebimentoEmDestaque(user.email),
  );
  // Ordens de produção como item principal do menu, e não como sub-aba — pedido do usuário (13/11/2026).
  if (visoes.some((v) => v.valor === "ordens"))
    principal.push({ href: hrefAba("ordens"), rotulo: "Ordens de produção", icone: "producao", aba: "ordens" });
  if (principal.length) secoes.push({ secao: "Principal", itens: principal });
  const operacao: ItemMenu[] = [];
  operacao.push({
    href: ROTA_FOLLOW_UP,
    rotulo: "Follow up / Produção",
    icone: "followup",
    subitens: visoes.filter((v) => v.valor !== "ordens").map((v) => ({ valor: v.valor, rotulo: v.rotulo })),
  });
  secoes.push({ secao: "Operação", itens: operacao });
  const admin: ItemMenu[] = [];
  if (!restrita) admin.push({ href: "/orcamentistas", rotulo: "Orçamentistas", icone: "usuarios" });
  // Só o flpmac14 (pedido do usuário): ver como cada um enxerga e o registro de tudo que apontam.
  if (podeVerFinanceiro(real.email)) admin.push({ href: "/ver-como", rotulo: "Ver como usuário", icone: "usuarios" });
  // Registro: também o marcelo (PCP, só consulta — pedido do usuário, 19/10/2026).
  if (podeVerRegistro(user) || podeVerFinanceiro(real.email)) admin.push({ href: "/registro", rotulo: "Registro", icone: "painel" });
  // Canal de Escuta (relatos anônimos dos colaboradores): só o flpmac14 — pedido do usuário (26/10/2026).
  if (podeVerFinanceiro(real.email)) admin.push({ href: ROTA_CANAL_ESCUTA, rotulo: "Canal de Escuta", icone: "escuta" });
  if (admin.length) secoes.push({ secao: "Administração", itens: admin });
  // Vendas/Orçamentos: só o flpmac14 (pedido do usuário, 17/10/2026; bloqueio de verdade no proxy.ts).
  // Secundário, no fim do menu — pedido do usuário (22/10/2026): não estão usando por enquanto.
  if (!restrita && podeVerFinanceiro(user.email))
    secoes.push({ secao: "Outros", itens: [{ href: "/", rotulo: "Orçamentos (vendas)", icone: "orcamento" }] });
  return { login: emailParaLogin(user.email ?? ""), perfil, itens: secoes };
}

export default function AppShell({
  titulo,
  subtitulo,
  acoes,
  children,
}: {
  titulo: React.ReactNode;
  subtitulo?: React.ReactNode;
  acoes?: React.ReactNode; // botões/infos da página no cabeçalho (lado direito)
  children: React.ReactNode;
}) {
  const router = useRouter();
  const caminho = usePathname();
  const [conta, setConta] = useState<Conta | null>(null);
  const [verComo, setVerComo] = useState<VerComo | null>(null); // só o admin: faixa "Vendo como…"
  const [aberto, setAberto] = useState(false); // celular
  const [recolhido, setRecolhido] = useState(false); // PC
  // Sub-abas do Follow up no menu: aberto por padrão (lembrado), e qual aba está aberta.
  const [submenuAberto, setSubmenuAberto] = useState(true);
  const [abaAtual, setAbaAtual] = useState<ValorVisao | null>(null);
  const [agenda, setAgenda] = useState(false); // aviso dos lembretes do dia (conta real)

  useEffect(() => {
    function mudou(e: Event) {
      setAbaAtual((e as CustomEvent<ValorVisao>).detail);
    }
    window.addEventListener(EVENTO_ABA_MUDOU, mudou);
    return () => window.removeEventListener(EVENTO_ABA_MUDOU, mudou);
  }, []);

  function alternarSubmenu() {
    setSubmenuAberto((a) => {
      try {
        localStorage.setItem(CHAVE_SUBMENU, a ? "0" : "1");
      } catch {
        // sem persistência
      }
      return !a;
    });
  }

  // Já está no Follow up: troca de aba sem recarregar; senão vai pra página com ?aba=.
  function irParaAba(e: React.MouseEvent, valor: ValorVisao) {
    setAberto(false);
    if (caminho === ROTA_FOLLOW_UP) {
      e.preventDefault();
      window.dispatchEvent(new CustomEvent(EVENTO_IR_PARA_ABA, { detail: valor }));
    }
  }

  useEffect(() => {
    let ativo = true;
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => {
        if (!ativo) return;
        if (data.user) {
          setConta(montarMenu(data.user));
          setVerComo(podeVerFinanceiro(data.user.email) ? lerVerComo() : null);
          setAgenda(podeVerAgenda(data.user.email));
        }
        setAbaAtual((a) => a ?? abaDoEndereco());
        // Menu recolhido no PC (lembrado entre visitas).
        try {
          if (localStorage.getItem(CHAVE_RECOLHIDO) === "1") setRecolhido(true);
          if (localStorage.getItem(CHAVE_SUBMENU) === "0") setSubmenuAberto(false);
        } catch {
          // localStorage bloqueado: começa aberto
        }
      });
    function mudouVerComo() {
      criarClienteSupabaseNavegador()
        .auth.getUser()
        .then(({ data }) => {
          if (!ativo || !data.user) return;
          setConta(montarMenu(data.user));
          setVerComo(podeVerFinanceiro(data.user.email) ? lerVerComo() : null);
        });
    }
    window.addEventListener(EVENTO_VER_COMO, mudouVerComo);
    return () => {
      ativo = false;
      window.removeEventListener(EVENTO_VER_COMO, mudouVerComo);
    };
  }, []);

  function alternarMenu() {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setRecolhido((r) => {
        try {
          localStorage.setItem(CHAVE_RECOLHIDO, r ? "0" : "1");
        } catch {
          // sem persistência
        }
        return !r;
      });
    } else {
      setAberto((a) => !a);
    }
  }

  async function sair() {
    await criarClienteSupabaseNavegador().auth.signOut();
    router.replace("/login");
    router.refresh();
  }

  const ativo = (href: string) => (href === "/" ? caminho === "/" : caminho.startsWith(href));
  // Item do menu aceso: o de aba própria só quando ela está aberta; o Follow up, nas outras abas.
  const itemAtivo = (i: ItemMenu) =>
    i.aba ? caminho === ROTA_FOLLOW_UP && abaAtual === i.aba : ativo(i.href) && !(i.href === ROTA_FOLLOW_UP && abaAtual === "ordens");

  return (
    <div data-app-shell className="min-h-screen bg-stone-100 dark:bg-slate-950 print:bg-white">
      {/* Fundo escuro atrás do menu aberto no celular */}
      {aberto && <div className="fixed inset-0 z-40 bg-black/50 lg:hidden print:hidden" onClick={() => setAberto(false)} />}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-gradient-to-b from-[#1e3a5f] to-[#14213a] text-white shadow-xl transition-transform duration-300 print:hidden dark:from-slate-900 dark:to-slate-950 dark:shadow-none dark:ring-1 dark:ring-slate-800 ${
          aberto ? "translate-x-0" : "-translate-x-full"
        } ${recolhido ? "lg:-translate-x-full" : "lg:translate-x-0"}`}
      >
        {/* Logo → Visão Geral (pedido do usuário); quem não tem Visão Geral vai pro Follow up. */}
        <Link
          href={
            conta?.perfil === "financeiro"
              ? "/financeiro"
              : conta?.itens.some((s) => s.itens.some((i) => i.href === "/visao-geral"))
                ? "/visao-geral"
                : "/follow-up"
          }
          onClick={() => setAberto(false)}
          className="group flex items-center gap-3 border-b border-white/10 px-4 py-4"
        >
          <MarcaNexus />
          <span className="leading-none">
            <span className="block text-[17px] tracking-tight">
              <span className="font-bold text-white">FC</span>{" "}
              <span className="font-light text-cyan-200">Nexus</span>
            </span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.25em] text-white/45">Macfab</span>
          </span>
        </Link>

        {conta && (
          <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500 text-sm font-bold text-white">
              {conta.login.charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-sm font-semibold">{conta.login}</span>
              <small className="text-[10px] tracking-wider text-white/50">{ROTULO_PERFIL[conta.perfil] ?? conta.perfil.toUpperCase()}</small>
            </span>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto py-2">
          {conta?.itens.map((s) => (
            <div key={s.secao} className="mt-2">
              <p className="px-4 pb-1 pt-2 text-[10px] uppercase tracking-[0.2em] text-white/40">{s.secao}</p>
              {s.itens.map((i) => (
                <div key={i.href}>
                  <div className="flex items-stretch">
                    <Link
                      href={i.href}
                      onClick={(e) => (i.aba ? irParaAba(e, i.aba) : setAberto(false))}
                      className={`flex min-w-0 flex-1 items-center gap-3 border-l-[3px] px-4 py-2.5 text-sm transition-colors ${
                        itemAtivo(i)
                          ? "border-amber-400 bg-white/10 font-semibold text-white"
                          : "border-transparent text-white/75 hover:border-amber-400/60 hover:bg-white/5 hover:text-white"
                      }`}
                    >
                      <IconeMenu nome={i.icone} />
                      <span className="truncate">{i.rotulo}</span>
                    </Link>
                    {i.subitens && i.subitens.length > 1 && (
                      <button
                        type="button"
                        onClick={alternarSubmenu}
                        aria-expanded={submenuAberto}
                        aria-label={submenuAberto ? "Esconder as abas" : "Mostrar as abas"}
                        title={submenuAberto ? "Esconder as abas" : "Mostrar as abas"}
                        className={`flex w-10 shrink-0 items-center justify-center text-white/60 hover:bg-white/5 hover:text-white ${ativo(i.href) ? "bg-white/10" : ""}`}
                      >
                        <svg viewBox="0 0 24 24" className={`h-4 w-4 transition-transform ${submenuAberto ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>
                    )}
                  </div>
                  {i.subitens && i.subitens.length > 1 && submenuAberto && (
                    <div className="mb-1 ml-[1.6rem] border-l border-white/15 py-0.5">
                      {i.subitens.map((sub) => {
                        const naAba = itemAtivo(i) && abaAtual === sub.valor;
                        return (
                          <Link
                            key={sub.valor}
                            href={hrefAba(sub.valor)}
                            onClick={(e) => irParaAba(e, sub.valor)}
                            className={`relative flex items-center py-1.5 pl-4 pr-3 text-[13px] transition-colors ${
                              naAba ? "font-semibold text-amber-300" : "text-white/60 hover:bg-white/5 hover:text-white"
                            }`}
                          >
                            <span
                              className={`absolute -left-[3px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full ${naAba ? "bg-amber-400" : "bg-white/25"}`}
                            />
                            {sub.rotulo}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ))}
        </nav>

        <div className="flex flex-col gap-2 border-t border-white/10 p-3">
          {/* Pedido do usuário: minimizar o menu pra ver a página toda (o ☰ traz de volta). */}
          <button
            type="button"
            onClick={alternarMenu}
            title="Minimizar o menu (o ☰ no topo traz de volta)"
            className="hidden w-full items-center justify-center gap-2 rounded-lg py-1.5 text-sm text-white/60 hover:bg-white/10 hover:text-white lg:flex"
          >
            <span aria-hidden="true">«</span> Minimizar menu
          </button>
          <button
            type="button"
            onClick={sair}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/20 py-2 text-sm text-white/80 hover:bg-white/10 hover:text-white"
          >
            <IconeMenu nome="sair" className="h-4 w-4" /> Sair
          </button>
        </div>
      </aside>

      <div className={`flex min-h-screen flex-col transition-[padding] duration-300 print:!pl-0 ${recolhido ? "" : "lg:pl-64"}`}>
        <header className="sticky top-0 z-30 flex min-h-14 items-center gap-2 border-b border-stone-200 bg-white/95 px-3 py-2 backdrop-blur-sm print:hidden dark:border-slate-800 dark:bg-slate-900/95 sm:gap-3 sm:px-5">
          <button
            type="button"
            onClick={alternarMenu}
            aria-label="Abrir ou fechar o menu"
            title={recolhido ? "Mostrar o menu" : "Abrir ou fechar o menu"}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-stone-700 hover:bg-stone-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-semibold text-stone-900 dark:text-white sm:text-lg">{titulo}</h1>
            {subtitulo && <p className="hidden truncate text-xs text-stone-500 dark:text-slate-400 sm:block">{subtitulo}</p>}
          </div>
          {acoes && <div className="flex shrink-0 items-center gap-2">{acoes}</div>}
          <ThemeToggle embutido />
        </header>

        {verComo && (
          <div className="flex flex-wrap items-center gap-2 border-b-2 border-violet-500 bg-violet-100 px-4 py-2 text-sm text-violet-900 dark:bg-violet-950/60 dark:text-violet-100 print:hidden">
            <span>
              👁 Vendo como <strong>{verComo.login}</strong> ({ROTULO_PERFIL[verComo.acesso ?? "total"] ?? verComo.acesso}) — só a
              tela; o que você salvar fica no seu nome (flpmac14).
            </span>
            <Link href="/ver-como" className="rounded-lg border border-violet-400 px-2 py-0.5 text-xs font-semibold hover:bg-violet-200 dark:hover:bg-violet-900">
              Trocar usuário
            </Link>
            <button
              type="button"
              onClick={() => {
                gravarVerComo(null);
                router.push("/ver-como");
              }}
              className="rounded-lg bg-violet-700 px-3 py-0.5 text-xs font-bold text-white hover:bg-violet-600"
            >
              ✕ Voltar à minha conta
            </button>
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
      {agenda && <AgendaAviso />}
    </div>
  );
}

/** Botão secundário padrão do cabeçalho (mesmo visual em todas as páginas). */
export const classeBotaoCabecalho =
  "inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition-colors hover:border-green-600/50 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-cyan-500/50 dark:hover:bg-slate-800";

/** Abas sublinhadas (padrão do ERP) — rolam na horizontal no celular. */
export function classeAbaSublinhada(ativa: boolean): string {
  return `shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors sm:px-4 ${
    ativa
      ? "border-green-600 text-green-700 dark:border-cyan-400 dark:text-cyan-300"
      : "border-transparent text-stone-500 hover:border-stone-300 hover:text-stone-800 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-200"
  }`;
}
