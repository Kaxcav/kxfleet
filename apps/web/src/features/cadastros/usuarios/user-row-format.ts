import type { Schema } from "../../shared/api";
import { labelOf, MISSING_VALUE, ROLE_LABELS } from "../../shared/labels";
import { canAdminAnonymizePerson, canConfirmPersonAnonymize, isAnonymizedPersonName } from "../../shared/lgpd-anonymize";
import { summarizeAccess } from "./template-access";

export const USER_STATUS_LABELS = {
  active: "Ativo",
  suspended: "Suspenso",
} as const satisfies Record<string, string>;

export const INVITE_PENDING_LABEL = "Convite pendente";

/** Verdadeiro enquanto a pessoa convidada ainda não criou a conta e não está suspensa. */
export function isUserInvitePending(
  user: Pick<Schema["User"], "status" | "invite_pending">,
): boolean {
  return user.status === "active" && Boolean(user.invite_pending);
}

/** Motivo exibido nas ações que só valem para quem já criou a conta. */
export const PENDING_INVITE_ACTION_REASON = "Disponível depois que a pessoa criar a conta pelo convite.";

/**
 * Enquanto o convite está pendente, a pessoa ainda não tem vínculo com a empresa: acessos, dados de
 * motorista, formulários e suspensão só passam a valer depois do aceite. Devolve o motivo do bloqueio.
 */
export function pendingInviteActionBlock(
  user: Pick<Schema["User"], "status" | "invite_pending">,
): string | undefined {
  return isUserInvitePending(user) ? PENDING_INVITE_ACTION_REASON : undefined;
}

/** Rótulo em português da situação do usuário na tela e nas exportações. */
export function userStatusLabel(
  status: string | null | undefined,
  invitePending?: boolean | null,
): string {
  if (status === "active" && invitePending) {
    return INVITE_PENDING_LABEL;
  }
  return labelOf(USER_STATUS_LABELS, status);
}

/** Variante visual do selo de situação na tabela e nos cartões. */
export function userStatusBadgeVariant(
  user: Pick<Schema["User"], "status" | "invite_pending">,
): "outline" | "secondary" | "destructive" {
  if (isUserInvitePending(user)) return "outline";
  return user.status === "active" ? "secondary" : "destructive";
}

export interface InviteLinkDialogData {
  inviteUrl: string;
  email: string;
  name?: string;
  resend: boolean;
}

export type InviteOutcome =
  | ({ kind: "dialog" } & InviteLinkDialogData)
  | { kind: "notice"; message: string };

/**
 * Escolhe entre abrir o diálogo com o link para copiar (quando o servidor devolve `invite_url`
 * porque o envio de e-mail não está ligado) ou mostrar o aviso rápido de envio/adição.
 */
export function decideInviteOutcome(
  result: Pick<Schema["InviteUserResult"], "email" | "existing_user" | "invite_url">,
  context: { email: string; name?: string; resend?: boolean },
): InviteOutcome {
  const email = (result.email || context.email).trim();
  const trimmedName = context.name?.trim() || undefined;
  const inviteUrl = result.invite_url?.trim() || undefined;
  const resend = Boolean(context.resend);

  if (inviteUrl) {
    return {
      kind: "dialog",
      inviteUrl,
      email,
      ...(trimmedName !== undefined ? { name: trimmedName } : {}),
      resend,
    };
  }
  if (result.existing_user) {
    return {
      kind: "notice",
      message: `${trimmedName ?? "Usuário"} adicionado à empresa.`,
    };
  }
  if (resend) {
    return {
      kind: "notice",
      message: `Convite reenviado por e-mail para ${email}.`,
    };
  }
  return {
    kind: "notice",
    message: `Convite enviado para ${email}.`,
  };
}

/**
 * Extrai os acessos atuais da pessoa na empresa ativa para o reenvio do convite
 * ("Gerar novo link do convite"), descartando duplicatas e escopos inválidos para a rota.
 */
