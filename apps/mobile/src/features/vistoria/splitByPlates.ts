import { ALL_ON, splitByPlatesEnabled, type AppAccess } from "../access/appAccess";
import { answerKey, type InspectionDraft, type Vehicle } from "../../types";
import { hasAnswer } from "./answers";
import { findVehicleByPlateInput } from "./plates";
import { draftPathAnswers, flattenItems, reachableItems } from "./path";

// settings.split_by_plates (SPEC onda 4 B4): um checklist por placa distinta respondida em select_plate.

/** Veículos conhecidos cujas placas foram respondidas em select_plate alcançáveis, sem repetição, na ordem do formulário. */
export function knownPlateVehicles(draft: InspectionDraft, known: readonly Vehicle[]): Vehicle[] {
  const reachable = new Set(reachableItems(draft.schema, draftPathAnswers(draft.answers)));
  const found: Vehicle[] = [];
  for (const { item, section } of flattenItems(draft.schema)) {
    if (item.type !== "select_plate" || !reachable.has(item.code)) continue;
    const answer = draft.answers[answerKey(section.code, item.code)];
    if (!answer || !hasAnswer(item, answer)) continue;
    const vehicle = findVehicleByPlateInput(known, answer.valueText ?? "");
    if (vehicle && !found.some((candidate) => candidate.id === vehicle.id)) found.push(vehicle);
  }
  return found;
}

/**
 * Checklists a gerar ao finalizar. Sem `split_by_plates`, com zero ou uma placa conhecida: só o original.
 * Com duas ou mais: um por placa, com as mesmas respostas, veículo primário = o da placa (os demais veículos
 * do rascunho, se houver, seguem como acoplados). O primeiro mantém o id do rascunho, para que o rascunho
 * aberto e a tela de sucesso sigam apontando para um checklist real; os outros recebem client_id novo.
 * A mídia reaproveita o mesmo arquivo local, mas com ids próprios (a fila de upload tem o id como chave).
 */
export function checklistsToGenerate(draft: InspectionDraft, known: readonly Vehicle[], newId: () => string, access: AppAccess = ALL_ON): InspectionDraft[] {
  // Chave app.replicar_por_placa desligada: um único checklist, como sem split_by_plates.
  if (!splitByPlatesEnabled(draft.schema, access)) return [draft];
  const plates = knownPlateVehicles(draft, known);
  if (plates.length < 2) return [draft];
  const trailers = draft.vehicles.slice(1);
  return plates.map((vehicle, index) => {
    const vehicles = [vehicle, ...trailers.filter((trailer) => trailer.id !== vehicle.id)];
    if (index === 0) return { ...draft, vehicles };
    return {
      ...draft,
      id: newId(),
      vehicles,
      photos: draft.photos.map((photo) => ({ ...photo, id: newId() })),
      ...(draft.signature ? { signature: { ...draft.signature, id: newId() } } : {}),
    };
  });
}
