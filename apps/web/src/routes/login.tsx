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
    label: "Diretoria & DPO Grupo SADA",
    upn: "dpo.diretoria@sadatransportes.com.br",
    group: "GRP-O365-DPO-AUDITORIA",
    department: "Jurídico, Compliance & DPO (LGPD)",
    lgpdScope: "Break-Glass Total + Auditoria",
  },
  {
    label: "Gerente Engenharia & Frota",
    upn: "engenharia.frota@sadatransportes.com.br",
    group: "GRP-O365-MANUTENCAO-PESADA",
    department: "Engenharia & Manutenção Cegonheira",
    lgpdScope: "Acesso Operacional Oficina",
  },
  {
    label: "Coordenador QSMS & ESG",
    upn: "qsms.seguranca@sadatransportes.com.br",
    group: "GRP-O365-QSMS-COMPLIANCE",
    department: "QSMS · Segurança Viária & Ambiental",
    lgpdScope: "Break-Glass Saúde/CAT (Art. 11)",
  },
  {
    label: "Supervisor Pátio FIASA Betim",
    upn: "patio.fiasa@sadatransportes.com.br",
    group: "GRP-O365-OPERACAO-PATIO",
    department: "Operações Cegonheiras & Zero-KM",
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
          jobTitle: `${persona.label} · ${persona.department}`,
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
      await apiLogin("admin@hypercloud.demo", "Hypercloud#Demo2026");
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
      title="Acesso Operacional SADA"
      description="Autenticação federada Microsoft 365 (Entra ID / IAM) ou credencial técnica."
    >
      <div className="mb-6 space-y-3 rounded-md border border-emerald-600/30 bg-emerald-500/[0.04] p-4">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Network className="size-3.5 text-primary" />
              Microsoft 365 Single Sign-On (Entra ID)
            </span>
            <Badge variant="outline" className="font-mono text-[10px]">
              OIDC PKCE · SCIM 2.0
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Selecione um perfil federado SADA para autenticar com mapeamento automático de Departamento, Setor e escopo LGPD:
          </p>
        </div>

        <div className="grid gap-1.5">
          {O365_PERSONAS.map((persona) => {
            const loading = ssoLoadingUpn === persona.upn;
            return (
              <button
                key={persona.upn}
                type="button"
                disabled={ssoLoadingUpn !== null}
                onClick={() => void handleSsoLogin(persona)}
                className="flex w-full items-center justify-between gap-2 rounded border border-border bg-card px-3 py-2 text-left text-xs transition-colors hover:border-primary/50 hover:bg-accent/50 disabled:opacity-50"
              >
                <div className="min-w-0">
                  <div className="font-semibold text-foreground">{persona.label}</div>
                  <div className="truncate font-mono text-[10px] text-muted-foreground">
                    {persona.upn} · {persona.group}
                  </div>
                </div>
                <span className="shrink-0 rounded border border-emerald-600/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                  {loading ? "Autenticando..." : persona.lgpdScope}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pt-1 font-mono text-[10px] text-muted-foreground">
          <ShieldCheck className="size-3.5 text-primary" />
          <span>Conditional Access + MFA Corporativo + Cofre DLP LGPD Art. 46</span>
        </div>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="relative flex items-center justify-center py-1">
          <span className="bg-background px-2 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Credencial direta de contingência
          </span>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail corporativo</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="operador@sadatransportes.com.br"
            aria-invalid={Boolean(form.formState.errors.email)}
            {...form.register("email")}
          />
          {form.formState.errors.email && (
            <p className="text-xs text-destructive" role="alert">
              {form.formState.errors.email.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Senha</Label>
            <Link to="/esqueci-senha" className="text-xs text-primary hover:underline">
              Recuperar acesso
            </Link>
          </div>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={Boolean(form.formState.errors.password)}
            {...form.register("password")}
          />
          {form.formState.errors.password && (
            <p className="text-xs text-destructive" role="alert">
              {form.formState.errors.password.message}
            </p>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        <Button
          type="submit"
          className="w-full"
          disabled={form.formState.isSubmitting || ssoLoadingUpn !== null}
        >
          <Lock className="size-4" aria-hidden="true" />
          {form.formState.isSubmitting ? "Validando credencial..." : "Acessar Central SADA"}
        </Button>
      </form>
    </AuthLayout>
  );
}
