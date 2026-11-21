import { useState } from "react";
import { FileText, Video } from "lucide-react";
import { PhotoLightbox } from "ui";
import type { Schema } from "../shared/api";
import { splitRevealedFiles } from "./hidden-media";
import { documentLabel, mediaKind } from "./template-labels";

type Photo = Schema["ChecklistPhoto"];

/** Arquivos de questão sigilosa já revelados: miniaturas (ampliam ao tocar) e links para vídeo e anexo. */
export function RevealedFiles({ files, label }: { files: Photo[]; label: string }) {
  const { thumbs, links } = splitRevealedFiles(files);
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 space-y-2" aria-label={`Arquivos revelados de ${label}`}>
      {thumbs.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {thumbs.map((photo, position) => (
            <button key={photo.id} type="button" className="size-16 overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring" aria-label={`Ampliar arquivo de ${label}`} onClick={() => { setIndex(position); setOpen(true); }}>
              <img src={photo.url} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
      {links.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {links.map((file) => (
            <a key={file.id} href={file.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent">
              {mediaKind(file.content_type) === "video" ? <><Video className="size-4" aria-hidden="true" />Abrir vídeo</> : <><FileText className="size-4" aria-hidden="true" />Abrir arquivo {documentLabel(file.content_type)}</>}
            </a>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">Os arquivos ficam visíveis por 5 minutos.</p>
      <PhotoLightbox photos={thumbs} index={index} open={open} onOpenChange={setOpen} onIndexChange={setIndex} />
    </div>
  );
}
