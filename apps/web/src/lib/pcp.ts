// PCP (marcelo, app_metadata.acesso = "follow_up") — pedido do usuário (22/12/2026):
// acesso inteiro a tudo da PRODUÇÃO (Follow up com todas as abas e apontamentos,
// Pintura, Qualidade, Análise de PIT, Data book, Almoxarifado, Fornecedores,
// Funcionários/hora extra, Ordens de produção), MENOS a parte financeira
// (/financeiro, Budget, fluxo de caixa) e o que não é produção (Vendas, Fiscal,
// Reforma, Canal de Escuta, telas pessoais do admin).
// Sem dependência de outro módulo de lib/ (acesso.ts, pintura.ts, pit.ts… importam daqui).
import type { User } from "@supabase/supabase-js";
import { DOMINIO_LOGIN_INTERNO } from "@/lib/loginInterno";

export const ACESSO_PCP = "follow_up"; // = ACESSO_SO_FOLLOW_UP de lib/acesso.ts
export const EMAILS_PCP = [`marcelo@${DOMINIO_LOGIN_INTERNO}`];

export function emailPcp(email: string | null | undefined): boolean {
  return EMAILS_PCP.includes((email ?? "").trim().toLowerCase());
}

export function contaPcp(user: Pick<User, "app_metadata" | "email"> | null | undefined): boolean {
  return user?.app_metadata?.acesso === ACESSO_PCP || emailPcp(user?.email);
}
