import { useState } from "react";
import { ChevronLeft, ChevronRight, ImageOff, Maximize2 } from "lucide-react";
import { Button } from "ui";
import type { Schema } from "../shared/api";

type Photo = Schema["ChecklistPhoto"];

/** Carrossel de fotos do checklist: foto grande, anterior/próxima, miniaturas e "Ampliar". */
export function PhotoCarousel({ photos, onZoom }: { photos: Photo[]; onZoom(index: number): void }) {
  const [index, setIndex] = useState(0);
  if (photos.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma foto neste checklist.</p>;
  const current = Math.min(index, photos.length - 1);
  const photo = photos[current];
  const go = (delta: number) => setIndex((current + delta + photos.length) % photos.length);
  return (
    <div className="space-y-2">
      <div className="relative flex h-56 items-center justify-center overflow-hidden rounded-lg border bg-muted">
        {photo?.url && photo.status === "uploaded"
          ? <img src={photo.url} alt={`Foto ${current + 1} de ${photos.length}`} className="size-full object-contain" />
          : <span className="flex flex-col items-center gap-1 text-sm text-muted-foreground"><ImageOff aria-hidden="true" />Foto ainda não enviada</span>}
        <Button type="button" size="sm" variant="secondary" className="absolute right-2 top-2" onClick={() => onZoom(current)}><Maximize2 aria-hidden="true" />Ampliar</Button>
        {photos.length > 1 ? <>
          <Button type="button" size="icon" variant="secondary" className="absolute left-2 top-1/2 -translate-y-1/2" aria-label="Foto anterior" onClick={() => go(-1)}><ChevronLeft aria-hidden="true" /></Button>
          <Button type="button" size="icon" variant="secondary" className="absolute right-2 top-1/2 -translate-y-1/2" aria-label="Próxima foto" onClick={() => go(1)}><ChevronRight aria-hidden="true" /></Button>
        </> : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Foto {current + 1} de {photos.length}</p>
        {photos.length > 1 ? <div className="flex flex-wrap justify-end gap-1.5" role="group" aria-label="Miniaturas das fotos">
          {photos.map((candidate, position) => (
            <button key={candidate.id} type="button" onClick={() => setIndex(position)} aria-label={`Ver foto ${position + 1}`} aria-current={position === current} className={`size-10 overflow-hidden rounded border bg-muted ${position === current ? "ring-2 ring-primary" : ""}`}>
              {candidate.url && candidate.status === "uploaded" ? <img src={candidate.url} alt="" className="size-full object-cover" /> : null}
            </button>
          ))}
        </div> : null}
      </div>
    </div>
  );
}
