import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useSearch } from "@tanstack/react-router";
import { Button, Input, Label } from "ui";
import { authErrorMessage, forgotPassword, resetPassword } from "../lib/api";
import { PasswordInput } from "../features/shared/password-input";
import { AuthLayout } from "./auth-layout";

const emailSchema = z.object({ email: z.string().trim().email("Informe um e-mail válido.") });
const resetSchema = z.object({ password: z.string().min(12, "Use pelo menos 12 caracteres."), confirmation: z.string() }).refine((value) => value.password === value.confirmation, { path: ["confirmation"], message: "As senhas não coincidem." });
type EmailForm = z.infer<typeof emailSchema>;
type ResetForm = z.infer<typeof resetSchema>;

function ResetPasswordView({ token }: { token: string }) {
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<ResetForm>({ resolver: zodResolver(resetSchema), defaultValues: { password: "", confirmation: "" } });
  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try { await resetPassword(token, values.password); setSuccess(true); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
  });
  const errors = form.formState.errors;
  return (
    <AuthLayout title="Criar nova senha" description="Escolha uma senha que você consiga lembrar. Mínimo de 12 caracteres.">
      {success ? (
        <div className="rounded-lg border bg-card p-5">
          <p className="text-sm">Pronto! Sua senha foi alterada. Entre com a nova senha.</p>
          <Button asChild className="mt-5 w-full"><Link to="/login">Ir para o login</Link></Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="space-y-2">
            <Label htmlFor="new-password">Nova senha</Label>
            <PasswordInput id="new-password" autoComplete="new-password" aria-describedby="new-password-help" {...form.register("password")} />
            <p id="new-password-help" className="text-xs text-muted-foreground">Mínimo de 12 caracteres.</p>
            {errors.password && <p role="alert" className="text-sm text-destructive">{errors.password.message}</p>}
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirmar senha</Label>
            <PasswordInput id="confirm-password" autoComplete="new-password" {...form.register("confirmation")} />
            {errors.confirmation && <p role="alert" className="text-sm text-destructive">{errors.confirmation.message}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Salvando…" : "Salvar nova senha"}</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ForgotPage() {
  const search = useSearch({ strict: false });
  const token = typeof search.token === "string" ? search.token : undefined;
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useForm<EmailForm>({ resolver: zodResolver(emailSchema), defaultValues: { email: "" } });

  if (token) return <ResetPasswordView token={token} />;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try { await forgotPassword(values.email); setSentTo(values.email); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
  });
  const resend = async () => {
    if (!sentTo) return;
    setResending(true);
    setError(null);
    try { await forgotPassword(sentTo); } catch (reason: unknown) { setError(authErrorMessage(reason)); } finally { setResending(false); }
  };

  return (
    <AuthLayout title="Esqueci minha senha" description="Informe seu e-mail. Se ele estiver cadastrado, enviaremos um link para criar uma nova senha.">
      {sentTo ? (
        <div className="rounded-lg border bg-card p-5">
          <h2 className="font-medium">Verifique seu e-mail</h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">Se o endereço estiver cadastrado, o link chega em alguns minutos e vale por 1 hora. Não chegou? Veja a caixa de spam ou peça um novo link em alguns minutos.</p>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
          <Button type="button" variant="outline" className="mt-5 w-full" disabled={resending} onClick={() => void resend()}>{resending ? "Enviando…" : "Enviar de novo"}</Button>
          <Button asChild variant="ghost" className="mt-2 w-full"><Link to="/login">Voltar para entrar</Link></Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="space-y-2">
            <Label htmlFor="recovery-email">E-mail</Label>
            <Input id="recovery-email" type="email" autoComplete="email" {...form.register("email")} />
            {form.formState.errors.email && <p role="alert" className="text-sm text-destructive">{form.formState.errors.email.message}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Enviando…" : "Enviar link"}</Button>
          <Button asChild variant="ghost" className="w-full"><Link to="/login">Voltar para entrar</Link></Button>
        </form>
      )}
    </AuthLayout>
  );
}
