import { useCallback, useMemo, useRef, useState } from "react";
import { putFile, sha256Hex } from "../form-fill/api";
import { recompressImage } from "../form-fill/file-intake";
import { contentTypeFromFile } from "../form-fill/media-rules";
import { newUuid } from "../form-fill/uuid";
import { friendlyMessage, workshopPublicApi } from "./api";
import type { StoredFile } from "./local-draft";
import { fileProblem, PURPOSE_RULES, shouldShrink } from "./rules";
import type { FilePurpose } from "./types";

// Envio de arquivos: calcula o sha256, pede o endereço de envio (presign), envia direto ao armazenamento
// e só então o arquivo pode ser citado no envio final. Progresso por arquivo e nova tentativa.

export interface UploadFile {
  id: string;
  /** Onde o arquivo vale: `evidence:<apontamento>`, `quote`, `execution:<item>`, `nf_parts`, `signature`... */
  scope: string;
  purpose: FilePurpose;
  name: string;
  contentType: string;
  bytes: number;
  status: "hashing" | "uploading" | "done" | "error";
  progress: number;
  uploadId?: string;
  sha256?: string;
  error?: string;
}

export interface Uploads {
  files: readonly UploadFile[];
  busy: boolean;
  filesOf(scope: string): UploadFile[];
  /** Ids dos arquivos já enviados de um escopo. */
  idsOf(scope: string): string[];
  add(scope: string, purpose: FilePurpose, picked: readonly File[], maxCount?: number): Promise<string | undefined>;
  addBlob(scope: string, purpose: FilePurpose, blob: Blob, name: string): Promise<string | undefined>;
  remove(id: string): void;
  retry(id: string): void;
  clearScope(scope: string): void;
  restore(stored: readonly StoredFile[]): void;
  /** Só os concluídos, no formato guardado no rascunho local. */
  toStored(): StoredFile[];
}

