/**
 * Mapa único de rótulos para estados e códigos crus + função de plural (SPEC: glossário).
 *
 * Como usar:
 *   - `labelOf(VEHICLE_KIND_LABELS, vehicle.kind)` -> "Caminhão" (código desconhecido vira "--", nunca o código cru).
 *   - Mapas prontos: VEHICLE_KIND_LABELS, VEHICLE_STATUS_LABELS, CHANNEL_LABELS, PORTAL_STATUS_LABELS,
 *     EVENT_TYPE_LABELS, ROLE_LABELS, SEVERITY_LABELS, ALERT_STATUS_LABELS, CHECKLIST_RESULT_LABELS.
 *   - `plural(n, "ativo", "ativos")` -> "1 ativo" / "3 ativos"; `countLabel` é o mesmo; `pluralWord` devolve só a palavra.
 *   - `humanizeCode("freio_servico")` -> "Freio servico" para códigos de item sem rótulo (último recurso).
 */

export const MISSING_VALUE = "--";

export function labelOf(map: Readonly<Record<string, string>>, code: string | null | undefined): string {
  if (code === null || code === undefined || code === "") return MISSING_VALUE;
  return map[code] ?? MISSING_VALUE;
}

/** Último recurso para código sem rótulo: tira o sublinhado e deixa a primeira letra maiúscula. */
export function humanizeCode(code: string): string {
  const text = code.replaceAll("_", " ").replaceAll(".", " ").trim();
  return text.length === 0 ? MISSING_VALUE : text.charAt(0).toUpperCase() + text.slice(1);
}

export const VEHICLE_KIND_LABELS = {
  tractor: "Cavalo",
  trailer: "Carreta",
  truck: "Caminhão",
  van: "Van",
  utility: "Utilitário",
  other: "Outro",
} as const satisfies Record<string, string>;

export const VEHICLE_STATUS_LABELS = {
  active: "Ativo",
  blocked: "Bloqueado",
  maintenance: "Em manutenção",
  inactive: "Inativo",
} as const satisfies Record<string, string>;

export const CHANNEL_LABELS = {
  inapp: "No sistema",
  push: "Notificação no celular",
  email: "E-mail",
} as const satisfies Record<string, string>;

export const PORTAL_STATUS_LABELS = {
  pending: "Aguardando resposta",
  sent: "Enviado",
  opened: "Aberto",
  answered: "Respondido",
  approved: "Aprovado",
  rejected: "Recusado",
  expired: "Expirado",
  revoked: "Cancelado",
  used: "Já utilizado",
} as const satisfies Record<string, string>;

export const EVENT_TYPE_LABELS = {
  "checklist.submitted": "Checklist registrado",
  "nonconformity.opened": "Não conformidade aberta",
  "nonconformity.resolved": "Não conformidade resolvida",
  "nonconformity.dismissed": "Não conformidade descartada",
  "vehicle.blocked": "Ativo bloqueado",
  "vehicle.unblocked": "Ativo liberado",
  "work_order.created": "O.S. criada",
  "work_order.done": "O.S. concluída",
} as const satisfies Record<string, string>;

export const ROLE_LABELS = {
  partner_admin: "Administrador do parceiro",
  tenant_admin: "Administrador",
  manager: "Gestor",
  inspector: "Vistoriador",
  driver: "Motorista",
  viewer: "Somente leitura",
} as const satisfies Record<string, string>;

export const SEVERITY_LABELS = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
  critical: "Crítica",
} as const satisfies Record<string, string>;

export const ALERT_STATUS_LABELS = {
  triggered: "Aberto",
  acknowledged: "Visto",
  resolved: "Resolvido",
} as const satisfies Record<string, string>;

export const CHECKLIST_RESULT_LABELS = {
  approved: "Aprovado",
  approved_with_restrictions: "Aprovado com restrições",
  rejected: "Reprovado",
} as const satisfies Record<string, string>;

/**
 * Texto que vem pronto do servidor com a sigla "NC": escreve por extenso ("1 NC crítica aberta" vira
 * "1 não conformidade crítica aberta"). Só mexe na sigla inteira, em maiúsculas.
 */
export function spellOutNc(text: string): string {
  return text.replace(/\bNCs\b/g, "não conformidades").replace(/\bNC\b/g, "não conformidade");
}

/** Escolhe singular ou plural (0 usa o plural: "0 ativos"). */
export function pluralWord(count: number, singular: string, pluralForm?: string): string {
  return count === 1 ? singular : (pluralForm ?? `${singular}s`);
}

/** "1 ativo", "3 ativos", "0 ativos". Números no formato pt-BR (1.234). */
export function plural(count: number, singular: string, pluralForm?: string): string {
  return `${new Intl.NumberFormat("pt-BR").format(count)} ${pluralWord(count, singular, pluralForm)}`;
}

export const countLabel = plural;
