/**
 * Filtro por condições da tela "Utilização da frota": funções puras e testadas.
 * Os valores comparados já chegam com os nomes que o usuário vê (ex.: "Cavalo", "Reprovado").
 */
import type { OperationAnswerFilter } from "../../lib/ops-api";

export type FilterOperator = OperationAnswerFilter["operator"];
export type FilterValue = string | number | boolean | null | undefined;
export type FilterValues = Record<string, FilterValue>;

/** Condições em português, na ordem em que aparecem na lista. */
export const OPERATOR_OPTIONS: { value: FilterOperator; label: string }[] = [
  { value: "eq", label: "Igual a" },
  { value: "neq", label: "Diferente de" },
  { value: "contains", label: "Contém" },
  { value: "gt", label: "Maior que" },
  { value: "gte", label: "Maior ou igual a" },
  { value: "lt", label: "Menor que" },
  { value: "lte", label: "Menor ou igual a" },
  { value: "between", label: "Entre dois valores" },
  { value: "in", label: "Está na lista" },
  { value: "is_nok", label: "Resposta Não OK" },
];

export function operatorLabel(operator: FilterOperator): string {
  return OPERATOR_OPTIONS.find((option) => option.value === operator)?.label ?? operator;
}

export function normalized(value: FilterValue): string {
  return String(value ?? "").trim().toLocaleLowerCase("pt-BR");
}

export function numeric(value: FilterValue): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string" || !value.trim()) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

export function matchesFilter(values: FilterValues, filter: OperationAnswerFilter): boolean {
  const actual = values[filter.field];
  if (filter.operator === "is_nok") return normalized(actual) === "nok" || normalized(values[`${filter.field}.__answer`]) === "nok";
  if (actual === undefined || actual === null || actual === "") return false;
  const expected = filter.value.trim();
  const actualNumber = numeric(actual);
  const expectedNumber = numeric(expected);
  switch (filter.operator) {
    case "eq": return actualNumber !== undefined && expectedNumber !== undefined ? actualNumber === expectedNumber : normalized(actual) === normalized(expected);
    case "neq": return actualNumber !== undefined && expectedNumber !== undefined ? actualNumber !== expectedNumber : normalized(actual) !== normalized(expected);
    case "contains": return normalized(actual).includes(normalized(expected));
    case "gt": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber > expectedNumber;
    case "gte": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber >= expectedNumber;
    case "lt": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber < expectedNumber;
    case "lte": return actualNumber !== undefined && expectedNumber !== undefined && actualNumber <= expectedNumber;
    case "between": {
      const limits = expected.split(/\s*(?:,|\.\.)\s*/).map(numeric);
      return actualNumber !== undefined && limits.length === 2 && limits[0] !== undefined && limits[1] !== undefined && actualNumber >= limits[0] && actualNumber <= limits[1];
    }
    case "in": {
      const options = expected.split(",").map((value) => normalized(value)).filter(Boolean);
      return options.includes(normalized(actual));
    }
  }
}

export function matchesAll(values: FilterValues, filters: OperationAnswerFilter[]): boolean {
  return filters.every((filter) => matchesFilter(values, filter));
}

/** Texto de uma resposta de checklist para mostrar na tabela. */
export function answerText(value: FilterValue): string {
  if (value === undefined || value === null || value === "") return "Não respondido";
  if (value === "nok") return "Não OK";
  if (value === "na") return "N/A";
  if (value === "ok") return "OK";
  if (typeof value === "number") return new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(value);
  return String(value);
}