export function buildResendMemberships(
  memberships: readonly Pick<Schema["Membership"], "role" | "scope_type" | "scope_id" | "tenant_id">[],
  tenantId: string,
): Schema["MembershipInput"][] {
  const cleanTenant = tenantId.trim();
  if (!cleanTenant) return [];
  const seen = new Set<string>();
  const out: Schema["MembershipInput"][] = [];
  for (const m of memberships) {
    if (m.role === "partner_admin") continue;
    if (m.scope_type === "tenant") {
      if (m.scope_id !== cleanTenant) continue;
    } else if (m.scope_type === "unit") {
      if (!m.scope_id.trim()) continue;
      if (m.tenant_id && m.tenant_id !== cleanTenant) continue;
    } else {
      continue;
    }
    const key = `${m.role}:${m.scope_type}:${m.scope_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ role: m.role, scope_type: m.scope_type, scope_id: m.scope_id });
  }
  return out;
}

/** Confere se o usuário casa com o filtro de nome ou e-mail da busca. */
export function matchesUserSearch(
  user: Pick<Schema["User"], "name" | "email">,
  query: string | undefined,
): boolean {
  const q = query?.trim().toLowerCase() ?? "";
  if (!q) return true;
  return user.name.toLowerCase().includes(q) || user.email.toLowerCase().includes(q);
}

/**
 * Registra em memória o usuário real devolvido por `POST /users` junto com os acessos enviados,
 * preservando acessos anteriores da mesma pessoa na empresa quando o convite pendente é renovado.
 */
export function upsertRecentUser(
  current: readonly Schema["UserWithMemberships"][],
  result: Pick<Schema["InviteUserResult"], "invited" | "existing_user" | "user">,
  incomingMemberships: readonly Schema["MembershipInput"][],
  tenantId: string,
): Schema["UserWithMemberships"][] {
  if (!result.user) return [...current];
  const user: Schema["User"] = {
    ...result.user,
    invite_pending: result.user.invite_pending ?? (result.invited && !result.existing_user),
  };
  const previous = current.find((item) => item.user.id === user.id);
  const seen = new Set<string>();
  const memberships: Schema["Membership"][] = [];

  for (const existing of previous?.memberships ?? []) {
    const key = `${existing.role}:${existing.scope_type}:${existing.scope_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    memberships.push(existing);
  }
  for (const m of incomingMemberships) {
    const key = `${m.role}:${m.scope_type}:${m.scope_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    memberships.push({
      id: `${user.id}:${key}`,
      user_id: user.id,
      role: m.role,
      scope_type: m.scope_type,
      scope_id: m.scope_id,
      tenant_id: tenantId,
    });
  }

  return [{ user, memberships }, ...current.filter((item) => item.user.id !== user.id)];
}

/**
 * Combina a lista vinda de `GET /users` com os convites recém-criados na sessão e coloca
 * à vista quem acabou de ser convidado e quem está com convite pendente (no topo da lista).
 */
export function mergeAndOrderUsers(
  fetchedUsers: readonly Schema["UserWithMemberships"][],
  recentInvites: readonly Schema["UserWithMemberships"][],
  options?: { searchQuery?: string; highlightedUserId?: string },
): Schema["UserWithMemberships"][] {
  const recentOrder = new Map<string, number>();
  const recentById = new Map<string, Schema["UserWithMemberships"]>();
  recentInvites.forEach((item, index) => {
    recentOrder.set(item.user.id, index);
    recentById.set(item.user.id, item);
  });

  const seenIds = new Set<string>();
  const merged: Schema["UserWithMemberships"][] = [];

  for (const item of fetchedUsers) {
    if (seenIds.has(item.user.id)) continue;
    seenIds.add(item.user.id);
    const recent = recentById.get(item.user.id);
    if (!recent) {
      merged.push(item);
      continue;
    }
    merged.push({
      ...item,
      user: item.user,
      memberships: item.memberships.length > 0 ? item.memberships : recent.memberships,
    });
  }

  for (const recent of recentInvites) {
    if (seenIds.has(recent.user.id)) continue;
    if (!matchesUserSearch(recent.user, options?.searchQuery)) continue;
    seenIds.add(recent.user.id);
    merged.push(recent);
  }

  const highlightedId = options?.highlightedUserId;
  const highlighted: Schema["UserWithMemberships"][] = [];
  const pending: Schema["UserWithMemberships"][] = [];
  const rest: Schema["UserWithMemberships"][] = [];

  for (const item of merged) {
    if (highlightedId && item.user.id === highlightedId) {
      highlighted.push(item);
    } else if (isUserInvitePending(item.user)) {
      pending.push(item);
    } else {
      rest.push(item);
    }
  }

  pending.sort((a, b) => {
    const orderA = recentOrder.get(a.user.id);
    const orderB = recentOrder.get(b.user.id);
    if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
    if (orderA !== undefined) return -1;
    if (orderB !== undefined) return 1;
    return (
      b.user.created_at.localeCompare(a.user.created_at) ||
      b.user.id.localeCompare(a.user.id)
    );
  });

  return [...highlighted, ...pending, ...rest];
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

/** Informa se a pessoa possui perfil de administrador (da empresa ou do parceiro). */
export function isAdminRole(
  memberships: readonly Pick<Schema["Membership"], "role">[],
): boolean {
  return memberships.some((m) => m.role === "partner_admin" || m.role === "tenant_admin");
}

/**
 * A permissão individual "Ver dados protegidos" pode ser concedida ou retirada pelo administrador
 * apenas para pessoas com perfil Gestor ou Somente leitura (consulta) que não sejam administradoras.
 */
export function canGrantRevealConfidential(
  memberships: readonly Pick<Schema["Membership"], "role">[],
): boolean {
  if (isAdminRole(memberships)) return false;
  return memberships.some((m) => m.role === "manager" || m.role === "viewer");
}

/** Valor efetivo de can_reveal_confidential enviado ao salvar acessos da pessoa na empresa. */
export function effectiveCanRevealConfidential(
  memberships: readonly Pick<Schema["Membership"], "role">[],
  granted: boolean,
): boolean {
  return canGrantRevealConfidential(memberships) && Boolean(granted);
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

/** Confere se o administrador pode anonimizar este usuário na tela de Usuários. */
export function canAnonymizeUser(
  user: Pick<Schema["User"], "name">,
  isAdmin: boolean,
): boolean {
  return canAdminAnonymizePerson({ isAdmin, name: user.name });
}

/** Confere se a digitação do nome do usuário habilita a confirmação de anonimização. */
export function canConfirmUserAnonymize(typedName: string, userName: string, pending = false): boolean {
  return canConfirmPersonAnonymize({ typedName, expectedName: userName, pending });
}

export { isAnonymizedPersonName };
