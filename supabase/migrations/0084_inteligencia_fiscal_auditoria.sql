-- Inteligência Fiscal: auditoria e cobertura (pedido do usuário 02/12/2026).
-- Regras determinísticas sobre os XMLs de 2026 e as notas do Sectra. Cada linha é um
-- indício pra revisão — não é conclusão de irregularidade.

alter table public.fi_parametro drop constraint if exists fi_parametro_situacao_check;
alter table public.fi_parametro add constraint fi_parametro_situacao_check
  check (situacao in ('vigente', 'provisorio', 'a_confirmar', 'premissa'));

create or replace view public.fi_v_auditoria with (security_invoker = true) as
with doc as (
  select * from public.fi_documento where not cancelada and dt_emissao >= '2026-01-01' and dt_emissao < '2027-01-01'
), it as (
  select i.*, d.direcao, d.parceiro_cnpj, d.parceiro_nome, d.parceiro_uf, d.numero, d.dt_emissao
  from public.fi_item i join doc d on d.chave = i.chave
)
-- Mesmo produto (código do emitente) com NCMs diferentes
select 'ncm_produto'::text as tipo,
       min(chave) as chave, parceiro_cnpj, max(parceiro_nome) as parceiro_nome,
       max(direcao) as direcao,
       cprod as referencia,
       'Produto ' || cprod || ' (' || left(max(xprod), 60) || ') com NCMs ' || string_agg(distinct ncm, ', ') as detalhe,
       sum(vprod) as valor, count(distinct chave) as docs
from it where cprod is not null
group by parceiro_cnpj, cprod having count(distinct ncm) > 1
union all
-- Mesma descrição vendida pela MACFAB com NCMs diferentes
select 'ncm_descricao', min(chave), null, 'MACFAB (vendas)', 'saida',
       upper(trim(xprod)),
       'Descrição "' || left(upper(trim(xprod)), 60) || '" vendida com NCMs ' || string_agg(distinct ncm, ', '),
       sum(vprod), count(distinct chave)
from it where direcao = 'saida' and xprod is not null
group by upper(trim(xprod)) having count(distinct ncm) > 1
union all
-- CFOP incompatível com a UF do destinatário/emitente (MACFAB fica em SP)
select 'cfop_uf', chave, parceiro_cnpj, parceiro_nome, direcao, cfop,
       'CFOP ' || cfop || ' com ' || case when direcao = 'saida' then 'destinatário' else 'emitente' end || ' em ' || coalesce(parceiro_uf, '?'),
       vprod, 1
from it
where (left(cfop, 1) = '5' and coalesce(parceiro_uf, 'SP') <> 'SP')
   or (left(cfop, 1) = '6' and parceiro_uf = 'SP')
   or (left(cfop, 1) = '7' and coalesce(parceiro_uf, '') <> 'EX')
union all
-- Vendas com mesmo NCM e CFOP e tributação diferente (CST/alíquota de ICMS ou cClassTrib)
select 'tributacao_divergente', min(chave), null, 'MACFAB (vendas)', 'saida', ncm || ' / ' || cfop,
       'NCM ' || ncm || ' no CFOP ' || cfop || ': ICMS ' || string_agg(distinct 'CST ' || coalesce(cst_icms, '?') || coalesce(' ' || replace(trim(to_char(nullif(picms, 0), 'FM990D00')), '.', ',') || '%', ''), '; ')
         || coalesce(' · cClassTrib ' || string_agg(distinct cclasstrib, ', '), ''),
       sum(vprod), count(distinct chave)
from it where direcao = 'saida'
group by ncm, cfop
having count(distinct (coalesce(cst_icms, '?') || coalesce(nullif(picms, 0)::text, '-'))) > 1 or count(distinct cclasstrib) > 1
union all
-- Nota emitida pela MACFAB sem grupo IBS/CBS
select 'ibscbs_ausente_saida', chave, parceiro_cnpj, parceiro_nome, 'saida', cfop_principal,
       'Nota ' || coalesce(numero, '?') || ' emitida sem o grupo IBS/CBS (CFOP ' || coalesce(cfop_principal, '?') || ')',
       vlr_total, 1
from doc where direcao = 'saida' and not tem_ibscbs
union all
-- Nota de fornecedor de regime normal sem o grupo IBS/CBS
select 'ibscbs_ausente_entrada', chave, parceiro_cnpj, parceiro_nome, 'entrada', cfop_principal,
       'Nota ' || coalesce(numero, '?') || ' de fornecedor de regime normal sem o grupo IBS/CBS',
       vlr_total, 1
from doc where direcao = 'entrada' and parceiro_crt = '3' and not tem_ibscbs
union all
-- XML sem lançamento no Sectra
select 'xml_sem_sectra', d.chave, d.parceiro_cnpj, d.parceiro_nome, d.direcao, d.cfop_principal,
       'Nota ' || coalesce(d.numero, '?') || ' de ' || to_char(d.dt_emissao, 'DD/MM/YYYY') || ' sem lançamento no Sectra',
       d.vlr_total, 1
from doc d where not exists (select 1 from public.fi_sectra_nota s where s.chave = d.chave)
union all
-- Lançada no Sectra (com chave) e sem XML na base
select 'sectra_sem_xml', s.chave, s.cnpj, s.nome, case when s.origem = 'NFS' and s.entsaida = 'S' then 'saida' else 'entrada' end,
       s.modelo,
       case when s.modelo = '57' then 'CT-e' else 'NF-e' end || ' lançado no Sectra em ' || to_char(s.dt, 'DD/MM/YYYY') || ' sem XML na base',
       s.valor, 1
from public.fi_sectra_nota s
where s.chave is not null and not s.cancelada and s.dt >= '2026-01-01'
  and not exists (select 1 from public.fi_documento d where d.chave = s.chave)
union all
-- Autorizada fora do prazo (cStat 150)
select 'autorizada_fora_prazo', chave, parceiro_cnpj, parceiro_nome, direcao, protocolo_cstat,
       'Nota ' || coalesce(numero, '?') || ' autorizada fora do prazo (cStat 150)', vlr_total, 1
from doc where protocolo_cstat = '150';

create or replace view public.fi_v_cobertura with (security_invoker = true) as
select 'xml'::text as fonte, direcao as tipo, modelo,
       count(*) as total, count(*) filter (where cancelada) as canceladas,
       count(*) filter (where exists (select 1 from public.fi_sectra_nota s where s.chave = d.chave)) as cruzadas,
       sum(vlr_total) filter (where not cancelada) as valor
from public.fi_documento d where dt_emissao >= '2026-01-01' and dt_emissao < '2027-01-01'
group by direcao, modelo
union all
select 'sectra', case when origem = 'NFS' and entsaida = 'S' then 'saida' else 'entrada' end, coalesce(modelo, '?'),
       count(*), count(*) filter (where cancelada),
       count(*) filter (where chave is not null and exists (select 1 from public.fi_documento d where d.chave = s.chave)),
       sum(valor) filter (where not cancelada)
from public.fi_sectra_nota s where dt >= '2026-01-01'
group by 2, 3;

revoke all on public.fi_v_auditoria, public.fi_v_cobertura from anon, authenticated;
