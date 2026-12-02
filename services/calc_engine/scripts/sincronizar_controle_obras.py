"""Sincroniza a aba OBRAS (H:AB) de "Controle de obras.xlsm" com o banco do app.

Pedido explícito do usuário: atualização automática a cada 15 min. Registrado
no Agendador de Tarefas do Windows como "FCNexus - Sincronizar Controle de obras"
(via sincronizar_controle_obras.bat). Precisa rodar numa máquina da empresa
que enxergue o J: — o Render (nuvem) não tem acesso a ele.

Só regrava as linhas quando o arquivo mudou (hash); senão, apenas registra a
verificação. Uso manual: python scripts/sincronizar_controle_obras.py [--forcar]
"""

import os
import warnings
import sys
from datetime import datetime, timezone
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(RAIZ / ".env")
# openpyxl avisa de extensões do Excel que ele não entende (slicers etc.) — irrelevante aqui.
warnings.filterwarnings("ignore", module="openpyxl")

from app.controle_obras import registrar_erro, sincronizar  # noqa: E402
from app.follow_up_mae import propagar  # noqa: E402
from app.databook import propagar as propagar_databook  # noqa: E402
from app.recebimento_estoque import registrar_erro as registrar_erro_recebimento  # noqa: E402
from app.recebimento_estoque import sincronizar as sincronizar_recebimento  # noqa: E402
from app.pintura_estoque import registrar_erro as registrar_erro_pintura  # noqa: E402
from app.pintura_estoque import sincronizar as sincronizar_pintura  # noqa: E402
from app.pintura_movimentos import analisar_planos_novos as analisar_planos_pintura  # noqa: E402
from app.pintura_planilha import gerar_se_mudou as gerar_planilha_pintura  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from sincronizar_fotos_gerencia import sincronizar_se_mudou as sincronizar_fotos_se_mudou  # noqa: E402
from sincronizar_pdfs_corte import sincronizar_se_mudou as sincronizar_pdfs_corte_se_mudou  # noqa: E402
from sincronizar_financeiro import sincronizar as sincronizar_financeiro  # noqa: E402
from sincronizar_financeiro import sincronizar_compras, sincronizar_notas_pedido  # noqa: E402
from sincronizar_financeiro import sincronizar_pedidos as sincronizar_pedidos_venda  # noqa: E402
from sincronizar_certificados import sincronizar_se_mudou as sincronizar_certificados_se_mudou  # noqa: E402
from sincronizar_producao import sincronizar as sincronizar_producao  # noqa: E402
from sincronizar_reforma import sincronizar_se_mudou as sincronizar_reforma  # noqa: E402
from sincronizar_fiscal import sincronizar_se_mudou as sincronizar_fiscal  # noqa: E402

CAMINHO = os.environ.get("CONTROLE_OBRAS_PATH", r"J:\6 - PCP\Controle de obras.xlsm")
RECEBIMENTO = os.environ.get(
    "RECEBIMENTO_PATH", r"J:\5 - Almoxarifado - Recebimento\ISO_SGQ\Recebimento\CONTROLE DE RECEBIMENTO E ESTOQUE.xlsm"
)
PINTURA = os.environ.get("PINTURA_PATH", r"J:\6 - PCP\PCP-Pintura\PCP-Pintura-Estoque.xlsx")


