"use client";

// Moldura da página de consulta (link somente leitura) — pedido do usuário (02/12/2026).
// Mesmas props do AppShell (titulo, subtitulo, acoes), sem menu nem login.
import { useEffect, useState } from "react";

export const ABAS_CONSULTA = [
  ["reforma", "Reforma Tributária"],
  ["fiscal", "Inteligência Fiscal"],
] as const;

export default function ShellConsulta({ titulo, subtitulo, acoes, children }: { titulo: React.ReactNode; subtitulo?: React.ReactNode; acoes?: React.ReactNode; children: React.ReactNode }) {
  const [v, setV] = useState<string>("reforma");
  const [hash, setHash] = useState("");
  useEffect(() => {
    Promise.resolve().then(() => {
      setV(new URLSearchParams(window.location.search).get("v") ?? "reforma");
      setHash(window.location.hash);
    });
  }, []);
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-stone-200 bg-[#1e3a5f] text-white shadow-sm dark:border-slate-800">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-3 px-3 py-2 sm:px-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/macfab-logo-alta.png" alt="MACFAB" className="h-8 rounded bg-white px-1.5 py-0.5" />
          <div className="min-w-0">
            <p className="truncate text-base font-bold leading-tight">{titulo}</p>
            {subtitulo && <p className="truncate text-[11px] text-white/70">{subtitulo}</p>}
          </div>
          <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-black uppercase text-amber-950">Somente consulta</span>
          <nav className="ml-auto flex gap-1">
            {ABAS_CONSULTA.map(([id, rot]) => (
              <a
                key={id}
                href={`/consulta?v=${id}${hash}`}
                className={`rounded-lg px-3 py-1.5 text-sm font-semibold ${v === id ? "bg-white text-[#1e3a5f]" : "text-white/80 hover:bg-white/10"}`}
              >
                {rot}
              </a>
            ))}
          </nav>
          {acoes && <div className="flex gap-2">{acoes}</div>}
        </div>
      </header>
      {children}
      <footer className="mx-auto max-w-[1400px] px-5 pb-6 pt-2 text-[11px] text-stone-500 dark:text-slate-500">
        FC Nexus · MACFAB — link de consulta: só visualização. Valores destacados nas notas fiscais; projeções de 2027 marcadas como “projetado”.
      </footer>
    </div>
  );
}
