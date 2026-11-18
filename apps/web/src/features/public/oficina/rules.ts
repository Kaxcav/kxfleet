// Regras de arquivo por finalidade (iguais às do servidor): tipo e tamanho avisados ANTES de enviar.
import { contentTypeFromFile } from "../form-fill/media-rules";
import type { FilePurpose } from "./types";

const MIB = 1024 * 1024;
const IMAGES = ["image/jpeg", "image/png", "image/webp"] as const;
const DOCS = ["application/pdf", "image/jpeg", "image/png", "application/xml"] as const;

export interface PurposeRule { types: readonly string[]; maxBytes: number; accept: string }

export const PURPOSE_RULES: Record<FilePurpose, PurposeRule> = {
  evidence: { types: IMAGES, maxBytes: 5 * MIB, accept: "image/jpeg,image/png,image/webp" },
  execution: { types: IMAGES, maxBytes: 5 * MIB, accept: "image/jpeg,image/png,image/webp" },
  quote: { types: DOCS, maxBytes: 15 * MIB, accept: ".pdf,.xml,image/jpeg,image/png" },
  nf_parts: { types: DOCS, maxBytes: 15 * MIB, accept: ".pdf,.xml,image/jpeg,image/png" },
  nf_services: { types: DOCS, maxBytes: 15 * MIB, accept: ".pdf,.xml,image/jpeg,image/png" },
  boleto: { types: DOCS, maxBytes: 15 * MIB, accept: ".pdf,.xml,image/jpeg,image/png" },
  signature: { types: ["image/png"], maxBytes: 2 * MIB, accept: "image/png" },
};

export function isPhotoPurpose(purpose: FilePurpose): boolean {
  return purpose === "evidence" || purpose === "execution";
}

export function limitLabel(purpose: FilePurpose): string {
  return `${PURPOSE_RULES[purpose].maxBytes / MIB} MB`;
}

/** Aviso de formato e tamanho, mostrado antes de escolher o arquivo. */
export function limitHint(purpose: FilePurpose): string {
  const formats = isPhotoPurpose(purpose) ? "foto" : purpose === "signature" ? "imagem PNG" : "PDF, foto ou XML";
  return `${formats}, até ${limitLabel(purpose)}`;
}

interface FileLike { type: string; name: string; size: number }

/** Foto grande demais que o navegador pode refazer menor antes de enviar. */
export function shouldShrink(purpose: FilePurpose, file: FileLike): boolean {
  if (!isPhotoPurpose(purpose)) return false;
  const type = contentTypeFromFile(file.type, file.name);
  return type?.startsWith("image/") === true && file.size > PURPOSE_RULES[purpose].maxBytes;
}

/** Mensagem de recusa (tipo, vazio ou tamanho), ou `undefined` se o arquivo serve. */
export function fileProblem(purpose: FilePurpose, file: FileLike): string | undefined {
  const rule = PURPOSE_RULES[purpose];
  const type = contentTypeFromFile(file.type, file.name);
  if (!type || !rule.types.includes(type)) {
    if (purpose === "signature") return "Use uma imagem PNG da assinatura.";
    return isPhotoPurpose(purpose)
      ? "Esse arquivo não é uma foto. Escolha uma foto (JPEG, PNG ou WebP)."
      : "Esse formato não é aceito. Use PDF, foto (JPEG ou PNG) ou XML.";
  }
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.size > rule.maxBytes) return `O arquivo é grande demais. O limite é ${limitLabel(purpose)}.`;
  return undefined;
}