def main() -> int:
    agora = datetime.now().strftime("%d/%m/%Y %H:%M:%S")
    try:
        caminho = Path(CAMINHO)
        # Lê o arquivo inteiro de uma vez (cópia em memória): não depende de
        # o Excel de alguém estar com a planilha aberta no meio da leitura.
        conteudo = caminho.read_bytes()
        modificado = datetime.fromtimestamp(caminho.stat().st_mtime, tz=timezone.utc)
        r = sincronizar(conteudo, str(caminho), modificado, forcar="--forcar" in sys.argv)
        if r["alterado"]:
            print(f"{agora} OK - planilha alterada, {r['linhas']} linhas gravadas")
        else:
            print(f"{agora} OK - sem alteração")
        # Follow up é "filha" (PROCV pelo PO): leva os campos da mãe e os
        # pedidos ST = A novos. Roda sempre (é barato e se corrige sozinho
        # se uma rodada anterior falhou no meio).
        # Falha aqui não invalida a leitura da Controle de obras (já gravada).
        try:
            p = propagar(forcar="--forcar" in sys.argv)
            if p.get("atualizados") or p.get("novos"):
                print(f"{agora} Follow up - {p['novos']} pedido(s) novo(s), {p['encerrados']} encerrado(s), "
                      f"{p['atualizados']} atualizado(s) pela mãe")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO no Follow up (mãe -> filha) - {type(e).__name__}: {e}")
            return 1
        # Data book também é filha (pedido do usuário, 13/10/2026): fixas da
        # mãe + pedidos ST = A que ainda não estão lá (vão pro sininho).
        try:
            d = propagar_databook(forcar="--forcar" in sys.argv)
            if d.get("atualizados") or d.get("novos"):
                print(f"{agora} Data book - {d['novos']} pedido(s) novo(s), {d.get('encerrados', 0)} encerrado(s), "
                      f"{d['atualizados']} atualizado(s) pela mãe")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO no Data book (mãe -> filha) - {type(e).__name__}: {e}")
            return 1
        # Recebimento (aba GERAL, A:X) só pra consulta da Qualidade — pedido do
        # usuário (13/10/2026). Só relê quando o arquivo muda (hash).
        try:
            caminho_rec = Path(RECEBIMENTO)
            r_rec = sincronizar_recebimento(
                caminho_rec.read_bytes(), str(caminho_rec),
                datetime.fromtimestamp(caminho_rec.stat().st_mtime, tz=timezone.utc), forcar="--forcar" in sys.argv,
            )
            if r_rec["alterado"]:
                print(f"{agora} Recebimento - planilha alterada, {r_rec['linhas']} linhas gravadas")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO no Recebimento - {type(e).__name__}: {e}")
            try:
                registrar_erro_recebimento(f"{type(e).__name__}: {e}")
            except Exception:  # noqa: BLE001
                pass
            return 1
        # Pintura (abas Estoque e Tinta do PCP-Pintura-Estoque.xlsx) — pedido do
        # usuário (17/11/2026). Só relê quando o arquivo muda; falha aqui não para o resto.
        try:
            caminho_pin = Path(PINTURA)
            r_pin = sincronizar_pintura(
                caminho_pin.read_bytes(), str(caminho_pin),
                datetime.fromtimestamp(caminho_pin.stat().st_mtime, tz=timezone.utc), forcar="--forcar" in sys.argv,
            )
            if r_pin["alterado"]:
                print(f"{agora} Pintura - planilha alterada, {r_pin['linhas']['estoque']} tintas no estoque, "
                      f"{r_pin['linhas']['tinta']} no catálogo")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO na Pintura - {type(e).__name__}: {e}")
            try:
                registrar_erro_pintura(f"{type(e).__name__}: {e}")
            except Exception:  # noqa: BLE001
                pass
        # Planos de pintura novos lidos pela IA (1 chamada só pros que ainda não
        # estão no cache; sem GOOGLE_API_KEY no .env, não chama nada) e a
        # planilha NOVA organizada no J: (só regrava se mudou).
        try:
            resumo = analisar_planos_pintura()
            if resumo:
                print(f"{agora} Pintura (planos) - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO na leitura dos planos de pintura - {type(e).__name__}: {e}")
        try:
            resumo = gerar_planilha_pintura()
            if resumo:
                print(f"{agora} Pintura - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO na planilha nova da Pintura - {type(e).__name__}: {e}")
        # Fotos da aba Gerencia que ainda faltam nos pedidos (depois da
        # propagação, pra pedido novo já receber a foto). Só lê se o arquivo mudou.
        try:
            resumo = sincronizar_fotos_se_mudou()
            if resumo:
                print(f"{agora} Fotos Gerencia - " + resumo.replace("\n", " | "))
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO nas fotos da Gerencia - {type(e).__name__}: {e}")
            return 1
        # PDFs dos programas de corte (pasta do J:) pro nº do programa abrir o
        # PDF no app — pedido do usuário. Só consulta o banco se a pasta mudou.
        try:
            resumo = sincronizar_pdfs_corte_se_mudou()
            if resumo:
                print(f"{agora} PDFs de corte - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO nos PDFs de corte - {type(e).__name__}: {e}")
            return 1
        # Aba Financeiro (só flpmac14): resumo do ERP — só grava se mudou.
        try:
            resumo = sincronizar_financeiro()
            if resumo:
                print(f"{agora} Financeiro - {resumo}")
            # Aba Financeiro → Pedidos (pedidos de venda do ERP) — só grava se mudou.
            resumo = sincronizar_pedidos_venda()
            if resumo:
                print(f"{agora} Financeiro (pedidos) - {resumo}")
            # NF e dia de emissão de cada pedido (relatório de coleta "com Nota fiscal").
            resumo = sincronizar_notas_pedido()
            if resumo:
                print(f"{agora} NF × pedido - {resumo}")
            # Pedido de compra / remessa / NF de entrada de cada item terceirizado (coluna Compra / Retorno).
            resumo = sincronizar_compras()
            if resumo:
                print(f"{agora} Compras × item - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO no Financeiro (ERP) - {type(e).__name__}: {e}")
            return 1
        # Aba Reforma Tributária: XMLs novos da pasta (REFORMA_XML_PASTA) e entradas
        # do Sectra (1x por hora, só se mudou). Falha aqui não para o resto.
        try:
            for resumo in sincronizar_reforma():
                print(f"{agora} Reforma tributária - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO na Reforma tributária - {type(e).__name__}: {e}")
        # Inteligência Fiscal 2027: XMLs com itens (entradas + saídas) e notas do Sectra.
        try:
            for resumo in sincronizar_fiscal():
                print(f"{agora} Inteligência fiscal - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO na Inteligência fiscal - {type(e).__name__}: {e}")
        # Ordens de produção / totem: operadores (crachá), centros, operações e
        # roteiros do Sectra — só grava o que mudou. Falha aqui não para o resto.
        try:
            resumo = sincronizar_producao()
            if resumo:
                print(f"{agora} Cadastros de produção (Sectra) - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO nos cadastros de produção (Sectra) - {type(e).__name__}: {e}")
        # Aba QUALIDADE (só flpmac14): certificados da pasta do Recebimento e o
        # sininho de PDF adicionado/alterado/excluído — só grava se mudou.
        try:
            resumo = sincronizar_certificados_se_mudou()
            if resumo:
                print(f"{agora} Certificados (Qualidade) - {resumo}")
        except Exception as e:  # noqa: BLE001
            print(f"{agora} ERRO nos certificados (Qualidade) - {type(e).__name__}: {e}")
            return 1
        return 0
    except Exception as e:  # noqa: BLE001 — registra qualquer falha pra aparecer no app
        print(f"{agora} ERRO - {type(e).__name__}: {e}")
        try:
            registrar_erro(f"{type(e).__name__}: {e}")
        except Exception as e2:  # noqa: BLE001
            print(f"{agora} ERRO ao registrar o erro no banco - {e2}")
        return 1


if __name__ == "__main__":
    sys.exit(main())
