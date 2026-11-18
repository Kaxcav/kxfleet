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
/** Último recurso quando o item não tem rótulo: "freio_servico" -> "Freio servico". */
function readableCode(code: string): string {
  const text = code.replaceAll("_", " ").replaceAll(".", " ").trim();
  return text.length === 0 ? "Item" : text.charAt(0).toUpperCase() + text.slice(1);
}
interface ChecklistItemRowProps {
  item: ChecklistItemData;
  photos: ChecklistItemPhoto[];
  onPhotoClick(photoId: string): void;
  /** Nome da seção (ex.: "Cabine"), mostrado em texto pequeno. Sem ele, nada é mostrado: o código cru nunca aparece. */
  sectionLabel?: string;
}

export function ChecklistItemRow({ item, photos, onPhotoClick, sectionLabel }: ChecklistItemRowProps) {
  const name = item.label ?? readableCode(item.item_code);
  return (
    <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{name}</p>
          <StatusBadge status={item.answer} />
          {item.severity ? <StatusBadge status={item.severity} /> : null}
        </div>
        {sectionLabel ? <p className="mt-1 text-xs text-muted-foreground">{sectionLabel}</p> : null}
        {item.value_text ? <p className="mt-2 text-sm text-muted-foreground">{item.value_text}</p> : null}
        {item.value_number !== undefined && item.value_number !== null ? <p className="mt-2 font-mono text-sm tabular-nums">{new Intl.NumberFormat("pt-BR").format(item.value_number)}</p> : null}
      </div>
      {photos.length > 0 ? (
        <div className="flex flex-wrap gap-2" aria-label={`Fotos de ${name}`}>
          {photos.map((photo) => {
            return <button key={photo.id} type="button" className="relative size-20 overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onPhotoClick(photo.id)} aria-label={`Ampliar foto de ${name}`}>
              {photo.url && photo.status === "uploaded" ? <img src={photo.url} alt={`Foto de ${name}`} className="size-full object-cover" /> : <span className="flex size-full items-center justify-center text-muted-foreground"><ImageOff aria-hidden="true" /><span className="sr-only">Foto pendente</span></span>}
            </button>;
          })}
        </div>
      ) : null}
    </div>
  );
}
