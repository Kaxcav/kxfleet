import { FileText } from "lucide-react";
import type { Schema } from "../shared/api";
import { documentLabel, mediaKind } from "./template-labels";

type Photo = Schema["ChecklistPhoto"];

/** Vídeo, arquivos (PDF e demais documentos) e assinatura de um item (as fotos ficam nas miniaturas do próprio item). */
export function ItemMedia({ itemCode, photos }: { itemCode: string; photos: Photo[] }) {
  const rest = photos.filter((photo) => ["video", "pdf", "document", "signature"].includes(mediaKind(photo.content_type) ?? ""));
  if (rest.length === 0) return null;
  return <div className="flex flex-wrap gap-3 pb-4" aria-label={`Arquivos de ${itemCode}`}>
    {rest.map((photo) => {
      const kind = mediaKind(photo.content_type);
      if (!photo.url || photo.status !== "uploaded") return <span key={photo.id} className="rounded-md border px-3 py-2 text-xs text-muted-foreground">Arquivo pendente de envio</span>;
      if (kind === "video") return <video key={photo.id} src={photo.url} controls preload="metadata" aria-label={`Vídeo de ${itemCode}`} className="max-h-56 max-w-full rounded-md border bg-muted" />;
      if (kind === "pdf" || kind === "document") return <a key={photo.id} href={photo.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-accent"><FileText className="size-4" aria-hidden="true" />Abrir arquivo {documentLabel(photo.content_type)}</a>;
      return <img key={photo.id} src={photo.url} alt={`Assinatura de ${itemCode}`} className="max-h-32 rounded-md border bg-card object-contain" />;
    })}
  </div>;
}
