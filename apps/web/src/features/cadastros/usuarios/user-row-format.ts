import type { Schema } from "../../shared/api";
import { labelOf, MISSING_VALUE, ROLE_LABELS } from "../../shared/labels";
import { summarizeAccess } from "./template-access";

export const USER_STATUS_LABELS = {
  active: "Ativo",
  suspended: "Suspenso",
} as const satisfies Record<string, string>;

/** Rótulo em português da situação do usuário na tela e nas exportações. */
export function userStatusLabel(status: string | null | undefined): string {
  return labelOf(USER_STATUS_LABELS, status);
}

/** Lista de perfis do usuário em português, sem repetir o mesmo perfil. */
export function userRolesLabel(memberships: readonly Pick<Schema["Membership"], "role">[]): string {
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const m of memberships) {
    const label = labelOf(ROLE_LABELS, m.role);
    if (label !== MISSING_VALUE && !seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.length > 0 ? labels.join(", ") : MISSING_VALUE;
}

/** Administradores e gestores sempre enxergam todos os formulários no aplicativo. */
export function hasUnrestrictedTemplateAccess(
  memberships: readonly Pick<Schema["Membership"], "role">[],
): boolean {
  return memberships.some(
    (m) => m.role === "partner_admin" || m.role === "tenant_admin" || m.role === "manager",
  );
}

/** Texto exibido e exportado na coluna "Formulários do app". */
export function userTemplateAccessLabel(
  memberships: readonly Pick<Schema["Membership"], "role">[],
  access: Schema["UserTemplateAccess"] | undefined,
): string {
  const summary = summarizeAccess(access);
  if (summary !== undefined) return summary;
  if (hasUnrestrictedTemplateAccess(memberships)) return "Todos";
  return MISSING_VALUE;
}

export interface MembershipValidationItem {
  role: string;
  scope_type: string;
  scope_id: string;
}

export function validateMembershipsList(memberships: readonly MembershipValidationItem[]): string | null {
  if (memberships.length === 0) {
    return "Adicione pelo menos um perfil de acesso.";
  }
  for (const m of memberships) {
    if (!m.scope_id.trim()) {
      return "Selecione a filial para cada acesso por filial.";
    }
    if (m.role === "partner_admin" && m.scope_type !== "partner") {
      return "O perfil Administrador do parceiro não pode ser atribuído por esta tela.";
    }
  }
  return null;
}

export function validateInviteForm(input: {
  name: string;
  email: string;
  memberships: readonly MembershipValidationItem[];
}): string | null {
  if (!input.name.trim()) {
    return "Informe o nome da pessoa.";
  }
  const email = input.email.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return "Informe um e-mail válido.";
  }
  for (const m of input.memberships) {
    if (m.role === "partner_admin") {
      return "O perfil Administrador do parceiro não pode ser atribuído por esta tela.";
    }
  }
  return validateMembershipsList(input.memberships);
}
