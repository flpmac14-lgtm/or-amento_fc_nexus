// Abas de dentro do Follow up / Produção (components/ModuloFollowUp.tsx).
// Ficam aqui (arquivo leve) porque o menu lateral (components/AppShell.tsx)
// também lista essas abas — pedido do usuário: clicar no menu e ir direto.
// A aba aberta fica no endereço: /follow-up?aba=corte.

export const VISOES = [
  { valor: "followup", rotulo: "Follow up" },
  { valor: "controle", rotulo: "Controle de obras" },
  // OP a partir do pedido + etapas da base Sectra; apontamento nos totens (/follow-up/totem) —
  // pedido do usuário (07/11/2026). Vê: total e follow_up (marcelo/PCP); criar/liberar: lib/acesso.ts::podePlanejarOP.
  { valor: "ordens", rotulo: "Ordens de produção" },
  // Espelho da aba MACLM do MACLM.xlsx — pedido do usuário (mãe de um projeto novo).
  { valor: "material", rotulo: "Material de compra" },
  // Filha do Material de compra (aba Croqui 2 do Croqui de corte) — pedido do usuário.
  { valor: "croqui", rotulo: "Croqui de corte" },
  // Operador do laser marca Cortando / Finalizado / Falta material por programa.
  { valor: "corte", rotulo: "Corte" },
  // Líder da Usinagem aponta por pedido do Follow up (pedido do usuário).
  { valor: "usinagem", rotulo: "Usinagem" },
  // Certificados de matéria-prima do Recebimento — pedido do usuário (09/10/2026).
  { valor: "qualidade", rotulo: "QUALIDADE" },
  // Mesma tela, pasta "BACKUP RECEBIMENTO 20260828" — pedido do usuário; mesmo acesso da QUALIDADE.
  { valor: "backup", rotulo: "Backup Recebimento" },
  // Aba "Geral Data book" do Controle de databook.xlsm, filha da Controle de obras — pedido do usuário (13/10/2026).
  { valor: "databook", rotulo: "Data book" },
  // PIT do cliente (Excel/PDF) → IA extrai os itens → pontos críticos → Word A4 — pedido do usuário (23/11/2026):
  // só o lailto e o flpmac14 (lib/pit.ts::podeAnalisarPit).
  { valor: "pit", rotulo: "Análise de PIT" },
  // Aba GERAL do CONTROLE DE RECEBIMENTO E ESTOQUE, só consulta — pedido do usuário (13/10/2026).
  { valor: "recebimento", rotulo: "Recebimento" },
  { valor: "referencia", rotulo: "Referência de preços" },
  // Só olhar, pelo celular (jeferson, diego) — pedido do usuário (13/10/2026).
  { valor: "consulta", rotulo: "Consulta" },
  // Jeferson e Diego apontam a fabricação (mesma tela da Usinagem) — pedido do usuário (13/10/2026).
  { valor: "caldeiraria", rotulo: "Caldeiraria" },
  // Felipe aponta as etapas da pintura (mesma tela da Caldeiraria) — pedido do usuário (13/10/2026).
  { valor: "pintura", rotulo: "Pintura" },
  // Só a tela Coletas da Consulta — pedido do usuário (13/10/2026) pra Qualidade (ana, pedro, carol, lailto).
  { valor: "coletas", rotulo: "Coletas" },
  // Programas já cortados com o NRI anotado no Corte, pro data book — pedido do usuário (14/10/2026).
  { valor: "cortados", rotulo: "Cortados (NRI)" },
  // Funcionários + Solicitação de hora extra (PDF) — pedido do usuário (26/10/2026):
  // só o flpmac14, o Jeferson e o Diego (lib/acesso.ts::podeSolicitarHoraExtra).
  { valor: "funcionarios", rotulo: "Funcionários" },
  // Conferência do que chegou por MAC/pedido (lista do Compras + Sectra + fotos) —
  // pedido do usuário (28/10/2026): o leandro (perfil almoxarifado) aponta; os outros perfis só olham.
  { valor: "almoxarifado", rotulo: "Almoxarifado" },
  // Planilha FORNECEDOR.xlsx por grupos (telefone, e-mail, endereço) — pedido do usuário (28/10/2026):
  // leandro e flpmac14 (lib/acesso.ts::podeVerFornecedores).
  { valor: "fornecedores", rotulo: "Fornecedores" },
] as const;

