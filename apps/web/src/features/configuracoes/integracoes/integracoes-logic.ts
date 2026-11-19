/** Regras puras da tela de Integrações (testadas em integracoes-logic.test.ts). */
import type { Delivery, DeliveryStatus, HeaderInput, Integration, IntegrationEventDef, IntegrationInput, IntegrationPolicy } from "../../../lib/ops/integrations-api";

export type DeliveryFilterValue = "all" | "sent" | "queued" | "retrying" | "failed";
export type ExtendedDelivery = Delivery & { queued?: boolean };
export type ExtendedIntegration = Integration & { last_is_test?: boolean };

export const DELIVERY_STATUS_FILTER: ReadonlyArray<{ value: DeliveryFilterValue; label: string }> = [
  { value: "all", label: "Todas as situações" },
  { value: "sent", label: "Enviado" },
  { value: "queued", label: "Na fila de envio" },
  { value: "retrying", label: "Aguardando nova tentativa" },
  { value: "failed", label: "Falhou" },
];

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  sent: "Enviado",
  pending: "Aguardando nova tentativa",
  failed: "Falhou",
};

/** Verdadeiro quando a entrega está na fila imediata (recém-criada ou recém-reenviada). */
export function isQueuedDelivery(d: Pick<ExtendedDelivery, "status" | "attempts" | "queued">): boolean {
  return d.status === "pending" && (d.queued === true || (d.queued === undefined && d.attempts === 0));
}

/** Hora curta (HH:mm) em português para a próxima tentativa agendada. */
export function formatQueueTime(iso: string | undefined, timeZone = "America/Sao_Paulo"): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone }).format(date);
}

/** Rótulo da situação da entrega, incluindo o horário da próxima tentativa enquanto está na fila. */
export function deliveryStatusLabel(
  d: Pick<ExtendedDelivery, "status" | "attempts" | "queued" | "next_attempt_at">,
  timeZone = "America/Sao_Paulo",
): string {
  if (d.status === "pending") {
    const nextTime = formatQueueTime(d.next_attempt_at, timeZone);
    if (isQueuedDelivery(d)) {
      return nextTime ? `Na fila — próxima tentativa às ${nextTime}` : "Na fila de envio";
    }
    return nextTime ? `Aguardando nova tentativa — próxima às ${nextTime}` : "Aguardando nova tentativa";
  }
  return DELIVERY_STATUS_LABEL[d.status];
}

/** Resumo da coluna "Última entrega", diferenciando envio de teste de entrega real. */
export interface LastDeliverySummary {
  badge: string;
  variant: "default" | "secondary" | "destructive" | "outline";
  dateText: string;
  fullText: string;
}

export function lastDeliverySummary(
  item: Pick<ExtendedIntegration, "last_delivery_at" | "last_status" | "last_is_test">,
  formatAt: (iso: string) => string,
): LastDeliverySummary | null {
  if (!item.last_delivery_at || !item.last_status) return null;
  const dateText = formatAt(item.last_delivery_at);
  if (item.last_is_test) {
    if (item.last_status === "sent") {
      return { badge: "Teste enviado", variant: "outline", dateText, fullText: `Teste enviado ${dateText}` };
    }
    if (item.last_status === "failed") {
      return { badge: "Teste falhou", variant: "destructive", dateText, fullText: `Teste falhou ${dateText}` };
    }
    return { badge: "Teste na fila", variant: "secondary", dateText, fullText: `Teste na fila ${dateText}` };
  }
  if (item.last_status === "sent") {
    return { badge: "Enviado", variant: "default", dateText, fullText: `Enviado ${dateText}` };
  }
  if (item.last_status === "failed") {
    return { badge: "Falhou", variant: "destructive", dateText, fullText: `Falhou ${dateText}` };
  }
  return { badge: "Na fila de envio", variant: "secondary", dateText, fullText: `Na fila de envio ${dateText}` };
}

export function eventLabel(key: string, events: readonly IntegrationEventDef[]): string {
  return events.find((e) => e.key === key)?.label ?? key;
}

/** "Abertura de O.S, Fechamento de O.S". */
export function eventsSummary(keys: readonly string[], events: readonly IntegrationEventDef[]): string {
  return keys.map((k) => eventLabel(k, events)).join(", ");
}

/** Converte a espera do servidor ("30s", "2m0s", "1h0m0s") em texto simples. */
export function waitLabel(raw: string): string {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (!m) return raw;
  const [h, min, s] = [Number(m[1] ?? 0), Number(m[2] ?? 0), Number(m[3] ?? 0)];
  const parts: string[] = [];
  if (h) parts.push(h === 1 ? "1 hora" : `${h} horas`);
  if (min) parts.push(min === 1 ? "1 minuto" : `${min} minutos`);
  if (s) parts.push(s === 1 ? "1 segundo" : `${s} segundos`);
  return parts.join(" e ") || raw;
}

/** Frase única da política de repetição, montada com os números que o servidor aplica. */
export function retryPolicyText(p: IntegrationPolicy): string {
  const waits = p.backoff.map(waitLabel).join(", ");
  return `Se o seu sistema não responder ou der erro de servidor, o envio é repetido com espera crescente (${waits}). São até ${p.max_attempts} tentativas no total; depois disso a entrega fica como "Falhou" e pode ser reenviada à mão.`;
}

