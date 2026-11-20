/**
 * Lógica pura da aba de Condutores: conferência de CPF (11 dígitos + dígitos verificadores),
 * situação da validade da CNH (vencida / vence em até 30 dias / em dia), validação do formulário
 * de criação/edição e resumo da exclusão em lote. Sem dependências de React ou navegador.
 */
import type { DriverRecord } from "../../../lib/ops-api";
import { plural } from "../../shared/labels";
import type { DriverWritePayload } from "./condutores-api";

export const CPF_INVALID_MESSAGE = "CPF inválido. Confira os 11 dígitos.";
export const CNH_WARNING_DAYS = 30;
export const NO_UNIT_VALUE = "none";

export type DriverStatus = DriverRecord["status"];

export const DRIVER_STATUS_LABELS: Record<DriverStatus, string> = {
  active: "Ativo",
  blocked: "Bloqueado",
  inactive: "Inativo",
};

export interface DriverFormValues {
  name: string;
  cpf: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  phone: string;
  status: DriverStatus;
}

export type CnhExpiryState =
  | { status: "empty"; daysRemaining: null; badgeLabel: null }
  | { status: "expired"; daysRemaining: number; badgeLabel: "Vencida" }
  | { status: "expiring_soon"; daysRemaining: number; badgeLabel: string }
  | { status: "valid"; daysRemaining: number; badgeLabel: null };

export function cpfDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export function formatCpfInput(value: string): string {
  const digits = cpfDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/** Confere os 11 dígitos e os dois dígitos verificadores reais do CPF, recusando sequências repetidas. */
export function isValidCpf(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || !/^[0-9.-]+$/.test(trimmed)) return false;

  const digits = cpfDigits(trimmed);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  const nums = Array.from(digits, (ch) => ch.charCodeAt(0) - 48);

  let sum1 = 0;
  for (let i = 0; i < 9; i += 1) {
    sum1 += (nums[i] ?? 0) * (10 - i);
  }
  const rem1 = sum1 % 11;
  const dv1 = rem1 < 2 ? 0 : 11 - rem1;
  if (nums[9] !== dv1) return false;

  let sum2 = 0;
  for (let i = 0; i < 10; i += 1) {
    sum2 += (nums[i] ?? 0) * (11 - i);
  }
  const rem2 = sum2 % 11;
  const dv2 = rem2 < 2 ? 0 : 11 - rem2;
  return nums[10] === dv2;
}

export function validateCpf(value: string, options: { required?: boolean } = {}): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return options.required ? CPF_INVALID_MESSAGE : undefined;
  return isValidCpf(trimmed) ? undefined : CPF_INVALID_MESSAGE;
}

