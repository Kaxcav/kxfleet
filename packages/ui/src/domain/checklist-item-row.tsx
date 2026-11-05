import { ImageOff } from "lucide-react";
import { StatusBadge, type DomainStatus } from "./status-badge";

export interface ChecklistItemPhoto { id: string; item_code?: string | null; status: "pending" | "uploaded"; url?: string }
export interface ChecklistItemData {
  section_code: string;
  item_code: string;
  answer: DomainStatus;
  value_number?: number | null;
  value_text?: string | null;
  severity?: "low" | "medium" | "high" | "critical";
  label?: string;
}
interface ChecklistItemRowProps {
  item: ChecklistItemData;
  photos: ChecklistItemPhoto[];
  onPhotoClick(photoId: string): void;
}

export function ChecklistItemRow({ item, photos, onPhotoClick }: ChecklistItemRowProps) {
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{item.label ?? item.item_code.replaceAll("_", " ")}</p>
          <StatusBadge status={item.answer} />
          {item.severity ? <StatusBadge status={item.severity} /> : null}
        </div>
        <p className="mt-1 font-mono text-xs text-muted-foreground">{item.section_code}/{item.item_code}</p>
        {item.value_text ? <p className="mt-2 text-sm text-muted-foreground">{item.value_text}</p> : null}
        {item.value_number !== undefined && item.value_number !== null ? <p className="mt-2 font-mono text-sm tabular-nums">{new Intl.NumberFormat("pt-BR").format(item.value_number)}</p> : null}
      </div>
      {photos.length > 0 ? (
        <div className="flex flex-wrap gap-2" aria-label={`Fotos de ${item.item_code}`}>
          {photos.map((photo) => {
            return <button key={photo.id} type="button" className="relative size-20 overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onPhotoClick(photo.id)} aria-label={`Ampliar foto de ${item.item_code}`}>
              {photo.url && photo.status === "uploaded" ? <img src={photo.url} alt={`Evidência de ${item.item_code}`} className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-muted-foreground"><ImageOff aria-hidden="true" /><span className="sr-only">Foto pendente</span></span>}
            </button>;
          })}
        </div>
      ) : null}
    </div>
  );
}
