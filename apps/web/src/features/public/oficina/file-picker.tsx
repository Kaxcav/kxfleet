import { useRef, useState } from "react";
import { CheckCircle2, Paperclip, RotateCcw, X } from "lucide-react";
import { Button } from "ui";
import { ErrorNote } from "../form-fill/layout";
import { limitHint, PURPOSE_RULES } from "./rules";
import type { FilePurpose } from "./types";
import type { Uploads } from "./use-uploads";

interface Props {
  uploads: Uploads;
  scope: string;
  purpose: FilePurpose;
  /** Texto do botão (literal da plataforma quando existe). */
  label: string;
  /** Quantos arquivos cabem neste lugar (padrão: sem limite próprio, vale o da O.S.). */
  maxCount?: number;
  multiple?: boolean;
  disabled?: boolean;
  /** Marca o campo como obrigatório para leitor de tela. */
  required?: boolean;
}

/** Botão grande de anexar, com aviso de formato e tamanho antes, progresso, nova tentativa e remoção. */
export function FilePicker({ uploads, scope, purpose, label, maxCount, multiple = true, disabled, required }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string>();
  const files = uploads.filesOf(scope);
  const full = maxCount !== undefined && files.filter((file) => file.status !== "error").length >= maxCount;

  const onPick = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setMessage(await uploads.add(scope, purpose, Array.from(list), maxCount));
    if (input.current) input.current.value = "";
  };

  return <div>
    <Button type="button" variant="outline" className="h-14 w-full justify-start gap-3 px-4 text-base" disabled={disabled || full} onClick={() => input.current?.click()}>
      <Paperclip aria-hidden="true" className="size-5 shrink-0" /><span className="text-left">{label}{required ? <span className="sr-only"> (obrigatório)</span> : null}</span>
    </Button>
    <p className="mt-1 text-sm text-muted-foreground">{limitHint(purpose)}</p>
    <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept={PURPOSE_RULES[purpose].accept} multiple={multiple && maxCount !== 1} onChange={(event) => void onPick(event.target.files)} />
    {message ? <ErrorNote>{message}</ErrorNote> : null}
    {files.length > 0 ? <ul className="mt-2 space-y-2">
      {files.map((file) => <li key={file.id} className="rounded-lg border bg-background p-3 text-base">
        <div className="flex items-center gap-2">
          {file.status === "done" ? <CheckCircle2 className="size-5 shrink-0 text-status-ok" aria-hidden="true" /> : null}
          <span className="min-w-0 flex-1 break-words">{file.name}</span>
          <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Remover ${file.name}`} onClick={() => uploads.remove(file.id)}><X aria-hidden="true" /></Button>
        </div>
        {file.status === "hashing" || file.status === "uploading" ? <div role="status" className="mt-2">
          <p className="text-sm text-muted-foreground">{file.status === "hashing" ? "Preparando…" : `Enviando… ${file.progress}%`}</p>
          <progress className="mt-1 h-2 w-full" max={100} value={file.status === "hashing" ? 0 : file.progress} aria-label={`Envio de ${file.name}`} />
        </div> : null}
        {file.status === "done" ? <p className="mt-1 text-sm text-muted-foreground">Enviado</p> : null}
        {file.status === "error" ? <div className="mt-2">
          <p role="alert" className="text-sm text-destructive">{file.error ?? "O envio falhou."}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => uploads.retry(file.id)}><RotateCcw aria-hidden="true" />Tentar de novo</Button>
            <Button type="button" variant="outline" className="h-11" onClick={() => uploads.remove(file.id)}><X aria-hidden="true" />Remover</Button>
          </div>
        </div> : null}
      </li>)}
    </ul> : null}
  </div>;
}
