import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { CloudOff, ListChecks, Moon, Sun } from "lucide-react";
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
        <Link to="/login" className="flex w-fit items-center gap-3 text-base font-bold tracking-tight text-sidebar-foreground">
          <BrandEmblem />
          <div>
            <span className="block leading-none">HyperFleet</span>
            <span className="mt-1 block text-xs font-normal text-sidebar-foreground/60">Gestão de frota e checklists</span>
          </div>
        </Link>

        <div className="max-w-xl space-y-6">
          <h2 className="text-4xl leading-[1.12] font-bold tracking-tight text-sidebar-foreground">
            Cada veículo checado, cada problema resolvido.
          </h2>
          <p className="max-w-lg text-sm leading-6 text-sidebar-foreground/70">
            Checklists de veículos, ordens de serviço e alertas da sua frota em um só lugar.
          </p>
          <ul className="space-y-3 text-sm">
            <li className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-accent text-primary"><ListChecks className="size-4" aria-hidden="true" /></span>
              Checklists por tipo de veículo
            </li>
            <li className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-accent text-primary"><CloudOff className="size-4" aria-hidden="true" /></span>
              Funciona sem sinal
            </li>
          </ul>
        </div>

        <p className="border-t border-sidebar-border pt-4 text-xs text-sidebar-foreground/50">HyperFleet</p>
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
            <span className="text-base font-bold tracking-tight">HyperFleet</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1.5 text-sm leading-6 text-muted-foreground">{description}</p>
          <div className="mt-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
