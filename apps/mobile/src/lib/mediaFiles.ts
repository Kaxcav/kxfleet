import { CryptoDigestAlgorithm, digest } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { Image } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { IMAGE_QUALITY_RETRY, planImageCompression } from "./binary";

import { normalizeUri, type MediaFileOnDisk } from "../features/rascunho/descartar";
import { acceptedContentTypes, attachmentFormatMessage, checkMediaFile, contentTypeFromFile, extensionFor, isImageType, MAX_IMAGE_BYTES } from "../features/vistoria/media";
import type { CapturedPhoto, PhotoContentType, TemplateItem } from "../types";

// Camada de aparelho (expo-file-system / document-picker): só orquestra; as regras vivem em media.ts.

/** Copia o arquivo para a pasta de documentos do app (o cache do sistema pode ser limpo antes do envio). */
export function importLocalFile(sourceUri: string, contentType: PhotoContentType): { uri: string; bytes: number } {
  const folder = new Directory(Paths.document, "media");
  if (!folder.exists) folder.create({ intermediates: true });
  const target = new File(folder, `${uuidv7()}.${extensionFor(contentType)}`);
  new File(sourceUri).copy(target);
  return { uri: target.uri, bytes: target.size ?? 0 };
}

export function localFileSize(uri: string): number {
  return new File(uri).size ?? 0;
}

/** SHA-256 do arquivo. Lê os bytes uma única vez (limite de 50 MiB do vídeo); o envio em si é por streaming. */
export async function sha256OfFile(uri: string): Promise<string> {
  const bytes = await new File(uri).bytes();
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const hashed = new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, buffer));
  return Array.from(hashed, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Monta o registro do arquivo local (já copiado para o app e conferido) para anexar ao item. */
export async function captureLocalFile(item: Pick<TemplateItem, "code" | "type" | "label">, source: { uri: string; contentType: PhotoContentType; fileName?: string }): Promise<CapturedPhoto> {
  const size = localFileSize(source.uri);
  const problem = checkMediaFile(item, { contentType: source.contentType, bytes: size, ...(source.fileName ? { fileName: source.fileName } : {}) });
  if (problem) throw new Error(problem);
  const stored = importLocalFile(source.uri, source.contentType);
  return {
    id: uuidv7(),
    itemCode: item.code,
    uri: stored.uri,
    bytes: stored.bytes,
    sha256: await sha256OfFile(stored.uri),
    contentType: source.contentType,
    takenAt: new Date().toISOString(),
    ...(source.fileName ? { fileName: source.fileName } : {}),
  };
}

/** Largura e altura da imagem (ausentes se o sistema não conseguir ler: aí não redimensiona, só recomprime). */
function imageSize(uri: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    Image.getSize(uri, (width, height) => resolve({ width, height }), () => resolve({}));
  });
}

/** Abre o seletor de arquivos (documentos da SPEC onda 3 E ou imagem). Devolve undefined se o usuário cancelar. */
export async function pickAttachment(item: Pick<TemplateItem, "code" | "type" | "label">): Promise<CapturedPhoto | undefined> {
  const result = await DocumentPicker.getDocumentAsync({
    // Qualquer arquivo: o formato é conferido por MIME/extensão depois, com a mensagem exata da plataforma anterior.
    type: "*/*",
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return undefined;
  let contentType = contentTypeFromFile(asset.mimeType, asset.name);
  let uri = asset.uri;
  // PNG não é aceito como anexo. Imagem grande (lado maior > 1600 px ou > 700 KB) é redimensionada e recomprimida
  // antes de checar o limite, para não mandar foto de vários MB; se ainda passar de 2 MiB, tenta com menos qualidade.
  if (contentType && isImageType(contentType)) {
    const bytes = asset.size ?? localFileSize(uri);
    const size = await imageSize(uri);
    const plan = planImageCompression({ ...size, bytes, isPng: contentType === "image/png" });
    if (plan.recompress) {
      const actions = plan.resize ? [{ resize: plan.resize }] : [];
      let converted = await manipulateAsync(uri, actions, { compress: plan.compress, format: SaveFormat.JPEG });
      if (localFileSize(converted.uri) > MAX_IMAGE_BYTES) {
        converted = await manipulateAsync(uri, actions, { compress: IMAGE_QUALITY_RETRY, format: SaveFormat.JPEG });
      }
      uri = converted.uri;
      contentType = "image/jpeg";
    }
  }
  if (!contentType || !acceptedContentTypes(item).includes(contentType)) throw new Error(attachmentFormatMessage(asset.name));
  return captureLocalFile(item, { uri, contentType, fileName: asset.name });
}

function mediaFolder(): Directory {
  return new Directory(Paths.document, "media");
}

/** Arquivos da pasta de mídia do aplicativo, com a data da última alteração (ausente = desconhecida). */
export function listMediaFolderFiles(): MediaFileOnDisk[] {
  const folder = mediaFolder();
  if (!folder.exists) return [];
  const files: MediaFileOnDisk[] = [];
  for (const entry of folder.list()) {
    if (!(entry instanceof File)) continue;
    let modifiedAt: number | undefined;
    try {
      modifiedAt = entry.info().modificationTime;
    } catch {
      modifiedAt = undefined;
    }
    files.push({ uri: entry.uri, modifiedAt });
  }
  return files;
}

/** Apaga arquivos da pasta de mídia (nunca fora dela). Devolve quantos foram apagados; erro num arquivo não para os demais. */
export function deleteMediaFiles(uris: readonly string[]): number {
  const root = normalizeUri(mediaFolder().uri).replace(/\/?$/, "/");
  let deleted = 0;
  for (const uri of uris) {
    if (!normalizeUri(uri).startsWith(root)) continue;
    try {
      const file = new File(uri);
      if (file.exists) {
        file.delete();
        deleted += 1;
      }
    } catch {
      // arquivo em uso ou já removido: a próxima limpeza tenta de novo
      continue;
    }
  }
  return deleted;
}