export type ValorVisao = (typeof VISOES)[number]["valor"];

// perfil (ver lib/acesso.ts): "projeto" (joao, honorio) = Material de compra,
// Croqui de corte e Corte; "corte" (operador do laser) = só Corte;
// "usinagem" (líder da Usinagem, saymon) = Usinagem + Consulta (coletas e previsões);
// "qualidade" (ana, carol, pedro, lailto) = QUALIDADE + Data book + Coletas + Cortados (NRI) + Pintura (só consulta);
// "consulta" (jeferson, diego) = Consulta + Caldeiraria (apontam a fabricação);
// total e follow_up também veem a Consulta; a Caldeiraria, só o total.
// "pintura" (felipe) = Consulta + Pintura.
// "follow_up" (marcelo, PCP) — pedido do usuário (19/10/2026): tudo pra consulta
// (Usinagem, Caldeiraria, Pintura, Data book, Recebimento, Cortados, QUALIDADE),
// sem apontar; Financeiro não. 22/12/2026: acesso inteiro à produção, apontando
// e editando também (lib/pcp.ts) — Financeiro continua de fora.
// "almoxarifado" (leandro) = Almoxarifado + Consulta (pedidos) + Coletas.
export type PerfilModulo = "total" | "follow_up" | "projeto" | "corte" | "usinagem" | "qualidade" | "consulta" | "pintura" | "almoxarifado";

// comReferenciaPrecos: pedido do usuário — a conta restrita (marcelo) também vê
// a aba "Referência de preços" (histórico de compras do ERP), que as contas
// completas já têm na tela principal.
// comQualidade: aba QUALIDADE — a conta flpmac14 e o perfil "qualidade"
// (lib/acesso.ts::podeVerQualidade); o perfil "qualidade" só vê ela.
export function visoesDoPerfil(perfil: PerfilModulo, comReferenciaPrecos: boolean, comQualidade = false, comHoraExtra = false, comFornecedores = false, comOrdens = false, comPit = false) {
  const semPit = visoesSemHoraExtra(perfil, comReferenciaPrecos, comQualidade).filter((v) => v.valor !== "fornecedores" && v.valor !== "pit");
  // Análise de PIT logo depois do Data book (ou no fim, se a conta não tem o Data book).
  const iDb = semPit.findIndex((v) => v.valor === "databook");
  const pit = VISOES.find((v) => v.valor === "pit")!;
  const base = !comPit ? semPit : iDb >= 0 ? [...semPit.slice(0, iDb + 1), pit, ...semPit.slice(iDb + 1)] : [...semPit, pit];
  const lista = comOrdens && !base.some((v) => v.valor === "ordens") ? [...base, VISOES.find((v) => v.valor === "ordens")!] : base;
  const comFn = comFornecedores ? [...lista, VISOES.find((v) => v.valor === "fornecedores")!] : lista;
  return comHoraExtra ? comFn : comFn.filter((v) => v.valor !== "funcionarios");
}

