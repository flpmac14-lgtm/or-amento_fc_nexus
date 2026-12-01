-- Aba Reforma Tributária (IBS/CBS) — pedido do usuário (01/12/2026): trazer pro app
-- o painel avulso macfab-cbs-painel (OneDrive\Projetos): prontidão dos fornecedores
-- pelo destaque do grupo IBS/CBS nos XMLs recebidos, conferência com as entradas do
-- Sectra, cobrança dos fornecedores e relatórios.
-- Entrada: scripts/sincronizar_reforma.py (pasta de XML + FN_NFE do Sectra, ciclo de
-- 15 min) e o upload pela tela (/api/reforma/xml). RLS ligado e SEM policy: só o
-- servidor do site (service_role, /api/reforma confere o usuário) e o script.

create table rt_xml_documento (
  chave text primary key check (chave ~ '^[0-9]{44}$'),
  modelo text not null,                 -- 55 NF-e | 57 CT-e
  numero text,
  serie text,
  dt_emissao timestamp,
  finalidade text,                      -- normal | complementar | ajuste | devolucao
  emit_cnpj text,
  emit_nome text,
  emit_uf text,
  emit_crt text,                        -- 1 Simples | 2 Simples excesso | 3 Normal | 4 MEI
  dest_cnpj text,
  papel_macfab text not null,           -- destinatario | tomador
  vlr_total numeric(18, 2),
  tem_ibscbs boolean not null default false,
  cst_ibscbs text,
  cclasstrib text,
  vlr_base_ibscbs numeric(18, 2),
  vlr_cbs numeric(18, 2),
  vlr_ibs numeric(18, 2),
  protocolo_cstat text,
  arquivo text,
  sha256 text not null,
  importado_em timestamptz not null default now()
);
create index rt_xml_documento_emissao on rt_xml_documento (dt_emissao);
create index rt_xml_documento_emit on rt_xml_documento (emit_cnpj);
alter table rt_xml_documento enable row level security;

-- Entradas lançadas no Sectra (FN_NFE, filial 1) — só pra achar XML não lançado.
create table rt_nota_erp (
  chave text primary key,
  numero text,
  cnpj text,
  razao text,
  dt_entrada date,
  vlr_total numeric(18, 2),
  atualizado_em timestamptz not null default now()
);
alter table rt_nota_erp enable row level security;

-- Log de cada lote recebido (script ou tela).
create table rt_importacao (
  id bigint generated always as identity primary key,
  origem text not null,                 -- e-mail de quem enviou ou "script-local"
  tipo text not null default 'xml',     -- xml | erp
  lidos int not null default 0,
  novos int not null default 0,
  atualizados int not null default 0,
  ignorados int not null default 0,
  erros jsonb not null default '[]',
  executado_em timestamptz not null default now()
);
alter table rt_importacao enable row level security;

-- Acompanhamento da cobrança por fornecedor (preenchido na tela).
create table rt_fornecedor_acompanhamento (
  cnpj text primary key,
  status text not null default 'pendente'
    check (status in ('pendente', 'contatado', 'aguardando', 'resolvido', 'nao_aplica')),
  responsavel text,
  contato text,
  observacao text,
  data_contato date,
  atualizado_por text,
  atualizado_em timestamptz not null default now()
);
alter table rt_fornecedor_acompanhamento enable row level security;
