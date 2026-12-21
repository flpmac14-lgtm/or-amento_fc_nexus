// Perfis de parâmetros do orçamento — pedido do usuário (21/12/2026): em vez de
// editar taxa por taxa no "Custo por processo", escolhe um conjunto pronto
// (ex.: caldeiraria pesada de tanque) e aplica com um clique. Os fixos ficam
// aqui; os salvos pelo usuário vêm de /api/orcamento-perfis (migration 0088).
//
// O perfil só mexe nas TAXAS (R$/kg, h/kg, R$/h, divisor…). Peso, área de
// pintura, horas de usinagem, croquis e contingência são de cada orçamento e
// continuam nos cartões do Cálculo manual.

// Mesmas chaves de app/orcamento.py::PARAMS_ESCALARES_SOBRESCREVIVEIS (+ preços
// de pintura), sem os pesos opcionais por linha (esses são de cada orçamento).
export const CHAVES_PERFIL = [
  "corte_valor_kg",
  "corte_fator_percentual_adicional",
  "caldeiraria_fator_h_kg",
  "caldeiraria_valor_hora",
  "jateamento_pintura_divisor",
  "jateamento_pintura_valor_hora",
  "solda_fator_consumo_percentual",
  "solda_preco_kg_consumivel",
  "solda_fator_gas_sobre_consumivel",
  "solda_preco_unidade_gas",
  "solda_inox_preco_kg_consumivel",
  "solda_inox_fator_gas_sobre_consumivel",
  "solda_inox_preco_unidade_gas",
  "pintura_fator_l_m2",
  "pintura_preco_fundo",
  "pintura_preco_acabamento",
  "ndt_valor_kg",
  "engenharia_valor_unitario",
  "embalagem_valor_kg",
  "transporte_valor_kg",
  "energia_valor_kg",
] as const;

export type ChavePerfil = (typeof CHAVES_PERFIL)[number];
export type ParametrosPerfil = Partial<Record<ChavePerfil, number>>;

export interface PerfilParametros {
  id: string;
  nome: string;
  descricao?: string | null;
  parametros: ParametrosPerfil;
  fixo?: boolean;
}

export const ROTULOS_PARAMETRO: Record<ChavePerfil, string> = {
  corte_valor_kg: "Corte R$/kg",
  corte_fator_percentual_adicional: "Corte % adicional",
  caldeiraria_fator_h_kg: "Caldeiraria h/kg",
  caldeiraria_valor_hora: "Caldeiraria R$/h",
  jateamento_pintura_divisor: "Pintura MO: divisor das horas de caldeiraria",
  jateamento_pintura_valor_hora: "Pintura MO R$/h",
  solda_fator_consumo_percentual: "Solda % consumo",
  solda_preco_kg_consumivel: "Solda R$/kg consumível",
  solda_fator_gas_sobre_consumivel: "Solda % gás",
  solda_preco_unidade_gas: "Solda R$/un. gás",
  solda_inox_preco_kg_consumivel: "Solda inox R$/kg",
  solda_inox_fator_gas_sobre_consumivel: "Solda inox % gás",
  solda_inox_preco_unidade_gas: "Solda inox R$/un. gás",
  pintura_fator_l_m2: "Pintura L/m² por demão",
  pintura_preco_fundo: "Pintura R$/L fundo",
  pintura_preco_acabamento: "Pintura R$/L acabamento",
  ndt_valor_kg: "NDT R$/kg",
  engenharia_valor_unitario: "Engenharia R$/posição",
  embalagem_valor_kg: "Embalagem R$/kg",
  transporte_valor_kg: "Transporte R$/kg",
  energia_valor_kg: "Energia R$/kg",
};

export const PERFIL_PADRAO_ID = "fixo-padrao";

