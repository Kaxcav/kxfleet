import { useRef, useState, type ChangeEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button, Label } from "ui";
import { stockApi, type StockMovementEntry, type StockMovementFile } from "../../../lib/ops/stock-api";
import { friendlyError } from "../../shared/errors";
import {
  buildStockMovementPresignRequest,
  formatStockFileSize,
  sha256Hex,
  STOCK_FILE_ACCEPT,
  STOCK_FILE_MAX_COUNT,
  stockMovementFileProblem,
} from "./stock-logic";
import { useStockKeys } from "./stock-queries";

/**
 * Envia arquivos de uma movimentação de estoque: pede a URL assinada, envia direto ao armazenamento e confirma.
 */
export async function uploadStockMovementFiles(movementId: string, files: File[]): Promise<StockMovementFile[]> {
  const hashed = await Promise.all(files.map(async (file) => ({ file, sha256: await sha256Hex(await file.arrayBuffer()) })));
  const { files: targets } = await stockApi.presignMovementFiles(movementId, buildStockMovementPresignRequest(hashed));
  for (const target of targets) {
    const item = hashed.find((entry) => entry.sha256 === target.sha256);
    if (!item) throw new Error("Não foi possível preparar o envio do anexo. Tente de novo.");
    const response = await fetch(target.upload_url, { method: "PUT", headers: target.headers, body: item.file });
    if (!response.ok) throw new Error("O envio do anexo não terminou. Tente de novo.");
  }
  const confirmed = await stockApi.confirmMovementFiles(movementId, targets.map((target) => target.upload_id));
  return confirmed.files;
}

/**
 * Envia a mesma lista de arquivos para cada movimentação gerada por um passo (ex.: entrega ou transferência).
 */
export async function uploadFilesToMovements(movementIds: readonly string[], files: File[]): Promise<void> {
  if (files.length === 0 || movementIds.length === 0) return;
  for (const id of movementIds) {
    await uploadStockMovementFiles(id, files);
  }
}

/**
 * Campo para escolher anexos (até 4 arquivos, imagem ou PDF, até 10 MB) ao registrar uma movimentação.
 */
export function MovementFilesField({
  id = "stock-movement-files",
  label = "Anexos da movimentação (opcional)",
  queued,
  onQueuedChange,
  disabled = false,
}: {
  id?: string;
  label?: string;
  queued: File[];
  onQueuedChange(files: File[]): void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const full = queued.length >= STOCK_FILE_MAX_COUNT;

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const accepted: File[] = [];
    for (const file of picked) {
      const issue = stockMovementFileProblem(file, queued.length + accepted.length);
      if (issue) {
        setProblem(`${file.name}: ${issue}`);
        return;
      }
      accepted.push(file);
    }
    setProblem("");
    onQueuedChange([...queued, ...accepted]);
  };

  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="mt-2 space-y-2">
        <input
          ref={inputRef}
          id={id}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          type="file"
          multiple
          accept={STOCK_FILE_ACCEPT}
          onChange={onPick}
          disabled={disabled || full}
        />
        <Button type="button" variant="outline" size="sm" disabled={disabled || full} onClick={() => inputRef.current?.click()}>
          <Paperclip aria-hidden="true" />
          Escolher arquivos
        </Button>
        <p className="text-xs text-muted-foreground">
          Envie nota fiscal ou comprovante, em imagem ou PDF, de até 10 MB. Máximo de {STOCK_FILE_MAX_COUNT} arquivos.
        </p>
        {problem ? <p className="text-xs text-destructive" role="alert">{problem}</p> : null}
        {queued.length > 0 ? (
          <ul className="divide-y rounded-md border" aria-label="Anexos escolhidos para a movimentação">
            {queued.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {file.name}
                  <span className="ml-2 text-xs text-muted-foreground">{formatStockFileSize(file.size)}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remover ${file.name}`}
                  onClick={() => onQueuedChange(queued.filter((_, i) => i !== index))}
                >
                  <Trash2 aria-hidden="true" />
                  Remover
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Célula/bloco de anexos de uma movimentação já registrada no histórico:
 * quem consulta pode abrir os arquivos; quem opera também pode anexar e remover.
 */
export function MovementFilesCell({
  movement,
  canOperate,
}: {
  movement: Pick<StockMovementEntry, "id" | "files">;
  canOperate: boolean;
}) {
  const keys = useStockKeys();
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");
  const files = movement.files ?? [];
  const full = files.length >= STOCK_FILE_MAX_COUNT;

  const upload = useMutation({
    mutationFn: (picked: File[]) => uploadStockMovementFiles(movement.id, picked),
    onSuccess: () => {
      setProblem("");
      void keys.refreshAll();
    },
    onError: (error) =>
      setProblem(friendlyError(error, { fallback: "Não foi possível enviar o anexo da movimentação.", keepDetail: true })),
  });

  const remove = useMutation({
    mutationFn: (fileId: string) => stockApi.removeMovementFile(movement.id, fileId),
    onSuccess: () => {
      setProblem("");
      void keys.refreshAll();
    },
    onError: (error) =>
      setProblem(friendlyError(error, { fallback: "Não foi possível remover o anexo da movimentação.", keepDetail: true })),
  });

  const busy = upload.isPending || remove.isPending;

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const accepted: File[] = [];
    for (const file of picked) {
      const issue = stockMovementFileProblem(file, files.length + accepted.length);
      if (issue) {
        setProblem(`${file.name}: ${issue}`);
        return;
      }
      accepted.push(file);
    }
    setProblem("");
    upload.mutate(accepted);
  };

  if (!canOperate && files.length === 0) {
    return <span className="text-xs text-muted-foreground">--</span>;
  }

  return (
    <div className="space-y-1.5">
      {files.length > 0 ? (
        <ul className="space-y-1" aria-label="Anexos da movimentação">
          {files.map((file) => (
            <li key={file.id} className="flex flex-wrap items-center gap-1.5 text-xs">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="max-w-44 truncate font-medium" title={file.original_name || "Anexo"}>
                {file.original_name || "Anexo"}
              </span>
              <span className="text-muted-foreground">({formatStockFileSize(file.bytes)})</span>
              {file.download_url ? (
                <Button asChild variant="ghost" size="sm" className="h-6 px-1.5 text-xs">
                  <a href={file.download_url} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-3" aria-hidden="true" />
                    Abrir
                  </a>
                </Button>
              ) : null}
              {canOperate ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-6 px-1.5 text-xs"
                  disabled={busy}
                  aria-label={`Remover ${file.original_name || "anexo"}`}
                  onClick={() => remove.mutate(file.id)}
                >
                  <Trash2 className="size-3" aria-hidden="true" />
                  Remover
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {canOperate && !full ? (
        <div>
          <input
            ref={inputRef}
            id={`mov-files-${movement.id}`}
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            type="file"
            multiple
            accept={STOCK_FILE_ACCEPT}
            onChange={onPick}
            disabled={busy}
          />
          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={busy} onClick={() => inputRef.current?.click()}>
            {upload.isPending ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : <Paperclip className="size-3" aria-hidden="true" />}
            {upload.isPending ? "Enviando..." : "Anexar"}
          </Button>
        </div>
      ) : null}
      {problem ? <p className="text-xs text-destructive" role="alert">{problem}</p> : null}
    </div>
  );
}
