// Regras puras da página da oficina: o que mostrar por fase, totais (prévia), validação antes de enviar
// e montagem do corpo. Sem React e sem rede.
import { centsToReais, formatCents, netCents, parseMoney, parsePercent, parseQuantity, reaisToField } from "./money";
import type {
  Banner, BannerKind, ComplementaryBody, DiagnosticBody, ExecutionSummary, FinalizeBody, Limits, Outcome, Phase, PublicAppointment, PublicItem, PublicState, StoredFile,
} from "./types";

// ---------- Fase ----------

export type Screen = "diagnostic" | "waiting" | "execution" | "done";

/** Que tela mostrar para a fase que o servidor devolveu. */
export function screenForPhase(phase: Phase): Screen {
  switch (phase) {
    case "diagnostic": return "diagnostic";
    case "regulation": return "waiting";
    case "execution": return "execution";
    case "completed": return "done";
  }
}

export const BANNER_TITLES: Record<BannerKind, string> = {
  requote_all: "O cliente pediu para refazer o orçamento",
  requote_items: "O cliente pediu ajustes em alguns itens",
  awaiting_regulation: "Aguardando regulação do cliente",
  complementary_pending: "Orçamento complementar enviado — aguardando aprovação do cliente.",
  completed: "Serviços finalizados com sucesso",
};

export const COMPLETED_TEXT = "Recebemos a confirmação da execução. Aguardando conciliação do cliente.";

/** Título do aviso: o do servidor, ou o texto padrão da situação. */
export function bannerTitle(banner: Banner): string {
  return banner.title.trim() || BANNER_TITLES[banner.kind];
}

// ---------- Rascunho do diagnóstico ----------

export interface RowDraft { key: string; description: string; brand: string; quantity: string; unitPrice: string; noCharge: boolean }
export interface AppointmentDraft { outcome: Outcome | null; parts: RowDraft[]; services: RowDraft[] }
export interface DiagnosticDraft { discount: string; paymentTerm: string; appointments: Record<string, AppointmentDraft> }

export const EMPTY_DIAGNOSTIC: DiagnosticDraft = { discount: "", paymentTerm: "", appointments: {} };

let rowCounter = 0;
export function newRow(): RowDraft {
  rowCounter += 1;
  return { key: `r${Date.now().toString(36)}${rowCounter}`, description: "", brand: "", quantity: "1", unitPrice: "", noCharge: false };
}

export function emptyAppointment(): AppointmentDraft { return { outcome: null, parts: [], services: [] }; }

export function appointmentDraft(draft: DiagnosticDraft, id: string): AppointmentDraft {
  return draft.appointments[id] ?? emptyAppointment();
}

export function patchAppointment(draft: DiagnosticDraft, id: string, change: Partial<AppointmentDraft>): DiagnosticDraft {
  return { ...draft, appointments: { ...draft.appointments, [id]: { ...appointmentDraft(draft, id), ...change } } };
}

/** `Marcar vários como conforme`. */
export function markCompliant(draft: DiagnosticDraft, ids: readonly string[]): DiagnosticDraft {
  let next = draft;
  for (const id of ids) next = patchAppointment(next, id, { outcome: "compliant" });
  return next;
}

/** Ao escolher `Não conforme`, já abre uma linha de peça para preencher. */
export function chooseOutcome(draft: DiagnosticDraft, id: string, outcome: Outcome): DiagnosticDraft {
  const current = appointmentDraft(draft, id);
  const seeded = outcome === "non_compliant" && current.parts.length === 0 && current.services.length === 0 ? { parts: [newRow()] } : {};
  return patchAppointment(draft, id, { outcome, ...seeded });
}

function rowCents(row: RowDraft): number | null {
  return row.noCharge ? 0 : parseMoney(row.unitPrice);
}

/** Desconto efetivo para prévia de valores: limitado a 0–100% (texto inválido ou negativo vale 0%). */
export function clampDiscount(discount: string): number {
  const value = parsePercent(discount);
  if (value === null || value < 0) return 0;
  return Math.min(100, value);
}

/** Prévia do valor de uma linha (serviço conta sempre 1 unidade). Nunca devolve negativo. */
export function rowGross(row: RowDraft, kind: "part" | "service"): number {
  const price = rowCents(row) ?? 0;
  const quantity = kind === "service" ? 1 : parseQuantity(row.quantity) ?? 0;
  return Math.max(0, price * quantity);
}

