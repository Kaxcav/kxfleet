import { deriveAnswer, isBlankAnswer, payloadJson } from "./answers";
import { headerPayload } from "./header";
import { itemClass, requiresFinalSignature } from "./itemTypes";
import { draftPathAnswers, flattenItems, reachableItems } from "./path";
import type { ChecklistPayload, DraftAnswer, InspectionDraft, SyncItem, SyncPhoto, SyncSignature, TemplateItem } from "../../types";

// Montagem do payload de sincronização a partir do rascunho. Fica fora de
// src/types.ts para que aquele arquivo continue só com tipos e sem depender
// dos módulos de vistoria (que dependem dele) — evita ciclo de importação.

/**
 * Poda (SPEC §3 e onda 2 A): arquivos de itens CONHECIDOS e fora do caminho não vão no payload nem
 * na fila de upload. Item desconhecido não é podado (como o servidor, que aceita item_code desconhecido).
 */
export function prunedPhotos(draft: InspectionDraft): InspectionDraft["photos"] {
  const known = new Set(flattenItems(draft.schema).map((entry) => entry.item.code));
  const reachable = new Set(reachableItems(draft.schema, draftPathAnswers(draft.answers)));
  return draft.photos.filter((photo) => !known.has(photo.itemCode) || reachable.has(photo.itemCode));
}

export function draftToPayload(draft: InspectionDraft): ChecklistPayload {
  // Formulário com require_final_signature === false dispensa a assinatura final (SPEC onda 3 C).
  const needsSignature = requiresFinalSignature(draft.schema);
  if (!draft.completedAt || (needsSignature && !draft.signature)) {
    throw new Error(needsSignature ? "O checklist precisa estar finalizado e assinado." : "O checklist precisa estar finalizado.");
  }

  // Poda (SPEC §3): respostas e fotos de itens fora do caminho não vão no payload.
  const flat = new Map(flattenItems(draft.schema).map((entry) => [entry.item.code, entry.item]));
  const reachable = new Set(reachableItems(draft.schema, draftPathAnswers(draft.answers)));
  const outOfPath = (code: string) => flat.has(code) && !reachable.has(code);
  const headerValues = headerPayload(draft.schema, draft.headerValues);

  const photos: SyncPhoto[] = prunedPhotos(draft).map((photo) => ({
    client_photo_id: photo.id,
    item_code: photo.itemCode,
    sha256: photo.sha256,
    bytes: photo.bytes,
    content_type: photo.contentType,
    taken_at: photo.takenAt,
  }));
  // Sem assinatura (dispensada) o payload sai sem a chave `signature`.
  const signature: SyncSignature | undefined = needsSignature && draft.signature
    ? { sha256: draft.signature.sha256, bytes: draft.signature.bytes, content_type: "image/png" }
    : undefined;

  return {
    client_id: draft.id,
    template_version_id: draft.templateVersionId,
    vehicles: draft.vehicles.map((vehicle, index) => ({
      vehicle_id: vehicle.id,
      role: index === 0 ? "primary" : "trailer",
    })),
    started_at: draft.startedAt,
    completed_at: draft.completedAt,
    ...(draft.geoStart ? { geo_start: draft.geoStart } : {}),
    ...(draft.geoEnd ? { geo_end: draft.geoEnd } : {}),
    odometer_km: draft.odometerKm,
    items: Object.values(draft.answers).flatMap((item) => {
      if (outOfPath(item.itemCode)) return [];
      const def = flat.get(item.itemCode);
      if (def && isBlankAnswer(def, item)) return [];
      return [payloadItem(def, item)];
    }),
    photos,
    ...(signature ? { signature } : {}),
    ...(headerValues ? { header_values: headerValues } : {}),
  };
}

/**
 * Item do payload. Para os 6 tipos antigos a forma é a de sempre (mesmas chaves, mesma ordem,
 * sem chaves novas), porque entra no payload_hash. Chaves novas só aparecem nos tipos novos.
 */
function payloadItem(def: TemplateItem | undefined, item: DraftAnswer): SyncItem {
  const base: SyncItem = {
    section_code: item.sectionCode,
    item_code: item.itemCode,
    answer: def ? deriveAnswer(def, item) : item.answer,
    value_number: item.valueNumber,
    value_text: item.valueText,
  };
  if (!def) return base;
  const cls = itemClass(def);
  if (cls === "single_choice" || cls === "multiple_choice") {
    return { ...base, value_options: [...(item.valueOptions ?? [])] };
  }
  const json = payloadJson(def, item);
  return json ? { ...base, value_json: json } : base;
}
