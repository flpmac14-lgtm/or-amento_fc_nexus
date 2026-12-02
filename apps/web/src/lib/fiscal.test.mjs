// Testes dos cálculos da Inteligência Fiscal. Rodar: node --test src/lib/fiscal.test.mjs
// (Node 22.6+ remove os tipos do .ts sozinho.)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aliquotas2027,
  baseSimulacao,
  concentracao,
  consolidarParceiros,
  curvaAbc,
  gerarAlertas,
  prontidao2027,
  resumoAbc,
  riscoFornecedor,
  simular,
  totais,
} from "./fiscal.ts";

const linha = (o) => ({
  direcao: "entrada", efetivo: true, grupo: "compra_venda", parceiro_cnpj: "1", parceiro_nome: "F1", parceiro_uf: "SP", parceiro_crt: "3",
  mes: "2026-01", docs: 1, valor: 0, vprod: 0, icms: 0, st: 0, ipi: 0, pis: 0, cofins: 0, cbs: 0, ibs: 0, frete: 0, descontos: 0, outras: 0, docs_ibscbs: 0, ...o,
});
const P = (chave, valor, extra = {}) => ({ chave, grupo: "legislacao", descricao: chave, valor, valor_texto: null, unidade: "%", vigencia_inicio: null, vigencia_fim: null, situacao: "vigente", fonte: null, url: null, consultado_em: null, observacao: null, atualizado_por: null, atualizado_em: null, ...extra });
const params = [
  P("cbs_referencia_2027", 11.3, { situacao: "provisorio" }),
  P("cbs_reducao_2027", 0.1),
  P("ibs_2027", 0.1),
  P("macfab_pis_cofins", 3.65, { grupo: "empresa", valor_texto: "Cumulativo (PIS 0,65% + COFINS 3%)", situacao: "a_confirmar" }),
  P("captura_credito_realista", 100, { grupo: "premissa", situacao: "premissa" }),
  P("simples_regular_realista", 0, { grupo: "premissa", situacao: "premissa" }),
  P("simples_credito_realista", 2, { grupo: "premissa", situacao: "premissa" }),
  P("repasse_realista", 100, { grupo: "premissa", situacao: "premissa" }),
  P("split_dias_realista", 30, { grupo: "premissa", situacao: "premissa" }),
];

test("alíquotas de 2027 = referência − redução", () => {
  const a = aliquotas2027(params);
  assert.equal(Math.round(a.cbs * 100) / 100, 11.2);
  assert.equal(a.ibs, 0.1);
  assert.equal(a.provisorio, true);
});

test("curva ABC classifica pelo acumulado antes do item", () => {
  const l = curvaAbc([{ v: 50 }, { v: 30 }, { v: 10 }, { v: 6 }, { v: 4 }], (x) => x.v, 80, 95);
  assert.deepEqual(l.map((x) => x.classe), ["A", "A", "B", "B", "C"]);
  assert.equal(l[1].acumulado, 80);
  assert.equal(l[4].acumulado, 100);
  const r = resumoAbc(l);
  assert.equal(r[0].qtd, 2);
  assert.equal(r[0].pctValor, 80);
  // limites configuráveis
  assert.deepEqual(curvaAbc([{ v: 50 }, { v: 30 }, { v: 20 }], (x) => x.v, 50, 90).map((x) => x.classe), ["A", "B", "B"]);
  // lista vazia não quebra
  assert.deepEqual(curvaAbc([], (x) => x), []);
});

test("concentração (HHI e participação)", () => {
  const c = concentracao([50, 50]);
  assert.equal(c.hhi, 5000);
  assert.equal(c.top1, 50);
  assert.equal(concentracao([]).hhi, 0);
});

test("parceiros e totais ignoram remessa/retorno (não efetivos)", () => {
  const pm = [
    linha({ valor: 100, docs: 2, mes: "2026-01" }),
    linha({ valor: 50, docs: 1, mes: "2026-02" }),
    linha({ valor: 999, efetivo: false, grupo: "remessa_industrializacao" }),
    linha({ direcao: "saida", parceiro_cnpj: "9", parceiro_nome: "C1", valor: 300, pis: 6.5, cofins: 30 }),
  ];
  const f = consolidarParceiros(pm, "entrada");
  assert.equal(f.length, 1);
  assert.equal(f[0].valor, 150);
  assert.equal(f[0].docs, 3);
  assert.deepEqual(f[0].meses, ["2026-01", "2026-02"]);
  const t = totais(pm);
  assert.equal(t.compras, 150);
  assert.equal(t.outrasEntradas, 999);
  assert.equal(t.vendas, 300);
  assert.equal(t.docsEntrada, 4);
  assert.equal(t.trib.cofins, 30);
});