export interface DraftTotals { gross: number; net: number; parts: number; services: number; items: number }

/** Prévia do total proposto (só apontamentos "Não conforme"). Nunca devolve negativo; o que vale é o do servidor. */
export function draftTotals(draft: DiagnosticDraft, appointmentIds: readonly string[]): DraftTotals {
  const discount = clampDiscount(draft.discount);
  const totals: DraftTotals = { gross: 0, net: 0, parts: 0, services: 0, items: 0 };
  for (const id of appointmentIds) {
    const appointment = draft.appointments[id];
    if (appointment?.outcome !== "non_compliant") continue;
    for (const row of appointment.parts) {
      const gross = rowGross(row, "part"); const net = netCents(gross, discount);
      totals.gross += gross; totals.net += net; totals.parts += net; totals.items += 1;
    }
    for (const row of appointment.services) {
      const gross = rowGross(row, "service"); const net = netCents(gross, discount);
      totals.gross += gross; totals.net += net; totals.services += net; totals.items += 1;
    }
  }
  totals.gross = Math.max(0, totals.gross);
  totals.net = Math.max(0, totals.net);
  totals.parts = Math.max(0, totals.parts);
  totals.services = Math.max(0, totals.services);
  return totals;
}

// ---------- Validação ----------

export interface Issue { appointmentId?: string; message: string }

function rowIssues(row: RowDraft, kind: "part" | "service", limits: Limits, label: string): string[] {
  const out: string[] = [];
  if (row.description.trim() === "") out.push(`${label}: descreva ${kind === "part" ? "a peça" : "o serviço"}.`);
  if (row.description.length > limits.description) out.push(`${label}: a descrição passou de ${limits.description} letras.`);
  if (kind === "part") {
    const quantity = parseQuantity(row.quantity);
    if (quantity === null || quantity > limits.max_quantity) out.push(`${label}: informe a quantidade (de 1 a ${limits.max_quantity}).`);
    if (row.brand.length > limits.brand) out.push(`${label}: a marca passou de ${limits.brand} letras.`);
  }
  if (!row.noCharge) {
    const price = parseMoney(row.unitPrice);
    if (price === null || price <= 0) out.push(`${label}: informe o valor, por exemplo 120,50, ou marque “Sem custo”.`);
    else if (price > limits.max_unit_price_cents) out.push(`${label}: o valor é alto demais.`);
  }
  return out;
}

/** Aviso imediato para o campo "Desconto (%)": aceita vazio ou de 0 a 100. */
export function discountIssue(discount: string): string | null {
  if (discount.trim() === "") return null;
  const value = parsePercent(discount);
  if (value === null || value < 0 || value > 100) {
    return "Informe um desconto de 0 a 100%.";
  }
  return null;
}

/** Aviso imediato para o campo "Prazo de pagamento em dias": aceita vazio ou inteiro de 0 a 365. */
export function paymentTermIssue(paymentTerm: string): string | null {
  if (paymentTerm.trim() === "") return null;
  if (!/^\d+$/.test(paymentTerm.trim()) || Number(paymentTerm) > 365) {
    return "Informe um prazo de 0 a 365 dias.";
  }
  return null;
}

export function conditionIssues(discount: string, paymentTerm: string): Issue[] {
  const out: Issue[] = [];
  if (discountIssue(discount) !== null) {
    out.push({ message: "Desconto (%): informe um número de 0 a 100." });
  }
  if (paymentTermIssue(paymentTerm) !== null) {
    out.push({ message: "Prazo de pagamento em dias: informe de 0 a 365." });
  }
  return out;
}

