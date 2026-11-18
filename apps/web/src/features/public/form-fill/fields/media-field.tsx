import { useRef, useState } from "react";
import { Camera, CheckCircle2, FileUp, RotateCw, Trash2, Video } from "lucide-react";
import { Button } from "ui";
import { acceptAttribute, filesOf, mediaAttachedLabel, mediaCountLabel, mediaLimit, mediaMin, uploadingLabel } from "../media-rules";
import type { FillFile } from "../types";
import type { FileUploads, UploadItem } from "../use-file-uploads";
import { ErrorNote } from "../layout";

interface Props {
  item: UploadItem;
  uploads: FileUploads;
  /** Rótulo do botão (padrão por tipo). */
  buttonLabel?: string;
}

const KIND = {
  photo: { title: "Envie a foto", button: "Tirar ou escolher foto", icon: Camera },
  video: { title: "Envie o vídeo", button: "Gravar ou escolher vídeo", icon: Video },
  attachment: { title: "Selecione um arquivo", button: "Escolher arquivo", icon: FileUp },
} as const;

function kindOf(item: UploadItem) {
  return item.type === "video" ? KIND.video : item.type === "attachment" ? KIND.attachment : KIND.photo;
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function FileRow({ file, item, uploads }: { file: FillFile; item: UploadItem; uploads: FileUploads }) {
  const working = file.status === "hashing" || file.status === "uploading";
  return <li className="rounded-xl border p-3">
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium">{file.name}</p>
        <p className="text-sm text-muted-foreground">{formatSize(file.bytes)}</p>
      </div>
      {file.status === "done" ? <CheckCircle2 className="size-6 text-status-ok" aria-label="Enviado" /> : null}
      {!working ? <Button type="button" variant="ghost" className="h-12 w-12" aria-label={`Remover ${file.name}`} onClick={() => uploads.remove(file.id)}><Trash2 aria-hidden="true" /></Button> : null}
    </div>
    {working ? <div className="mt-2" role="status">
      <p className="text-sm">{uploadingLabel(item)}</p>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full bg-primary transition-all" style={{ width: `${file.status === "hashing" ? 5 : Math.max(5, file.progress)}%` }} /></div>
      <p className="sr-only">{file.progress}%</p>
    </div> : null}
    {file.status === "error" ? <div className="mt-2">
      <p role="alert" className="text-base text-destructive">{file.error}</p>
      <Button type="button" variant="outline" className="mt-2 h-12" onClick={() => uploads.retry(file.id)}><RotateCw aria-hidden="true" />Tentar de novo</Button>
    </div> : null}
  </li>;
}

/** Foto, vídeo ou arquivo: seletor do aparelho (no celular oferece a câmera), envio por arquivo com progresso. */
export function MediaField({ item, uploads, buttonLabel }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<string>();
  const kind = kindOf(item);
  const Icon = kind.icon;
  const own = uploads.files.filter((file) => file.itemCode === item.code);
  const counted = filesOf(item, uploads.files).length;
  const limit = mediaLimit(item);
  const min = mediaMin(item);
  const single = limit === 1;
  const requirement = limit !== undefined && min === limit ? mediaCountLabel(item, limit) : limit !== undefined ? `até ${mediaCountLabel(item, limit)}` : undefined;
  const pick = async (list: FileList | null) => {
    const picked = list ? Array.from(list) : [];
    if (input.current) input.current.value = "";
    if (picked.length === 0) return;
    setNotice(await uploads.addFiles(item, picked));
  };
  return <div>
    <p className="text-base font-medium">{kind.title}{requirement ? <span className="font-normal text-muted-foreground"> · {requirement}</span> : null}</p>
    {item.type === "attachment" ? <p className="mt-1 text-sm text-muted-foreground">Tamanho máximo: 15MB</p> : null}
    <input ref={input} type="file" className="sr-only" tabIndex={-1} aria-hidden="true" accept={acceptAttribute(item)} multiple={!single} onChange={(event) => void pick(event.target.files)} />
    <Button type="button" variant="outline" className="mt-3 h-16 w-full border-2 border-dashed text-lg" onClick={() => input.current?.click()}>
      <Icon className="size-6" aria-hidden="true" />{buttonLabel ?? kind.button}
    </Button>
    {notice ? <ErrorNote>{notice}</ErrorNote> : null}
    {own.length > 0 ? <ul className="mt-4 space-y-3" aria-label="Arquivos anexados">{own.map((file) => <FileRow key={file.id} file={file} item={item} uploads={uploads} />)}</ul> : null}
    {counted > 0 ? <p className="mt-3 text-sm text-muted-foreground">{mediaAttachedLabel(item, counted)}</p> : null}
  </div>;
}