test("simulador: conta conferida à mão (cumulativo → CBS não cumulativa)", () => {
  // Venda: produto 1000, ICMS 180, PIS 5,33 (0,65% de 820), COFINS 24,60 (3% de 820), sem IPI.
  // Compra regime normal: total 500, ICMS 90, IPI 0, PIS 8,25, COFINS 38 (9,25% de 500 − 90 ≈ 41 → usamos 46,25 somado).
  const pm = [
    linha({ direcao: "saida", parceiro_cnpj: "9", valor: 1000, vprod: 1000, icms: 180, pis: 5.33, cofins: 24.6 }),
    linha({ valor: 500, vprod: 500, icms: 90, pis: 8.25, cofins: 38 }),
  ];
  const b = baseSimulacao(pm, new Map(), 1);
  const r = simular(b, params, "realista");
  const cbs = 0.112;
  const ibs = 0.001;
  // débito: base = 1000 − 180 = 820
  assert.ok(Math.abs(r.proj.debitoCbs - 820 * cbs) < 1e-9);
  assert.ok(Math.abs(r.proj.debitoIbs - 820 * ibs) < 1e-9);
  // compra: preço sem tributos federais = 500 − 46,25 = 453,75; base sem ICMS = 363,75
  const baseCompra = 453.75 - 90;
  assert.ok(Math.abs(r.proj.creditoCbsIbs - baseCompra * (cbs + ibs)) < 1e-9);
  // 2026 cumulativo: sem crédito de PIS/COFINS
  assert.equal(r.hist.creditoPisCofins, 0);
  assert.ok(Math.abs(r.hist.debitoPisCofins - 29.93) < 1e-9);
  // carga federal 2027 = débito − crédito
  assert.ok(Math.abs(r.proj.cargaFederal - (820 * (cbs + ibs) - baseCompra * (cbs + ibs))) < 1e-9);
  // custo de aquisição 2027 com repasse 100% = 453,75 + CBS/IBS
  assert.ok(Math.abs(r.proj.custoAquisicao - (453.75 + baseCompra * (cbs + ibs))) < 1e-9);
  // split payment 30 dias = 1 mês de débito
  assert.ok(Math.abs(r.proj.caixaSplit - 820 * (cbs + ibs)) < 1e-9);
  // anualizar com 1 mês = ×12
  assert.ok(Math.abs(simular(b, params, "realista", true).proj.debitoCbs - 820 * cbs * 12) < 1e-6);
});

test("simulador: Simples dá só o crédito da premissa", () => {
  const pm = [linha({ parceiro_crt: "1", valor: 1000, vprod: 1000 })];
  const r = simular(baseSimulacao(pm, new Map(), 1), params, "realista");
  assert.ok(Math.abs(r.proj.creditoSimples - 20) < 1e-9); // 2% de 1000, 0% optantes
  assert.equal(r.proj.creditoNormal, 0);
});

test("risco: cadastro irregular é Alto; sem dados é insuficiente; pronto é Baixo", () => {
  const base = consolidarParceiros([linha({ valor: 100, docs: 2, docs_ibscbs: 2 })], "entrada")[0];
  assert.equal(riscoFornecedor(base, { cnpj: "1", situacao: "ATIVA", simples: false, simples_exclusao: null, mei: false, ult_regime: "LUCRO REAL" }, []).nivel, "Baixo");
  assert.equal(riscoFornecedor(base, { cnpj: "1", situacao: "BAIXADA", simples: false, simples_exclusao: null, mei: false, ult_regime: null }, []).nivel, "Alto");
  assert.equal(riscoFornecedor({ ...base, crt: null }, undefined, []).nivel, "Informações insuficientes");
  const semGrupo = { ...base, docs_ibscbs: 0 };
  assert.equal(riscoFornecedor(semGrupo, { cnpj: "1", situacao: "ATIVA", simples: false, simples_exclusao: null, mei: false, ult_regime: null }, []).nivel, "Alto");
  const saiu = { ...base, crt: "2", docs_ibscbs: 0 };
  const r = riscoFornecedor(saiu, { cnpj: "1", situacao: "ATIVA", simples: false, simples_exclusao: "2025-12-31", mei: false, ult_regime: null }, []);
  assert.equal(r.nivel, "Alto");
  assert.ok(r.motivos.some((m) => m.includes("saiu do Simples")));
});

test("alertas: id estável e prioridade por regra", () => {
  const aud = [
    { tipo: "sectra_sem_xml", chave: "1".repeat(44), parceiro_cnpj: "1", parceiro_nome: "F", direcao: "entrada", referencia: "57", detalhe: "CT-e lançado", valor: 60000, docs: 1 },
    { tipo: "autorizada_fora_prazo", chave: "2".repeat(44), parceiro_cnpj: "1", parceiro_nome: "F", direcao: "entrada", referencia: "150", detalhe: "x", valor: 10, docs: 1 },
  ];
  const a = gerarAlertas(aud, params, [], new Map());
  assert.equal(a[0].prioridade, "Alta");
  assert.equal(a[1].prioridade, "Baixa");
  assert.equal(a[0].id, gerarAlertas(aud, params, [], new Map())[0].id);
  assert.ok(Math.abs(a[0].impacto - 60000 * 0.113) < 1e-6);
});

test("indicador de preparação: pesos somam 100 e fica entre 0 e 100", () => {
  const forn = consolidarParceiros([linha({ valor: 100, docs: 1, docs_ibscbs: 1 })], "entrada");
  const r = prontidao2027({
    forn, abcForn: curvaAbc(forn, (p) => p.valor), regimes: new Map(), vendasDocs: 10, vendasDocsIbscbs: 5,
    cobertura: [{ fonte: "sectra", tipo: "entrada", modelo: "55", total: 10, canceladas: 0, cruzadas: 8, valor: 0 }],
    alertas: [], tratativas: new Map(), ps: params, acoes: [{ id: "x" }], acoesStatus: new Map([["x", { acao_id: "x", status: "concluida" }]]),
  });
  assert.equal(r.criterios.reduce((s, c) => s + c.peso, 0), 100);
  assert.ok(r.indice >= 0 && r.indice <= 100);
  // compras 100% + classe A 100% + vendas 50% + cobertura 80% + sem alertas altos (100%) + params 2/3 + plano 100%
  const esperado = 25 + 20 + 7.5 + 12 + 10 + 5 * (2 / 3) + 10;
  assert.ok(Math.abs(r.indice - esperado) < 1e-9);
});