function parseIsoDayUtcMs(isoDay: string): number | null {
  const match = isoDay.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function referenceDayUtcMs(referenceDate: Date | string): number | null {
  if (typeof referenceDate === "string") {
    return parseIsoDayUtcMs(referenceDate);
  }
  if (Number.isNaN(referenceDate.getTime())) return null;
  return Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
}

/**
 * Classifica a validade da CNH em relação ao dia de referência (padrão: hoje no calendário local):
 * - antes de hoje -> "Vencida" (selo vermelho)
 * - de hoje até 30 dias -> "Vence hoje" / "Vence em 1 dia" / "Vence em N dias"
 * - acima de 30 dias -> apenas a data (badgeLabel = null)
 */
export function classifyCnhExpiry(
  expiresAt: string | null | undefined,
  referenceDate: Date | string = new Date(),
): CnhExpiryState {
  if (!expiresAt || !expiresAt.trim()) {
    return { status: "empty", daysRemaining: null, badgeLabel: null };
  }
  const expiryMs = parseIsoDayUtcMs(expiresAt);
  const todayMs = referenceDayUtcMs(referenceDate);
  if (expiryMs === null || todayMs === null) {
    return { status: "empty", daysRemaining: null, badgeLabel: null };
  }

  const daysRemaining = Math.round((expiryMs - todayMs) / 86_400_000);
  if (daysRemaining < 0) {
    return { status: "expired", daysRemaining, badgeLabel: "Vencida" };
  }
  if (daysRemaining <= CNH_WARNING_DAYS) {
    const badgeLabel =
      daysRemaining === 0
        ? "Vence hoje"
        : `Vence em ${plural(daysRemaining, "dia", "dias")}`;
    return { status: "expiring_soon", daysRemaining, badgeLabel };
  }
  return { status: "valid", daysRemaining, badgeLabel: null };
}

export function initialDriverForm(driver?: DriverRecord | null): DriverFormValues {
  if (!driver) {
    return {
      name: "",
      cpf: "",
      cnh_number: "",
      cnh_category: "AE",
      cnh_expires_at: "",
      phone: "",
      status: "active",
    };
  }
  return {
    name: driver.name,
    cpf: "",
    cnh_number: driver.cnh_number ?? "",
    cnh_category: driver.cnh_category || "AE",
    cnh_expires_at: driver.cnh_expires_at ?? "",
    phone: driver.phone ?? "",
    status: driver.status ?? "active",
  };
}

export function resolveInitialUnitId(
  unitName: string | undefined,
  units: ReadonlyArray<{ id: string; name: string }>,
): string {
  const clean = (unitName ?? "").trim();
  if (!clean) return NO_UNIT_VALUE;
  const match = units.find((u) => u.name.trim().toLowerCase() === clean.toLowerCase());
  return match ? match.id : NO_UNIT_VALUE;
}

export function validateDriverForm(
  form: DriverFormValues,
  mode: "create" | "edit",
): string | undefined {
  if (!form.name.trim()) {
    return "Informe o nome do condutor.";
  }
  const cpfError = validateCpf(form.cpf, { required: mode === "create" });
  if (cpfError) {
    return cpfError;
  }
  const cnhDigits = form.cnh_number.replace(/\D/g, "");
  if (mode === "create" || cnhDigits.length > 0) {
    if (cnhDigits.length !== 11) {
      return "Informe os 11 dígitos da CNH.";
    }
  }
  if (mode === "create" && !form.cnh_expires_at.trim()) {
    return "Informe a validade da CNH.";
  }
  if (form.cnh_expires_at.trim() && parseIsoDayUtcMs(form.cnh_expires_at) === null) {
    return "Validade da CNH inválida.";
  }
  return undefined;
}

export function toDriverWritePayload(
  form: DriverFormValues,
  effectiveUnitId: string,
  mode: "create" | "edit",
): DriverWritePayload {
  const cleanCpfDigits = cpfDigits(form.cpf);
  const payload: DriverWritePayload = {
    name: form.name.trim(),
    cnh_number: form.cnh_number.replace(/\D/g, ""),
    cnh_category: form.cnh_category.trim(),
    cnh_expires_at: form.cnh_expires_at.trim(),
    unit_id: effectiveUnitId === NO_UNIT_VALUE ? "" : effectiveUnitId,
    phone: form.phone.trim(),
    status: mode === "create" ? "active" : form.status,
  };
  if (cleanCpfDigits.length > 0) {
    payload.cpf = cleanCpfDigits;
  }
  return payload;
}

export interface BulkDeleteOutcome {
  id: string;
  name: string;
  ok: boolean;
  reason?: string;
}

export function summarizeBulkDelete(outcomes: ReadonlyArray<BulkDeleteOutcome>): {
  tone: "success" | "warning" | "error";
  message: string;
} {
  const succeeded = outcomes.filter((item) => item.ok);
  const failed = outcomes.filter((item) => !item.ok);

  if (failed.length === 0) {
    return {
      tone: "success",
      message: `${plural(succeeded.length, "condutor excluído", "condutores excluídos")}.`,
    };
  }

  const failedDetails = failed
    .map((item) => (item.reason ? `${item.name} (${item.reason})` : item.name))
    .join("; ");

  if (succeeded.length === 0) {
    return {
      tone: "error",
      message: `Nenhum condutor foi excluído. Falha ao excluir: ${failedDetails}.`,
    };
  }

  return {
    tone: "warning",
    message: `${plural(succeeded.length, "condutor excluído", "condutores excluídos")}. Falha ao excluir ${plural(failed.length, "condutor", "condutores")}: ${failedDetails}.`,
  };
}
