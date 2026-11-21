import { useRef, useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button, Label } from "ui";
import { friendlyError } from "../../shared/errors";
import {
  cnhFilesQueryKey,
  condutoresApi,
  uploadCnhFiles,
  type DriverCnhFile,
} from "./condutores-api";
import {
  CNH_FILE_ACCEPT,
  CNH_FILE_MAX_COUNT,
  cnhFileProblem,
  formatFileSize,
} from "./condutores-logic";

/**
 * Arquivos da CNH (frente e verso). Condutor já cadastrado: envia na hora, abre e remove.
 * Condutor novo: guarda os arquivos escolhidos e o formulário os envia logo depois de salvar.
 */
export function CnhFilesField({
  driverId,
  queued,
  onQueuedChange,
}: {
  driverId?: string;
  queued: File[];
  onQueuedChange(files: File[]): void;
}) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState("");

  const filesQuery = useQuery({
    queryKey: cnhFilesQueryKey(driverId ?? "novo"),
    queryFn: () => condutoresApi.listCnhFiles(driverId as string),
    enabled: Boolean(driverId),
  });
  const saved: DriverCnhFile[] = filesQuery.data?.files ?? [];
  const count = driverId ? saved.length : queued.length;

  const uploadMutation = useMutation({
    mutationFn: (files: File[]) => uploadCnhFiles(driverId as string, files),
    onSuccess: (files) => {
      queryClient.setQueryData(cnhFilesQueryKey(driverId as string), { files });
      setProblem("");
    },
    onError: (error) =>
      setProblem(friendlyError(error, { fallback: "Não foi possível enviar o arquivo da CNH.", keepDetail: true })),
  });

  const removeMutation = useMutation({
    mutationFn: (fileId: string) => condutoresApi.removeCnhFile(driverId as string, fileId),
    onSuccess: (_result, fileId) => {
      queryClient.setQueryData<{ files: DriverCnhFile[] }>(cnhFilesQueryKey(driverId as string), (current) => ({
        files: (current?.files ?? []).filter((file) => file.id !== fileId),
      }));
      setProblem("");
    },
    onError: (error) =>
      setProblem(friendlyError(error, { fallback: "Não foi possível remover o arquivo da CNH.", keepDetail: true })),
  });

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length === 0) return;
    const accepted: File[] = [];
    for (const file of picked) {
      const issue = cnhFileProblem(file, count + accepted.length);
      if (issue) {
        setProblem(`${file.name}: ${issue}`);
        return;
      }
      accepted.push(file);
    }
    setProblem("");
    if (driverId) uploadMutation.mutate(accepted);
    else onQueuedChange([...queued, ...accepted]);
  };

  const busy = uploadMutation.isPending || removeMutation.isPending;
  const full = count >= CNH_FILE_MAX_COUNT;

  return (
    <div>
      <Label htmlFor="driver-form-cnh-files">Arquivo da CNH</Label>
      <div className="mt-2 space-y-2">
        <input
          ref={inputRef}
          id="driver-form-cnh-files"
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          type="file"
          multiple
          accept={CNH_FILE_ACCEPT}
          onChange={onPick}
          disabled={busy || full}
        />
        <Button type="button" variant="outline" size="sm" disabled={busy || full} onClick={() => inputRef.current?.click()}>
          {uploadMutation.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />}
          {uploadMutation.isPending ? "Enviando…" : "Escolher arquivos"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Envie a frente e o verso da CNH, em imagem ou PDF, de até 10 MB. Máximo de {CNH_FILE_MAX_COUNT} arquivos.
        </p>
        {problem ? <p className="text-xs text-status-fail" role="alert">{problem}</p> : null}

        {driverId ? (
          filesQuery.isError ? (
            <p className="text-xs text-status-fail" role="alert">Não foi possível carregar os arquivos da CNH.</p>
          ) : saved.length > 0 ? (
            <ul className="divide-y rounded-md border" aria-label="Arquivos da CNH enviados">
              {saved.map((file) => (
                <li key={file.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">
                    {file.original_name || "Arquivo da CNH"}
                    <span className="ml-2 text-xs text-muted-foreground">{formatFileSize(file.bytes)}</span>
                  </span>
                  {file.download_url ? (
                    <Button asChild variant="ghost" size="sm">
                      <a href={file.download_url} target="_blank" rel="noopener noreferrer">
                        <ExternalLink aria-hidden="true" />
                        Abrir
                      </a>
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`Remover ${file.original_name || "arquivo da CNH"}`}
                    onClick={() => removeMutation.mutate(file.id)}
                  >
                    <Trash2 aria-hidden="true" />
                    Remover
                  </Button>
                </li>
              ))}
            </ul>
          ) : null
        ) : queued.length > 0 ? (
          <ul className="divide-y rounded-md border" aria-label="Arquivos da CNH escolhidos">
            {queued.map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-2 px-3 py-2 text-sm">
                <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate">
                  {file.name}
                  <span className="ml-2 text-xs text-muted-foreground">{formatFileSize(file.size)}</span>
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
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
        {!driverId && queued.length > 0 ? (
          <p className="text-xs text-muted-foreground">Os arquivos são enviados quando você cadastrar o condutor.</p>
        ) : null}
      </div>
    </div>
  );
}
