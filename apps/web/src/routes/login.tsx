import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input, Label } from "ui";
import { authErrorMessage, checkEntraStart, login as apiLogin } from "../lib/api";
import { PasswordInput } from "../features/shared/password-input";
import { AuthLayout } from "./auth-layout";

const schema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  password: z.string().min(1, "Informe sua senha."),
});
type LoginForm = z.infer<typeof schema>;

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const [orgSlug, setOrgSlug] = useState(typeof search.tenant === "string" ? search.tenant : "");
  const [error, setError] = useState<string | null>(null);
  const [ssoError, setSsoError] = useState<string | null>(null);
  const [ssoChecking, setSsoChecking] = useState(false);

  const form = useForm<LoginForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    setSsoError(null);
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

  const startMicrosoft = async () => {
    const slug = orgSlug.trim();
    if (slug === "" || ssoChecking) return;
    setError(null);
    setSsoError(null);
    setSsoChecking(true);
    const result = await checkEntraStart(slug);
    if (result.ok) {
      window.location.assign(result.redirectUrl);
      return;
    }
    setSsoError(result.message);
    setSsoChecking(false);
  };

  return (
    <AuthLayout title="Acessar o HyperFleet" description="Entre com o e-mail e a senha da sua conta.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="voce@empresa.com.br"
            aria-invalid={Boolean(form.formState.errors.email)}
            {...form.register("email")}
          />
          {form.formState.errors.email && (
            <p className="text-sm text-destructive" role="alert">{form.formState.errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Senha</Label>
            <Link to="/esqueci-senha" className="text-sm text-primary hover:underline">Esqueci minha senha</Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            aria-invalid={Boolean(form.formState.errors.password)}
            {...form.register("password")}
          />
          {form.formState.errors.password && (
            <p className="text-sm text-destructive" role="alert">{form.formState.errors.password.message}</p>
          )}
        </div>

        {error && (
          <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <Button type="submit" className="w-full" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? "Entrando..." : "Entrar"}
        </Button>
      </form>

      <div className="relative my-6">
        <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-border" /></div>
        <div className="relative flex justify-center text-xs"><span className="bg-background px-2 text-muted-foreground">ou</span></div>
      </div>

      <details className="rounded-lg border bg-card px-4 py-3">
        <summary className="cursor-pointer text-sm font-medium">Entrar com a conta Microsoft</summary>
        <div className="mt-3 space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sso-org">Código da empresa (só para entrar com Microsoft)</Label>
            <Input
              id="sso-org"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="Ex.: minha-transportadora"
              value={orgSlug}
              aria-invalid={Boolean(ssoError)}
              onChange={(e) => {
                setOrgSlug(e.target.value);
                if (ssoError) setSsoError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); void startMicrosoft(); }
              }}
            />
          </div>
          {ssoError && (
            <div role="alert" className="rounded border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {ssoError}
            </div>
          )}
          <Button type="button" variant="outline" className="w-full" disabled={orgSlug.trim() === "" || ssoChecking} onClick={() => void startMicrosoft()}>
            {ssoChecking ? "Verificando..." : "Entrar com a conta Microsoft"}
          </Button>
        </div>
      </details>
    </AuthLayout>
  );
}
