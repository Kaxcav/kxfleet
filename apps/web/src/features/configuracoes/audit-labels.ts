/** Rótulos do Histórico de ações: transforma o código de cada ação em frase em português. */
import { humanizeCode } from "../shared/labels";

export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  "template.published": "Formulário publicado",
  "vehicle.created": "Ativo cadastrado",
  "vehicle.blocked": "Ativo bloqueado",
  "vehicle.unblocked": "Ativo liberado",
  "vehicle.state": "Situação do ativo alterada",
  "alert.triggered": "Alerta aberto",
  "alert.acknowledged": "Alerta marcado como visto",
  "alert.resolved": "Alerta resolvido",
  "checklist.submitted": "Checklist enviado",
  "checklist.accepted": "Checklist recebido",
  "checklist.work_order_create": "O.S. criada a partir de checklist",
  "checklist.vehicle_block_auto": "Ativo bloqueado automaticamente por checklist",
  "access.policy_publish": "Funções da empresa publicadas",
  "access.policy_restore": "Funções da empresa restauradas",
  "access.policy_reset": "Funções da empresa voltaram ao padrão",
};

export const AUDIT_TARGET_LABELS: Readonly<Record<string, string>> = {
  vehicle: "Ativo",
  template: "Formulário",
  alert: "Alerta",
  checklist: "Checklist",
  user: "Usuário",
  tenant: "Empresa",
  nonconformity: "Não conformidade",
  access_policy: "Funções da empresa",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? humanizeCode(action);
}

export function auditTargetLabel(targetType: string): string {
  return AUDIT_TARGET_LABELS[targetType] ?? humanizeCode(targetType);
}

/** Ações oferecidas no filtro "Tipo de ação". */
export const AUDIT_ACTION_OPTIONS = Object.entries(AUDIT_ACTION_LABELS).map(([value, label]) => ({ value, label }));
