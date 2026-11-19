/** Regras puras da tela de Aquisição de Peças: rótulos, filtros, link do fornecedor e quais botões aparecem. */
import type {
  AcqChannel, AcqDetail, AcqOrigin, AcqPhase, AcqPhaseInfo, AcqPriority, BoardQuery,
  PortalLinkStatus, PortalLinkView, ReceiptStatus,
} from "../../../lib/ops/acquisition-api";

export const FALLBACK_PHASES: readonly AcqPhaseInfo[] = [
  { key: "1_regulation", label: "Regulação" },
  { key: "2_quoting", label: "Cotação" },
  { key: "3_technical_approval", label: "Aprovação Técnica" },
  { key: "4_commercial_approval", label: "Aprovação Compras" },
  { key: "5_purchase_orders", label: "Pedidos" },
  { key: "6_completed", label: "Concluído" },
];

export function phaseLabel(key: string, phases: readonly AcqPhaseInfo[] = FALLBACK_PHASES): string {
  return phases.find((phase) => phase.key === key)?.label
    ?? FALLBACK_PHASES.find((phase) => phase.key === key)?.label
    ?? key;
}

export const PRIORITY_LABELS: Record<AcqPriority, string> = { normal: "Normal", urgent: "Urgente", critical_aog: "Crítica · ativo parado" };
export function priorityLabel(priority: string): string {
  return PRIORITY_LABELS[priority as AcqPriority] ?? priority;
}

export function originLabel(origin: string): string {
  if (origin === "os") return "O.S";
  if (origin === "replenishment") return "Reposição";
  return "—";
}

export const CHAT_CHANNELS: readonly { id: AcqChannel; label: string }[] = [
  { id: "supplier", label: "Distribuidores · externo" },
  { id: "internal", label: "Equipe · interno" },
  { id: "approver", label: "Grupo de aprovadores" },
];

export const ALL = "all";

export interface BoardFilters {
  q: string;
  owner: string;
  origin: string;
  priority: string;
  unit: string;
  phase: string;
  showCanceled: boolean;
  oldestFirst: boolean;
}

export const EMPTY_FILTERS: BoardFilters = { q: "", owner: ALL, origin: ALL, priority: ALL, unit: ALL, phase: ALL, showCanceled: false, oldestFirst: false };

/** Filtros da tela viram a query que o servidor entende; "todos" não vai na consulta. */
export function filtersToQuery(filters: BoardFilters): BoardQuery {
  const pick = (value: string) => (value === ALL ? undefined : value);
  return {
    q: filters.q.trim() || undefined,
    owner: pick(filters.owner),
    origin: pick(filters.origin),
    priority: pick(filters.priority),
    unit_id: pick(filters.unit),
    phase: pick(filters.phase),
    show_canceled: filters.showCanceled || filters.phase === "canceled" || undefined,
    order: filters.oldestFirst ? "old" : undefined,
  };
}

export function hasActiveFilters(filters: BoardFilters): boolean {
  return JSON.stringify(filters) !== JSON.stringify(EMPTY_FILTERS);
}

/** Link que o distribuidor recebe para cotar. */
export function supplierQuoteLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/cotacao-externa/${token}`;
}

/** Link que o aprovador recebe para aprovar ou reprovar o orçamento de oficina. */
export function budgetApprovalLink(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, "")}/orcamento-aprovacao/${token}`;
}

export const BUDGET_LINK_LABELS: Record<PortalLinkStatus, string> = {
  active: "Link ativo",
  expired: "Link vencido",
  revoked: "Link cancelado",
};

/** Orçamentos já aprovados ou reprovados não aguardam decisão por link. */
export function isBudgetAwaitingDecision(status: string): boolean {
  return status === "pending_approval" || status === "contested";
}

export type BudgetLinkDisplay =
  | { mode: "full_link"; url: string; canCancel: boolean }
  | { mode: "status"; status: PortalLinkStatus; label: string; last4: string; canReissue: boolean; canCancel: boolean }
  | { mode: "loading" }
  | { mode: "error" }
  | { mode: "none" };

