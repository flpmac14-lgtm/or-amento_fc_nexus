import { NextResponse, type NextRequest } from "next/server";
import { podeVerFinanceiro } from "@/lib/financeiro";
import { validarParametros } from "@/lib/perfisParametros";
import { criarClienteSupabaseAdmin } from "@/lib/supabase/admin";
import { comRetentativa } from "@/lib/supabase/retentativa";
import { criarClienteSupabaseServidor } from "@/lib/supabase/server";

// Perfis de parâmetros salvos pelo usuário (pedido de 21/12/2026) — tabela
// orcamento_perfis_parametros (migration 0088, RLS sem policy): só esta rota
// lê/grava. Quem abre Vendas (podeVerFinanceiro, igual ao proxy.ts) usa.
// GET: lista · POST { nome, descricao?, parametros }: cria ou atualiza pelo nome · DELETE ?id=

async function usuario(): Promise<string | null> {
  const supabase = await criarClienteSupabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.email && podeVerFinanceiro(user.email) ? user.email.trim().toLowerCase() : null;
}

const negado = () => NextResponse.json({ erro: "Acesso restrito." }, { status: 403 });
const TABELA = "orcamento_perfis_parametros";

export async function GET() {
  if (!(await usuario())) return negado();
  const { data, error } = await comRetentativa(() =>
    criarClienteSupabaseAdmin().from(TABELA).select("id, nome, descricao, parametros, atualizado_em").order("nome"),
  );
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ perfis: data ?? [] });
}

export async function POST(request: NextRequest) {
  const email = await usuario();
  if (!email) return negado();
  const corpo = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const nome = typeof corpo?.nome === "string" ? corpo.nome.trim().slice(0, 120) : "";
  if (!nome) return NextResponse.json({ erro: "Informe o nome do perfil." }, { status: 400 });
  const parametros = validarParametros(corpo?.parametros);
  if (!parametros || Object.keys(parametros).length === 0)
    return NextResponse.json({ erro: "Parâmetros inválidos." }, { status: 400 });
  const descricao = typeof corpo?.descricao === "string" && corpo.descricao.trim() ? corpo.descricao.trim().slice(0, 500) : null;

  const { data, error } = await comRetentativa(() =>
    criarClienteSupabaseAdmin()
      .from(TABELA)
      .upsert(
        { nome, descricao, parametros, criado_por: email, atualizado_em: new Date().toISOString() },
        { onConflict: "nome" },
      )
      .select("id, nome, descricao, parametros, atualizado_em")
      .single(),
  );
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ perfil: data });
}

export async function DELETE(request: NextRequest) {
  if (!(await usuario())) return negado();
  const id = request.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ erro: "Informe o perfil." }, { status: 400 });
  const { error } = await comRetentativa(() => criarClienteSupabaseAdmin().from(TABELA).delete().eq("id", id));
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