/** Tudo o que falta para enviar o diagnóstico. Lista vazia = pode enviar. */
export function validateDiagnostic(draft: DiagnosticDraft, appointments: readonly PublicAppointment[], limits: Limits, uploadsBusy: boolean): Issue[] {
  const out: Issue[] = [];
  for (const appointment of appointments) {
    const entry = draft.appointments[appointment.id];
    if (!entry?.outcome) { out.push({ appointmentId: appointment.id, message: `${appointment.name}: escolha Conforme, Não conforme ou Não realizo.` }); continue; }
    if (entry.outcome !== "non_compliant") continue;
    if (entry.parts.length + entry.services.length === 0) { out.push({ appointmentId: appointment.id, message: `${appointment.name}: acrescente ao menos uma peça ou um serviço.` }); continue; }
    entry.parts.forEach((row, index) => rowIssues(row, "part", limits, `${appointment.name}, peça ${index + 1}`).forEach((message) => out.push({ appointmentId: appointment.id, message })));
    entry.services.forEach((row, index) => rowIssues(row, "service", limits, `${appointment.name}, serviço ${index + 1}`).forEach((message) => out.push({ appointmentId: appointment.id, message })));
  }
  out.push(...conditionIssues(draft.discount, draft.paymentTerm));
  if (uploadsBusy) out.push({ message: "Espere os arquivos terminarem de enviar." });
  return out;
}

// ---------- Corpo ----------

export interface FileIds { evidence(appointmentId: string): string[]; quote: string }

function partOf(row: RowDraft) {
  return { description: row.description.trim(), brand: row.brand.trim(), quantity: parseQuantity(row.quantity) ?? 1, unit_price: centsToReais(rowCents(row) ?? 0), no_charge: row.noCharge };
}
function serviceOf(row: RowDraft) {
  return { description: row.description.trim(), unit_price: centsToReais(rowCents(row) ?? 0), no_charge: row.noCharge };
}

function started(row: RowDraft): boolean {
  return row.description.trim() !== "" || (rowCents(row) ?? 0) > 0;
}

/** Corpo do rascunho (aceita incompleto, sem `clientId`) ou do envio (`clientId` obrigatório). */
export function buildDiagnosticBody(draft: DiagnosticDraft, appointments: readonly PublicAppointment[], files: FileIds, clientId?: string): DiagnosticBody {
  const forDraft = clientId === undefined;
  const keep = (rows: readonly RowDraft[]) => (forDraft ? rows.filter(started) : rows);
  const rawDiscount = parsePercent(draft.discount) ?? 0;
  const rawTerm = /^\d+$/.test(draft.paymentTerm.trim()) ? Number(draft.paymentTerm) : 0;
  return {
    ...(clientId ? { client_id: clientId } : {}),
    discount_percent: forDraft && discountIssue(draft.discount) !== null ? 0 : rawDiscount,
    payment_term_days: forDraft && paymentTermIssue(draft.paymentTerm) !== null ? 0 : rawTerm,
    external_quote_upload_id: files.quote,
    appointments: appointments.map((appointment) => {
      const entry = draft.appointments[appointment.id] ?? emptyAppointment();
      const nonCompliant = entry.outcome === "non_compliant";
      return {
        appointment_id: appointment.id,
        outcome: entry.outcome ?? "",
        evidence_upload_ids: files.evidence(appointment.id),
        parts: nonCompliant ? keep(entry.parts).map(partOf) : [],
        services: nonCompliant ? keep(entry.services).map(serviceOf) : [],
      };
    }),
  };
}

/** Devolve o corpo guardado no servidor (rascunho ou pré-preenchimento da recotação) para o formulário. */
export function draftFromBody(body: DiagnosticBody | null): DiagnosticDraft {
  if (!body) return EMPTY_DIAGNOSTIC;
  const appointments: Record<string, AppointmentDraft> = {};
  for (const entry of body.appointments ?? []) {
    appointments[entry.appointment_id] = {
      outcome: entry.outcome === "" ? null : entry.outcome,
      parts: (entry.parts ?? []).map((part) => ({
        ...newRow(), description: part.description, brand: part.brand ?? "", quantity: String(part.quantity || 1),
        unitPrice: part.no_charge ? "" : reaisToField(part.unit_price), noCharge: part.no_charge,
      })),
      services: (entry.services ?? []).map((service) => ({
        ...newRow(), description: service.description, quantity: "1",
        unitPrice: service.no_charge ? "" : reaisToField(service.unit_price), noCharge: service.no_charge,
      })),
    };
  }
  return {
    discount: body.discount_percent ? String(body.discount_percent).replace(".", ",") : "",
    paymentTerm: body.payment_term_days ? String(body.payment_term_days) : "",
    appointments,
  };
}

// ---------- Resumo antes de enviar ----------

