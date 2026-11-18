import type { Vehicle } from "../../types";

// Lista pesquisável de placas do select_plate (SPEC onda 4 B1).

type PlateVehicle = Pick<Vehicle, "plate" | "fleet_number">;

/** Placa para comparação: maiúsculas, sem hífen, espaço ou outro separador. */
export function normalizePlate(input: string): string {
  return input.toLocaleUpperCase("pt-BR").replace(/[^A-Z0-9]/g, "");
}

/** Texto de uma linha da lista: `ABC1D23 · Frota 123`. */
export function plateLabel(vehicle: PlateVehicle): string {
  const fleet = vehicle.fleet_number?.trim();
  return fleet ? `${vehicle.plate} · Frota ${fleet}` : vehicle.plate;
}

/**
 * Filtra por placa ou número de frota ("contém", sem diferenciar maiúsculas nem hífen) e ordena por placa.
 * Quem começa com a busca vem antes de quem apenas contém. Busca vazia devolve todos, por placa.
 */
export function filterPlates<T extends PlateVehicle>(vehicles: readonly T[], query: string, limit = Number.POSITIVE_INFINITY): T[] {
  const plateNeedle = normalizePlate(query);
  const fleetNeedle = query.trim().toLocaleLowerCase("pt-BR");
  const byPlate = (a: T, b: T) => a.plate.localeCompare(b.plate, "pt-BR");
  if (!plateNeedle && !fleetNeedle) return [...vehicles].sort(byPlate).slice(0, limit);
  const ranked: { vehicle: T; rank: number }[] = [];
  for (const vehicle of vehicles) {
    const plate = normalizePlate(vehicle.plate);
    const fleet = (vehicle.fleet_number ?? "").trim().toLocaleLowerCase("pt-BR");
    let rank = -1;
    if (plateNeedle && plate.startsWith(plateNeedle)) rank = 0;
    else if (fleetNeedle && fleet !== "" && fleet.startsWith(fleetNeedle)) rank = 1;
    else if (plateNeedle && plate.includes(plateNeedle)) rank = 2;
    else if (fleetNeedle && fleet !== "" && fleet.includes(fleetNeedle)) rank = 3;
    if (rank >= 0) ranked.push({ vehicle, rank });
  }
  ranked.sort((a, b) => a.rank - b.rank || byPlate(a.vehicle, b.vehicle));
  return ranked.map((entry) => entry.vehicle).slice(0, limit);
}

/** Veículo da referência cuja placa é exatamente a digitada (ignorando hífen e caixa). */
export function findVehicleByPlateInput<T extends PlateVehicle>(vehicles: readonly T[], input: string): T | undefined {
  const needle = normalizePlate(input);
  return needle ? vehicles.find((vehicle) => normalizePlate(vehicle.plate) === needle) : undefined;
}
