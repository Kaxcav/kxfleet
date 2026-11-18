import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, Input, Label, Skeleton } from "ui";
import { UserPlus } from "lucide-react";
import { acceptInvite, authErrorMessage, getInvite } from "../lib/api";
import { PasswordInput } from "../features/shared/password-input";
import { AuthLayout } from "./auth-layout";

const schema = z.object({ name: z.string().trim().min(2, "Informe seu nome completo."), password: z.string().min(12, "Use pelo menos 12 caracteres."), confirmation: z.string() }).refine((value) => value.password === value.confirmation, { path: ["confirmation"], message: "As senhas não coincidem." });
type InviteForm = z.infer<typeof schema>;

export function InvitePage({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => getInvite(token), retry: false, staleTime: Infinity });
  const form = useForm<InviteForm>({ resolver: zodResolver(schema), defaultValues: { name: "", password: "", confirmation: "" } });

  if (invite.isPending) return <AuthLayout title="Abrindo o convite" description="Estamos conferindo o link que você recebeu."><Skeleton className="h-56 w-full" /></AuthLayout>;
  if (invite.error || !invite.data) {
    return (
      <AuthLayout title="Convite indisponível" description="Não foi possível abrir este link.">
        <EmptyState icon={UserPlus} title="Convite inválido ou expirado" description="Este convite não vale mais. Peça um novo convite a quem administra o sistema na sua empresa." action={<Button asChild><Link to="/login">Ir para o login</Link></Button>} />
      </AuthLayout>
    );
  }

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try { await acceptInvite(token, values.name, values.password); queryClient.clear(); await navigate({ to: "/", replace: true }); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
  });
  const errors = form.formState.errors;
  const company = invite.data.tenant_name;
  return (
    <AuthLayout
      title="Aceitar convite"
      description={`${company ? `Você foi convidado para usar o HyperFleet na empresa ${company}` : "Você foi convidado para usar o HyperFleet"}, com o e-mail ${invite.data.email}. Complete seu cadastro para entrar.`}
    >
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="invite-name">Nome completo</Label>
          <Input id="invite-name" autoComplete="name" {...form.register("name")} />
          {errors.name && <p role="alert" className="text-sm text-destructive">{errors.name.message}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-password">Senha</Label>
          <PasswordInput id="invite-password" autoComplete="new-password" aria-describedby="invite-password-help" {...form.register("password")} />
          <p id="invite-password-help" className="text-xs text-muted-foreground">Mínimo de 12 caracteres. Use uma frase fácil de lembrar.</p>
          {errors.password && <p role="alert" className="text-sm text-destructive">{errors.password.message}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="invite-confirmation">Confirmar senha</Label>
          <PasswordInput id="invite-confirmation" autoComplete="new-password" {...form.register("confirmation")} />
          {errors.confirmation && <p role="alert" className="text-sm text-destructive">{errors.confirmation.message}</p>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Criando conta…" : "Criar conta e entrar"}</Button>
      </form>
    </AuthLayout>
  );
}
