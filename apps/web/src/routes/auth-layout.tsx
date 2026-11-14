import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Moon, ShieldCheck, Sun } from "lucide-react";
import { Button } from "ui";
import { useTheme } from "../app/theme";
import { BrandEmblem } from "../app/shell/sidebar";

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
      <section className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex border-r border-sidebar-border">
        <div className="flex items-center justify-between">
          <Link to="/login" className="flex w-fit items-center gap-3 text-base font-bold tracking-tight text-sidebar-foreground">
            <BrandEmblem />
            <div>
              <span className="block leading-none">KxFleet</span>
              <span className="mt-1 block font-mono text-[10px] font-normal text-primary">
                GESTÃO DE FROTA · TELEMETRIA & CHECKLISTS
              </span>
            </div>
          </Link>
          <span className="rounded border border-primary/30 bg-primary/20 px-2.5 py-1 font-mono text-[10px] font-semibold text-primary">
            IAM MICROSOFT 365 · LGPD ART. 46
          </span>
        </div>

        <div className="max-w-xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded border border-sidebar-border bg-sidebar-accent/50 px-3 py-1 font-mono text-[11px] text-primary">
            <ShieldCheck className="size-3.5" />
            <span>CENTRAL DE CONTROLE OPERACIONAL</span>
          </div>
          <h2 className="text-4xl leading-[1.12] font-bold tracking-tight text-sidebar-foreground">
            Rastreabilidade técnica da portaria à liberação de rampa.
          </h2>
          <p className="max-w-lg text-sm leading-6 text-sidebar-foreground/60">
            Inspeções operacionais, fluxo conectável entre setores, cofre criptográfico AES-256-GCM para campos sigilosos e exportação sanitizada sob governança LGPD.
          </p>

          <div className="grid grid-cols-3 gap-px overflow-hidden rounded border border-sidebar-border bg-sidebar-border font-mono">
            <div className="bg-sidebar-accent p-3.5">
              <span className="block text-[10px] text-sidebar-foreground/60">CHECKLISTS</span>
              <strong className="mt-1 block text-lg font-semibold text-sidebar-foreground">Dinâmicos</strong>
              <span className="text-[10px] text-primary">Por tipo de veículo</span>
            </div>
            <div className="bg-sidebar-accent p-3.5">
              <span className="block text-[10px] text-sidebar-foreground/60">COFRE LGPD</span>
              <strong className="mt-1 block text-lg font-semibold text-sidebar-foreground">AES-256</strong>
              <span className="text-[10px] text-primary">Zero vazamento DLP</span>
            </div>
            <div className="bg-sidebar-accent p-3.5">
              <span className="block text-[10px] text-sidebar-foreground/60">FEDERAÇÃO IAM</span>
              <strong className="mt-1 block text-lg font-semibold text-sidebar-foreground">Entra ID</strong>
              <span className="text-[10px] text-primary">OIDC PKCE + SCIM 2.0</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-sidebar-border pt-4 font-mono text-[11px] text-sidebar-foreground/50">
          <span>KxFleet · Plataforma de Gestão de Frota</span>
          <span>Multi-tenant · LGPD-ready</span>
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
            <BrandEmblem />
            <span className="text-base font-bold tracking-tight">KxFleet</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
