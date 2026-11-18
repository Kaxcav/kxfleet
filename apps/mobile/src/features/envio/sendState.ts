import { contarChecklists, contarFotos, plural } from "../../ui/textos";

// Estado do envio em palavras simples, calculado a partir da fila real. Função PURA.

export interface SendInput {
  /** Checklists esperando para enviar (fila: na vez, enviando ou com nova tentativa marcada). */
  waiting: number;
  /** Fotos/arquivos ainda sem subir. */
  photos: number;
  /** Checklists que o sistema não aceitou e ainda não foram corrigidos. */
  rejected: number;
  /** Há um envio em andamento neste momento. */
  syncing: boolean;
  online: boolean;
}

export type SendKind = "sending" | "waiting" | "photos" | "rejected" | "all_sent";
export type SendTone = "ok" | "warn" | "fail" | "neutral";

export interface SendState {
  kind: SendKind;
  headline: string;
  tone: SendTone;
  /** Frase de apoio: o que fazer ou o que vai acontecer (vazia quando não há o que dizer). */
  help: string;
  /** Linha própria dos recusados (toque para corrigir); presente sempre que houver recusado. */
  rejectedLine?: string;
}

export function rejectedLabel(count: number): string {
  return `${plural(count, "checklist recusado", "checklists recusados")} — toque para corrigir`;
}

export function describeSend(input: SendInput): SendState {
  const waiting = Math.max(0, input.waiting);
  const photos = Math.max(0, input.photos);
  const rejected = Math.max(0, input.rejected);
  const rejectedLine = rejected > 0 ? rejectedLabel(rejected) : undefined;
  const base = rejectedLine ? { rejectedLine } : {};
  const pending = waiting > 0 || photos > 0;

  if (input.syncing && pending) {
    return { kind: "sending", headline: "Enviando…", tone: "neutral", help: "Pode continuar usando o aplicativo.", ...base };
  }
  if (waiting > 0) {
    return {
      kind: "waiting",
      headline: `${contarChecklists(waiting)} esperando para enviar`,
      tone: "warn",
      help: input.online ? "Toque em Enviar agora ou aguarde: eles saem sozinhos." : "Eles saem sozinhos quando o celular tiver internet.",
      ...base,
    };
  }
  if (photos > 0) {
    return {
      kind: "photos",
      headline: `${contarFotos(photos)} esperando para enviar`,
      tone: "warn",
      help: input.online ? "Os checklists já foram enviados; as fotos sobem sozinhas." : "As fotos sobem sozinhas quando o celular tiver internet.",
      ...base,
    };
  }
  if (rejectedLine) {
    return { kind: "rejected", headline: rejectedLine, tone: "fail", help: "Nada mais está esperando para enviar.", rejectedLine };
  }
  return { kind: "all_sent", headline: "Tudo enviado", tone: "ok", help: "" };
}
