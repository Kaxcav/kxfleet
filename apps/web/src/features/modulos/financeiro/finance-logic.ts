/** Lógica pura da conciliação e das faturas (testada em finance-logic.test.ts). Totais aqui são só PRÉVIA: o servidor recalcula tudo ao conciliar. */
import type { BillDivergence, BillFilter, BillStatus, NfKind, PendingOrder } from "../../../lib/ops/finance-api";

export const BILL_FILTERS: { value: BillFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "paid", label: "Pagas" },
  { value: "cancelled", label: "Canceladas" },
];

export const NF_LABEL: Record<NfKind, string> = { parts: "NF de Peças", services: "NF de Serviços" };
export const NF_MAX_BYTES = 15 * 1024 * 1024;
export const MAX_LOT = 50;
const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/png", "application/xml", "text/xml"];

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface LotSummary { orders: number; expected: number; parts: number; services: number; total: number }

/** Valor esperado (aprovado) e total a conciliar (aprovado e executado) das O.S. escolhidas, só para mostrar antes de enviar. */
export function lotSummary(rows: PendingOrder[]): LotSummary {
  let expected = 0, parts = 0, services = 0;
  for (const row of rows) {
    expected += Math.round(row.approved_total * 100);
    parts += Math.round(row.parts_total * 100);
    services += Math.round(row.services_total * 100);
  }
  return { orders: rows.length, expected: round2(expected / 100), parts: round2(parts / 100), services: round2(services / 100), total: round2((parts + services) / 100) };
}

/** Todas as O.S. do lote têm de ser da mesma oficina. */
export function workshopOfLot(rows: PendingOrder[]): { id: string; name: string } | "mixed" | undefined {
  const [first] = rows;
  if (!first) return undefined;
  return rows.every((row) => row.workshop_id === first.workshop_id) ? { id: first.workshop_id, name: first.workshop_name } : "mixed";
}

/** Lote com peças exige NF de peças; com serviços, NF de serviços. A NF que a oficina já anexou ao finalizar cada O.S. vale. */
export function nfRequirements(rows: PendingOrder[], attached: Record<NfKind, number>): Record<NfKind, { required: boolean; satisfied: boolean }> {
  const result = {} as Record<NfKind, { required: boolean; satisfied: boolean }>;
  for (const kind of ["parts", "services"] as const) {
    const needing = rows.filter((row) => (kind === "parts" ? row.parts_total : row.services_total) > 0);
    const required = needing.length > 0;
    const coveredByOrders = required && needing.every((row) => row.nf_status === "attached");
    result[kind] = { required, satisfied: !required || attached[kind] > 0 || coveredByOrders };
  }
  return result;
}

export type LotBlock = "empty" | "mixed" | "too_many" | "nf_parts" | "nf_services" | "uploading" | undefined;

export function lotBlock(rows: PendingOrder[], attached: Record<NfKind, number>, uploading: boolean): LotBlock {
  if (rows.length === 0) return "empty";
  if (rows.length > MAX_LOT) return "too_many";
  if (workshopOfLot(rows) === "mixed") return "mixed";
  if (uploading) return "uploading";
  const needs = nfRequirements(rows, attached);
  if (!needs.parts.satisfied) return "nf_parts";
  if (!needs.services.satisfied) return "nf_services";
  return undefined;
}

export const LOT_BLOCK_TEXT: Record<Exclude<LotBlock, undefined>, string> = {
  empty: "Lote vazio. Adicione ao menos uma O.S.",
  mixed: "Todas as O.S. do lote precisam ser da mesma oficina.",
  too_many: `Um lote aceita até ${MAX_LOT} O.S.`,
  nf_parts: "Anexe a NF de Peças: o lote tem peças com valor.",
  nf_services: "Anexe a NF de Serviços: o lote tem serviços com valor.",
  uploading: "Aguarde o envio das notas terminar.",
};

/** "1.234,56" ou "1234.56" → 1234.56. Vazio = não informado (undefined); texto inválido = NaN. */
export function parseMoney(text: string): number | undefined {
  const raw = text.trim().replace(/^R\$\s*/, "");
  if (raw === "") return undefined;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

export function fileProblem(file: { type: string; size: number }): string | undefined {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Envie a nota em PDF, imagem (JPG ou PNG) ou XML.";
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.size > NF_MAX_BYTES) return "O arquivo passa de 15 MB.";
  return undefined;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function statusTone(status: BillStatus): "secondary" | "destructive" | "outline" | "default" {
  if (status === "paid") return "secondary";
  if (status === "cancelled") return "destructive";
  return "outline";
}

export function divergenceTone(divergence: BillDivergence | undefined): "secondary" | "destructive" | "outline" {
  if (!divergence || divergence.state === "unknown") return "outline";
  return divergence.state === "matches" ? "secondary" : "destructive";
}

/** Só bill pendente de pagamento pode ser paga ou cancelada; paga e cancelada ficam como estão. */
export function billActions(status: BillStatus): { canPay: boolean; canCancel: boolean } {
  return { canPay: status === "awaiting_payment", canCancel: status === "awaiting_payment" };
}

export function newClientId(): string {
  return crypto.randomUUID();
}