function visoesSemHoraExtra(perfil: PerfilModulo, comReferenciaPrecos: boolean, comQualidade: boolean) {
  // + Coletas planejadas (datas que o flpmac14 e o marcelo põem no Follow up) — pedido do usuário (28/10/2026).
  if (perfil === "almoxarifado") return VISOES.filter((v) => v.valor === "almoxarifado" || v.valor === "consulta" || v.valor === "coletas");
  if (perfil === "consulta")
    return VISOES.filter((v) => v.valor === "consulta" || v.valor === "caldeiraria" || v.valor === "funcionarios" || v.valor === "almoxarifado");
  if (perfil === "pintura") return VISOES.filter((v) => v.valor === "consulta" || v.valor === "pintura" || v.valor === "almoxarifado");
  return VISOES.filter((v) =>
    v.valor === "almoxarifado"
      ? true // todos os perfis (pedido do usuário, 28/10/2026) — só o leandro e o flpmac14 editam
      : v.valor === "coletas"
      ? perfil === "qualidade"
      : v.valor === "databook" || v.valor === "recebimento" || v.valor === "cortados"
        ? perfil === "qualidade" || perfil === "total" || perfil === "follow_up"
      : v.valor === "qualidade" || v.valor === "backup"
      ? comQualidade || perfil === "qualidade"
      : perfil === "qualidade"
        ? v.valor === "pintura" // só consulta: conferir status, histórico e lotes (pedido do usuário, 15/10/2026)
        : perfil === "corte"
        ? v.valor === "corte"
        : perfil === "usinagem"
          ? v.valor === "usinagem" || v.valor === "consulta" // saymon vê as coletas/previsões (pedido do usuário)
          : perfil === "projeto"
            ? v.valor === "material" || v.valor === "croqui" || v.valor === "corte"
            : v.valor === "usinagem" || v.valor === "caldeiraria" || v.valor === "pintura"
              ? perfil === "total" || perfil === "follow_up"
              : v.valor === "consulta"
                ? perfil === "total" || perfil === "follow_up"
              : v.valor !== "referencia" || comReferenciaPrecos,
  );
}

// Recebimento em destaque pra carol (Qualidade) — pedido do usuário (12/11/2026):
// primeira aba da lista e a que abre ao entrar.
const RECEBIMENTO_EM_DESTAQUE = new Set(["carol@fcnexus.local"]);

export function recebimentoEmDestaque(email: string | null | undefined): boolean {
  return RECEBIMENTO_EM_DESTAQUE.has((email ?? "").trim().toLowerCase());
}

/** Põe a aba Recebimento em primeiro (quando a conta tem ela em destaque). */
export function comDestaque<T extends { valor: string }>(visoes: T[], destaque: boolean): T[] {
  if (!destaque) return visoes;
  const r = visoes.filter((v) => v.valor === "recebimento");
  return [...r, ...visoes.filter((v) => v.valor !== "recebimento")];
}

// Ordens de produção pra contas fora do total/PCP — pedido do usuário (16/11/2026):
// o pedro ajuda a monitorar e imprimir as OPs (só olha; criar/editar segue em lib/acesso.ts::podePlanejarOP).
// O marcelo já vê pelo perfil follow_up.
// 17/11/2026: saymon (líder da Usinagem) também — pra ver quem está apontando (só olha).
const ORDENS_EXTRA = new Set(["pedro@fcnexus.local", "saymon@fcnexus.local"]);

export function veOrdensExtra(email: string | null | undefined): boolean {
  return ORDENS_EXTRA.has((email ?? "").trim().toLowerCase());
}

export const ROTA_FOLLOW_UP = "/follow-up";
// Evento entre o menu lateral e o módulo (mesma página, sem recarregar).
export const EVENTO_IR_PARA_ABA = "fcnexus-ir-para-aba"; // menu → módulo
export const EVENTO_ABA_MUDOU = "fcnexus-aba-mudou"; // módulo → menu

export function hrefAba(valor: ValorVisao): string {
  return `${ROTA_FOLLOW_UP}?aba=${valor}`;
}

/** Aba pedida no endereço (?aba=...), se for uma aba que existe. */
export function abaDoEndereco(): ValorVisao | null {
  if (typeof window === "undefined") return null;
  const a = new URLSearchParams(window.location.search).get("aba");
  return VISOES.some((v) => v.valor === a) ? (a as ValorVisao) : null;
}
