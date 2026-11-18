import { newUuid } from "./uuid";
import { useCallback, useMemo, useRef, useState } from "react";
import { formLinkApi, putFile, sha256Hex } from "./api";
import { prepareFile } from "./file-intake";
import { canAddMore, filesOf, mediaMaxMessage } from "./media-rules";
import { PublicApiError } from "./problem";
import { presignFailureMessage } from "./submit-outcome";
import type { FillFile, FormItem, PublicLimits } from "./types";

// Envio de arquivos: calcula o sha256 no navegador, pede o endereço de envio (presign), envia direto ao
// armazenamento e só então o arquivo pode ser citado no envio final. Progresso por arquivo e nova tentativa.

export type UploadItem = Pick<FormItem, "code" | "type" | "label" | "config">;

interface Options {
  token: string;
  limits: PublicLimits;
  initial: FillFile[];
  getReceipt(): string | undefined;
  /** O comprovante do código por e-mail venceu: a tela volta a pedir o código. */
  onReceiptLost(): void;
}

export interface FileUploads {
  files: readonly FillFile[];
  /** Há arquivo sendo calculado ou enviado? Bloqueia o `Finalizar`. */
  busy: boolean;
  /** Arquivos neste instante (lê o valor mais novo, mesmo antes da próxima renderização). */
  getFiles(): readonly FillFile[];
  /** Anexa os arquivos escolhidos ao item; devolve a mensagem de recusa (limite, tipo, tamanho) ou undefined. */
  addFiles(item: UploadItem, picked: readonly File[]): Promise<string | undefined>;
  /** Assinatura desenhada: item de assinatura (com `item`) ou assinatura final do formulário (sem `item`). */
  addSignature(blob: Blob, item?: UploadItem): Promise<string | undefined>;
  remove(id: string): void;
  retry(id: string): void;
}

function newId(): string {
  return newUuid();
}

export function useFileUploads({ token, limits, initial, getReceipt, onReceiptLost }: Options): FileUploads {
  const [files, setFiles] = useState<FillFile[]>(initial);
  const filesRef = useRef<FillFile[]>(initial);
  const blobs = useRef(new Map<string, Blob>());

  const commit = useCallback((next: FillFile[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);

  const patch = useCallback((id: string, change: Partial<FillFile>) => {
    commit(filesRef.current.map((file) => (file.id === id ? { ...file, ...change } : file)));
  }, [commit]);

  const run = useCallback(async (id: string) => {
    const blob = blobs.current.get(id);
    const file = filesRef.current.find((candidate) => candidate.id === id);
    if (!blob || !file) return;
    try {
      patch(id, { status: "hashing", progress: 0, error: undefined });
      const sha256 = file.sha256 ?? await sha256Hex(blob);
      const duplicate = filesRef.current.some((other) => other.id !== id && other.status !== "error" && other.sha256 === sha256);
      if (duplicate) {
        patch(id, { sha256, status: "error", error: "Esse mesmo arquivo já foi anexado. Escolha outro." });
        return;
      }
      patch(id, { sha256, status: "uploading", progress: 0 });
      const request = {
        sha256,
        bytes: file.bytes,
        content_type: file.contentType,
        ...(file.itemCode === null ? { purpose: "signature" as const } : { item_code: file.itemCode }),
      };
      const { uploads } = await formLinkApi.presign(token, [request], getReceipt());
      const upload = uploads.find((candidate) => candidate.sha256 === sha256) ?? uploads[0];
      if (!upload) throw new PublicApiError(500, "", "", []);
      await putFile(upload, blob, (percent) => patch(id, { progress: percent }));
      patch(id, { status: "done", progress: 100 });
    } catch (error) {
      if (error instanceof PublicApiError && error.status === 401) {
        patch(id, { status: "error", error: "Confirme o código do e-mail de novo e toque em “Tentar de novo”." });
        onReceiptLost();
        return;
      }
      patch(id, { status: "error", error: presignFailureMessage(error) });
    }
  }, [getReceipt, onReceiptLost, patch, token]);

  const enqueue = useCallback((blob: Blob, meta: { itemCode: string | null; name: string; contentType: string }) => {
    const id = newId();
    blobs.current.set(id, blob);
    commit([...filesRef.current, {
      id, itemCode: meta.itemCode, name: meta.name, contentType: meta.contentType, bytes: blob.size,
      status: "hashing", progress: 0, takenAt: new Date().toISOString(),
    }]);
    void run(id);
  }, [commit, run]);

  const addFiles = useCallback(async (item: UploadItem, picked: readonly File[]): Promise<string | undefined> => {
    let message: string | undefined;
    for (const file of picked) {
      const own = filesOf(item, filesRef.current).length;
      if (!canAddMore(item, own)) return mediaMaxMessage(item);
      if (filesRef.current.filter((candidate) => candidate.status !== "error").length >= limits.max_files) {
        return `Você já anexou o máximo de ${limits.max_files} arquivos neste formulário. Remova algum para anexar outro.`;
      }
      const result = await prepareFile(item, file, limits);
      if (!result.ok) {
        message = result.message;
        continue;
      }
      enqueue(result.file.blob, { itemCode: item.code, name: result.file.name, contentType: result.file.contentType });
    }
    return message;
  }, [enqueue, limits]);

  const addSignature = useCallback(async (blob: Blob, item?: UploadItem): Promise<string | undefined> => {
    if (blob.size > limits.max_image_bytes) return "A assinatura ficou grande demais. Limpe e assine de novo, com traços simples.";
    // Assinatura nova substitui a anterior.
    const previous = filesRef.current.filter((file) => (item ? file.itemCode === item.code : file.itemCode === null));
    for (const old of previous) blobs.current.delete(old.id);
    commit(filesRef.current.filter((file) => !previous.includes(file)));
    enqueue(blob, { itemCode: item?.code ?? null, name: "assinatura.png", contentType: "image/png" });
    return undefined;
  }, [commit, enqueue, limits.max_image_bytes]);

  const remove = useCallback((id: string) => {
    blobs.current.delete(id);
    commit(filesRef.current.filter((file) => file.id !== id));
  }, [commit]);

  const retry = useCallback((id: string) => {
    if (blobs.current.has(id)) void run(id);
    else remove(id);
  }, [remove, run]);

  const busy = useMemo(() => files.some((file) => file.status === "hashing" || file.status === "uploading"), [files]);

  const getFiles = useCallback(() => filesRef.current, []);

  return { files, busy, getFiles, addFiles, addSignature, remove, retry };
}