export function useUploads(token: string, maxFiles: number, onChange?: () => void): Uploads {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const filesRef = useRef<UploadFile[]>([]);
  const blobs = useRef(new Map<string, Blob>());

  const commit = useCallback((next: UploadFile[]) => {
    filesRef.current = next;
    setFiles(next);
    onChange?.();
  }, [onChange]);

  const patch = useCallback((id: string, change: Partial<UploadFile>) => {
    commit(filesRef.current.map((file) => (file.id === id ? { ...file, ...change } : file)));
  }, [commit]);

  const run = useCallback(async (id: string) => {
    const blob = blobs.current.get(id);
    const file = filesRef.current.find((candidate) => candidate.id === id);
    if (!blob || !file) return;
    try {
      patch(id, { status: "hashing", progress: 0, error: undefined });
      const sha256 = file.sha256 ?? await sha256Hex(blob);
      patch(id, { sha256, status: "uploading", progress: 0 });
      const { files: presigned } = await workshopPublicApi.presign(token, [{ purpose: file.purpose, content_type: file.contentType, bytes: file.bytes, sha256, name: file.name }]);
      const target = presigned.find((candidate) => candidate.sha256 === sha256) ?? presigned[0];
      if (!target) throw new Error("sem endereço de envio");
      await putFile({ sha256, object_key: "", upload_url: target.upload_url, headers: target.headers, expires_at: target.expires_at }, blob, (percent) => patch(id, { progress: percent }));
      patch(id, { status: "done", progress: 100, uploadId: target.upload_id });
    } catch (error) {
      patch(id, { status: "error", error: friendlyMessage(error, "O envio falhou. Toque em “Tentar de novo”.") });
    }
  }, [patch, token]);

  const enqueue = useCallback((scope: string, purpose: FilePurpose, blob: Blob, name: string, contentType: string) => {
    const id = newUuid();
    blobs.current.set(id, blob);
    commit([...filesRef.current, { id, scope, purpose, name, contentType, bytes: blob.size, status: "hashing", progress: 0 }]);
    void run(id);
  }, [commit, run]);

  const add = useCallback(async (scope: string, purpose: FilePurpose, picked: readonly File[], maxCount?: number): Promise<string | undefined> => {
    let message: string | undefined;
    for (const original of picked) {
      const own = filesRef.current.filter((file) => file.scope === scope && file.status !== "error").length;
      if (maxCount !== undefined && own >= maxCount) return `Você já anexou o máximo de ${maxCount} ${maxCount === 1 ? "arquivo" : "arquivos"} aqui.`;
      if (filesRef.current.filter((file) => file.status !== "error").length >= maxFiles) return "Você já anexou o máximo de arquivos desta O.S.";
      let blob: Blob = original;
      let name = original.name;
      let contentType = contentTypeFromFile(original.type, original.name);
      if (shouldShrink(purpose, original)) {
        const smaller = await recompressImage(original, PURPOSE_RULES[purpose].maxBytes);
        if (!smaller) { message = "Não foi possível diminuir esta foto. Tire outra, com menos qualidade."; continue; }
        blob = smaller; contentType = "image/jpeg"; name = `${name.replace(/\.[^./\\]+$/, "") || "foto"}.jpg`;
      }
      const problem = fileProblem(purpose, { type: contentType ?? "", name, size: blob.size });
      if (problem || !contentType) { message = problem ?? "Esse formato não é aceito."; continue; }
      enqueue(scope, purpose, blob, name, contentType);
    }
    return message;
  }, [enqueue, maxFiles]);

  const addBlob = useCallback(async (scope: string, purpose: FilePurpose, blob: Blob, name: string): Promise<string | undefined> => {
    const problem = fileProblem(purpose, { type: blob.type, name, size: blob.size });
    if (problem) return problem;
    // Arquivo novo do mesmo escopo substitui o anterior (assinatura).
    const previous = filesRef.current.filter((file) => file.scope === scope);
    for (const old of previous) blobs.current.delete(old.id);
    commit(filesRef.current.filter((file) => file.scope !== scope));
    enqueue(scope, purpose, blob, name, blob.type);
    return undefined;
  }, [commit, enqueue]);

  const remove = useCallback((id: string) => {
    blobs.current.delete(id);
    commit(filesRef.current.filter((file) => file.id !== id));
  }, [commit]);

  const retry = useCallback((id: string) => {
    if (blobs.current.has(id)) void run(id);
    else remove(id);
  }, [remove, run]);

  const clearScope = useCallback((scope: string) => {
    for (const file of filesRef.current.filter((candidate) => candidate.scope === scope)) blobs.current.delete(file.id);
    commit(filesRef.current.filter((file) => file.scope !== scope));
  }, [commit]);

  const restore = useCallback((stored: readonly StoredFile[]) => {
    const known = new Set(filesRef.current.map((file) => file.id));
    const extra: UploadFile[] = stored.filter((file) => !known.has(file.id)).map((file) => ({
      id: file.id, scope: file.scope, purpose: file.purpose, name: file.name, contentType: file.contentType, bytes: file.bytes,
      status: "done", progress: 100, uploadId: file.uploadId,
    }));
    if (extra.length > 0) commit([...filesRef.current, ...extra]);
  }, [commit]);

  const filesOf = useCallback((scope: string) => filesRef.current.filter((file) => file.scope === scope), []);
  const idsOf = useCallback((scope: string) => filesRef.current.filter((file) => file.scope === scope && file.status === "done" && file.uploadId).map((file) => file.uploadId ?? ""), []);
  const toStored = useCallback((): StoredFile[] => filesRef.current
    .filter((file) => file.status === "done" && file.uploadId)
    .map((file) => ({ id: file.id, scope: file.scope, purpose: file.purpose, name: file.name, contentType: file.contentType, bytes: file.bytes, uploadId: file.uploadId ?? "" })), []);

  const busy = useMemo(() => files.some((file) => file.status === "hashing" || file.status === "uploading"), [files]);

  return { files, busy, filesOf, idsOf, add, addBlob, remove, retry, clearScope, restore, toStored };
}
