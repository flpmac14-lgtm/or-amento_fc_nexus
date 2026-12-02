import { NextResponse, type NextRequest } from "next/server";
import { criarClienteSupabaseAdmin } from "@/lib/supabase/admin";
import { comRetentativa } from "@/lib/supabase/retentativa";
import { consultaValida } from "@/lib/consulta";
import { criarClienteSupabaseServidor } from "@/lib/supabase/server";
import {
  ACOMP_VAZIO,
  DESDE_REFORMA,
  STATUS_COBRANCA,
  podeVerReforma,
  montarResposta,
  type Acompanhamento,
  type RegimeOficial,
  type RespostaReforma,
} from "@/lib/reforma";

// Aba Reforma Tributária — pedido do usuário (01/12/2026). Só o flpmac14.
// Tabelas rt_* (migration 0081, RLS sem policy): só esta rota lê/grava com a service_role.
// GET: resumo + fornecedores (calculados aqui; a tela não relê tabela inteira em polling)
// GET ?cnpj=: notas de um fornecedor · GET ?documentos=1: notas de 2026 (relatório)
// GET ?sem_erp=1: XMLs de 2026 sem entrada no Sectra · PUT: acompanhamento da cobrança
// GET ?regime=1: regime oficial dos fornecedores (rt_fornecedor_regime, migration 0082)

const negado = () => NextResponse.json({ erro: "Acesso restrito." }, { status: 403 });

async function usuario(): Promise<string | null> {
  const supabase = await criarClienteSupabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.email && podeVerReforma(user.email) ? user.email.trim().toLowerCase() : null;
}

const COLS_RESUMO = "chave,dt_emissao,emit_cnpj,emit_nome,emit_uf,emit_crt,vlr_total,tem_ibscbs,cst_ibscbs,cclasstrib,vlr_cbs,vlr_ibs";
const COLS_DOC =
  "chave,modelo,numero,serie,dt_emissao,finalidade,emit_cnpj,emit_nome,emit_crt,papel_macfab,vlr_total,tem_ibscbs,cst_ibscbs,cclasstrib,vlr_base_ibscbs,vlr_cbs,vlr_ibs";

/** O PostgREST devolve no máximo 1000 linhas por vez: pagina até acabar. */
async function lerTodas<T>(tabela: string, colunas: string, filtro?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const admin = criarClienteSupabaseAdmin();
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await comRetentativa(() => {
      let q = admin.from(tabela).select(colunas);
      if (filtro) q = filtro(q);
      return q.order(colunas.split(",")[0]).range(de, de + 999);
    });
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

async function chavesErp(): Promise<Set<string>> {
  return new Set((await lerTodas<{ chave: string }>("rt_nota_erp", "chave")).map((r) => r.chave));
}

function acompDeLinha(r: Record<string, unknown>): Acompanhamento {
  return {
    status: (r.status as Acompanhamento["status"]) ?? "pendente",
    responsavel: (r.responsavel as string) ?? null,
    contato: (r.contato as string) ?? null,
    observacao: (r.observacao as string) ?? null,
    data_contato: (r.data_contato as string) ?? null,
    atualizado_por: (r.atualizado_por as string) ?? null,
    atualizado_em: (r.atualizado_em as string) ?? null,
  };
}

export async function GET(request: NextRequest) {
  // Login com acesso, ou link de consulta (somente leitura) válido.
  if (!(await usuario()) && !(await consultaValida(request, "reforma"))) return negado();
  const p = new URL(request.url).searchParams;
  try {
    const admin = criarClienteSupabaseAdmin();

    if (p.get("cnpj")) {
      const cnpj = p.get("cnpj")!.replace(/\D/g, "").slice(0, 14);
      const [{ data, error }, erp] = await Promise.all([
        comRetentativa(() => admin.from("rt_xml_documento").select(COLS_DOC).eq("emit_cnpj", cnpj).order("dt_emissao", { ascending: false })),
        chavesErp(),
      ]);
      if (error) throw new Error(error.message);
      return NextResponse.json({
        documentos: (data ?? []).map((d) => ({ ...d, no_sectra: erp.size ? erp.has(d.chave) : null })),
      });
    }

    if (p.has("regime")) {
      const regimes = await lerTodas<RegimeOficial>(
        "rt_fornecedor_regime",
        "cnpj,razao,situacao,simples,simples_desde,simples_exclusao,mei,porte,uf,ult_regime,ult_regime_ano,erro,consultado_em",
      );
      return NextResponse.json({ regimes }, { headers: { "Cache-Control": "no-store" } });
    }

    if (p.has("documentos") || p.has("sem_erp")) {
      const [docs, erp] = await Promise.all([
        lerTodas<Record<string, unknown> & { chave: string; dt_emissao: string | null }>("rt_xml_documento", COLS_DOC, (q) => q.gte("dt_emissao", DESDE_REFORMA)),
        chavesErp(),
      ]);
      const lista = docs
        .map((d) => ({ ...d, no_sectra: erp.size ? erp.has(d.chave) : null }))
        .filter((d) => !p.has("sem_erp") || d.no_sectra === false)
        .sort((a, b) => String(b.dt_emissao ?? "").localeCompare(String(a.dt_emissao ?? "")));
      return NextResponse.json({ erp_sincronizado: erp.size > 0, documentos: lista }, { headers: { "Cache-Control": "no-store" } });
    }

    const [docs, acompRows, erp, imp] = await Promise.all([
      lerTodas<Record<string, unknown> & { chave: string; dt_emissao: string | null }>("rt_xml_documento", COLS_RESUMO),
      lerTodas<Record<string, unknown>>("rt_fornecedor_acompanhamento", "cnpj,status,responsavel,contato,observacao,data_contato,atualizado_por,atualizado_em"),
      chavesErp(),
      comRetentativa(() =>
        admin.from("rt_importacao").select("executado_em,origem,tipo,lidos,novos,atualizados,ignorados,erros").order("executado_em", { ascending: false }).limit(20),
      ),
    ]);
    const acomp: Record<string, Acompanhamento> = {};
    for (const r of acompRows) acomp[r.cnpj as string] = acompDeLinha(r);
    const importacoes = (imp.data ?? []).map((i) => ({ ...i, erros: Array.isArray(i.erros) ? i.erros.length : 0 })) as RespostaReforma["importacoes"];
    const resposta = montarResposta(docs as never, acomp, erp, importacoes);
    return NextResponse.json(resposta, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const email = await usuario();
  if (!email) return negado();
  const c = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const cnpj = String(c.cnpj ?? "").replace(/\D/g, "").slice(0, 14);
  if (!cnpj) return NextResponse.json({ erro: "CNPJ ausente." }, { status: 400 });
  if (!STATUS_COBRANCA.some((s) => s.valor === c.status)) return NextResponse.json({ erro: "Status inválido." }, { status: 400 });
  const t = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const data = typeof c.data_contato === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.data_contato) ? c.data_contato : null;
  const linha = {
    cnpj,
    status: c.status as string,
    responsavel: t(c.responsavel, 80),
    contato: t(c.contato, 160),
    observacao: t(c.observacao, 4000),
    data_contato: data,
    atualizado_por: email,
    atualizado_em: new Date().toISOString(),
  };
  const { data: salvo, error } = await comRetentativa(() =>
    criarClienteSupabaseAdmin().from("rt_fornecedor_acompanhamento").upsert(linha).select().single(),
  );
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ acompanhamento: salvo ? acompDeLinha(salvo) : ACOMP_VAZIO });
}
