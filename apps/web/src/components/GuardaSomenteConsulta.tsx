"use client";

// Conta somente consulta (rafael — ver lib/consultor.ts): o proxy.ts já barra
// escrita nas APIs do Next, mas várias telas gravam direto no calc_engine
// (NEXT_PUBLIC_CALC_ENGINE_URL) e no Supabase Storage, sem passar pelo proxy.
// Aqui, no navegador dessa conta, toda requisição que não seja leitura volta
// 403 antes de sair — com a mesma mensagem que as telas já mostram nos erros
// (campos "detail"/"erro"). Mostra também um selo "Somente consulta".
import { useEffect, useState } from "react";
import { criarClienteSupabaseNavegador } from "@/lib/supabase/client";
import {
  LEITURA_CALC_ENGINE_LIBERADA,
  LEITURA_NEXT_LIBERADA,
  MENSAGEM_SOMENTE_CONSULTA,
  contaSomenteConsulta,
  metodoDeLeitura,
} from "@/lib/consultor";

const CALC_ENGINE_URL = process.env.NEXT_PUBLIC_CALC_ENGINE_URL ?? "http://localhost:8002";
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";

let instalado = false;

function liberada(url: URL): boolean {
  const base = new URL(CALC_ENGINE_URL, window.location.href);
  if (url.origin === base.origin) {
    const caminho = url.pathname.slice(base.pathname.replace(/\/$/, "").length) || "/";
    return LEITURA_CALC_ENGINE_LIBERADA.includes(caminho);
  }
  if (url.origin === window.location.origin) return LEITURA_NEXT_LIBERADA.includes(url.pathname);
  // Supabase: só o login/renovação de sessão (sem isso a conta cairia do login).
  if (SUPABASE_URL && url.origin === new URL(SUPABASE_URL).origin) return url.pathname.startsWith("/auth/v1/");
  return false;
}

function instalarTrava() {
  if (instalado) return;
  instalado = true;
  const original = window.fetch.bind(window);
  window.fetch = (entrada: RequestInfo | URL, init?: RequestInit) => {
    const metodo = init?.method ?? (entrada instanceof Request ? entrada.method : "GET");
    if (!metodoDeLeitura(metodo)) {
      const bruta = entrada instanceof Request ? entrada.url : String(entrada);
      const url = new URL(bruta, window.location.href);
      if (!liberada(url)) {
        const corpo = JSON.stringify({ detail: MENSAGEM_SOMENTE_CONSULTA, erro: MENSAGEM_SOMENTE_CONSULTA });
        return Promise.resolve(new Response(corpo, { status: 403, headers: { "Content-Type": "application/json" } }));
      }
    }
    return original(entrada, init);
  };
}

export default function GuardaSomenteConsulta() {
  const [ativa, setAtiva] = useState(false);

  useEffect(() => {
    let vivo = true;
    criarClienteSupabaseNavegador()
      .auth.getUser()
      .then(({ data }) => {
        if (!vivo || !contaSomenteConsulta(data.user)) return;
        instalarTrava();
        setAtiva(true);
      });
    return () => {
      vivo = false;
    };
  }, []);

  if (!ativa) return null;
  return (
    <div
      title={MENSAGEM_SOMENTE_CONSULTA}
      className="pointer-events-none fixed bottom-3 left-1/2 z-[60] -translate-x-1/2 rounded-full bg-amber-500 px-4 py-1.5 text-xs font-bold text-white shadow-lg print:hidden"
    >
      👁 Somente consulta — nada é salvo
    </div>
  );
}
