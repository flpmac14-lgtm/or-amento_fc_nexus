-- Inteligência Fiscal – Planejamento Tributário 2027 (pedido do usuário 02/12/2026).
-- Base: XMLs de 2026 (entradas = pasta dos fornecedores; saídas = C:\Sectra\NE-ARQUIVOS),
-- lidos por services/calc_engine/scripts/sincronizar_fiscal.py (incremental por sha256).
-- Valores = DESTACADOS nos documentos (não são tributo recolhido nem crédito aproveitado).
-- RLS ligado e sem policy: só as rotas /api/fiscal (service_role) leem/gravam.

create table if not exists public.fi_documento (
  chave text primary key check (chave ~ '^\d{44}$'),
  modelo text not null,
  numero text,
  serie text,
  dt_emissao timestamp,
  tp_nf text,
  finalidade text,
  nat_op text,
  direcao text not null check (direcao in ('entrada', 'saida')),
  emitida_macfab boolean not null default false,
  emit_cnpj text,
  dest_cnpj text,
  parceiro_cnpj text,
  parceiro_nome text,
  parceiro_uf text,
  parceiro_crt text,
  grupo text not null,
  cfop_principal text,
  n_itens int not null default 0,
  vlr_total numeric(15,2) not null default 0,
  vlr_prod numeric(15,2), vlr_desc numeric(15,2), vlr_frete numeric(15,2), vlr_seg numeric(15,2), vlr_outro numeric(15,2),
  vlr_icms numeric(15,2), vlr_st numeric(15,2), vlr_ipi numeric(15,2), vlr_pis numeric(15,2), vlr_cofins numeric(15,2),
  vlr_bc_ibscbs numeric(15,2), vlr_cbs numeric(15,2), vlr_ibs numeric(15,2),
  tem_ibscbs boolean not null default false,
  protocolo_cstat text,
  cancelada boolean not null default false,
  cancelada_fonte text,
  origem text not null,               -- 'fornecedores' | 'emitidas'
  arquivo text,
  sha256 text not null,
  importado_em timestamptz not null default now()
);
create index if not exists fi_documento_dt on public.fi_documento (dt_emissao);
create index if not exists fi_documento_parceiro on public.fi_documento (parceiro_cnpj);
create index if not exists fi_documento_dir_grupo on public.fi_documento (direcao, grupo);

create table if not exists public.fi_item (
  chave text not null references public.fi_documento (chave) on delete cascade,
  n_item int not null,
  cprod text, xprod text, ncm text, cfop text, grupo text not null,
  qcom numeric(18,4), ucom text,
  vprod numeric(15,2) not null default 0, vdesc numeric(15,2), vfrete numeric(15,2), vseg numeric(15,2), voutro numeric(15,2),
  cst_icms text, orig text, vbc_icms numeric(15,2), picms numeric(7,4), vicms numeric(15,2), vst numeric(15,2),
  cst_ipi text, vipi numeric(15,2), cst_pis text, vpis numeric(15,2), cst_cofins text, vcofins numeric(15,2),
  cst_ibscbs text, cclasstrib text, vbc_ibscbs numeric(15,2), pcbs numeric(7,4), vcbs numeric(15,2), pibs numeric(7,4), vibs numeric(15,2),
  primary key (chave, n_item)
);
create index if not exists fi_item_ncm on public.fi_item (ncm);
create index if not exists fi_item_cfop on public.fi_item (cfop);

-- Notas do Sectra (só leitura no ERP) — cobertura da base e cancelamentos.
create table if not exists public.fi_sectra_nota (
  id text primary key,                 -- chave de 44 dígitos, ou 'NFS:<codigo>' / 'NFE:<codigo>' sem chave
  chave text,
  origem text not null check (origem in ('NFS', 'NFE')),
  modelo text,
  entsaida text,
  status text,
  cancelada boolean not null default false,
  dt date,
  valor numeric(15,2),
  cnpj text,
  nome text,
  atualizado_em timestamptz not null default now()
);
create index if not exists fi_sectra_nota_chave on public.fi_sectra_nota (chave);