export const PERFIS_FIXOS: PerfilParametros[] = [
  {
    id: PERFIL_PADRAO_ID,
    nome: "Padrão do sistema",
    descricao: "Taxas padrão do motor (app/parametros_padrao.py): caldeiraria 0,05 h/kg a R$ 60/h, pintura ÷ 24.",
    parametros: {},
    fixo: true,
  },
  {
    // Taxas do orçamento real MAC_1285.26 (Tank Insert A759940, Weir — ganho),
    // aba "2" da FAB ORÇ R0 — o motor bate exato com elas
    // (services/calc_engine/tests/test_orcamento_mac1285_a759940.py).
    id: "fixo-caldeiraria-pesada-weir",
    nome: "Caldeiraria pesada – tanque Weir (MAC_1285)",
    descricao:
      "Taxas do MAC_1285.26 (Tank Insert Weir, ganho): caldeiraria 0,15 h/kg a R$ 66,63/h, pintura ÷ 6, corte R$ 1,67/kg, transporte R$ 1/kg, energia R$ 0,28/kg, engenharia R$ 66,63/croqui.",
    parametros: {
      corte_valor_kg: 1.67,
      caldeiraria_fator_h_kg: 0.15,
      caldeiraria_valor_hora: 66.63,
      jateamento_pintura_divisor: 6,
      jateamento_pintura_valor_hora: 66.63,
      transporte_valor_kg: 1.0,
      energia_valor_kg: 0.28,
      embalagem_valor_kg: 0.2,
      ndt_valor_kg: 0.5,
      engenharia_valor_unitario: 66.63,
    },
    fixo: true,
  },
];

// Taxas ativas do orçamento aberto — o Cálculo manual recalcula do zero a cada
// item (lib/useAutoCalculoOrcamento.ts), então lib/api.ts::analisarBom reenvia
// estas em toda chamada; page.tsx mantém em dia a partir de resultado.entrada.
let ativos: Record<string, number | string> = {};

export function parametrosAtivos(): Record<string, number | string> {
  return ativos;
}

/** Lê do `entrada` do resultado as taxas que estão sobrescritas (+ o nome do perfil). */
export function sincronizarParametrosAtivos(entrada: Record<string, unknown> | null | undefined): void {
  const novo: Record<string, number | string> = {};
  if (entrada) {
    for (const chave of CHAVES_PERFIL) {
      const v = entrada[chave];
      // corte_valor_kg tem campo próprio no Cálculo manual (vai junto em toda chamada).
      if (chave !== "corte_valor_kg" && typeof v === "number") novo[chave] = v;
    }
    if (typeof entrada.perfil_parametros_nome === "string") novo.perfil_parametros_nome = entrada.perfil_parametros_nome;
  }
  ativos = novo;
}

/** Overrides pra aplicar um perfil: as chaves dele com valor; as outras voltam ao padrão (null). */
export function overridesDoPerfil(perfil: PerfilParametros): Record<string, number | string | null> {
  const o: Record<string, number | string | null> = {};
  for (const chave of CHAVES_PERFIL) o[chave] = perfil.parametros[chave] ?? null;
  o.perfil_parametros_nome = perfil.id === PERFIL_PADRAO_ID ? null : perfil.nome;
  return o;
}

/** Taxas em vigor no resultado (as resolvidas pelo motor), pra salvar como perfil. */
export function parametrosDoResultado(parametros: Record<string, number | null> | undefined): ParametrosPerfil {
  const p: ParametrosPerfil = {};
  for (const chave of CHAVES_PERFIL) {
    const v = parametros?.[chave];
    if (typeof v === "number" && Number.isFinite(v)) p[chave] = v;
  }
  return p;
}

export function validarParametros(bruto: unknown): ParametrosPerfil | null {
  if (!bruto || typeof bruto !== "object") return null;
  const p: ParametrosPerfil = {};
  for (const chave of CHAVES_PERFIL) {
    const v = (bruto as Record<string, unknown>)[chave];
    if (v === undefined || v === null) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) return null;
    p[chave] = v;
  }
  return p;
}
