/**
 * Lógica pura do "Localizador ID" (busca de ativo por placa/ID no topo do menu).
 * Sem React: monta a consulta, ordena as sugestões e decide o que o Enter abre.
 */
import type { Schema } from "../../features/shared/api";
import { VEHICLE_KIND_LABELS, VEHICLE_STATUS_LABELS, labelOf } from "../../features/shared/labels";

export const LOCALIZADOR_MIN_CHARS = 2;
export const LOCALIZADOR_MAX_SUGGESTIONS = 8;
export const LOCALIZADOR_DEBOUNCE_MS = 250;

export type LocalizadorVehicle = Pick<Schema["Vehicle"], "id" | "plate" | "kind" | "brand" | "model" | "fleet_number" | "status">;

export interface LocalizadorSuggestion { id: string; plate: string; subtitle: string }
export interface LocalizadorQuery { enabled: boolean; q: string; limit: number }
export type LocalizadorTarget = { type: "vehicle"; id: string } | { type: "list"; q: string } | { type: "none" };

const PLATE_SHAPE = /^[A-Z]{3}\d[A-Z0-9]?\d{0,2}$/;

/** Placa digitada com hífen ou espaço ("abc-1d23") vira "ABC1D23"; qualquer outro ID fica como foi digitado. */
export function normalizeLocalizadorInput(raw: string): string {
  const trimmed = raw.trim();
  const compact = trimmed.replace(/[\s-]+/g, "").toUpperCase();
  return PLATE_SHAPE.test(compact) ? compact : trimmed;
}

/** Consulta de veículos para o texto digitado (só busca com pelo menos 2 caracteres). */
export function buildVehicleQuery(raw: string): LocalizadorQuery {
  const q = normalizeLocalizadorInput(raw);
  return { enabled: q.length >= LOCALIZADOR_MIN_CHARS, q, limit: LOCALIZADOR_MAX_SUGGESTIONS };
}

function rank(vehicle: LocalizadorVehicle, q: string): number {
  const needle = q.toUpperCase();
  const plate = vehicle.plate.toUpperCase();
  const fleet = (vehicle.fleet_number ?? "").toUpperCase();
  if (plate === needle || fleet === needle) return 0;
  if (plate.startsWith(needle)) return 1;
  if (fleet.startsWith(needle)) return 2;
  if (plate.includes(needle)) return 3;
  return 4;
}

/** Sugestões ordenadas: ID exato primeiro, depois quem começa com o texto, depois o resto. */
export function toSuggestions(vehicles: readonly LocalizadorVehicle[], raw: string): LocalizadorSuggestion[] {
  const q = normalizeLocalizadorInput(raw);
  return [...vehicles]
    .map((vehicle, index) => ({ vehicle, index, score: rank(vehicle, q) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .slice(0, LOCALIZADOR_MAX_SUGGESTIONS)
    .map(({ vehicle }) => ({
      id: vehicle.id,
      plate: vehicle.plate,
      subtitle: [
        labelOf(VEHICLE_KIND_LABELS, vehicle.kind),
        [vehicle.brand, vehicle.model].filter(Boolean).join(" "),
        vehicle.fleet_number ? `Frota ${vehicle.fleet_number}` : "",
        labelOf(VEHICLE_STATUS_LABELS, vehicle.status),
      ].filter((part) => part.length > 0).join(" · "),
    }));
}

/** O que o Enter abre: o item destacado; senão o ID exato; senão a lista de ativos filtrada. */
export function targetForEnter(suggestions: readonly LocalizadorSuggestion[], raw: string, highlighted: number): LocalizadorTarget {
  const highlightedItem = highlighted >= 0 ? suggestions[highlighted] : undefined;
  if (highlightedItem) return { type: "vehicle", id: highlightedItem.id };
  const q = normalizeLocalizadorInput(raw);
  if (q.length === 0) return { type: "none" };
  const exact = suggestions.find((item) => item.plate.toUpperCase() === q.toUpperCase());
  if (exact) return { type: "vehicle", id: exact.id };
  return { type: "list", q };
}
