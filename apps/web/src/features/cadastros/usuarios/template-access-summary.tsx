import { useQuery } from "@tanstack/react-query";
import { useBusinessContext, type Schema } from "../../shared/api";
import { summarizeAccess } from "./template-access";
import { templateAccessKey } from "./template-access-dialog";

/**
 * Resumo do acesso a formulários lido só do cache (enabled: false): não dispara chamada por linha.
 * Aparece depois que o painel "Formulários no aplicativo" carregou ou salvou o acesso do usuário.
 */
export function TemplateAccessSummary({ userId }: { userId: string }) {
  const { tenantId } = useBusinessContext();
  const cached = useQuery<Schema["UserTemplateAccess"]>({ queryKey: templateAccessKey(tenantId, userId), enabled: false });
  const text = summarizeAccess(cached.data);
  return <span className={text ? "text-sm" : "text-xs text-muted-foreground"} title={text ? undefined : "Abra \"Formulários\" para ver o acesso deste usuário"}>{text ?? "—"}</span>;
}
