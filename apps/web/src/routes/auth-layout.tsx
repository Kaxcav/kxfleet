import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Moon, Sun, Truck } from "lucide-react";
import { Button } from "ui";
import { useTheme } from "../app/theme";

export function AuthLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="auth-grid relative hidden flex-col justify-between overflow-hidden bg-sidebar p-12 lg:flex">
        <Link to="/login" className="flex w-fit items-center gap-3 text-lg font-semibold">
          <span className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Truck aria-hidden="true" /></span>kxfleet
        </Link>
        <div className="max-w-xl">
          <p className="text-sm font-medium text-primary">OPERAÇÃO EM TEMPO REAL</p>
          <h2 className="mt-4 text-4xl leading-tight font-semibold tracking-tight">A frota pede atenção.<br />Você já sabe onde.</h2>
          <p className="mt-6 max-w-lg text-base leading-7 text-muted-foreground">Vistorias, não conformidades e saúde dos veículos em uma única operação, com contexto para agir sem esperar o próximo relatório.</p>
        </div>
        <p className="text-xs text-muted-foreground">Gestão de frota, vistorias e manutenção.</p>
      </section>
      <main className="relative flex items-center justify-center p-4 sm:p-8">
        <Button variant="ghost" size="icon" className="absolute top-4 right-4" onClick={toggleTheme} aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}>
          {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden"><span className="flex items-center gap-2 text-lg font-semibold"><Truck className="text-primary" aria-hidden="true" />kxfleet</span></div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
