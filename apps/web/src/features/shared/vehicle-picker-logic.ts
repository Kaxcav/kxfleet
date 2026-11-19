/**
 * Lógica pura do seletor de ativo com busca no servidor (`VehiclePicker`).
 * Normaliza placa/frota, monta os parâmetros de `GET /vehicles` e ordena os resultados.
 */
import type { Vehicle } from "./api";
import { labelOf, MISSING_VALUE, VEHICLE_KIND_LABELS, VEHICLE_STATUS_LABELS } from "./labels";

export const VEHICLE_PICKER_DEBOUNCE_MS = 250;
export const VEHICLE_PICKER_LIMIT = 50;

export type VehiclePickerOption = Pick<Vehicle, "id" | "plate"> &
  Partial<Pick<Vehicle, "fleet_number" | "kind" | "brand" | "model" | "status" | "unit_id" | "odometer_km">>;

export interface VehiclePickerQueryParams {
  q?: string;
  unit_id?: string;
  limit: number;
}

const PLATE_SHAPE = /^[A-Z]{3}\d[A-Z0-9]?\d{0,2}$/;
const FLEET_PREFIX = /^(?:n[º°o]?\s*(?:de\s*)?)?frota[\s:#-]*/i;

/**
 * Normaliza o texto digitado para busca no servidor (`GET /vehicles?q=...`):
 * remove prefixo "Frota " se a pessoa digitou como aparece no rótulo e tira hífen/espaço de placa.
 */
export function normalizeVehicleSearch(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const withoutFleetPrefix = trimmed.replace(FLEET_PREFIX, "").trim();
  const base = withoutFleetPrefix.length > 0 ? withoutFleetPrefix : trimmed;
  const compact = base.replace(/[\s-]+/g, "").toUpperCase();
  return PLATE_SHAPE.test(compact) ? compact : base;
}

/** Monta os parâmetros de `GET /vehicles` para qualquer tamanho de frota. */
export function buildVehiclePickerQuery(raw: string, unitId?: string): VehiclePickerQueryParams {
  const q = normalizeVehicleSearch(raw);
  const cleanUnit = unitId?.trim();
  return {
    ...(q ? { q } : {}),
    ...(cleanUnit ? { unit_id: cleanUnit } : {}),
    limit: VEHICLE_PICKER_LIMIT,
  };
}

/** Rótulo principal do ativo: placa e, quando houver, número de frota. */
export function formatVehiclePrimary(vehicle: Pick<VehiclePickerOption, "plate" | "fleet_number">): string {
  const fleet = vehicle.fleet_number?.trim();
  return fleet ? `${vehicle.plate} · Frota ${fleet}` : vehicle.plate;
}

/** Linha complementar com tipo, marca/modelo e situação do ativo. */
export function formatVehicleSecondary(vehicle: VehiclePickerOption): string {
  const kindLabel = vehicle.kind ? labelOf(VEHICLE_KIND_LABELS, vehicle.kind) : MISSING_VALUE;
  const statusLabel = vehicle.status ? labelOf(VEHICLE_STATUS_LABELS, vehicle.status) : MISSING_VALUE;
  const model = [vehicle.brand, vehicle.model].filter(Boolean).join(" ").trim();
  return [
    kindLabel !== MISSING_VALUE ? kindLabel : "",
    model,
    statusLabel !== MISSING_VALUE ? statusLabel : "",
  ].filter((part) => part.length > 0).join(" · ");
}

/** Confere se um ativo casa localmente com o texto buscado (usado na lista inicial enquanto a rede responde). */
export function matchesVehicleSearch(vehicle: VehiclePickerOption, raw: string): boolean {
  const q = normalizeVehicleSearch(raw).toUpperCase();
  if (!q) return true;
  const plate = vehicle.plate.replace(/[\s-]+/g, "").toUpperCase();
  const rawPlate = vehicle.plate.toUpperCase();
  const fleet = (vehicle.fleet_number ?? "").trim().toUpperCase();
  return plate.includes(q) || rawPlate.includes(q) || (fleet.length > 0 && fleet.includes(q));
}

export function rankVehicleMatch(vehicle: VehiclePickerOption, raw: string): number {
  const q = normalizeVehicleSearch(raw).toUpperCase();
  if (!q) return 0;
  const plate = vehicle.plate.replace(/[\s-]+/g, "").toUpperCase();
  const fleet = (vehicle.fleet_number ?? "").trim().toUpperCase();
  if (plate === q || (fleet.length > 0 && fleet === q)) return 0;
  if (plate.startsWith(q)) return 1;
  if (fleet.length > 0 && fleet.startsWith(q)) return 2;
  if (plate.includes(q)) return 3;
  if (fleet.length > 0 && fleet.includes(q)) return 4;
  return 5;
}

/**
 * Une e ordena os ativos vindos do servidor (ou a lista inicial antes da resposta),
 * sem duplicar IDs e mantendo o ativo selecionado no topo quando a busca está em branco.
 */
export function mergeAndRankVehicles<T extends VehiclePickerOption>(
  remote: readonly T[] | undefined,
  initial: readonly T[],
  raw: string,
  selected?: T,
): T[] {
  const hasRemote = remote !== undefined;
  const q = normalizeVehicleSearch(raw);
  const source = hasRemote ? remote : initial.filter((item) => matchesVehicleSearch(item, q));

  const seen = new Set<string>();
  const combined: T[] = [];

  if (selected && !q && selected.id) {
    seen.add(selected.id);
    combined.push(selected);
  }

  for (const item of source) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    combined.push(item);
  }

  if (!q) return combined;

  return combined
    .map((item, index) => ({ item, index, score: rankVehicleMatch(item, q) }))
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}

/** Próximo índice destacado pelas setas do teclado na lista de opções. */
export function nextHighlightedIndex(current: number, total: number, direction: "down" | "up"): number {
  if (total <= 0) return -1;
  if (direction === "down") {
    return current < total - 1 ? current + 1 : total - 1;
  }
  return current > 0 ? current - 1 : 0;
}
