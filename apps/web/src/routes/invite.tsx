import { useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, Input, Label, Skeleton } from "ui";
import { UserPlus } from "lucide-react";
import { acceptInvite, authErrorMessage, getInvite } from "../lib/api";
import { AuthLayout } from "./auth-layout";

const schema = z.object({ name: z.string().trim().min(2, "Informe seu nome completo."), password: z.string().min(12, "Use pelo menos 12 caracteres."), confirmation: z.string() }).refine((value) => value.password === value.confirmation, { path: ["confirmation"], message: "As senhas não coincidem." });
type InviteForm = z.infer<typeof schema>;

export function InvitePage({ token }: { token: string }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const invite = useQuery({ queryKey: ["invite", token], queryFn: () => getInvite(token), retry: false, staleTime: Infinity });
  const form = useForm<InviteForm>({ resolver: zodResolver(schema), defaultValues: { name: "", password: "", confirmation: "" } });

  if (invite.isPending) return <AuthLayout title="Carregando convite" description="Estamos validando o link recebido."><Skeleton className="h-56 w-full" /></AuthLayout>;
  if (invite.error || !invite.data) return <AuthLayout title="Convite indisponível" description="Não foi possível validar este link."><EmptyState icon={UserPlus} title="Convite inválido ou expirado" description={authErrorMessage(invite.error)} action={<Button asChild><Link to="/login">Ir para o login</Link></Button>} /></AuthLayout>;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try { await acceptInvite(token, values.name, values.password); queryClient.clear(); await navigate({ to: "/", replace: true }); } catch (reason: unknown) { setError(authErrorMessage(reason)); }
  });
  return (
    <AuthLayout title="Aceitar convite" description={`Você foi convidado para ${invite.data.tenant_name ?? "uma operação no kxfleet"} como ${invite.data.email}. Complete seu cadastro para entrar.`}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <div className="space-y-2"><Label htmlFor="invite-name">Nome completo</Label><Input id="invite-name" autoComplete="name" {...form.register("name")} />{form.formState.errors.name && <p className="text-sm text-destructive">{form.formState.errors.name.message}</p>}</div>
        <div className="space-y-2"><Label htmlFor="invite-password">Senha</Label><Input id="invite-password" type="password" autoComplete="new-password" {...form.register("password")} />{form.formState.errors.password && <p className="text-sm text-destructive">{form.formState.errors.password.message}</p>}</div>
        <div className="space-y-2"><Label htmlFor="invite-confirmation">Confirmar senha</Label><Input id="invite-confirmation" type="password" autoComplete="new-password" {...form.register("confirmation")} />{form.formState.errors.confirmation && <p className="text-sm text-destructive">{form.formState.errors.confirmation.message}</p>}</div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}<Button className="w-full" disabled={form.formState.isSubmitting}>{form.formState.isSubmitting ? "Criando conta…" : "Criar conta e entrar"}</Button>
      </form>
    </AuthLayout>
  );
}
