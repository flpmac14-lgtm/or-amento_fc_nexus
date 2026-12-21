-- Perfis de parâmetros do orçamento — pedido do usuário (21/12/2026): conjuntos
-- de taxas (caldeiraria h/kg e R$/h, divisor da pintura, corte, transporte,
-- energia…) escolhidos com um clique antes de calcular, em vez de editar linha
-- por linha. Os perfis fixos (Padrão, Caldeiraria pesada – tanque Weir) ficam no
-- código (apps/web/src/lib/perfisParametros.ts); aqui só os salvos pelo usuário.
-- RLS ligado e SEM policy: só /api/orcamento-perfis lê e grava (confere o login).
create table orcamento_perfis_parametros (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique,
  descricao text,
  parametros jsonb not null default '{}'::jsonb,   -- { chave: número } (chaves de PARAMS_ESCALARES_SOBRESCREVIVEIS)
  criado_por text not null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
alter table orcamento_perfis_parametros enable row level security;
