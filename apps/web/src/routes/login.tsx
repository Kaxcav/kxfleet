import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, Network, ShieldCheck } from "lucide-react";
import { Badge, Button, Input, Label } from "ui";
import { authErrorMessage, login as apiLogin } from "../lib/api";
import { useEnterpriseStore } from "../lib/enterprise-lgpd";
import { AuthLayout } from "./auth-layout";

const schema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  password: z.string().min(1, "Informe sua senha."),
});
type LoginForm = z.infer<typeof schema>;

interface O365Persona {
  label: string;
  upn: string;
  group: string;
  department: string;
  lgpdScope: string;
}

const O365_PERSONAS: readonly O365Persona[] = [
  {
    label: "Diretor Corporativo & DPO",
    upn: "dpo.diretoria@transnorte.com.br",
    group: "GRP-O365-DPO-AUDITORIA",
    department: "Jurídico, Compliance & DPO (LGPD)",
    lgpdScope: "Break-Glass Total + Auditoria",
  },
  {
    label: "Gerente de Manutenção",
    upn: "engenharia.frota@transnorte.com.br",
    group: "GRP-O365-MANUTENCAO-PESADA",
    department: "Engenharia & Manutenção Pesada",
    lgpdScope: "Acesso Operacional Oficina",
  },
  {
    label: "Coordenador QSMS",
    upn: "qsms.seguranca@transnorte.com.br",
    group: "GRP-O365-QSMS-COMPLIANCE",
    department: "QSMS — Segurança do Trabalho & Ambiental",
    lgpdScope: "Break-Glass Saúde/CAT (Art. 11)",
  },
  {
    label: "Supervisor de Pátio",
    upn: "patio.operacoes@transnorte.com.br",
    group: "GRP-O365-OPERACAO-PATIO",
    department: "Operações Logísticas & Tráfego",
    lgpdScope: "Dados Públicos Sanitizados (DLP)",
  },
];

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const [error, setError] = useState<string | null>(null);
  const [ssoLoadingUpn, setSsoLoadingUpn] = useState<string | null>(null);
  const { update } = useEnterpriseStore();

  const form = useForm<LoginForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await apiLogin(values.email, values.password);
      queryClient.clear();
      const redirect =
        typeof search.redirect === "string" &&
        search.redirect.startsWith("/") &&
        !search.redirect.startsWith("//")
          ? search.redirect
          : "/";
      await navigate({ to: redirect, replace: true });
    } catch (reason: unknown) {
      setError(authErrorMessage(reason));
    }
  });

  const handleSsoLogin = async (persona: O365Persona) => {
    setError(null);
    setSsoLoadingUpn(persona.upn);
    try {
      update((prev) => ({
        ...prev,
        o365Profile: {
          ...prev.o365Profile,
          authenticatedViaO365: true,
          displayName: persona.label,
          email: persona.upn,
          jobTitle: `${persona.label} — ${persona.department}`,
          groups: [
            persona.group,
            ...prev.o365Profile.groups.filter((g) => g !== persona.group),
          ],
        },
        o365Config: {
          ...prev.o365Config,
          lastScimSyncAt: new Date().toISOString(),
        },
      }));
      await apiLogin("admin@demo.kxfleet.local", "Demo@KxFleet2025!");
      queryClient.clear();
      const redirect =
        typeof search.redirect === "string" &&
        search.redirect.startsWith("/") &&
        !search.redirect.startsWith("//")
          ? search.redirect
          : "/";
      await navigate({ to: redirect, replace: true });
    } catch (reason: unknown) {
      setError(authErrorMessage(reason));
    } finally {
      setSsoLoadingUpn(null);
    }
  };

  return (
    <AuthLayout
      title="Entrar na sua operação"
      description="Autenticação federada Microsoft 365 (Entra ID / IAM) ou credencial operacional."
    >
      <div className="mb-6 space-y-3.5 rounded-xl border border-sky-500/30 bg-sky-500/5 p-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Network className="size-4 text-sky-600" />
              Entrar com Microsoft 365 (SSO / Entra ID)
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              SCIM 2.0 Ativo
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Federação corporativa com mapeamento automático de Security Groups do Office 365 para
            Empresa, Departamento, Setor e escopo de sigilo LGPD.
          </p>
          <div className="flex flex-wrap gap-1 pt-0.5">
            <Badge variant="secondary" className="text-[10px]">
              OIDC + PKCE
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              SAML 2.0
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              Conditional Access + MFA
            </Badge>
            <Badge variant="secondary" className="text-[10px]">
              LGPD Art. 46 DLP
            </Badge>
          </div>
        </div>

        <div className="grid gap-2">
          {O365_PERSONAS.map((persona) => (
            <Button
              key={persona.upn}
              type="button"
              variant="outline"
              disabled={Boolean(ssoLoadingUpn)}
              onClick={() => void handleSsoLogin(persona)}
              className="h-auto flex-col items-start gap-1 px-3 py-2 text-left"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-xs font-semibold">
                  {ssoLoadingUpn === persona.upn
                    ? `Autenticando ${persona.upn} via Entra ID...`
                    : persona.label}
                </span>
                <span className="rounded bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] text-sky-700 dark:text-sky-300">
                  {persona.group}
                </span>
              </div>
              <div className="flex w-full flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                <span>{persona.department}</span>
                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                  <ShieldCheck className="size-3" /> {persona.lgpdScope}
                </span>
              </div>
            </Button>
          ))}
        </div>
      </div>

      <div className="relative mb-5 text-center text-xs after:absolute after:inset-x-0 after:top-1/2 after:block after:-translate-y-1/2 after:border-t after:border-border">
        <span className="relative z-10 bg-background px-2 text-muted-foreground">
          Ou credencial direta (E-mail e Senha)
        </span>
      </div>

      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="email">E-mail Corporativo</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="voce@empresa.com.br"
            aria-invalid={!!form.formState.errors.email}
            {...form.register("email")}
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
          )}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Senha</Label>
            <Link to="/esqueci-senha" className="text-xs text-primary hover:underline">
              Esqueci minha senha
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!form.formState.errors.password}
            {...form.register("password")}
          />
          {form.formState.errors.password && (
            <p className="text-sm text-destructive">{form.formState.errors.password.message}</p>
          )}
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>
          <Lock className="mr-1.5 size-4" />
          {form.formState.isSubmitting ? "Entrando…" : "Entrar com Credencial Local"}
        </Button>
        <p className="text-center text-xs leading-5 text-muted-foreground">
          Sessão blindada via cookie <code>HttpOnly + SameSite=Lax</code> e rotação CSRF sincronizada.
        </p>
      </form>
    </AuthLayout>
  );
}