export interface SubmitSummary { compliant: number; nonCompliant: number; notPerformed: number; parts: number; services: number; total: string }

export function submitSummary(draft: DiagnosticDraft, appointmentIds: readonly string[]): SubmitSummary {
  const summary: SubmitSummary = { compliant: 0, nonCompliant: 0, notPerformed: 0, parts: 0, services: 0, total: "" };
  for (const id of appointmentIds) {
    const entry = draft.appointments[id];
    if (entry?.outcome === "compliant") summary.compliant += 1;
    if (entry?.outcome === "not_performed") summary.notPerformed += 1;
    if (entry?.outcome === "non_compliant") { summary.nonCompliant += 1; summary.parts += entry.parts.length; summary.services += entry.services.length; }
  }
  summary.total = formatCents(draftTotals(draft, appointmentIds).net);
  return summary;
}

// ---------- Complementar ----------

export interface ComplementaryDraft { name: string; description: string; category: string; discount: string; paymentTerm: string; parts: RowDraft[]; services: RowDraft[] }

export function emptyComplementary(): ComplementaryDraft {
  return { name: "", description: "", category: "", discount: "", paymentTerm: "", parts: [newRow()], services: [] };
}

export function validateComplementary(draft: ComplementaryDraft, limits: Limits, uploadsBusy: boolean): Issue[] {
  const out: Issue[] = [];
  if (draft.name.trim() === "") out.push({ message: "Diga qual é o problema encontrado." });
  if (draft.name.length > limits.name) out.push({ message: `O nome do problema passou de ${limits.name} letras.` });
  if (draft.parts.length + draft.services.length === 0) out.push({ message: "Acrescente ao menos uma peça ou um serviço." });
  draft.parts.forEach((row, index) => rowIssues(row, "part", limits, `Peça ${index + 1}`).forEach((message) => out.push({ message })));
  draft.services.forEach((row, index) => rowIssues(row, "service", limits, `Serviço ${index + 1}`).forEach((message) => out.push({ message })));
  out.push(...conditionIssues(draft.discount, draft.paymentTerm));
  if (uploadsBusy) out.push({ message: "Espere os arquivos terminarem de enviar." });
  return out;
}

export function buildComplementaryBody(draft: ComplementaryDraft, evidenceIds: string[], quoteId: string, clientId: string): ComplementaryBody {
  return {
    client_id: clientId,
    discount_percent: parsePercent(draft.discount) ?? 0,
    payment_term_days: /^\d+$/.test(draft.paymentTerm.trim()) ? Number(draft.paymentTerm) : 0,
    external_quote_upload_id: quoteId,
    appointments: [{
      name: draft.name.trim(), description: draft.description.trim(), category: draft.category.trim(), evidence_upload_ids: evidenceIds,
      parts: draft.parts.map(partOf), services: draft.services.map(serviceOf),
    }],
  };
}

export function complementaryTotal(draft: ComplementaryDraft): number {
  const discount = clampDiscount(draft.discount);
  const gross = [...draft.parts.map((row) => rowGross(row, "part")), ...draft.services.map((row) => rowGross(row, "service"))];
  return Math.max(0, gross.reduce((sum, value) => sum + netCents(value, discount), 0));
}

// ---------- Execução e finalização ----------

/** Itens que a oficina executa: só os aprovados pelo cliente. */
export function approvedGroups(appointments: readonly PublicAppointment[]) {
  return appointments
    .map((appointment) => ({ appointment, items: appointment.items.filter((item) => item.decision === "accepted") }))
    .filter((group) => group.items.length > 0);
}

export interface ExecutionProgress {
  done: number;
  notExecuted: number;
  pending: number;
  total: number;
  label: string;
  pendingLabel: string;
  complete: boolean;
  canFinalize: boolean;
}

