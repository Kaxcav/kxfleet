import type { DraftStatus } from "../../types";
import { contarChecklists, contarFotos, formatTime } from "../../ui/textos";

// Lógica pura das telas de entrada, PIN, Início, Histórico e Perfil (sem react-native), para testar em Node.

export const PIN_MIN = 4;
export const PIN_MAX = 6;

/** Só números, no máximo 6: o que o campo de PIN aceita digitar ou colar. */
export function sanitizePin(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, PIN_MAX);
}

/** Uma posição por dígito possível: true = já digitado (aparece como ponto cheio). */
export function pinDots(length: number): boolean[] {
  const filled = Math.min(Math.max(0, length), PIN_MAX);
  return Array.from({ length: PIN_MAX }, (_, index) => index < filled);
}

export interface PinGuide {
  title: string;
  subtitle: string;
  /** O que falta para poder salvar/desbloquear, em frase simples. Vazio quando já pode. */
  missing: string;
  ready: boolean;
}

/** Diz em que passo a pessoa está e o que ainda falta, sem depender de erro. */
export function pinGuide(creating: boolean, pin: string, confirmation: string): PinGuide {
  if (!creating) {
    const left = PIN_MIN - pin.length;
    return {
      title: "Digite seu PIN",
      subtitle: "Seus checklists salvos neste aparelho continuam protegidos.",
      missing: left > 0 ? `Digite pelo menos ${PIN_MIN} números.` : "",
      ready: pin.length >= PIN_MIN,
    };
  }
  const title = "Crie um PIN";
  const subtitle = "Você vai digitar este PIN sempre que abrir o app.";
  if (pin.length < PIN_MIN) {
    return { title, subtitle, missing: `Passo 1: crie o PIN com ${PIN_MIN} a ${PIN_MAX} números.`, ready: false };
  }
  if (confirmation.length === 0) {
    return { title, subtitle, missing: "Passo 2: repita o mesmo PIN.", ready: false };
  }
  if (confirmation !== pin) {
    const prefix = pin.startsWith(confirmation);
    return {
      title,
      subtitle,
      missing: prefix ? "Passo 2: continue repetindo o PIN." : "A repetição ainda não confere com o PIN.",
      ready: false,
    };
  }
  return { title, subtitle, missing: "", ready: true };
}

/** Contagem regressiva do bloqueio no formato `m:ss`. */
export function countdownLabel(remainingMs: number): string {
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Quando o rascunho foi salvo: "hoje às 14:32", "ontem às 09:10" ou "dd/MM às 09:10". */
export function savedWhenLabel(value: string | number | Date, now: Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(date)) / 86_400_000);
  const time = formatTime(date);
  if (days === 0) return `hoje às ${time}`;
  if (days === 1) return `ontem às ${time}`;
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(date.getDate())}/${two(date.getMonth() + 1)} às ${time}`;
}

export interface DraftLike {
  status: DraftStatus;
  updatedAt: string | number | Date;
}

const IN_PROGRESS: ReadonlySet<DraftStatus> = new Set<DraftStatus>(["draft", "in_progress", "completed"]);

/** Rascunhos para continuar (ainda não enviados), do mais recente para o mais antigo. */
export function continuarRascunhos<T extends DraftLike>(drafts: readonly T[]): T[] {
  return drafts.filter((draft) => IN_PROGRESS.has(draft.status)).sort(byRecent);
}

/** Histórico: tudo o que já saiu do rascunho (na fila, enviado, recusado), do mais recente para o mais antigo. */
export function historicoDeEnviados<T extends DraftLike>(drafts: readonly T[]): T[] {
  return drafts.filter((draft) => !IN_PROGRESS.has(draft.status)).sort(byRecent);
}

function byRecent(a: DraftLike, b: DraftLike): number {
  return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
}

/** Linha de resumo do que espera para enviar ("2 checklists e 3 fotos"); vazio quando nada espera. */
export function esperandoResumo(queue: { checklists: number; photos: number }): string {
  const parts = [
    queue.checklists > 0 ? contarChecklists(queue.checklists) : "",
    queue.photos > 0 ? contarFotos(queue.photos) : "",
  ].filter(Boolean);
  return parts.join(" e ");
}

/** Total de itens esperando (checklists + fotos), para o número em destaque no Início. */
export function totalEsperando(queue: { checklists: number; photos: number }): number {
  return Math.max(0, queue.checklists) + Math.max(0, queue.photos);
}

/** Frase da sincronização no Perfil. */
export function sincronizacaoLabel(queue: { checklists: number; photos: number }, online: boolean): string {
  const resumo = esperandoResumo(queue);
  if (!resumo) return online ? "Tudo enviado. Nada esperando." : "Sem internet. Nada esperando para enviar.";
  return online ? `${resumo} esperando para enviar.` : `${resumo} esperando para enviar. Saem sozinhos quando voltar a internet.`;
}

/** Primeira letra do nome da empresa/pessoa, para identificar quando não há símbolo próprio. */
export function iniciais(name: string | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0]?.[0] ?? "";
  const last = words.length > 1 ? words[words.length - 1]?.[0] ?? "" : "";
  return (first + last).toUpperCase();
}
