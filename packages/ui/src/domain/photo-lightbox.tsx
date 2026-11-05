import { ChevronLeft, ChevronRight, ImageOff } from "lucide-react";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../components/ui/dialog";
import type { ChecklistItemPhoto } from "./checklist-item-row";

interface PhotoLightboxProps {
  photos: ChecklistItemPhoto[];
  index: number;
  open: boolean;
  onOpenChange(open: boolean): void;
  onIndexChange(index: number): void;
}

export function PhotoLightbox({ photos, index, open, onOpenChange, onIndexChange }: PhotoLightboxProps) {
  const photo = photos[index];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl" aria-label="Visualizador de fotos">
        <DialogHeader><DialogTitle>Evidência da vistoria</DialogTitle><DialogDescription>{photos.length > 0 ? `Foto ${index + 1} de ${photos.length}` : "Nenhuma foto"}</DialogDescription></DialogHeader>
        <div className="flex min-h-72 items-center justify-center overflow-hidden rounded-lg bg-muted">
          {photo?.url && photo.status === "uploaded" ? <img src={photo.url} alt={`Evidência ${index + 1} da vistoria`} className="max-h-[70vh] max-w-full object-contain" /> : <div className="flex flex-col items-center gap-2 text-muted-foreground"><ImageOff aria-hidden="true" /><span>Foto indisponível ou ainda pendente.</span></div>}
        </div>
        {photos.length > 1 ? <div className="flex items-center justify-between">
          <Button variant="outline" onClick={() => onIndexChange((index - 1 + photos.length) % photos.length)}><ChevronLeft aria-hidden="true" />Anterior</Button>
          <Button variant="outline" onClick={() => onIndexChange((index + 1) % photos.length)}>Próxima<ChevronRight aria-hidden="true" /></Button>
        </div> : null}
      </DialogContent>
    </Dialog>
  );
}
