import { NextResponse, type NextRequest } from "next/server";
import { criarClienteSupabaseAdmin } from "@/lib/supabase/admin";
import { comRetentativa } from "@/lib/supabase/retentativa";
import { criarClienteSupabaseServidor } from "@/lib/supabase/server";
import { CNPJ_BASE, podeVerReforma } from "@/lib/reforma";

// Upload de XMLs pela aba Reforma Tributária. O navegador lê cada XML (lib/reforma.ts →
// lerXml) e manda só os campos, em lotes; aqui conferimos de novo e gravamos o que é
// novo ou mudou (sha256). Corpo: { documentos: DocXml[], lidos: number, erros: [nome, motivo][] }

const MAX_LOTE = 500;

const texto = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const numero = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

function validar(d: Record<string, unknown>): Record<string, unknown> | null {
  const chave = String(d.chave ?? "");
  const sha = String(d.sha256 ?? "");
  const papel = d.papel_macfab;
  if (!/^\d{44}$/.test(chave) || !/^[0-9a-f]{64}$/.test(sha)) return null;
  if (papel !== "destinatario" && papel !== "tomador") return null;
  if (String(d.emit_cnpj ?? "").startsWith(CNPJ_BASE)) return null;
  const dt = typeof d.dt_emissao === "string" && /^\d{4}-\d{2}-\d{2}/.test(d.dt_emissao) ? d.dt_emissao.slice(0, 19) : null;
  return {
    chave,
    modelo: texto(d.modelo, 2) ?? chave.slice(20, 22),
    numero: texto(d.numero, 20),
    serie: texto(d.serie, 10),
    dt_emissao: dt,
    finalidade: texto(d.finalidade, 12),
    emit_cnpj: texto(d.emit_cnpj, 14),
    emit_nome: texto(d.emit_nome, 120),
    emit_uf: texto(d.emit_uf, 2),
    emit_crt: texto(d.emit_crt, 1),
    dest_cnpj: texto(d.dest_cnpj, 14),
    papel_macfab: papel,
    vlr_total: numero(d.vlr_total),
    tem_ibscbs: d.tem_ibscbs === true,
    cst_ibscbs: texto(d.cst_ibscbs, 60),
    cclasstrib: texto(d.cclasstrib, 120),
    vlr_base_ibscbs: numero(d.vlr_base_ibscbs),
    vlr_cbs: numero(d.vlr_cbs),
    vlr_ibs: numero(d.vlr_ibs),
    protocolo_cstat: texto(d.protocolo_cstat, 4),
    arquivo: texto(d.arquivo, 260),
    sha256: sha,
    importado_em: new Date().toISOString(),
  };
}

export async function POST(request: NextRequest) {
  const supabase = await criarClienteSupabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email || !podeVerReforma(user.email)) return NextResponse.json({ erro: "Acesso restrito." }, { status: 403 });

  const corpo = ((await request.json().catch(() => null)) ?? {}) as { documentos?: unknown[]; lidos?: number; erros?: unknown[] };
  const brutos = Array.isArray(corpo.documentos) ? corpo.documentos.slice(0, MAX_LOTE) : [];
  const erros = (Array.isArray(corpo.erros) ? corpo.erros : []).slice(0, 500).map((e) => (Array.isArray(e) ? [String(e[0]).slice(0, 200), String(e[1]).slice(0, 200)] : ["?", String(e)]));
  const porChave = new Map<string, Record<string, unknown>>();
  for (const b of brutos) {
    const v = validar((b ?? {}) as Record<string, unknown>);
    if (v) porChave.set(v.chave as string, v);
    else erros.push([String((b as Record<string, unknown>)?.arquivo ?? "?"), "dados inválidos"]);
  }

  const admin = criarClienteSupabaseAdmin();
  const chaves = [...porChave.keys()];
  const existentes = new Map<string, string>();
  if (chaves.length) {
    const { data, error } = await comRetentativa(() => admin.from("rt_xml_documento").select("chave,sha256").in("chave", chaves));
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
    for (const r of data ?? []) existentes.set(r.chave, r.sha256);
  }
  const gravar = [...porChave.values()].filter((d) => existentes.get(d.chave as string) !== d.sha256);
  const novos = gravar.filter((d) => !existentes.has(d.chave as string)).length;
  const atualizados = gravar.length - novos;
  const lidos = Number.isFinite(Number(corpo.lidos)) ? Number(corpo.lidos) : brutos.length;
  const ignorados = Math.max(0, lidos - erros.length - gravar.length);
  if (gravar.length) {
    const { error } = await comRetentativa(() => admin.from("rt_xml_documento").upsert(gravar));
    if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  }
  await comRetentativa(() =>
    admin.from("rt_importacao").insert({ origem: user.email!.toLowerCase(), tipo: "xml", lidos, novos, atualizados, ignorados, erros }),
  );
  return NextResponse.json({ lidos, novos, atualizados, ignorados, erros });
}
