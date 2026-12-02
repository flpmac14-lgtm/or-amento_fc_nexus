"use client";

// Página do link de consulta (somente leitura) — pedido do usuário (02/12/2026).
// Endereço: /consulta?v=reforma|fiscal#t=CODIGO. O código fica no "#" (o navegador não
// manda pro servidor nem aparece nos logs); a tela envia no cabeçalho x-consulta e as
// rotas GET conferem em fi_link_consulta. Nenhuma gravação é aceita por esse caminho.
import { useEffect, useState } from "react";
import PainelFiscal from "@/components/fiscal/PainelFiscal";
import PainelReforma from "@/components/reforma/PainelReforma";

export default function PaginaConsulta() {
  const [estado, setEstado] = useState<{ token: string | null; v: string } | null>(null);
  useEffect(() => {
    Promise.resolve().then(() => {
      const t = new URLSearchParams(window.location.hash.slice(1)).get("t");
      const v = new URLSearchParams(window.location.search).get("v") === "fiscal" ? "fiscal" : "reforma";
      setEstado({ token: t && /^[A-Za-z0-9_-]{24,100}$/.test(t) ? t : null, v });
    });
  }, []);
  if (!estado) return null;
  if (!estado.token)
    return (
      <main className="flex min-h-screen items-center justify-center p-6 text-center text-stone-600">
        <p>Link de consulta inválido. Peça um novo link a quem compartilhou.</p>
      </main>
    );
  return estado.v === "fiscal" ? <PainelFiscal consulta={estado.token} /> : <PainelReforma consulta={estado.token} />;
}
