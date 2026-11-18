import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { Alert, AlertDescription, Button, Checkbox, Input, Label } from "ui";
import { setupApi, type Buyer } from "../../../lib/ops/setup-api";
import { useOsAccess } from "../../modulos/os/os-data";
import { notify } from "../../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../../shared/states";
import { ApprovalSection } from "./approval-section";
import { reportSetupError } from "./report-error";

const KEY = ["setup-buyers"] as const;
const blankBuyer = (): Buyer => ({ name: "", email: "", code: "", notify: true });

/** Compradores que podem assumir cotações e são enviados nas integrações. */
function BuyersSection({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: setupApi.buyers });
  const [draft, setBuyers] = useState<Buyer[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const buyers = draft ?? query.data?.items ?? [];

  const save = useMutation({
    mutationFn: () => setupApi.saveBuyers(buyers),
    onSuccess: (result) => { queryClient.setQueryData(KEY, result); setBuyers(null); notify.success("Configuração salva com sucesso!"); },
    onError: (error) => reportSetupError(error, "Erro ao salvar configuração. Tente novamente."),
  });
  const update = (index: number, changes: Partial<Buyer>) => setBuyers(buyers.map((buyer, i) => (i === index ? { ...buyer, ...changes } : buyer)));

  const submit = () => {
    const emails = new Set<string>();
    const codes = new Set<string>();
    for (const buyer of buyers) {
      if (buyer.name.trim() === "" || buyer.email.trim() === "") { setProblem("Preencha o nome e o e-mail de cada comprador."); return; }
      const email = buyer.email.trim().toLowerCase();
      const code = buyer.code.trim().toLowerCase();
      if (emails.has(email) || (code !== "" && codes.has(code))) { setProblem("E-mail ou código já utilizado em outra linha."); return; }
      emails.add(email);
      if (code !== "") codes.add(code);
    }
    setProblem(null);
    save.mutate();
  };

  if (query.isPending) return <p className="text-sm text-muted-foreground">Carregando compradores…</p>;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <section className="space-y-4" aria-labelledby="compradores">
      <div>
        <h2 id="compradores" className="text-lg font-semibold">Definir Compradores</h2>
        <p className="text-sm text-muted-foreground">Compradores que podem assumir cotações e são enviados nas integrações.</p>
      </div>
      {buyers.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum comprador cadastrado</p> : (
        <div className="space-y-2">
          <div className="hidden grid-cols-[1fr_1fr_10rem_9rem_2.5rem] gap-2 text-xs font-medium uppercase text-muted-foreground md:grid">
            <span>Nome</span><span>E-mail</span><span>Código</span><span>Habilitar notificação</span><span />
          </div>
          {buyers.map((buyer, index) => (
            <div key={index} className="grid gap-2 md:grid-cols-[1fr_1fr_10rem_9rem_2.5rem] md:items-center">
              <div><Label htmlFor={`b${index}-nome`} className="sr-only">Nome</Label><Input id={`b${index}-nome`} value={buyer.name} disabled={!canEdit} placeholder="Nome do comprador" onChange={(event) => update(index, { name: event.target.value })} /></div>
              <div><Label htmlFor={`b${index}-email`} className="sr-only">E-mail</Label><Input id={`b${index}-email`} type="email" value={buyer.email} disabled={!canEdit} placeholder="email@empresa.com" onChange={(event) => update(index, { email: event.target.value })} /></div>
              <div><Label htmlFor={`b${index}-code`} className="sr-only">Código</Label><Input id={`b${index}-code`} value={buyer.code} disabled={!canEdit} placeholder="Código de integração" onChange={(event) => update(index, { code: event.target.value })} /></div>
              <div className="flex items-center gap-2">
                <Checkbox id={`b${index}-notify`} checked={buyer.notify} disabled={!canEdit} onCheckedChange={(checked) => update(index, { notify: checked === true })} />
                <Label htmlFor={`b${index}-notify`} className="text-sm font-normal">Notificar</Label>
              </div>
              {canEdit ? (
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remover o comprador ${buyer.name || index + 1}`} onClick={() => setBuyers(buyers.filter((_, i) => i !== index))}><Trash2 className="size-4" aria-hidden="true" /></Button>
              ) : <span />}
            </div>
          ))}
        </div>
      )}
      {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
      {canEdit ? (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => setBuyers([...buyers, blankBuyer()])}><Plus className="size-4" aria-hidden="true" />Adicionar Comprador</Button>
          <Button type="button" disabled={save.isPending} onClick={submit}>{save.isPending ? "Salvando…" : "Salvar compradores"}</Button>
        </div>
      ) : null}
    </section>
  );
}

/** Aquisição de Peças: níveis de aprovação com contatos e compradores. */
export function AcquisitionSetupPage() {
  const access = useOsAccess();
  if (access.loading) return <PageSkeleton cards={2} />;
  return (
    <div className="space-y-8">
      <PageHeader title="Aquisição de Peças" description="Configure os aprovadores e os compradores do seu processo de aquisição de peças." />
      {!access.isAdmin ? (
        <Alert><AlertDescription>Só o administrador da empresa pode alterar estas configurações. Você pode consultar o que está definido.</AlertDescription></Alert>
      ) : null}
      <ApprovalSection flow="acquisition" canEdit={access.isAdmin} intro="Configure os níveis e contatos aprovadores para o processo de aquisição" />
      <BuyersSection canEdit={access.isAdmin} />
    </div>
  );
}
