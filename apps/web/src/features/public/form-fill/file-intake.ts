import {
  canRecompress, checkMediaFile, COMPRESSION_STEPS, contentTypeFromFile, maxBytesFor, planScale,
} from "./media-rules";
import type { FormItem, PublicLimits } from "./types";

// Prepara o arquivo escolhido no aparelho: confere tipo e tamanho e, para foto grande (a câmera do celular
// gera arquivos de vários MB), refaz em JPEG menor no próprio navegador para caber no limite do servidor.

export interface PreparedFile {
  blob: Blob;
  name: string;
  contentType: string;
}

export type IntakeResult = { ok: true; file: PreparedFile } | { ok: false; message: string };

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** Refaz a imagem em JPEG até caber em `maxBytes`; `undefined` se o navegador não consegue ler a imagem. */
export async function recompressImage(file: Blob, maxBytes: number): Promise<Blob | undefined> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return undefined;
  }
  try {
    for (const step of COMPRESSION_STEPS) {
      const size = planScale(bitmap.width, bitmap.height, step.maxEdge);
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      if (!context) return undefined;
      context.drawImage(bitmap, 0, 0, size.width, size.height);
      const blob = await canvasToBlob(canvas, step.quality);
      if (blob && blob.size > 0 && blob.size <= maxBytes) return blob;
    }
    return undefined;
  } finally {
    bitmap.close();
  }
}

function renamedJpeg(name: string): string {
  const base = name.replace(/\.[^./\\]+$/, "") || "foto";
  return `${base}.jpg`;
}

/** Valida e, se preciso, comprime. Mensagens no texto da plataforma anterior (anexo) ou da tela. */
export async function prepareFile(item: Pick<FormItem, "type" | "label" | "config">, file: File, limits: PublicLimits): Promise<IntakeResult> {
  const detected = contentTypeFromFile(file.type, file.name);
  const needsConversion = canRecompress(detected, item)
    && (detected === undefined || detected === "image/png" || detected.startsWith("image/") && file.size > maxBytesFor("image/jpeg", limits) || !["image/jpeg", "image/webp"].includes(detected));
  if (needsConversion && item.type !== "video") {
    const recompressed = await recompressImage(file, limits.max_image_bytes);
    if (recompressed) return { ok: true, file: { blob: recompressed, name: renamedJpeg(file.name), contentType: "image/jpeg" } };
    // Já era JPEG/WebP pequeno o bastante? Cai na conferência normal abaixo.
  }
  const problem = checkMediaFile(item, { contentType: detected, bytes: file.size, name: file.name }, limits);
  if (problem) return { ok: false, message: problem };
  return { ok: true, file: { blob: file, name: file.name, contentType: detected ?? file.type } };
}
