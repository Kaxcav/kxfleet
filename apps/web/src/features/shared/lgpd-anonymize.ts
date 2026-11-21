import type { Bootstrap } from "../../lib/api";
import { requestOpsStrict } from "../../lib/ops-api";
import { typedWordMatches } from "./confirm-rules";
import { MISSING_VALUE } from "./labels";

export const ANONYMIZED_PERSON_PREFIX = "Pessoa anonimizada ";

export const DRIVER_ANONYMIZE_DESCRIPTION =
  "Troca o nome por \"Pessoa anonimizada\" + código curto e apaga e-mail, telefones, WhatsApp, endereço, CPF, RG, número e arquivos da CNH. Checklists, O.S. e não conformidades continuam apontando para a pessoa anonimizada. Fotos e assinaturas de checklists não são apagadas por esta ação — seguem o prazo de guarda da empresa.";

export const USER_ANONYMIZE_DESCRIPTION =
  "Troca o nome por \"Pessoa anonimizada\" + código curto, apaga e-mail, senha, dados e documento de motorista, vínculos e aparelhos, e desativa a conta. Checklists, O.S. e não conformidades continuam apontando para a pessoa anonimizada. Fotos e assinaturas de checklists não são apagadas por esta ação — seguem o prazo de guarda da empresa.";

export const LINK_RESPONDER_ANONYMIZE_DESCRIPTION =
  "Troca o nome de quem respondeu nos checklists e links da mesma pessoa por \"Pessoa anonimizada\" + código curto e apaga e-mail e telefone. O checklist, as respostas, as O.S. e as não conformidades continuam no sistema. Fotos e assinaturas do checklist não são apagadas por esta ação — seguem o prazo de guarda da empresa.";

/** Indica se o nome já foi substituído por `"Pessoa anonimizada <8 caracteres hexadecimais>"`. */
export function isAnonymizedPersonName(name: string | null | undefined): boolean {
  const trimmed = name?.trim() ?? "";
  if (!trimmed.startsWith(ANONYMIZED_PERSON_PREFIX)) return false;
  const code = trimmed.slice(ANONYMIZED_PERSON_PREFIX.length);
  return /^[0-9A-Fa-f]{8}$/.test(code);
}

/** Gera o rótulo `"Pessoa anonimizada <código curto>"` a partir do identificador. */
export function anonymizedPersonName(id: string): string {
  const compact = id.replaceAll("-", "").toUpperCase();
  const code = (compact.length >= 8 ? compact.slice(-8) : compact.padStart(8, "0")).slice(-8);
  return `${ANONYMIZED_PERSON_PREFIX}${code}`;
}

/** Confere se o perfil logado é administrador da empresa ativa (ou do parceiro). */
export function isTenantAdmin(
  bootstrap: Pick<Bootstrap, "permissions" | "memberships" | "active_tenant"> | null | undefined,
): boolean {
  if (!bootstrap) return false;
  if (bootstrap.permissions?.includes("*")) return true;
  const activeTenantId = bootstrap.active_tenant?.id;
  return (bootstrap.memberships ?? []).some(
    (membership) =>
      membership.role === "partner_admin" ||
      (membership.role === "tenant_admin" &&
        membership.scope_type === "tenant" &&
        (!activeTenantId || membership.scope_id === activeTenantId)),
  );
}

/** Confere se o administrador pode iniciar a anonimização de uma pessoa (nome preenchido e ainda não anonimizada). */
export function canAdminAnonymizePerson(input: {
  isAdmin: boolean;
  name: string | null | undefined;
}): boolean {
  if (!input.isAdmin) return false;
  const trimmed = input.name?.trim() ?? "";
  if (!trimmed || trimmed === MISSING_VALUE) return false;
  return !isAnonymizedPersonName(trimmed);
}

/** Confere se a digitação do nome na janela de confirmação habilita o botão de anonimizar. */
export function canConfirmPersonAnonymize(input: {
  typedName: string;
  expectedName: string | null | undefined;
  pending?: boolean;
}): boolean {
  if (input.pending) return false;
  const expected = input.expectedName?.trim() ?? "";
  if (!expected || expected === MISSING_VALUE || isAnonymizedPersonName(expected)) return false;
  return typedWordMatches(input.typedName, expected);
}

export interface LGPDAnonymizeResult {
  target_type: "driver" | "user" | "link_responder";
  target_id: string;
  anonymized_name: string;
  affected_checklists?: number;
  affected_form_links?: number;
  deleted_cnh_files?: number;
}

export const lgpdAnonymizeApi = {
  anonymizeDriver: (id: string, confirmName: string) =>
    requestOpsStrict<LGPDAnonymizeResult>(`/ops/lgpd/drivers/${encodeURIComponent(id)}/anonymize`, {
      method: "POST",
      body: JSON.stringify({ confirm_name: confirmName }),
    }),
  anonymizeUser: (id: string, confirmName: string) =>
    requestOpsStrict<LGPDAnonymizeResult>(`/ops/lgpd/users/${encodeURIComponent(id)}/anonymize`, {
      method: "POST",
      body: JSON.stringify({ confirm_name: confirmName }),
    }),
  anonymizeChecklistResponder: (checklistId: string, confirmName: string) =>
    requestOpsStrict<LGPDAnonymizeResult>(`/ops/lgpd/checklists/${encodeURIComponent(checklistId)}/anonymize`, {
      method: "POST",
      body: JSON.stringify({ confirm_name: confirmName }),
    }),
};
