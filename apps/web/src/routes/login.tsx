import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { Button, Input, Label } from "ui";
import { apiBaseUrl, authErrorMessage, login as apiLogin } from "../lib/api";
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

  return (
    <AuthLayout
      title="Acessar o KxFleet"
      description="Entre com suas credenciais corporativas para acessar o painel."
    >
      <div className="space-y-4">
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="sso-org">Organização</Label>
            <Input
              id="sso-org"
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="slug-da-empresa"
              value={orgSlug}
              onChange={(e) => setOrgSlug(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && orgSlug.trim() !== "") {
                  e.preventDefault();
                  window.location.href = `${apiBaseUrl()}/auth/entra/start?tenant=${encodeURIComponent(orgSlug.trim())}`;
                }
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            className="w-full"
            disabled={orgSlug.trim() === ""}
            onClick={() => {
              window.location.href = `${apiBaseUrl()}/auth/entra/start?tenant=${encodeURIComponent(orgSlug.trim())}`;
            }}
          >
            Entrar com Microsoft 365
          </Button>
        </div>

        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-background px-2 text-muted-foreground">ou</span>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="email">E-mail corporativo</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="voce@empresa.com.br"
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
          disabled={form.formState.isSubmitting}
        >
          <Lock className="size-4" aria-hidden="true" />
          {form.formState.isSubmitting ? "Validando credencial..." : "Entrar"}
        </Button>
      </form>
      </div>
    </AuthLayout>
  );
}
