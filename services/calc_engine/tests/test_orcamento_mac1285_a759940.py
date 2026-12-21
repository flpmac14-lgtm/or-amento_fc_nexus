"""Reconstrói o orçamento real MAC_1285.26 / A759940 (Tank Insert 3D-AHF
2.6m³, cliente Weir) com os números da aba "2" da planilha
"FAB ORÇ - WEIR - MAC_1285.26 Tank Insert - R0.xlsx" e confere que o motor
bate com o RESUMO (custo R$ 37.542,44 / venda R$ 75.084,88 — a proposta
arredondou pra R$ 75.090,00).

Parâmetros que ESTE orçamento usou e que diferem do padrão do motor
(PARAMETROS_PADRAO): caldeiraria 0,15 h/kg a R$ 66,63/h (padrão 0,05 h/kg a
R$ 60/h), MO de pintura = caldeiraria ÷ 6 (padrão ÷ 24), corte R$ 1,67/kg,
transporte R$ 1,00/kg, energia R$ 0,28/kg, contingência 1% do peso em horas
× R$ 150, engenharia 25 croquis × R$ 66,63. Peso das linhas de MP = BRUTO
(líquido +10%) do "Estudo material.xls"; o resto usa o peso líquido do
desenho (ESTIMATED MASS 1147 kg). Área de pintura = soma das áreas do
Estudo (107,2 → 108 m²).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.orcamento import montar_orcamento

ENTRADA_MAC1285_A759940 = {
 "peso_liquido_kg": 1147, "cenario_comercial": "venda_fabricacao",
 "materia_prima": [
  {"descricao":'CH 1/8"', "peso_kg":0.2, "preco_kg":8},
  {"descricao":'CH 1/4"', "peso_kg":805, "preco_kg":8},
  {"descricao":'CH 5/16"', "peso_kg":3, "preco_kg":8},
  {"descricao":'CH 1/2"', "peso_kg":71, "preco_kg":8},
  {"descricao":'CH 3/4"', "peso_kg":81, "preco_kg":8},
  {"descricao":'CH 1"', "peso_kg":6, "preco_kg":8},
  {"descricao":'TB 4" SCH40', "peso_kg":15, "preco_kg":26},
  {"descricao":'TB 10" SCH20', "peso_kg":36, "preco_kg":26},
  {"descricao":'CANT 2x2x3/16', "peso_kg":249, "preco_kg":8},
  {"descricao":'U 8"', "peso_kg":260, "preco_kg":10}],
 "itens_padrao": [
  {"descricao":"Paraf M20x70","quantidade":12,"preco_unitario":16},
  {"descricao":"Arruela M20","quantidade":24,"preco_unitario":90},
  {"descricao":"Porca M20","quantidade":12,"preco_unitario":2.6}],
 "corte_valor_kg": 1.67,
 "caldeiraria_fator_h_kg": 0.15, "caldeiraria_valor_hora": 66.63,
 "jateamento_pintura_divisor": 6, "jateamento_pintura_valor_hora": 66.63,
 "usinagem_operacoes":[{"maquina":"Convencional","horas":6,"valor_hora":100}],
 "area_pintura_m2": 108,
 "ndt_itens":[{"descricao":"LP/US/PM","peso_kg":1147,"valor_kg":0.5},{"descricao":"US olhais","peso_kg":235,"valor_kg":1}],
 "engenharia_itens":[{"descricao":"Croquis","quantidade":25,"valor_unitario":66.63}],
 "contingenciamento":[{"descricao":"Contingência","quantidade":11.47,"valor_unitario":150}],
 "transporte_valor_kg": 1.0, "energia_valor_kg": 0.28, "embalagem_valor_kg": 0.2,
}


def _liquido(resultado, codigo):
    return round(next(l for l in resultado.linhas if l.codigo == codigo).valor_liquido, 2)


def test_linhas_batem_com_planilha_real():
    r = montar_orcamento(ENTRADA_MAC1285_A759940)
    assert _liquido(r, "materia_prima") == 9928.63
    assert _liquido(r, "itens_padrao") == 1733.78
    assert _liquido(r, "corte") == 1915.49
    assert _liquido(r, "solda") == 1219.40
    assert round(_liquido(r, "caldeiraria") + _liquido(r, "jateamento_pintura_mo"), 2) == 13374.31
    assert _liquido(r, "usinagem") == 544.50
    assert _liquido(r, "pintura_material") == 3231.90
    assert _liquido(r, "ndt_itens") == 733.71
    assert _liquido(r, "engenharia_itens") == 1665.75
    assert _liquido(r, "contingenciamento") == 1720.50


def test_custo_e_venda_batem_com_resumo():
    c = montar_orcamento(ENTRADA_MAC1285_A759940).comercial
    assert c.custo_industrial == 37542.44
    assert c.preco_venda_com_impostos == 75084.88
    assert c.preco_venda_por_kg == 65.46


def test_adapter_repassa_taxas_do_perfil():
    """Perfil de parâmetros (21/12/2026): as taxas que o Cálculo manual reenvia
    em `estimativas` chegam no motor e mudam a caldeiraria."""
    from app.adapter import montar_entrada_orcamento

    extracao = {"bom": [], "caracteristicas": {}}
    padrao = montar_entrada_orcamento(extracao, {"peso_liquido_kg": 1147}).entrada
    perfil = montar_entrada_orcamento(
        extracao,
        {"peso_liquido_kg": 1147, "caldeiraria_fator_h_kg": 0.15, "caldeiraria_valor_hora": 66.63,
         "jateamento_pintura_divisor": 6, "perfil_parametros_nome": "Tanque Weir"},
    ).entrada
    assert "caldeiraria_fator_h_kg" not in padrao
    assert perfil["perfil_parametros_nome"] == "Tanque Weir"
    cald = lambda e: next(l for l in montar_orcamento(e).linhas if l.codigo == "caldeiraria").valor_liquido
    assert round(cald(perfil), 2) == round(1147 * 0.15 * 66.63, 2)
    assert cald(padrao) < cald(perfil)
