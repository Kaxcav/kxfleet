import { Alert, AlertDescription } from "ui";
import { useOsAccess } from "../../modulos/os/os-data";
import { PageHeader, PageSkeleton } from "../../shared/states";
import { ApprovalSection } from "./approval-section";

/** Manutenção Externa: níveis de aprovação do orçamento das oficinas externas. */
export function ExternalMaintenancePage() {
  const access = useOsAccess();
  if (access.loading) return <PageSkeleton cards={1} />;
  return (
    <div className="space-y-8">
      <PageHeader title="Manutenção Externa" description="Defina quem aprova os orçamentos das oficinas externas." />
      {!access.isAdmin ? (
        <Alert><AlertDescription>Só o administrador da empresa pode alterar estas configurações. Você pode consultar o que está definido.</AlertDescription></Alert>
      ) : null}
      <ApprovalSection
        flow="external-maintenance"
        canEdit={access.isAdmin}
        intro="Configure os contatos aprovadores de cada nível. O Nível 1 corresponde à fase de Regulação. É possível adicionar até 6 níveis no total."
      />
    </div>
  );
}
