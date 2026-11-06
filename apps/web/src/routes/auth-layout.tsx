import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "ui";
import { useTheme } from "../app/theme";
import { SadaEmblem } from "../app/shell/sidebar";

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.08fr_1fr]">
      <section className="relative hidden flex-col justify-between overflow-hidden bg-[#06100B] p-12 text-zinc-100 lg:flex border-r border-white/[0.08]">
        <div className="flex items-center justify-between">
          <Link to="/login" className="flex w-fit items-center gap-3 text-base font-bold tracking-tight text-white">
            <SadaEmblem />
            <div>
              <span className="block leading-none">SADA TRANSPORTES</span>
              <span className="mt-1 block font-mono text-[10px] font-normal text-emerald-400">
                TELEMETRIA CCE · GESTÃO DE FROTA & ZERO-KM
              </span>
            </div>
          </Link>
          <span className="rounded border border-emerald-500/30 bg-[#007A33]/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-300">
            IAM MICROSOFT 365 · LGPD ART. 46
          </span>
        </div>

        <div className="max-w-xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded border border-white/10 bg-white/[0.04] px-3 py-1 font-mono text-[11px] text-emerald-400">
            <ShieldCheck className="size-3.5" />
            <span>CENTRAL DE CONTROLE OPERACIONAL · PÁTIOS FIASA / ABC / GOIANA</span>
          </div>
          <h2 className="text-4xl leading-[1.12] font-bold tracking-tight text-white">
            Rastreabilidade técnica da portaria à liberação de rampa.
          </h2>
          <p className="max-w-lg text-sm leading-6 text-zinc-400">
            Inspeções de conjuntos cegonheiros, fluxo conectável entre setores, cofre criptográfico AES-256-GCM para campos sigilosos e exportação sanitizada sob governança LGPD.
          </p>

          <div className="grid grid-cols-3 gap-px overflow-hidden rounded border border-white/10 bg-white/10 font-mono">
            <div className="bg-[#091810] p-3.5">
              <span className="block text-[10px] text-zinc-400">FROTA MONITORADA</span>
              <strong className="mt-1 block text-lg font-semibold text-white">1.350+</strong>
              <span className="text-[10px] text-emerald-400">Cegonheiras & Apoio</span>
            </div>
            <div className="bg-[#091810] p-3.5">
              <span className="block text-[10px] text-zinc-400">COFRE LGPD</span>
              <strong className="mt-1 block text-lg font-semibold text-white">AES-256</strong>
              <span className="text-[10px] text-emerald-400">Zero vazamento DLP</span>
            </div>
            <div className="bg-[#091810] p-3.5">
              <span className="block text-[10px] text-zinc-400">FEDERAÇÃO IAM</span>
              <strong className="mt-1 block text-lg font-semibold text-white">Entra ID</strong>
              <span className="text-[10px] text-emerald-400">OIDC PKCE + SCIM 2.0</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/[0.08] pt-4 font-mono text-[11px] text-zinc-500">
          <span>GRUPO SADA · SADA TRANSPORTES E LOGÍSTICA S.A.</span>
          <span>BETIM/MG · SÃO BERNARDO/SP · GOIANA/PE</span>
        </div>
      </section>

      <main className="relative flex items-center justify-center bg-background p-4 sm:p-8">
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-4 right-4"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
        >
          {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <SadaEmblem />
            <span className="text-base font-bold tracking-tight">SADA Transportes</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
