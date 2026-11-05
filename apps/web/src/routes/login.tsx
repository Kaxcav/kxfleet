import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Input, Label } from "ui";
import { authErrorMessage, login as apiLogin } from "../lib/api";
import { AuthLayout } from "./auth-layout";

const schema = z.object({ email: z.string().trim().email("Informe um e-mail válido."), password: z.string().min(1, "Informe sua senha.") });
type LoginForm = z.infer<typeof schema>;

export function LoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const [error, setError] = useState<string | null>(null);
  const form = useForm<LoginForm>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      await apiLogin(values.email, values.password);
      queryClient.clear();
      const redirect = typeof search.redirect === "string" && search.redirect.startsWith("/") && !search.redirect.startsWith("//") ? search.redirect : "/";
      await navigate({ to: redirect, replace: true });
    } catch (reason: unknown) {
      setError(authErrorMessage(reason));
    }
  });

  return (
    <AuthLayout title="Entrar na sua operação" description="Use seu e-mail e senha para acessar o painel da sua frota.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="space-y-2"><Label htmlFor="email">E-mail</Label><Input id="email" type="email" autoComplete="email" placeholder="voce@empresa.com.br" aria-invalid={!!form.formState.errors.email} {...form.register("email")} />{form.formState.errors.email && <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>}</div>
        <div className="space-y-2"><div className="flex items-center justify-between"><Label htmlFor="password">Senha</Label><Link to="/esqueci-senha" className="text-xs text-primary hover:underline">Esqueci minha senha</Link></div><Input id="password" type="password" autoComplete="current-password" aria-invalid={!!form.formState.errors.password} {...form.register("password")} />{form.formState.errors.password && <p className="text-sm text-destructive">{form.formState.errors.password.message}</p>}</div>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Entrando…" : "Entrar"}</Button>
        <p className="text-center text-xs leading-5 text-muted-foreground">Sua sessão usa cookie protegido e não grava tokens de autenticação no armazenamento do navegador.</p>
      </form>
    </AuthLayout>
  );
}
