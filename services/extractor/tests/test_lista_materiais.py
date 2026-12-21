import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ai_fallback import lista_materiais as lm


@pytest.fixture(autouse=True)
def _sem_env(monkeypatch):
    monkeypatch.delenv("EXTRACTOR_AI_FALLBACK_ENABLED", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    yield


def test_desabilitado_por_padrao():
    assert lm.fallback_habilitado() is False


def test_extrair_desligado_devolve_none():
    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens is None
    assert erro


def test_extrair_sem_paginas_devolve_none(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    itens, erro = lm.extrair_lista_materiais([])
    assert itens is None
    assert erro


def test_erro_da_api_nao_propaga_excecao(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")

    from google import genai

    class _ClienteQuebrado:
        def __init__(self, *_a, **_kw):
            pass

        @property
        def models(self):
            raise RuntimeError("falha de rede simulada")

    monkeypatch.setattr(genai, "Client", _ClienteQuebrado)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens is None
    assert "falha de rede simulada" in erro


def test_erro_transitorio_tenta_de_novo_e_funciona(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.setattr(lm.time, "sleep", lambda *_a: None)

    from google import genai
    from google.genai import errors

    chamadas = {"n": 0}

    class _Resposta:
        parsed = lm._ListaMateriais(itens=[lm._ItemBOM(posicao="1", descricao="X", quantidade=1, confianca=0.9)])

    class _ModelsFalso:
        def generate_content(self, **_kw):
            chamadas["n"] += 1
            if chamadas["n"] == 1:
                raise errors.APIError(503, {"error": {"message": "sobrecarregado", "status": "UNAVAILABLE"}})
            return _Resposta()

    class _ClienteFalso:
        def __init__(self, *_a, **_kw):
            pass

        models = _ModelsFalso()

    monkeypatch.setattr(genai, "Client", _ClienteFalso)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert erro is None
    assert itens is not None and len(itens) == 1
    assert chamadas["n"] == 2


def test_erro_transitorio_esgota_tentativas(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.setattr(lm.time, "sleep", lambda *_a: None)

    from google import genai
    from google.genai import errors

    chamadas = {"n": 0}

    class _ModelsFalso:
        def generate_content(self, **_kw):
            chamadas["n"] += 1
            raise errors.APIError(429, {"error": {"message": "rate limit", "status": "RESOURCE_EXHAUSTED"}})

    class _ClienteFalso:
        def __init__(self, *_a, **_kw):
            pass

        models = _ModelsFalso()

    monkeypatch.setattr(genai, "Client", _ClienteFalso)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens is None
    assert "429" in erro
    assert chamadas["n"] == lm._TENTATIVAS


def test_erro_nao_transitorio_nao_tenta_de_novo(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.setattr(lm.time, "sleep", lambda *_a: None)

    from google import genai
    from google.genai import errors

    chamadas = {"n": 0}

    class _ModelsFalso:
        def generate_content(self, **_kw):
            chamadas["n"] += 1
            raise errors.APIError(403, {"error": {"message": "chave sem permissão", "status": "PERMISSION_DENIED"}})

    class _ClienteFalso:
        def __init__(self, *_a, **_kw):
            pass

        models = _ModelsFalso()

    monkeypatch.setattr(genai, "Client", _ClienteFalso)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens is None
    assert "403" in erro
    assert chamadas["n"] == 1


def _resposta_falsa_com(itens_brutos, monkeypatch):
    from google import genai

    class _Resposta:
        parsed = lm._ListaMateriais(itens=[lm._ItemBOM(**item) for item in itens_brutos]) if itens_brutos is not None else None

    class _ModelsFalso:
        def generate_content(self, **_kw):
            return _Resposta()

    class _ClienteFalso:
        def __init__(self, *_a, **_kw):
            pass

        models = _ModelsFalso()

    monkeypatch.setattr(genai, "Client", _ClienteFalso)


def test_itens_estruturados_sao_extraidos_e_validados(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")

    itens_brutos = [
        {
            "posicao": "10", "descricao": "CHAPA BASE", "quantidade": 2,
            "norma": "ASTM A36", "tipo_geometria": "chapa_retangular",
            "comprimento_mm": 1000, "largura_mm": 500, "espessura_mm": 25,
            "peso_unitario_estimado_kg": 98.1, "observacao": "Usinagem: furo Ø20",
            "confianca": 0.8,
        },
        {
            "posicao": "20", "descricao": "PEÇA COMERCIAL", "quantidade": 1,
            "confianca": 0.4,
        },
    ]
    _resposta_falsa_com(itens_brutos, monkeypatch)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])

    assert erro is None
    assert itens is not None
    assert len(itens) == 2
    item1, item2 = itens
    assert item1["tipo_geometria"] == "chapa_retangular"
    assert item1["comprimento_mm"] == 1000.0
    assert item1["largura_mm"] == 500.0
    assert item1["diametro_mm"] is None
    assert item1["peso_unitario_estimado_kg"] == 98.1
    assert item1["observacao"] == "Usinagem: furo Ø20"
    assert item2["tipo_geometria"] is None
    assert item2["posicao"] == "20"
    assert item2["observacao"] is None


def test_resposta_sem_parsed_devolve_lista_vazia(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")

    _resposta_falsa_com(None, monkeypatch)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens == []
    assert erro is None


def _cliente_que_falha_no_principal(monkeypatch, modelos_chamados, falhas_principal):
    from google import genai
    from google.genai import errors

    class _Resposta:
        parsed = lm._ListaMateriais(itens=[lm._ItemBOM(posicao="1", descricao="X", quantidade=1, confianca=0.9)])

    class _ModelsFalso:
        def generate_content(self, **kw):
            modelos_chamados.append(kw["model"])
            if kw["model"] == lm.MODEL_ID and modelos_chamados.count(lm.MODEL_ID) <= falhas_principal:
                raise errors.APIError(503, {"error": {"message": "high demand", "status": "UNAVAILABLE"}})
            if kw["model"] != lm.MODEL_ID:
                return _Resposta()
            return _Resposta()

    class _ClienteFalso:
        def __init__(self, *_a, **_kw):
            pass

        models = _ModelsFalso()

    monkeypatch.setattr(genai, "Client", _ClienteFalso)


def test_principal_ocupado_usa_modelo_reserva(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.delenv("GEMINI_MODELO_RESERVA", raising=False)
    esperas = []
    monkeypatch.setattr(lm.time, "sleep", lambda s: esperas.append(s))
    modelos = []
    _cliente_que_falha_no_principal(monkeypatch, modelos, falhas_principal=99)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert erro is None and itens and len(itens) == 1
    assert modelos == [lm.MODEL_ID] * 3 + [lm.MODELO_RESERVA_PADRAO]
    assert esperas == [5, 15, 3]


def test_reserva_desligado_pelo_env(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.setenv("GEMINI_MODELO_RESERVA", "")
    monkeypatch.setattr(lm.time, "sleep", lambda *_a: None)
    modelos = []
    _cliente_que_falha_no_principal(monkeypatch, modelos, falhas_principal=99)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert itens is None and "503" in erro
    assert modelos == [lm.MODEL_ID] * 3


def test_principal_volta_na_segunda_tentativa_sem_reserva(monkeypatch):
    monkeypatch.setenv("EXTRACTOR_AI_FALLBACK_ENABLED", "1")
    monkeypatch.setenv("GOOGLE_API_KEY", "fake-key")
    monkeypatch.delenv("GEMINI_MODELO_RESERVA", raising=False)
    monkeypatch.setattr(lm.time, "sleep", lambda *_a: None)
    modelos = []
    _cliente_que_falha_no_principal(monkeypatch, modelos, falhas_principal=1)

    itens, erro = lm.extrair_lista_materiais([b"fake-png"])
    assert erro is None and itens
    assert modelos == [lm.MODEL_ID, lm.MODEL_ID]
