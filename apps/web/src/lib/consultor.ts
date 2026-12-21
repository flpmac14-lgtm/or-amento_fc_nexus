// Conta "somente consulta" — pedido do usuário (21/12/2026): o rafael é
// consultor; vê TUDO o que o flpmac14 vê, mas não edita nem salva nada.
//
// Onde isso é garantido:
//   - lib/financeiro.ts (podeVerFinanceiro): a conta enxerga as mesmas telas
//     do flpmac14;
//   - proxy.ts: qualquer POST/PUT/PATCH/DELETE nas APIs do Next volta 403
//     (exceto LEITURA_NEXT_LIBERADA, que só pedem/consultam dado);
//   - components/GuardaSomenteConsulta.tsx: no navegador, barra as escritas
//     que vão direto pro calc_engine e pro Supabase Storage.
//
// Sem dependência de outro módulo de lib/ (financeiro.ts e acesso.ts importam daqui).
import type { User } from "@supabase/supabase-js";

export const ACESSO_LEITURA = "leitura";

// Também pelo e-mail: se a marca de app_metadata faltar, a conta continua travada.
export const EMAILS_SOMENTE_CONSULTA = ["rafael@fcnexus.local"];

export const MENSAGEM_SOMENTE_CONSULTA = "Conta somente consulta: nada pode ser editado ou salvo.";

export function emailSomenteConsulta(email: string | null | undefined): boolean {
  return EMAILS_SOMENTE_CONSULTA.includes((email ?? "").trim().toLowerCase());
}

export function contaSomenteConsulta(user: Pick<User, "app_metadata" | "email"> | null | undefined): boolean {
  return user?.app_metadata?.acesso === ACESSO_LEITURA || emailSomenteConsulta(user?.email);
}

// APIs do Next com POST que não alteram dado do negócio: só pedem um arquivo
// pra ver (certificado de MP) ou mandam reler o Sectra (botão Atualizar).
export const LEITURA_NEXT_LIBERADA = ["/api/qualidade/pdf", "/api/financeiro/pedidos"];

// calc_engine: POSTs que só calculam ou geram arquivo pra baixar (nada grava
// no banco). Ficam de fora os que gravam e os que chamam a IA (custam dinheiro).
export const LEITURA_CALC_ENGINE_LIBERADA = [
  "/orcamento",
  "/orcamento/excel",
  "/orcamento-de-bom",
  "/orcamento-de-texto",
  "/geometria/calcular",
  "/follow-up/excel",
  "/follow-up/carteira-weir",
  "/ordem-compra-andritz/excel",
  "/pedidos-weir/excel",
  "/relatorio-tecnico/excel",
  "/relatorio-tecnico/calcular",
];

export function metodoDeLeitura(metodo: string | null | undefined): boolean {
  const m = (metodo ?? "GET").toUpperCase();
  return m === "GET" || m === "HEAD" || m === "OPTIONS";
}
