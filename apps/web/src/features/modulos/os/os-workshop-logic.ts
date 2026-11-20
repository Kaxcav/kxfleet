/**
 * Regras puras do fluxo da oficina no lado interno (sem React e sem rede): rótulos, e-mails de contato,
 * regulação, recotação, execução, conversa, avaliação e listas configuradas pela empresa.
 * Dados vêm de docs/frentes/relatorios/oficina-servidor.md e configuracoes.md.
 */
import type {
  ItemDecision, WorkshopAppointment, WorkshopFile, WorkshopItem, WorkshopLinkState, WorkshopPhase, WorkshopView,
} from "../../../lib/ops/workshop-api";
import type { SetupCategory, SetupLevel } from "../../../lib/ops/setup-api";

export const WORKSHOP_PHASE_LABELS: Record<Exclude<WorkshopPhase, "">, string> = {
  diagnostic: "Diagnóstico em andamento",
  regulation: "Ag. Regulação",
  execution: "Em execução",
  completed: "Finalizada",
};

export const AWAITING_CONCILIATION_LABEL = "Ag. conciliação";

export function workshopPhaseLabel(phase: string | undefined): string {
  if (!phase) return "";
  return WORKSHOP_PHASE_LABELS[phase as Exclude<WorkshopPhase, "">] ?? phase;
}

/** O.S. no fluxo da oficina: o servidor recusa "Avançar para…", então a tela não oferece o botão. */
export function canAdvanceManually(hasFlow: boolean | undefined): boolean {
  return hasFlow !== true;
}

// ---------- Contatos e link ----------

export const MAX_CONTACT_EMAILS = 5;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

/** Tira espaços e repetidos (sem diferenciar maiúsculas) e remove os vazios. */
export function normalizeEmails(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const email = value.trim();
    if (email === "" || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    result.push(email);
  }
  return result;
}

/** Mensagem de problema nos e-mails de contato, ou undefined quando estão certos. */
export function emailsProblem(values: readonly string[]): string | undefined {
  const emails = normalizeEmails(values);
  if (emails.length > MAX_CONTACT_EMAILS) return `Use no máximo ${MAX_CONTACT_EMAILS} e-mails de contato.`;
  const bad = emails.find((email) => !isValidEmail(email));
  return bad ? `O e-mail “${bad}” não parece certo.` : undefined;
}

/** O contato mudou em relação ao cadastro? (e-mails comparados sem ordem de maiúsculas, WhatsApp em texto). */
export function contactsChanged(
  saved: { contact_emails: readonly string[]; whatsapp: string },
  draft: { emails: readonly string[]; whatsapp: string },
): boolean {
  const a = normalizeEmails(saved.contact_emails).map((e) => e.toLowerCase());
  const b = normalizeEmails(draft.emails).map((e) => e.toLowerCase());
  return a.length !== b.length || a.some((email, index) => email !== b[index]) || saved.whatsapp.trim() !== draft.whatsapp.trim();
}

export type LinkAction = "issue" | "resend" | "none";

/** Qual ação de link cabe: reenviar (há link ativo), gerar (não há link ativo: nunca houve, venceu ou foi cancelado) ou nenhuma (O.S. encerrada, sem permissão). */
export function linkAction(state: Pick<WorkshopLinkState, "current"> | undefined, orderClosed: boolean, canOperate: boolean): LinkAction {
  if (!canOperate || orderClosed || !state) return "none";
  return state.current?.status === "active" ? "resend" : "issue";
}

/** Há link ativo que dá para cancelar? */
export function canCancelLink(state: Pick<WorkshopLinkState, "current"> | undefined, canOperate: boolean): boolean {
  return canOperate && state?.current?.status === "active";
}

/** Problema ao gerar o link, ou undefined. A oficina é obrigatória quando a O.S. ainda não tem uma. */
export function issueLinkProblem(input: { hasWorkshop: boolean; chosenId: string; emails: readonly string[]; sendEmail: boolean }): string | undefined {
  if (!input.hasWorkshop && !input.chosenId) return "Escolha a oficina que vai receber o link.";
  const problem = emailsProblem(input.emails);
  if (problem) return problem;
  if (input.sendEmail && normalizeEmails(input.emails).length === 0) return "Informe ao menos um e-mail de contato para enviar o link, ou desmarque o envio por e-mail.";
  return undefined;
}

// ---------- Regulação ----------

export const DECISION_LABELS: Record<ItemDecision, string> = {
  pending: "Sem decisão", accepted: "Aceito", refused: "Recusado", requote: "Recotação pedida",
};

export function itemDecisionLabel(decision: ItemDecision): string {
  return DECISION_LABELS[decision] ?? decision;
}

export function canRegulate(view: Pick<WorkshopView, "phase">, canOperate: boolean): boolean {
  return canOperate && view.phase === "regulation";
}

