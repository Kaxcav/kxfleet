import { useEffect, useRef, type ReactNode } from "react";
import { CheckCircle2, CircleAlert, Clock, Link2Off, Lock } from "lucide-react";
import { applyBranding, type Theme } from "../../../lib/branding";
import type { LinkView } from "./link-state";
import type { PublicCompany } from "./types";
import { useSystemTheme } from "./use-system-theme";

/** Casca da tela pública: sem menu e sem login; cor e nome da empresa; tema claro/escuro do sistema. */
export function FillShell({ company, children }: { company?: PublicCompany; children: ReactNode }) {
  const theme = useSystemTheme();
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rootRef.current) applyBranding({ name: company?.name ?? "", primary_oklch: company?.primary_oklch, primary_dark_oklch: company?.primary_dark_oklch }, rootRef.current, theme satisfies Theme);
  }, [company?.name, company?.primary_oklch, company?.primary_dark_oklch, theme]);
  return <div ref={rootRef} className="min-h-dvh bg-muted/40 text-foreground">
    <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-3 pb-4 pt-3 sm:px-6 sm:pt-6">
      {company ? <CompanyHeader company={company} /> : null}
      {children}
    </div>
  </div>;
}

function CompanyHeader({ company }: { company: PublicCompany }) {
  return <header className="mb-3 flex items-center gap-3">
    {company.logo_url ? <img src={company.logo_url} alt="" referrerPolicy="no-referrer" className="h-10 w-auto max-w-32 object-contain" /> : null}
    <p className="text-base font-semibold">{company.name}</p>
  </header>;
}

/** Cartão central. */
export function FillCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border bg-card p-4 shadow-sm sm:p-6 ${className}`}>{children}</section>;
}

type Tone = "ok" | "warn" | "neutral";

const TONE_ICON: Record<Tone, typeof CheckCircle2> = { ok: CheckCircle2, warn: Clock, neutral: Link2Off };

/** Tela simples de uma mensagem (link já respondido, vencido, cancelado, desligado, inválido). */
export function MessageScreen({ title, message, tone = "neutral", action, role = "status" }: {
  title: string; message: string; tone?: Tone; action?: ReactNode; role?: "status" | "alert";
}) {
  const Icon = TONE_ICON[tone];
  return <FillCard className="my-auto text-center">
    <div role={role}>
      <Icon className={`mx-auto size-14 ${tone === "ok" ? "text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />
      <h1 className="mt-4 text-2xl font-semibold leading-tight">{title}</h1>
      <p className="mx-auto mt-3 max-w-md whitespace-pre-line text-base leading-relaxed text-muted-foreground">{message}</p>
    </div>
    {action ? <div className="mt-6 flex justify-center">{action}</div> : null}
  </FillCard>;
}

export function LoadingScreen() {
  return <FillCard className="my-auto text-center" >
    <div role="status" aria-live="polite" className="py-8 text-lg text-muted-foreground">Abrindo o formulário…</div>
  </FillCard>;
}

export function TerminalScreen({ view }: { view: Extract<LinkView, { kind: "terminal" }> }) {
  return <MessageScreen title={view.title} message={view.message} tone={view.situation === "answered" ? "ok" : "neutral"} />;
}

export function SecureNote({ subject = "este formulário" }: { subject?: string }) {
  return <p className="mt-4 flex items-center justify-center gap-1 text-xs text-muted-foreground"><Lock className="size-3.5" aria-hidden="true" />Este link serve só para responder {subject}.</p>;
}

/** Aviso de erro lido por leitor de tela. */
export function ErrorNote({ id, children }: { id?: string; children: ReactNode }) {
  return <p id={id} role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-base text-destructive">
    <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" /><span className="whitespace-pre-line">{children}</span>
  </p>;
}

/** Classe dos botões grandes (alvo de toque confortável no celular). */
export const BIG_BUTTON = "h-14 px-6 text-base font-semibold";
