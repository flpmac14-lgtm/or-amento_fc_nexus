-- Reforma Tributária: regime oficial de cada fornecedor (cadastro CNPJ da Receita,
-- via consulta pública BrasilAPI). Pedido do usuário 02/12/2026. Atualizado pelo
-- scripts/sincronizar_reforma.py (1x por semana por CNPJ). Só a rota /api/reforma lê.
create table if not exists public.rt_fornecedor_regime (
  cnpj text primary key check (cnpj ~ '^\d{14}$'),
  razao text,
  situacao text,
  simples boolean,
  simples_desde date,
  simples_exclusao date,
  mei boolean,
  porte text,
  uf text,
  ult_regime text,
  ult_regime_ano int,
  erro text,
  consultado_em timestamptz not null default now()
);
alter table public.rt_fornecedor_regime enable row level security;