/** "Confirmar regulação" só com decisão em todos os itens vigentes. */
export function canConfirmRegulation(view: Pick<WorkshopView, "phase" | "pending_decisions" | "appointments">): boolean {
  return view.phase === "regulation" && view.pending_decisions === 0 && view.appointments.some((a) => a.items.length > 0);
}

export function pendingDecisionsLabel(count: number): string {
  if (count <= 0) return "Todos os itens têm decisão.";
  return count === 1 ? "1 item ainda sem decisão." : `${count} itens ainda sem decisão.`;
}

export function acceptAllAvailable(view: Pick<WorkshopView, "pending_decisions" | "phase">): boolean {
  return view.phase === "regulation" && view.pending_decisions > 0;
}

/** Valor líquido de um item (peça ou serviço); "Sem custo" vale zero. */
export function itemNet(item: Pick<WorkshopItem, "net_total" | "no_charge">): number {
  return item.no_charge ? 0 : item.net_total;
}

/** Soma dos itens vigentes por decisão, só para conferir com o que o servidor devolveu (o que vale é o do servidor). */
export function sumByDecision(appointments: readonly WorkshopAppointment[], decision: ItemDecision): number {
  let cents = 0;
  for (const appointment of appointments) {
    for (const item of appointment.items) {
      if (item.decision === decision || (decision === "pending" && item.decision === "requote")) cents += Math.round(itemNet(item) * 100);
    }
  }
  return cents / 100;
}

export function appointmentsWithItems(view: Pick<WorkshopView, "appointments">): WorkshopAppointment[] {
  return view.appointments.filter((appointment) => appointment.items.length > 0 || appointment.outcome !== null);
}

export const OUTCOME_LABELS: Record<string, string> = { compliant: "Conforme", non_compliant: "Não conforme", not_performed: "Não realizo" };

export function outcomeLabel(outcome: WorkshopAppointment["outcome"]): string {
  return outcome ? OUTCOME_LABELS[outcome] ?? outcome : "Sem resposta";
}

export const ITEM_KIND_LABELS = { part: "Peça", service: "Serviço" } as const;

// ---------- Nova cotação ----------

export type RequoteScope = "all" | "items";
export const REQUOTE_SCOPE_LABELS: Record<RequoteScope, string> = {
  all: "Recotar orçamento inteiro (peças e serviços)",
  items: "Recotar itens específicos",
};
export const REQUOTE_MESSAGE_MAX = 1000;

export function requoteProblem(input: { scope: RequoteScope; itemIds: readonly string[]; message: string }): string | undefined {
  if (input.message.trim() === "") return "Escreva o que a oficina precisa ajustar.";
  if (input.message.trim().length > REQUOTE_MESSAGE_MAX) return `A mensagem pode ter no máximo ${REQUOTE_MESSAGE_MAX} caracteres.`;
  if (input.scope === "items" && input.itemIds.length === 0) return "Marque os itens que a oficina deve cotar de novo.";
  return undefined;
}

/** Recotação não existe na regulação de um orçamento complementar. */
export function canRequote(view: Pick<WorkshopView, "phase" | "regulation_is_complementary">, canOperate: boolean): boolean {
  return canOperate && view.phase === "regulation" && !view.regulation_is_complementary;
}

/** Versões anteriores do orçamento: tudo menos a mais nova, da mais nova para a mais antiga. */
export function previousVersions<T extends { version: number }>(versions: readonly T[]): T[] {
  if (versions.length <= 1) return [];
  const sorted = [...versions].sort((a, b) => b.version - a.version);
  return sorted.slice(1);
}

export const VERSION_KIND_LABELS = { diagnostic: "Diagnóstico", requote: "Recotação", complementary: "Complementar" } as const;

// ---------- Execução e finalização ----------

export function executionProgress(view: Pick<WorkshopView, "appointments">): { approved: number; executed: number } {
  let approved = 0;
  let executed = 0;
  for (const appointment of view.appointments) {
    for (const item of appointment.items) {
      if (item.decision !== "accepted") continue;
      approved += 1;
      if (item.executed) executed += 1;
    }
  }
  return { approved, executed };
}

export function executionLabel(progress: { approved: number; executed: number }): string {
  if (progress.approved === 0) return "Nenhum item aprovado para executar.";
  return `${progress.executed} de ${progress.approved} ${progress.approved === 1 ? "item executado" : "itens executados"}`;
}

/** Arquivo de qualquer tipo que a tela oferece para baixar: sem endereço de leitura não há botão. */
export function downloadable(file: WorkshopFile | null | undefined): file is WorkshopFile {
  return Boolean(file && file.download_url);
}

