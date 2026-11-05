import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useSearch } from "@tanstack/react-router";
import { Button, Input, Label } from "ui";
import { authErrorMessage, forgotPassword, resetPassword } from "../lib/api";
import { AuthLayout } from "./auth-layout";

const emailSchema = z.object({ email: z.string().trim().email("Informe um e-mail válido.") });
const resetSchema = z.object({ password: z.string().min(12, "Use pelo menos 12 caracteres."), confirmation: z.string() }).refine((value) => value.password === value.confirmation, { path: ["confirmation"], message: "As senhas não coincidem." });
type EmailForm = z.infer<typeof emailSchema>;
type ResetForm = z.infer<typeof resetSchema>;

export function ForgotPage() {
  const search = useSearch({ strict: false });
  const token = typeof search.token === "string" ? search.token : undefined;
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailForm = useForm<EmailForm>({ resolver: zodResolver(emailSchema), defaultValues: { email: "" } });
  const resetForm = useForm<ResetForm>({ resolver: zodResolver(resetSchema), defaultValues: { password: "", confirmation: "" } });

  if (token) {
    const submit = resetForm.handleSubmit(async (values) => {
      setError(null);
      try { await resetPassword(token, values.password); setSuccess(true); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
    });
    return <AuthLayout title="Criar nova senha" description="Escolha uma senha longa e exclusiva para proteger sua conta.">{success ? <div className="rounded-lg border bg-card p-5"><p className="text-sm">Senha redefinida com sucesso.</p><Button asChild className="mt-5 w-full"><Link to="/login">Voltar para entrar</Link></Button></div> : <form onSubmit={submit} className="space-y-5" noValidate><PasswordFields form={resetForm} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={resetForm.formState.isSubmitting}>Redefinir senha</Button></form>}</AuthLayout>;
  }

  const submit = emailForm.handleSubmit(async (values) => {
    setError(null);
    try { await forgotPassword(values.email); setSuccess(true); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
  });
  return (
    <AuthLayout title="Recuperar acesso" description="Informe seu e-mail. Se houver uma conta elegível, enviaremos as instruções de recuperação.">
      {success ? <div className="rounded-lg border bg-card p-5"><h2 className="font-medium">Verifique seu e-mail</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">Se o endereço estiver cadastrado, as instruções chegarão em alguns minutos. O link é válido por 1 hora.</p><Button asChild variant="outline" className="mt-5 w-full"><Link to="/login">Voltar para entrar</Link></Button></div> : <form onSubmit={submit} className="space-y-5" noValidate><div className="space-y-2"><Label htmlFor="recovery-email">E-mail</Label><Input id="recovery-email" type="email" autoComplete="email" {...emailForm.register("email")} />{emailForm.formState.errors.email && <p className="text-sm text-destructive">{emailForm.formState.errors.email.message}</p>}</div>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={emailForm.formState.isSubmitting}>{emailForm.formState.isSubmitting ? "Solicitando…" : "Enviar instruções"}</Button><Button asChild variant="ghost" className="w-full"><Link to="/login">Voltar para entrar</Link></Button></form>}
    </AuthLayout>
  );
}

function PasswordFields({ form }: { form: ReturnType<typeof useForm<ResetForm>> }) {
  return <><div className="space-y-2"><Label htmlFor="new-password">Nova senha</Label><Input id="new-password" type="password" autoComplete="new-password" {...form.register("password")} />{form.formState.errors.password && <p className="text-sm text-destructive">{form.formState.errors.password.message}</p>}</div><div className="space-y-2"><Label htmlFor="confirm-password">Confirmar senha</Label><Input id="confirm-password" type="password" autoComplete="new-password" {...form.register("confirmation")} />{form.formState.errors.confirmation && <p className="text-sm text-destructive">{form.formState.errors.confirmation.message}</p>}</div></>;
}