/**
 * Decide o que mostrar sobre o link de aprovação de um orçamento:
 * - Com token completo em memória (criado ou regenerado nesta sessão) e não cancelado: mostra o link com Copiar/Abrir.
 * - Aguardando decisão sem token em mãos: mostra a situação de `GET /budgets/{id}/link` (ativo, vencido ou cancelado,
 *   com o final do código) e permite gerar novo link.
 * - Já aprovado ou reprovado: só mostra "Link cancelado" se o link tiver sido efetivamente cancelado.
 */
export function resolveBudgetLinkDisplay(input: {
  budgetStatus: string;
  sessionToken?: string;
  link?: PortalLinkView;
  linkLoading: boolean;
  linkError: boolean;
  canOperate: boolean;
  origin: string;
}): BudgetLinkDisplay {
  const awaiting = isBudgetAwaitingDecision(input.budgetStatus);
  const revoked = input.link?.status === "revoked";
  const token = revoked ? "" : (input.sessionToken ?? "").trim();

  if (token !== "" && awaiting) {
    return {
      mode: "full_link",
      url: budgetApprovalLink(input.origin, token),
      canCancel: input.canOperate,
    };
  }

  if (!awaiting) {
    if (revoked) {
      return {
        mode: "status",
        status: "revoked",
        label: BUDGET_LINK_LABELS.revoked,
        last4: input.link?.token_last4 ?? "",
        canReissue: false,
        canCancel: false,
      };
    }
    return { mode: "none" };
  }

  if (input.linkLoading) return { mode: "loading" };
  if (input.linkError || !input.link) return { mode: "error" };

  return {
    mode: "status",
    status: input.link.status,
    label: BUDGET_LINK_LABELS[input.link.status],
    last4: input.link.token_last4,
    canReissue: input.canOperate,
    canCancel: input.canOperate && input.link.status === "active",
  };
}

export interface ActionRules {
  readOnly: boolean;
  canAssume: boolean;
  canSetOwner: boolean;
  canRemoveOwner: boolean;
  canLinkOrder: boolean;
  canCancel: boolean;
  canSendToQuoting: boolean;
  canSendToApproval: boolean;
  canEditPreparation: boolean;
  canSelect: boolean;
  canClearSelection: boolean;
  showApproval: boolean;
  canDecide: boolean;
  canReceive: boolean;
  showMap: boolean;
}

const MAP_PHASES: readonly AcqPhase[] = ["3_technical_approval", "4_commercial_approval", "5_purchase_orders", "6_completed"];

/** Quais botões aparecem para esta cotação, conforme fase, cancelamento e papel do usuário. */
export function actionRules(detail: Pick<AcqDetail, "phase" | "canceled" | "owner_id" | "origin" | "items" | "map">, canOperate: boolean): ActionRules {
  const readOnly = !canOperate || detail.canceled || detail.phase === "6_completed";
  const operate = canOperate && !detail.canceled;
  const early = detail.phase === "1_regulation" || detail.phase === "2_quoting";
  const approvalPhase = detail.phase === "3_technical_approval" || detail.phase === "4_commercial_approval";
  const open = operate && detail.phase !== "6_completed";
  return {
    readOnly,
    canAssume: open && detail.owner_id === "",
    canSetOwner: open,
    canRemoveOwner: open && detail.owner_id !== "",
    canLinkOrder: open && detail.origin !== "replenishment",
    canCancel: open,
    canSendToQuoting: operate && detail.phase === "1_regulation" && detail.items.length > 0,
    canSendToApproval: operate && detail.phase === "2_quoting",
    canEditPreparation: operate && early,
    canSelect: operate && detail.phase === "3_technical_approval",
    canClearSelection: operate && detail.phase === "3_technical_approval",
    showApproval: !detail.canceled && approvalPhase,
    canDecide: operate && approvalPhase,
    canReceive: operate && detail.phase === "5_purchase_orders",
    showMap: MAP_PHASES.includes(detail.phase),
  };
}

export const RECEIPT_LABELS: Record<ReceiptStatus, string> = { pending: "Pendente", received: "Recebido", not_received: "Não recebido" };
export function receiptLabel(status: string): string {
  return RECEIPT_LABELS[status as ReceiptStatus] ?? status;
}

export const NO_STOCK_NOTE = "Sem entrada automática no estoque (peça fora do catálogo ou cotação sem filial)";

/** A quantidade recebida nunca passa da pedida e nunca fica negativa. */
export function clampReceivedQty(value: number, ordered: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(0, value), ordered);
}

