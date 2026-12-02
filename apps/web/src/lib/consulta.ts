// Link de consulta (somente leitura) das abas Reforma Tributária e Inteligência Fiscal —
// pedido do usuário (02/12/2026). A página /consulta lê o código do "#" do endereço e
// manda no cabeçalho x-consulta; as rotas GET de /api/reforma e /api/fiscal aceitam esse
// cabeçalho. Gravação (PUT/POST) NUNCA aceita o link. Tabela fi_link_consulta (0086).
import { createHash } from "node:crypto";
import { criarClienteSupabaseAdmin } from "@/lib/supabase/admin";
import { comRetentativa } from "@/lib/supabase/retentativa";

export const CABECALHO_CONSULTA = "x-consulta";

/** Valida o código do link para a aba pedida. Devolve a descrição do link ou null. */
export async function consultaValida(request: Request, aba: "reforma" | "fiscal"): Promise<string | null> {
  if (request.method !== "GET") return null;
  const t = request.headers.get(CABECALHO_CONSULTA) ?? "";
  if (!/^[A-Za-z0-9_-]{24,100}$/.test(t)) return null;
  const hash = createHash("sha256").update(t).digest("hex");
  const admin = criarClienteSupabaseAdmin();
  const { data } = await comRetentativa(() =>
    admin.from("fi_link_consulta").select("descricao,abas,expira_em,revogado,acessos").eq("token_hash", hash).maybeSingle(),
  );
  if (!data || data.revogado || !(data.abas as string[]).includes(aba)) return null;
  if (data.expira_em && new Date(data.expira_em as string) < new Date()) return null;
  await admin
    .from("fi_link_consulta")
    .update({ ultimo_acesso_em: new Date().toISOString(), acessos: Number(data.acessos ?? 0) + 1 })
    .eq("token_hash", hash);
  return `consulta: ${data.descricao}`;
}