export function executionProgress(summary: ExecutionSummary | null): ExecutionProgress {
  const total = summary?.approved_items ?? 0;
  const done = summary?.executed_items ?? 0;
  const notExecuted = summary?.not_executed_items ?? 0;
  const pending = summary?.pending_items ?? Math.max(0, total - done - notExecuted);
  const baseLabel = `${done} de ${total} ${total === 1 ? "item executado" : "itens executados"}`;
  const label = notExecuted > 0
    ? `${baseLabel} · ${notExecuted} ${notExecuted === 1 ? "não executado" : "não executados"}`
    : baseLabel;
  const pendingLabel = pending <= 0
    ? ""
    : pending === 1
      ? "Falta 1 item: marque como executado ou informe o motivo de não ter executado para finalizar."
      : `Faltam ${pending} itens: marque cada item como executado ou informe o motivo de não ter executado para finalizar.`;
  return {
    done,
    notExecuted,
    pending,
    total,
    label,
    pendingLabel,
    complete: total > 0 && done >= total,
    canFinalize: total === 0 || pending === 0,
  };
}

export function notExecutedReasonIssue(reason: string): string | null {
  const trimmed = reason.trim();
  if (trimmed.length < 3) return "Informe o motivo de não ter executado (ao menos 3 letras).";
  if (trimmed.length > 200) return "O motivo aceita até 200 letras.";
  return null;
}

/** Há item aprovado ainda sem decisão (nem executado, nem marcado como não executado)? */
export function needsIncompleteConfirm(summary: ExecutionSummary | null): boolean {
  return !executionProgress(summary).canFinalize;
}

export interface FinalizeInput {
  summary: ExecutionSummary | null;
  signerName: string;
  signatureId: string;
  nfPartsIds: readonly string[];
  nfServicesIds: readonly string[];
  uploadsBusy: boolean;
}

/** Regra de NF e de execução completa pelo que o servidor devolveu. */
export function validateFinalize(input: FinalizeInput): Issue[] {
  const out: Issue[] = [];
  const progress = executionProgress(input.summary);
  if (!progress.canFinalize) out.push({ message: progress.pendingLabel });
  if (input.summary?.nf_parts_required && input.nfPartsIds.length === 0) out.push({ message: "Anexe a NF de Peças da oficina." });
  if (input.summary?.nf_services_required && input.nfServicesIds.length === 0) out.push({ message: "Anexe a NF de Serviços." });
  if (input.signerName.trim() === "") out.push({ message: "Informe o nome de quem assina." });
  if (input.signatureId === "") out.push({ message: "Faça a assinatura do responsável e toque em Confirmar assinatura." });
  if (input.uploadsBusy) out.push({ message: "Espere os arquivos terminarem de enviar." });
  return out;
}

export function buildFinalizeBody(input: FinalizeInput & { boletoIds: readonly string[]; conciliateLater: boolean; confirmIncomplete: boolean; clientId: string }): FinalizeBody {
  return {
    client_id: input.clientId,
    signer_name: input.signerName.trim(),
    signature_upload_id: input.signatureId,
    nf_parts_upload_ids: [...input.nfPartsIds],
    nf_services_upload_ids: [...input.nfServicesIds],
    boleto_upload_ids: [...input.boletoIds],
    conciliate_later: input.conciliateLater,
    confirm_incomplete: input.confirmIncomplete,
  };
}

/** Arquivos que o rascunho do servidor já cita (o nome original não vem, então fica um nome genérico). */
export function storedFilesFromBody(body: DiagnosticBody | null): StoredFile[] {
  if (!body) return [];
  const files: StoredFile[] = [];
  const add = (scope: string, purpose: "evidence" | "quote", uploadId: string) => files.push({ id: uploadId, scope, purpose, name: "Arquivo já enviado", contentType: "", bytes: 0, uploadId });
  for (const entry of body.appointments ?? []) for (const id of entry.evidence_upload_ids ?? []) add(evidenceScope(entry.appointment_id), "evidence", id);
  if (body.external_quote_upload_id) add(QUOTE_SCOPE, "quote", body.external_quote_upload_id);
  return files;
}

export const QUOTE_SCOPE = "quote";
export function evidenceScope(appointmentId: string): string { return `evidence:${appointmentId}`; }

/** Aplica na tela a resposta de "marcar item": troca o item e o resumo da execução, sem esperar nova consulta. */
export function applyExecuted(state: PublicState, item: PublicItem, execution: ExecutionSummary): PublicState {
  return {
    ...state,
    execution,
    appointments: state.appointments.map((appointment) => (appointment.id === item.appointment_id
      ? { ...appointment, items: appointment.items.map((other) => (other.id === item.id ? item : other)) }
      : appointment)),
  };
}
