/**
 * Funções puras dos portais por link (sem login): títulos, disponibilidade do link,
 * histórico do ativo e mensagens de erro em português. Testadas em portal-utils.test.ts.
 */
import type { ExternalPortalPayload } from "../../lib/ops-api";
import { ApiError } from "../../lib/api";
import { errorKind, friendlyError } from "../shared/errors";
import { humanizeCode } from "../shared/labels";

export type PortalScope = ExternalPortalPayload["scope"];

export const SCOPE_TITLES: Record<PortalScope, string> = {
  checklist_open: "Checklist de veículo",
  os_external: "Ordem de Serviço",
  quote_supplier: "Cotação de preço",
  budget_approval_2fa: "Aprovação de orçamento",
  timeline_preview: "Histórico do veículo",
};

/** Etapas da Ordem de Serviço (O.S.), com os nomes que a oficina e a operação conhecem. */
export const OS_STEP_LABELS: Record<string, string> = {
  open: "Aberta",
  in_progress: "Em execução",
  waiting_parts: "Aguardando peças",
  waiting_approval: "Aguardando aprovação",
  completed: "Concluída",
  cancelled: "Cancelada",
};

/** Situações da não conformidade na linha do tempo pública do ativo. */
export const NC_STATUS_LABELS: Record<string, string> = {
  open: "Aberta",
  in_progress: "Em andamento",
  resolved: "Resolvida",
  dismissed: "Descartada",
};

export const BUDGET_STATUS_LABELS: Record<string, string> = {
  pending_approval: "Aguardando aprovação",
  approved: "Aprovado",
  contested: "Contestado",
  rejected: "Reprovado",
};

export interface PortalAvailability {
  /** Quando verdadeiro, nada pode ser enviado por este link. */
  unavailable: boolean;
  /** Texto curto do selo do link. */
  label: string;
  /** Explicação para o usuário quando o link não está disponível. */
  reason?: string;
}

/** Diz se o link ainda aceita ação: vencido pela data, ou orçamento já decidido. */
export function portalAvailability(scope: PortalScope, status: string, expiresAt: string, nowMs: number): PortalAvailability {
  const expiresMs = new Date(expiresAt).getTime();
  if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
    return { unavailable: true, label: "Link vencido", reason: "Este link venceu. Peça um novo link a quem enviou." };
  }
  if (scope === "budget_approval_2fa") {
    if (status === "approved" || status === "rejected") {
      return { unavailable: true, label: BUDGET_STATUS_LABELS[status] ?? "Decidido", reason: `Este orçamento já foi ${status === "approved" ? "aprovado" : "reprovado"}. Não é possível decidir de novo por este link.` };
    }
    return { unavailable: false, label: "Link ativo" };
  }
  // Link cancelado ou vencido nem chega aqui: o servidor responde "não encontrado" (sem revelar
  // se o link existiu) e a tela mostra portalLoadMessage. Só o orçamento tem situação própria.
  return { unavailable: false, label: "Link ativo" };
}

export interface TimelineItem {
  id: string;
  title: string;
  description: string;
  occurred_at: string;
  /** Situação em português (pode ficar vazio). */
  outcome: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  return typeof field === "string" ? field.trim() : "";
}

/**
 * Converte os eventos que a API devolve (`at`, `kind`, `label`, `detail`, `outcome`) em itens do histórico.
 * Só entra o que a API mandou: sem evento de exemplo. Mais recentes primeiro.
 */
export function normalizeTimeline(data: Record<string, unknown>): TimelineItem[] {
  const raw = Array.isArray(data.events) ? data.events : Array.isArray(data.timeline) ? data.timeline : [];
  const items: TimelineItem[] = [];
  raw.forEach((value, index) => {
    if (!isRecord(value)) return;
    const at = str(value, "at") || str(value, "occurred_at") || str(value, "created_at");
    const label = str(value, "label") || str(value, "title");
    if (!at || !label || Number.isNaN(new Date(at).getTime())) return;
    const kind = str(value, "kind");
    const outcomeCode = str(value, "outcome");
    const isOrder = kind === "service_order";
    const isNc = kind === "nonconformity";
    items.push({
      id: str(value, "id") || `evento-${index + 1}`,
      title: isOrder ? `Ordem de Serviço (O.S.) ${label}` : isNc ? `Não conformidade: ${humanizeCode(label)}` : label,
      description: str(value, "detail") || str(value, "description") || (isOrder ? "O.S. aberta para este ativo." : isNc ? "Não conformidade registrada neste ativo." : ""),
      occurred_at: at,
      outcome: isOrder ? (OS_STEP_LABELS[outcomeCode] ?? "") : isNc ? (NC_STATUS_LABELS[outcomeCode] ?? "") : "",
    });
  });
  return items.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
}

/** Frase para quando o link não abre. */
export function portalLoadMessage(error: unknown): string {
  if (errorKind(error) === "not_found") return "Este link não está mais valendo. Ele pode ter vencido, ter sido cancelado ou estar digitado errado. Peça um novo link a quem enviou.";
  return friendlyError(error);
}

/** Frase para quando o envio falha, com atenção ao código de segurança do orçamento. */
export function portalSubmitMessage(error: unknown): string {
  if (error instanceof ApiError && (error.status === 400 || error.status === 422)) {
    const detail = (error.problem?.detail ?? error.problem?.title ?? "").toLowerCase();
    if (detail.includes("já utilizado")) return "Esse código já foi usado. Espere o código mudar no aplicativo e tente de novo.";
    if (detail.includes("2fa") && detail.includes("inválido")) return "O código de segurança não confere. Confira o código no aplicativo e tente de novo.";
    if (detail.includes("otp_code")) return "Digite o código de segurança de 6 dígitos.";
    if (detail.includes("não configurado")) return "A empresa ainda não ativou o código de segurança. Avise quem enviou o link.";
  }
  return friendlyError(error, { fallback: "Não foi possível concluir o envio. Tente de novo." });
}

/** O código de segurança só é exigido quando o orçamento pede; precisa ter 6 dígitos. */
export function securityCodeReady(required: boolean, code: string): boolean {
  return !required || /^\d{6}$/.test(code);
}

export interface ServiceOrderHeader {
  company: string;
  cnpj: string;
  plate: string;
  model: string;
  /** Número da O.S. (sem o "#"). */
  orderNumber: string;
}

const NOT_INFORMED = "Não informado";

/** Cabeçalho que a oficina reconhece: Empresa, CNPJ, Placa, Modelo e número da O.S. Campo vazio vira "Não informado". */
export function serviceOrderHeader(tenantName: string, data: Record<string, unknown>): ServiceOrderHeader {
  const pick = (key: string): string => {
    const value = data[key];
    return typeof value === "string" && value.trim() ? value.trim() : NOT_INFORMED;
  };
  return {
    company: tenantName.trim() || NOT_INFORMED,
    cnpj: pick("tenant_cnpj"),
    plate: pick("vehicle_plate"),
    model: pick("vehicle_model"),
    orderNumber: pick("work_order_code"),
  };
}
