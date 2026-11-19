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

export function formatBrlCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const frac = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}R$ ${whole},${frac}`;
}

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

/** Motivo visível quando nenhuma O.S. está marcada para conciliar na aba Não conciliados. */
export function conciliarButtonBlock(selectedCount: number): string | null {
  return selectedCount <= 0 ? "Marque ao menos uma O.S. para conciliar." : null;
}

/** "1.234,56" ou "1234.56" → 1234.56. Vazio = não informado (undefined); texto inválido = NaN. */
export function parseMoney(text: string): number | undefined {
  const raw = text.trim().replace(/^R\$\s*/, "");
  if (raw === "") return undefined;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

/** Validação do campo opcional de valor da nota na conciliação: recusa zero, negativo ou texto não numérico. */
export function nfAmountFieldError(text: string): string | null {
  const raw = text.trim().replace(/^R\$\s*/, "");
  if (raw === "") return null;
  if (raw.startsWith("-")) return "Informe um valor maior que zero.";
  const parsed = parseMoney(raw);
  if (parsed === undefined) return null;
  if (Number.isNaN(parsed)) return "Valor da nota inválido. Use números, por exemplo 1.234,56.";
  if (parsed <= 0) return "Informe um valor maior que zero.";
  return null;
}

/** Validação do campo obrigatório de valor em "Lançar nota fiscal". */
export function invoiceAmountIssue(text: string): string | null {
  const raw = text.trim().replace(/^R\$\s*/, "");
  if (raw === "") return null;
  if (raw.startsWith("-")) return "Informe um valor maior que zero.";
  const parsed = parseMoney(raw);
  if (parsed === undefined) return null;
  if (Number.isNaN(parsed)) return "Informe um valor numérico válido, por exemplo 1.234,56.";
  if (parsed <= 0) return "Informe um valor maior que zero.";
  return null;
}

export function parsePositiveMoney(text: string): number | null {
  if (invoiceAmountIssue(text) !== null) return null;
  const parsed = parseMoney(text);
  return parsed !== undefined && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type PendingOrderWithApproved = PendingOrder & {
  approved_parts?: number;
  approved_services?: number;
};

export interface NfDivergenceNotice {
  kind: NfKind;
  label: string;
  approved: number;
  nfAmount: number;
  difference: number;
  message: string;
}

/** Compara o valor digitado de cada NF com o valor aprovado na regulação das O.S. do lote antes de confirmar. */
export function nfAmountDivergences(
  rows: readonly PendingOrderWithApproved[],
  amounts: Record<NfKind, number | undefined>,
): NfDivergenceNotice[] {
  if (rows.length === 0) return [];
  let approvedParts = 0;
  let approvedServices = 0;
  for (const row of rows) {
    approvedParts += Math.round((row.approved_parts ?? row.parts_total) * 100);
    approvedServices += Math.round((row.approved_services ?? row.services_total) * 100);
  }
  const notices: NfDivergenceNotice[] = [];
  for (const kind of ["parts", "services"] as const) {
    const raw = amounts[kind];
    if (raw === undefined || !Number.isFinite(raw) || raw <= 0) continue;
    const nfCents = Math.round(raw * 100);
    const approvedCents = kind === "parts" ? approvedParts : approvedServices;
    const diffCents = nfCents - approvedCents;
    if (diffCents === 0) continue;
    const diffText = formatBrlCents(Math.abs(diffCents));
    const message =
      diffCents < 0
        ? `A nota é ${diffText} menor que o aprovado`
        : `A nota é ${diffText} maior que o aprovado`;
    notices.push({
      kind,
      label: kind === "parts" ? "Peças" : "Serviços",
      approved: round2(approvedCents / 100),
      nfAmount: round2(nfCents / 100),
      difference: round2(diffCents / 100),
      message,
    });
  }
  return notices;
}

export interface DownloadableFinanceFile {
  purpose: "nf_parts" | "nf_services";
  content_type: string;
  original_name?: string;
  download_name?: string;
}

export function nfFileExtension(contentType: string, originalName?: string): string {
  const lower = (originalName ?? "").trim().toLowerCase();
  for (const ext of ["pdf", "xml", "jpg", "jpeg", "png"] as const) {
    if (lower.endsWith(`.${ext}`)) return ext === "jpeg" ? "jpg" : ext;
  }
  const ct = contentType.trim().toLowerCase();
  if (ct === "image/jpeg") return "jpg";
  if (ct === "image/png") return "png";
  if (ct === "application/xml" || ct === "text/xml") return "xml";
  return "pdf";
}

/** Nome amigável para salvar a NF da fatura (ex.: nf-001.pdf, nf-001-pecas.pdf). */
export function nfDownloadFilename(
  billNumber: number,
  file: DownloadableFinanceFile,
  indexInPurpose: number,
  totalInPurpose: number,
  totalFiles: number,
): string {
  if (file.download_name && file.download_name.trim() !== "") {
    return file.download_name.trim();
  }
  const num = String(billNumber).padStart(3, "0");
  const ext = nfFileExtension(file.content_type, file.original_name);
  if (totalFiles <= 1) return `nf-${num}.${ext}`;
  const slug = file.purpose === "nf_parts" ? "pecas" : "servicos";
  if (totalInPurpose <= 1) return `nf-${num}-${slug}.${ext}`;
  return `nf-${num}-${slug}-${indexInPurpose}.${ext}`;
}

/** Filtra O.S. canceladas para que não apareçam em "Lançar nota fiscal". */
export function eligibleInvoiceOrders<T extends { step: string; cancelled_at?: string }>(orders: readonly T[]): T[] {
  return orders.filter((order) => order.step !== "cancelled" && !order.cancelled_at);
}

/** Monta a frase "Contestada em <data> por <nome>: <motivo>" exibida na linha da conferência. */
export function formatContestedStatus(
  invoice: { contested_at?: string; contested_by?: string; contest_reason?: string },
  formatDate: (iso: string) => string,
): string {
  const when = invoice.contested_at ? formatDate(invoice.contested_at) : "data não informada";
  const who = invoice.contested_by?.trim() || "usuário da empresa";
  const reason = invoice.contest_reason?.trim();
  return reason ? `Contestada em ${when} por ${who}: ${reason}` : `Contestada em ${when} por ${who}`;
}

export function isManualInvoiceDecided(invoice: { reconcile_status?: string; match_status: string }): boolean {
  return (
    invoice.reconcile_status === "contested" ||
    invoice.reconcile_status === "reconciled" ||
    invoice.match_status === "reconciled"
  );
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
