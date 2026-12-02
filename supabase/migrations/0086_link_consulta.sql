-- Links de consulta (somente leitura) das abas Reforma Tributária e Inteligência Fiscal —
-- pedido do usuário (02/12/2026). Guarda só o HASH (sha256) do código do link; o código
-- vai no "#" do endereço (não chega aos logs). Revogar: update ... set revogado = true.
-- RLS sem policy: só as rotas do servidor (service_role) leem.
create table if not exists public.fi_link_consulta (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  descricao text not null,
  abas text[] not null default array['reforma', 'fiscal'],
  expira_em timestamptz,
  revogado boolean not null default false,
  criado_em timestamptz not null default now(),
  ultimo_acesso_em timestamptz,
  acessos int not null default 0
);
alter table public.fi_link_consulta enable row level security;
