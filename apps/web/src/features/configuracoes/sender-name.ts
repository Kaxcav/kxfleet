// Nome do remetente dos e-mails: as mesmas regras do servidor
// (apps/api/internal/notifications/settings.go), para a prévia da tela mostrar
// exatamente o que vai no e-mail.

/** Endereço real de envio (fixo: é o único que o provedor de e-mail aceita). */
export const SENDER_ADDRESS = "noreply@hyperfleet.app";
export const DEFAULT_SENDER_NAME = "HyperFleet";
export const SENDER_NAME_MAX = 60;

const DROPPED = new Set(["<", ">", "\"", "'", "\\", ",", ";", ":", "@"]);

function isControl(char: string): boolean {
  const code = char.codePointAt(0) ?? 0;
  return code < 0x20 || (code >= 0x7f && code <= 0x9f);
}

/** Tira o que quebraria o cabeçalho do e-mail, junta espaços e limita o tamanho. */
export function cleanSenderName(raw: string): string {
  let kept = "";
  for (const char of raw) {
    if (isControl(char)) kept += " ";
    else if (!DROPPED.has(char)) kept += char;
  }
  const joined = kept.split(/\s+/u).filter(Boolean).join(" ");
  return [...joined].slice(0, SENDER_NAME_MAX).join("").trim();
}

/** Como o remetente aparece para quem recebe: `Nome <endereço>`; vazio usa o nome padrão. */
export function senderPreview(raw: string): string {
  return `${cleanSenderName(raw) || DEFAULT_SENDER_NAME} <${SENDER_ADDRESS}>`;
}