export function limitsText(p: IntegrationPolicy): string {
  return `Cada envio espera até ${p.timeout_seconds} segundos pela resposta. O histórico é apagado depois de ${p.retention_days} dias. Cada empresa pode ter até ${p.max_integrations} integrações e até ${p.rate_per_minute} envios por minuto.`;
}

// ---------- formulário ----------

export interface IntegrationDraft {
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  /** Na edição, só envia cabeçalhos se a pessoa pedir para trocá-los (os valores guardados não voltam do servidor). */
  replaceHeaders: boolean;
  headers: HeaderInput[];
}

export const EMPTY_DRAFT: IntegrationDraft = { name: "", url: "", events: [], enabled: true, replaceHeaders: true, headers: [] };

export function draftFromIntegration(i: Integration): IntegrationDraft {
  return { name: i.name, url: i.url, events: [...i.events], enabled: i.enabled, replaceHeaders: false, headers: [] };
}

export function toggleEvent(events: readonly string[], key: string): string[] {
  return events.includes(key) ? events.filter((e) => e !== key) : [...events, key];
}

/** Primeira pendência do formulário em português simples, ou null se pode salvar. */
export function validateDraft(d: IntegrationDraft): string | null {
  if (d.name.trim() === "") return "Informe o nome da integração.";
  const url = d.url.trim();
  if (url === "") return "Informe o endereço (URL) da integração.";
  if (!/^https:\/\//i.test(url)) return "Só são aceitos endereços que começam com https://.";
  if (d.events.length === 0) return "Escolha pelo menos um evento.";
  if (d.replaceHeaders) {
    const seen = new Set<string>();
    for (const h of d.headers) {
      const name = h.name.trim();
      if (name === "" && h.value === "") continue;
      if (name === "" || h.value === "") return "Preencha o nome e o valor de cada cabeçalho, ou remova a linha.";
      if (seen.has(name.toLowerCase())) return `O cabeçalho ${name} aparece duas vezes.`;
      seen.add(name.toLowerCase());
    }
  }
  return null;
}

export function inputFromDraft(d: IntegrationDraft): IntegrationInput {
  const input: IntegrationInput = { name: d.name.trim(), url: d.url.trim(), events: d.events, enabled: d.enabled };
  if (d.replaceHeaders) input.headers = d.headers.filter((h) => h.name.trim() !== "" || h.value !== "").map((h) => ({ name: h.name.trim(), value: h.value }));
  return input;
}

// ---------- como conferir a assinatura ----------

export const SIGNATURE_HEADERS = { signature: "X-Hyperfleet-Signature", timestamp: "X-Hyperfleet-Timestamp", delivery: "X-Hyperfleet-Delivery", event: "X-Hyperfleet-Event" } as const;

export const SIGNATURE_STEPS: readonly string[] = [
  `Pegue o texto exato recebido (o corpo), sem alterar nada, e o valor do cabeçalho ${SIGNATURE_HEADERS.timestamp}.`,
  "Monte um texto novo: o horário, um ponto e o corpo (horário + \".\" + corpo).",
  "Calcule o HMAC-SHA256 desse texto usando o segredo da integração e escreva o resultado em letras minúsculas (hexadecimal).",
  `Compare com o cabeçalho ${SIGNATURE_HEADERS.signature}, que vem como sha256= seguido do resultado. Se for diferente, recuse.`,
  "Recuse também se o horário estiver muito longe do relógio do seu servidor (por exemplo, mais de 5 minutos): isso barra reenvio de pedidos antigos.",
  `Guarde o valor de ${SIGNATURE_HEADERS.delivery}: ele é único por entrega e é o mesmo nas repetições. Se já processou esse valor, ignore.`,
];

export const SIGNATURE_EXAMPLE = `// Exemplo em Node.js: "corpoBruto" é o corpo recebido, sem alterar
const crypto = require("crypto");

function confere(corpoBruto, cabecalhos, segredo) {
  const horario = cabecalhos["x-hyperfleet-timestamp"];
  if (Math.abs(Date.now() / 1000 - Number(horario)) > 300) return false;
  const esperado = "sha256=" + crypto
    .createHmac("sha256", segredo)
    .update(horario + "." + corpoBruto)
    .digest("hex");
  const recebido = cabecalhos["x-hyperfleet-signature"] || "";
  return esperado.length === recebido.length &&
    crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(recebido));
}`;

/** Corpo com recuo legível quando for JSON. */
export function prettyBody(body: string | undefined): string {
  if (!body) return "";
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

/** Código HTTP (ou "Sem resposta") para uma tentativa encerrada. */
export function httpLabel(code: number | null | undefined): string {
  return code ? String(code) : "Sem resposta";
}

/** Coluna "Código de resposta": na fila indica quando o código pertence à tentativa anterior. */
export function deliveryHttpLabel(d: Pick<Delivery, "status" | "status_code">): string {
  if (d.status === "pending") {
    return d.status_code ? `${d.status_code} (tentativa anterior)` : "Ainda não enviado";
  }
  return httpLabel(d.status_code);
}