export const NF_KEY_DIGITS = 44;

export function isValidNfKey(value: string): boolean {
  return value === "" || /^\d{44}$/.test(value);
}

export function digitsOnly(value: string, max = NF_KEY_DIGITS): string {
  return value.replace(/\D/g, "").slice(0, max);
}

/** Contador da chave de acesso da nota fiscal, com o mesmo texto do Financeiro ("3 de 44 dígitos."). */
export function nfKeyCounterText(value: string): string {
  if (value.length === 0) return `${NF_KEY_DIGITS} dígitos (só números)`;
  return `${value.length} de ${NF_KEY_DIGITS} dígitos.`;
}

/** Aceita "1.234,56" e "12,5" digitados pelo usuário. */
export function parseDecimal(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  const normalized = trimmed.includes(",") ? trimmed.replace(/\./g, "").replace(",", ".") : trimmed;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function paymentTermText(text: string, days: number): string {
  if (text.trim() !== "") return text;
  return days > 0 ? `${days} dias` : "—";
}

export function approverText(approval: { mode: string; level: number; approvers: { name: string }[] }): string {
  if (approval.mode === "single") return "Aprovação única por gestor ou administrador";
  const names = approval.approvers.map((approver) => approver.name).join(", ");
  const level = approval.mode === "levels" && approval.level > 0 ? `Nível ${approval.level}: ` : "";
  return names ? `${level}${names}` : level.replace(/: $/, "") || "Nenhum aprovador definido";
}

export function approvalLine(record: { decision: string; user_name: string; phase_label: string; reason: string }, date: string): string {
  if (record.decision === "refused") {
    return `Recusado por ${record.user_name} em ${date} — ${record.phase_label}${record.reason ? `. Motivo: ${record.reason}` : ""}`;
  }
  return `Aprovado nesta etapa por ${record.user_name} em ${date} — ${record.phase_label}`;
}

export function cancelBanner(cancel: { by: string; reason: string }): string {
  return `Cancelada por ${cancel.by}. Motivo: ${cancel.reason}`;
}

/** Fases de uma cotação para a faixa: a atual e as já passadas. */
export function phaseStripState(index: number, currentIndex: number): "done" | "current" | "next" {
  if (index < currentIndex) return "done";
  return index === currentIndex ? "current" : "next";
}

export interface DraftItem { key: string; part_id: string; sku: string; name: string; quantity: number; reference_price: number }

export interface RequestDraft {
  origin: AcqOrigin | "";
  title: string;
  serviceOrderId: string;
  serviceOrderVehicleId: string;
  vehicleId: string;
  unitId: string;
  priority: AcqPriority;
  items: DraftItem[];
}

/** Confere o pedido de orçamento e monta o corpo que o servidor espera; devolve o motivo em português se faltar algo. */
export function buildRequestInput(draft: RequestDraft): { ok: true; input: import("../../../lib/ops/acquisition-api").AcqRequestInput } | { ok: false; error: string } {
  if (draft.origin === "") return { ok: false, error: "Escolha para quê é o orçamento." };
  if (draft.origin === "os" && draft.serviceOrderId === "") return { ok: false, error: "Escolha a O.S. em andamento." };
  if (draft.origin === "replenishment" && draft.unitId === "") return { ok: false, error: "Escolha a filial que vai receber as peças." };
  if (draft.items.length === 0) return { ok: false, error: "Adicione pelo menos uma peça ao orçamento." };
  const vehicle = draft.origin === "replenishment" ? "" : draft.vehicleId || (draft.origin === "os" ? draft.serviceOrderVehicleId : "");
  return {
    ok: true,
    input: {
      origin: draft.origin,
      title: draft.title.trim() || undefined,
      service_order_id: draft.origin === "os" ? draft.serviceOrderId : undefined,
      vehicle_id: vehicle || undefined,
      unit_id: draft.origin === "replenishment" ? draft.unitId : undefined,
      priority: draft.priority,
      items: draft.items.map((item) => ({
        part_id: item.part_id || undefined,
        sku: item.sku || undefined,
        name: item.name || undefined,
        quantity: item.quantity,
        reference_price: item.reference_price > 0 ? item.reference_price : undefined,
      })),
    },
  };
}
