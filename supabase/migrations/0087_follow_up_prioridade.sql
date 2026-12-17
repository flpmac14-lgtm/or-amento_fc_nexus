-- Follow up — pedido do usuário (17/12/2026): coluna Prioridade, igual à
-- bolinha de ordem do Corte (1 = 1º, 2 = 2º…), pra montar o Relatório de
-- prioridade por setor (Caldeiraria, Solda, Usinagem, Jato, Pintura).
-- Vazio = sem prioridade. Números repetidos são permitidos.
alter table follow_up_itens add column prioridade integer check (prioridade between 1 and 999);
