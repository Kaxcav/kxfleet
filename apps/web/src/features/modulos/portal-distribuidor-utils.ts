/**
 * Prazo, entregas no prazo, avaliação e casos de garantia dos distribuidores são digitados no
 * cadastro; o sistema não mede nada disso. Valor zero é o padrão de quando ninguém informou,
 * então não pode aparecer como dado. Também concentra a montagem/validação do formulário e
 * tradução de erros da tela. Testado em portal-distribuidor-utils.test.ts.
 */
import { ApiError } from "../../lib/api";
import { normalizeUf, validateCnpj, validateUf } from "../../lib/br-validators";
import { OpsHttpError, type Distributor } from "../../lib/ops-api";
import { friendlyError } from "../shared/errors";

export const NOT_INFORMED_LABEL = "Não informado";

export interface DistributorForm {
  name: string;
  cnpj: string;
  city: string;
  state: string;
  categories: string;
  lead_days: number;
  on_time_pct: number;
  rating: number;
  homologated_since: string;
  warranty_open: number;
}

/** Só vale como informado o número finito maior que zero. */
export function isInformed(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Média só dos valores informados. Sem nenhum informado, devolve undefined (a tela mostra "Não informado"). */
export function informedAverage(values: ReadonlyArray<number | null | undefined>): number | undefined {
  const informed = values.filter(isInformed);
  if (informed.length === 0) return undefined;
  return informed.reduce((sum, value) => sum + value, 0) / informed.length;
}

export function newDistributorForm(currentYear = new Date().getFullYear()): DistributorForm {
  return {
    name: "",
    cnpj: "",
    city: "",
    state: "",
    categories: "",
    lead_days: 0,
    on_time_pct: 0,
    rating: 0,
    homologated_since: String(currentYear),
    warranty_open: 0,
  };
}

export function distributorToForm(supplier: Distributor): DistributorForm {
  return {
    name: supplier.name,
    cnpj: supplier.cnpj ?? "",
    city: supplier.city ?? "",
    state: normalizeUf(supplier.state ?? ""),
    categories: supplier.categories.join(", "),
    lead_days: supplier.lead_days,
    on_time_pct: supplier.on_time_pct,
    rating: supplier.rating,
    homologated_since: supplier.homologated_since ?? "",
    warranty_open: supplier.warranty_open,
  };
}

export function validateDistributorForm(form: DistributorForm): string | undefined {
  if (!form.name.trim()) return "Informe o nome do distribuidor.";
  const cnpjProblem = validateCnpj(form.cnpj);
  if (cnpjProblem) return cnpjProblem;
  const ufProblem = validateUf(form.state);
  if (ufProblem) return ufProblem;
  if (!Number.isFinite(form.lead_days) || form.lead_days < 0) {
    return "O prazo de entrega não pode ser negativo.";
  }
  if (!Number.isFinite(form.on_time_pct) || form.on_time_pct < 0 || form.on_time_pct > 100) {
    return "As entregas no prazo devem ficar entre 0% e 100%.";
  }
  if (!Number.isFinite(form.rating) || form.rating < 0 || form.rating > 5) {
    return "A avaliação deve ficar entre 0 e 5.";
  }
  if (!Number.isFinite(form.warranty_open) || form.warranty_open < 0) {
    return "A quantidade de casos de garantia não pode ser negativa.";
  }
  return undefined;
}

export function toDistributorPayload(form: DistributorForm): Partial<Distributor> {
  const categories = form.categories
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    name: form.name.trim(),
    cnpj: form.cnpj.trim(),
    city: form.city.trim(),
    state: normalizeUf(form.state),
    categories,
    lead_days: Math.trunc(form.lead_days),
    on_time_pct: form.on_time_pct,
    rating: form.rating,
    homologated_since: form.homologated_since.trim(),
    warranty_open: Math.trunc(form.warranty_open),
  };
}

export function distributorErrorMessage(error: unknown, fallback: string): string {
  if (
    error instanceof OpsHttpError &&
    [400, 403, 404, 409, 422].includes(error.status) &&
    error.message.trim() !== "" &&
    !/^HTTP \d+$/.test(error.message) &&
    !error.message.startsWith("ops:")
  ) {
    return error.message;
  }
  if (error instanceof OpsHttpError) {
    return friendlyError(new ApiError(error.status), { fallback });
  }
  return friendlyError(error, { fallback });
}