export function fileName(file: Pick<WorkshopFile, "original_name" | "purpose">): string {
  return file.original_name.trim() || "Arquivo";
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

// ---------- Conversa ----------

export const CHAT_MAX = 2000;

export function chatProblem(text: string): string | undefined {
  if (text.trim() === "") return "Escreva a mensagem para enviar.";
  if (text.trim().length > CHAT_MAX) return `A mensagem pode ter no máximo ${CHAT_MAX} caracteres.`;
  return undefined;
}

/** A oficina só lê e responde quando a O.S. não está cancelada e já existe link da oficina. */
export function canSendToWorkshop(input: { hasWorkshopLink: boolean; cancelled: boolean }): boolean {
  return input.hasWorkshopLink && !input.cancelled;
}

/** Texto do aviso fixo ao lado do envio: deixa claro quem vai ler e quando falta o link da oficina. */
export function chatAudienceNotice(
  visibleToWorkshop: boolean,
  options: { hasWorkshopLink?: boolean; cancelled?: boolean } = {},
): string {
  if (options.cancelled) {
    return "Esta O.S. foi cancelada: a oficina não recebe mais mensagens. Você ainda pode registrar notas internas da equipe.";
  }
  if (options.hasWorkshopLink === false) {
    return "Para conversar com a oficina, gere o link da oficina no detalhe da O.S. As mensagens enviadas agora ficam internas para a equipe.";
  }
  return visibleToWorkshop
    ? "A oficina vai ler esta mensagem pelo link."
    : "Mensagem interna: só a equipe da empresa lê.";
}

// ---------- Avaliação ----------

export function canRate(view: Pick<WorkshopView, "phase" | "has_flow">, canOperate: boolean): boolean {
  return canOperate && view.has_flow && view.phase === "completed";
}

export function ratingProblem(stars: number): string | undefined {
  return Number.isInteger(stars) && stars >= 1 && stars <= 5 ? undefined : "Escolha de 1 a 5 estrelas.";
}

/** Nota da oficina: só existe com avaliações (a média vem do servidor). */
export function workshopRatingLabel(center: { rating: number; rating_count?: number }): string | undefined {
  if (center.rating <= 0) return undefined;
  if (center.rating_count === undefined) return center.rating.toFixed(1).replace(".", ",");
  if (center.rating_count <= 0) return undefined;
  return `${center.rating.toFixed(1).replace(".", ",")} (${center.rating_count} ${center.rating_count === 1 ? "avaliação" : "avaliações"})`;
}

// ---------- Categorias, prioridade e complexidade da empresa ----------

/** Categorias ativas e configuradas; vazio = a empresa não configurou (a tela mantém o comportamento atual). */
export function configuredCategoryOptions(categories: readonly SetupCategory[] | undefined): { id: string; label: string; color: string }[] {
  return (categories ?? []).filter((category) => category.active).map((category) => ({ id: category.id, label: category.name, color: category.color }));
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

export function validColor(color: string | undefined): string | undefined {
  return color && HEX_COLOR.test(color) ? color : undefined;
}

/** Nome e cor da prioridade/complexidade configurada; chave desconhecida ou sem configuração = o rótulo padrão. */
export function levelDisplay(levels: readonly SetupLevel[] | undefined, key: string | null | undefined, fallback: string): { label: string; color?: string } {
  if (!key) return { label: fallback };
  const level = levels?.find((candidate) => candidate.key === key);
  if (!level) return { label: fallback };
  return { label: level.name.trim() || fallback, color: validColor(level.color) };
}

// ---------- Histórico ----------

export const WORKSHOP_HISTORY_LABELS: Record<string, string> = {
  workshop_link: "Link da oficina",
  workshop_phase: "Fase da oficina",
  workshop_diagnostic: "Diagnóstico enviado pela oficina",
  workshop_complementary: "Orçamento complementar enviado",
  workshop_finalized: "Serviços finalizados pela oficina",
  workshop_feedback: "Oficina avaliada",
  regulation_item: "Regulação de item",
  responsible_assigned: "Responsável definido",
  executor_assigned: "Executor definido",
  auction_opened: "Leilão aberto",
  auction_accepted: "Leilão aceito",
  preventive_linked: "Ligada à preventiva",
};

/** Valor `from`/`to` do histórico: fase da oficina e decisão de item ganham rótulo; o resto fica como veio. */
export function workshopHistoryValue(kind: string, value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (kind === "workshop_phase") return workshopPhaseLabel(value);
  if (kind === "regulation_item") return DECISION_LABELS[value as ItemDecision] ?? value;
  if (kind === "workshop_diagnostic" || kind === "workshop_complementary") return `Versão ${value}`;
  // O servidor guarda o código da pessoa; o texto do histórico já diz quem e por qual regra, então o código não aparece.
  if (kind === "responsible_assigned" || kind === "executor_assigned" || kind === "auction_accepted") return "";
  return undefined;
}
