import { NextResponse, type NextRequest } from "next/server";
import { criarClienteSupabaseAdmin } from "@/lib/supabase/admin";
import { comRetentativa } from "@/lib/supabase/retentativa";
import { consultaValida } from "@/lib/consulta";
import { criarClienteSupabaseServidor } from "@/lib/supabase/server";
import { STATUS_ACAO, STATUS_ALERTA, podeVerFiscal } from "@/lib/fiscal";

// Inteligência Fiscal – Planejamento 2027 (pedido do usuário, 02/12/2026). flpmac14 e
// gabriele (podeVerFiscal). Tabelas/visões fi_* (migrations 0083–0085, RLS sem
// policy): só esta rota lê/grava com a service_role. A tela agrega em memória; nada de
// polling (egress do Supabase).
// GET: base (parceiros por mês, cobertura, auditoria, parâmetros, regimes, tratativas)
// GET ?itens=1: resumo por item (NCM, CFOP, produto, parceiro)
// GET ?docs=1&direcao&grupo&efetivo&parceiro&mes&ncm&cfop&chaves: documentos (rastreabilidade)
// PUT {tipo: "parametro" | "tratativa" | "acao", ...}

const negado = () => NextResponse.json({ erro: "Acesso restrito." }, { status: 403 });
const semCache = { headers: { "Cache-Control": "no-store" } };

async function usuario(): Promise<string | null> {
  const supabase = await criarClienteSupabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.email && podeVerFiscal(user.email) ? user.email.trim().toLowerCase() : null;
}

/** O PostgREST devolve no máximo 1000 linhas por vez: pagina até acabar. A ordem tem que
 *  ser única (visões não têm chave), senão a paginação repete/perde linhas. */
async function lerTodas<T>(tabela: string, colunas: string, ordem: string, filtro?: (q: any) => any): Promise<T[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const admin = criarClienteSupabaseAdmin();
  const out: T[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await comRetentativa(() => {
      let q = admin.from(tabela).select(colunas);
      if (filtro) q = filtro(q);
      for (const col of ordem.split(",")) q = q.order(col, { nullsFirst: true });
      return q.range(de, de + 999);
    });
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) return out;
  }
}

const COLS_DOC =
  "chave,modelo,numero,serie,dt_emissao,direcao,grupo,cfop_principal,nat_op,finalidade,parceiro_cnpj,parceiro_nome,parceiro_uf,parceiro_crt,vlr_total,vlr_prod,vlr_icms,vlr_st,vlr_ipi,vlr_pis,vlr_cofins,vlr_cbs,vlr_ibs,tem_ibscbs,cancelada,cancelada_fonte,origem,arquivo";
const GRUPOS_EFETIVOS = ["compra_venda", "industrializacao", "frete", "servico", "ativo", "uso_consumo", "energia_comunicacao"];

