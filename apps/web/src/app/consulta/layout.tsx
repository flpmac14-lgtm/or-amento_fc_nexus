import type { Metadata } from "next";

// Link de consulta (somente leitura) — pedido do usuário (02/12/2026). Fora de buscadores
// e sem mandar o endereço (com o código) para sites externos.
export const metadata: Metadata = {
  title: "Consulta · Reforma Tributária · MACFAB",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function LayoutConsulta({ children }: { children: React.ReactNode }) {
  return children;
}