-- Parâmetros legais editáveis na tela (sem mexer no código). Cada um com fonte e data.
create table if not exists public.fi_parametro (
  chave text primary key,
  grupo text not null,
  descricao text not null,
  valor numeric(12,6),
  valor_texto text,
  unidade text,
  vigencia_inicio date,
  vigencia_fim date,
  situacao text not null default 'a_confirmar' check (situacao in ('vigente', 'provisorio', 'a_confirmar')),
  fonte text,
  url text,
  consultado_em date,
  observacao text,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

-- Tratativa dos alertas da auditoria (o alerta é recalculado; o id é determinístico).
create table if not exists public.fi_alerta_tratativa (
  alerta_id text primary key,
  status text not null default 'aberto' check (status in ('aberto', 'em_analise', 'resolvido', 'descartado')),
  responsavel text,
  observacao text,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

-- Status das ações do plano de ação 2027 (ação gerada pelas regras; id determinístico).
create table if not exists public.fi_acao_status (
  acao_id text primary key,
  status text not null default 'pendente' check (status in ('pendente', 'em_andamento', 'concluida', 'nao_aplica')),
  responsavel text,
  prazo date,
  observacao text,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);

alter table public.fi_documento enable row level security;
alter table public.fi_item enable row level security;
alter table public.fi_sectra_nota enable row level security;
alter table public.fi_parametro enable row level security;
alter table public.fi_alerta_tratativa enable row level security;
alter table public.fi_acao_status enable row level security;

-- Visões de agregação (security_invoker: respeitam o RLS — anon/authenticated não leem).
-- "efetivo" = compra/venda/serviço/frete/ativo/consumo; remessa, retorno, devolução e
-- transferência ficam fora. Canceladas sempre fora.
create or replace view public.fi_v_parceiro_mes with (security_invoker = true) as
select d.direcao,
       d.grupo in ('compra_venda','industrializacao','frete','servico','ativo','uso_consumo','energia_comunicacao') as efetivo,
       d.grupo,
       d.parceiro_cnpj, max(d.parceiro_nome) as parceiro_nome, max(d.parceiro_uf) as parceiro_uf, max(d.parceiro_crt) as parceiro_crt,
       to_char(d.dt_emissao, 'YYYY-MM') as mes,
       count(*) as docs, sum(d.vlr_total) as valor, sum(d.vlr_prod) as vprod,
       sum(coalesce(d.vlr_icms,0)) as icms, sum(coalesce(d.vlr_st,0)) as st, sum(coalesce(d.vlr_ipi,0)) as ipi,
       sum(coalesce(d.vlr_pis,0)) as pis, sum(coalesce(d.vlr_cofins,0)) as cofins,
       sum(coalesce(d.vlr_cbs,0)) as cbs, sum(coalesce(d.vlr_ibs,0)) as ibs,
       sum(coalesce(d.vlr_frete,0)) as frete, sum(coalesce(d.vlr_desc,0)) as descontos, sum(coalesce(d.vlr_outro,0)) as outras,
       count(*) filter (where d.tem_ibscbs) as docs_ibscbs
from public.fi_documento d
where not d.cancelada and d.dt_emissao >= '2026-01-01' and d.dt_emissao < '2027-01-01'
group by 1, 2, 3, 4, 8;

create or replace view public.fi_v_item_resumo with (security_invoker = true) as
select d.direcao, i.grupo,
       i.grupo in ('compra_venda','industrializacao','frete','servico','ativo','uso_consumo','energia_comunicacao') as efetivo,
       i.ncm, i.cfop, coalesce(nullif(i.cprod,''), '-') as cprod, max(i.xprod) as xprod, max(i.ucom) as ucom,
       d.parceiro_cnpj, max(d.parceiro_nome) as parceiro_nome,
       count(*) as itens, count(distinct d.chave) as docs, sum(i.qcom) as qtd, sum(i.vprod) as vprod,
       sum(coalesce(i.vicms,0)) as icms, sum(coalesce(i.vst,0)) as st, sum(coalesce(i.vipi,0)) as ipi,
       sum(coalesce(i.vpis,0)) as pis, sum(coalesce(i.vcofins,0)) as cofins,
       sum(coalesce(i.vcbs,0)) as cbs, sum(coalesce(i.vibs,0)) as ibs,
       string_agg(distinct i.cst_icms, ',') as csts_icms, string_agg(distinct i.cst_ibscbs, ',') as csts_ibscbs,
       string_agg(distinct i.cclasstrib, ',') as cclasstribs
from public.fi_item i
join public.fi_documento d on d.chave = i.chave
where not d.cancelada and d.dt_emissao >= '2026-01-01' and d.dt_emissao < '2027-01-01'
group by d.direcao, i.grupo, i.ncm, i.cfop, coalesce(nullif(i.cprod,''), '-'), d.parceiro_cnpj;

revoke all on public.fi_v_parceiro_mes, public.fi_v_item_resumo from anon, authenticated;
