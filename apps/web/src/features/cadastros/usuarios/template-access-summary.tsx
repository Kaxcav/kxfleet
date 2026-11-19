import { skipToken, useQuery } from "@tanstack/react-query";
import { useBusinessContext, type Schema } from "../../shared/api";
import { MISSING_VALUE } from "../../shared/labels";
import { templateAccessKey } from "./template-access-dialog";
import { userTemplateAccessLabel } from "./user-row-format";

/**
 * Resumo do acesso a formulários lido do cache da consulta por usuário.
 * Administradores e gestores sempre enxergam "Todos".
 */
export function TemplateAccessSummary({
  userId,
  memberships = [],
}: {
  userId: string;
  memberships?: readonly Pick<Schema["Membership"], "role">[];
}) {
  const { tenantId } = useBusinessContext();
  const cached = useQuery<Schema["UserTemplateAccess"]>({ queryKey: templateAccessKey(tenantId, userId), queryFn: skipToken });
  const text = userTemplateAccessLabel(memberships, cached.data);
  const hasValue = text !== MISSING_VALUE;
  return <span className={hasValue ? "text-sm" : "text-xs text-muted-foreground"} title={hasValue ? undefined : "Abra \"Formulários do app\" para ver o acesso deste usuário"}>{text}</span>;
}