export async function GET(request: NextRequest) {
  // Login com acesso, ou link de consulta (somente leitura) válido.
  if (!(await usuario()) && !(await consultaValida(request, "fiscal"))) return negado();
  const p = new URL(request.url).searchParams;
  const admin = criarClienteSupabaseAdmin();
  try {
    if (p.has("itens")) {
      const itens = await lerTodas("fi_v_item_resumo", "*", "direcao,grupo,ncm,cfop,cprod,parceiro_cnpj");
      return NextResponse.json({ itens }, semCache);
    }

    if (p.has("docs")) {
      const so = (k: string, re: RegExp, max: number) => {
        const v = (p.get(k) ?? "").trim();
        return re.test(v) ? v.slice(0, max) : null;
      };
      const direcao = so("direcao", /^(entrada|saida)$/, 7);
      const grupo = so("grupo", /^[a-z_]{3,40}$/, 40);
      const parceiro = so("parceiro", /^\d{8,14}$/, 14);
      const mes = so("mes", /^2026-\d{2}$/, 7);
      const ncm = so("ncm", /^\d{2,8}$/, 8);
      const cfop = so("cfop", /^\d{4}$/, 4);
      const efetivo = p.get("efetivo");
      let chaves = (p.get("chaves") ?? "").split(",").filter((c) => /^\d{44}$/.test(c)).slice(0, 200);
      if (ncm || cfop) {
        const { data, error } = await comRetentativa(() => {
          let q = admin.from("fi_item").select("chave");
          if (ncm) q = q.like("ncm", `${ncm}%`);
          if (cfop) q = q.eq("cfop", cfop);
          return q.limit(5000);
        });
        if (error) throw new Error(error.message);
        const doItem = [...new Set((data ?? []).map((r) => r.chave as string))];
        chaves = chaves.length ? chaves.filter((c) => doItem.includes(c)) : doItem;
        if (!chaves.length) return NextResponse.json({ documentos: [], total: 0 }, semCache);
      }
      const lista: Record<string, unknown>[] = [];
      const lotes = chaves.length ? Array.from({ length: Math.ceil(chaves.length / 150) }, (_, i) => chaves.slice(i * 150, i * 150 + 150)) : [null];
      for (const lote of lotes) {
        const { data, error } = await comRetentativa(() => {
          let q = admin.from("fi_documento").select(COLS_DOC).gte("dt_emissao", "2026-01-01").lt("dt_emissao", "2027-01-01");
          if (lote) q = q.in("chave", lote);
          if (direcao) q = q.eq("direcao", direcao);
          if (grupo) q = q.eq("grupo", grupo);
          if (parceiro) q = q.eq("parceiro_cnpj", parceiro);
          if (mes) q = q.gte("dt_emissao", `${mes}-01`).lt("dt_emissao", mes.endsWith("12") ? "2027-01-01" : `2026-${String(Number(mes.slice(5)) + 1).padStart(2, "0")}-01`);
          if (efetivo === "1") q = q.in("grupo", GRUPOS_EFETIVOS).eq("cancelada", false);
          if (efetivo === "0") q = q.not("grupo", "in", `(${GRUPOS_EFETIVOS.join(",")})`);
          return q.order("dt_emissao", { ascending: false }).limit(1000);
        });
        if (error) throw new Error(error.message);
        lista.push(...(data ?? []));
      }
      return NextResponse.json({ documentos: lista.slice(0, 1000), total: lista.length }, semCache);
    }

    const [parceiros, cobertura, auditoria, parametros, regimes, tratativas, acoes, ult] = await Promise.all([
      lerTodas("fi_v_parceiro_mes", "*", "mes,direcao,grupo,parceiro_cnpj"),
      lerTodas("fi_v_cobertura", "*", "fonte,tipo,modelo"),
      lerTodas("fi_v_auditoria", "*", "tipo,chave,referencia,parceiro_cnpj,detalhe"),
      lerTodas("fi_parametro", "*", "chave"),
      lerTodas("rt_fornecedor_regime", "cnpj,situacao,simples,simples_exclusao,mei,ult_regime", "cnpj"),
      lerTodas("fi_alerta_tratativa", "*", "alerta_id"),
      lerTodas("fi_acao_status", "*", "acao_id"),
      comRetentativa(() => admin.from("fi_documento").select("importado_em").order("importado_em", { ascending: false }).limit(1)),
    ]);
    return NextResponse.json(
      { parceiros, cobertura, auditoria, parametros, regimes, tratativas, acoes, atualizado_em: ult.data?.[0]?.importado_em ?? null },
      semCache,
    );
  } catch (e) {
    return NextResponse.json({ erro: (e as Error).message }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  const email = await usuario();
  if (!email) return negado();
  const c = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const t = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
  const data = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  const admin = criarClienteSupabaseAdmin();
  const agora = new Date().toISOString();

  if (c.tipo === "parametro") {
    const chave = t(c.chave, 80);
    if (!chave) return NextResponse.json({ erro: "Parâmetro ausente." }, { status: 400 });
    const situacao = ["vigente", "provisorio", "a_confirmar", "premissa"].includes(String(c.situacao)) ? String(c.situacao) : null;
    if (!situacao) return NextResponse.json({ erro: "Situação inválida." }, { status: 400 });
    const valor = c.valor === null || c.valor === "" ? null : Number(c.valor);
    if (valor !== null && (!Number.isFinite(valor) || Math.abs(valor) > 1e6)) return NextResponse.json({ erro: "Valor inválido." }, { status: 400 });
    const { data: atual } = await comRetentativa(() => admin.from("fi_parametro").select("chave").eq("chave", chave).maybeSingle());
    if (!atual) return NextResponse.json({ erro: "Parâmetro não existe." }, { status: 404 });
    const { data: salvo, error } = await comRetentativa(() =>
      admin
        .from("fi_parametro")
        .update({
          valor,
          valor_texto: t(c.valor_texto, 500),
          situacao,
          fonte: t(c.fonte, 400),
          url: t(c.url, 500)?.match(/^https?:\/\//) ? t(c.url, 500) : null,
          consultado_em: data(c.consultado_em),
          vigencia_inicio: data(c.vigencia_inicio),
          vigencia_fim: data(c.vigencia_fim),
          observacao: t(c.observacao, 1000),
          atualizado_por: email,
          atualizado_em: agora,
        })
        .eq("chave", chave)
        .select()
        .single(),
    );
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ parametro: salvo });
  }

  if (c.tipo === "tratativa") {
    const id = t(c.alerta_id, 250);
    if (!id || !STATUS_ALERTA.some((s) => s.valor === c.status)) return NextResponse.json({ erro: "Dados inválidos." }, { status: 400 });
    const { data: salvo, error } = await comRetentativa(() =>
      admin
        .from("fi_alerta_tratativa")
        .upsert({ alerta_id: id, status: c.status as string, responsavel: t(c.responsavel, 80), observacao: t(c.observacao, 2000), atualizado_por: email, atualizado_em: agora })
        .select()
        .single(),
    );
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ tratativa: salvo });
  }

  if (c.tipo === "acao") {
    const id = t(c.acao_id, 120);
    if (!id || !STATUS_ACAO.some((s) => s.valor === c.status)) return NextResponse.json({ erro: "Dados inválidos." }, { status: 400 });
    const { data: salvo, error } = await comRetentativa(() =>
      admin
        .from("fi_acao_status")
        .upsert({ acao_id: id, status: c.status as string, responsavel: t(c.responsavel, 80), prazo: data(c.prazo), observacao: t(c.observacao, 2000), atualizado_por: email, atualizado_em: agora })
        .select()
        .single(),
    );
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    return NextResponse.json({ acao: salvo });
  }

  return NextResponse.json({ erro: "Tipo inválido." }, { status: 400 });
}
