import { useMutation } from "@tanstack/react-query";
import { Download, Mail } from "lucide-react";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "ui";
import { forgotPassword, type Bootstrap } from "../../lib/api";
import { ROLE_LABELS, labelOf } from "../../features/shared/labels";
import { notify } from "../../features/shared/notify";
import { downloadMyData, ME_EXPORT_DESCRIPTION } from "./me-export";

/** Perfis do usuário sem repetir (ex.: o mesmo perfil em duas filiais). */
export function roleNames(memberships: Bootstrap["memberships"]): string[] {
  const names = (memberships ?? []).map((membership) => labelOf(ROLE_LABELS, membership.role));
  return [...new Set(names)];
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words">{value}</dd>
    </div>
  );
}

/**
 * "Editar perfil": o sistema ainda não permite trocar nome ou e-mail pela tela (só um administrador faz isso).
 * O que o usuário pode fazer sozinho é pedir o link para criar uma nova senha.
 */
export function ProfileDialog({ open, onOpenChange, bootstrap }: { open: boolean; onOpenChange(open: boolean): void; bootstrap: Bootstrap }) {
  const { user } = bootstrap;
  const roles = roleNames(bootstrap.memberships);
  const resetLink = useMutation({
    mutationFn: () => forgotPassword(user.email),
    onSuccess: () => notify.success(`Enviamos o link para ${user.email}. Ele vale por 1 hora.`),
    onError: (error) => notify.error(error, "Não foi possível enviar o link agora. Tente de novo em instantes."),
  });
  const exportMyData = useMutation({
    mutationFn: () => downloadMyData(),
    onSuccess: (filename) => notify.success(`Arquivo ${filename} baixado. ${ME_EXPORT_DESCRIPTION}`),
    onError: (error) => notify.error(error, "Não foi possível baixar os seus dados agora."),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editar perfil</DialogTitle>
          <DialogDescription>Seus dados de acesso. Para mudar nome ou e-mail, peça a um administrador da sua empresa.</DialogDescription>
        </DialogHeader>
        <dl className="space-y-3">
          <Field label="Nome" value={user.name} />
          <Field label="E-mail" value={user.email} />
          <Field label="Empresa" value={bootstrap.active_tenant.branding?.name ?? bootstrap.active_tenant.name} />
          <Field label={roles.length > 1 ? "Perfis" : "Perfil"} value={roles.length > 0 ? roles.join(", ") : "--"} />
        </dl>
        <div className="rounded-lg border bg-muted/30 p-3">
          <p className="text-sm font-medium">Senha</p>
          <p className="mt-1 text-xs text-muted-foreground">Para criar uma senha nova, enviamos um link para o seu e-mail.</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" disabled={resetLink.isPending} onClick={() => resetLink.mutate()}>
            <Mail aria-hidden="true" />
            {resetLink.isPending ? "Enviando…" : "Enviar link para nova senha"}
          </Button>
        </div>
        <div className="rounded-lg border bg-muted/30 p-3">
          <p className="text-sm font-medium">Meus dados</p>
          <p className="mt-1 text-xs text-muted-foreground">{ME_EXPORT_DESCRIPTION}</p>
          <Button type="button" variant="outline" size="sm" className="mt-3" disabled={exportMyData.isPending} onClick={() => exportMyData.mutate()}>
            <Download aria-hidden="true" />
            {exportMyData.isPending ? "Baixando dados…" : "Baixar meus dados"}
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>Fechar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
