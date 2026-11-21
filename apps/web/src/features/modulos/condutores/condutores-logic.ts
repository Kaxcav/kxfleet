/**
 * Lógica pura da aba de Condutores: conferência de CPF (11 dígitos + dígitos verificadores),
 * situação da validade da CNH (vencida / vence em até 30 dias / em dia), validação do formulário
 * de criação/edição e resumo da exclusão em lote. Sem dependências de React ou navegador.
 */
import type { DriverRecord } from "../../../lib/ops-api";
import { plural } from "../../shared/labels";
import { canAdminAnonymizePerson, canConfirmPersonAnonymize, isAnonymizedPersonName } from "../../shared/lgpd-anonymize";

/** Corpo de criação e edição de condutor (POST/PUT /drivers). */
export interface DriverWritePayload {
  name: string;
  email: string;
  whatsapp?: string;
  rg?: string;
  address?: string;
  address_complement?: string;
  cpf?: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  unit_id?: string;
  phone?: string;
  status?: DriverRecord["status"];
}

export const CPF_INVALID_MESSAGE = "CPF inválido. Confira os 11 dígitos.";
export const CNH_WARNING_DAYS = 30;
export const NO_UNIT_VALUE = "none";

export type DriverStatus = DriverRecord["status"];

export const DRIVER_STATUS_LABELS: Record<DriverStatus, string> = {
  active: "Ativo",
  blocked: "Bloqueado",
  inactive: "Inativo",
};

export const EMAIL_MESSAGE = "Informe o e-mail do condutor, como nome@empresa.com.br.";
export const RG_MESSAGE = "RG inválido. Digite o número completo, como 00.000.000-0.";

/** Arquivos da CNH (frente e verso): imagem ou PDF, até 10 MB, no máximo 4 por condutor. */
export const CNH_FILE_MAX_COUNT = 4;
export const CNH_FILE_MAX_BYTES = 10 * 1024 * 1024;
export const CNH_FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const CNH_FILE_ACCEPT = CNH_FILE_TYPES.join(",");

export interface DriverFormValues {
  name: string;
  email: string;
  whatsapp: string;
  rg: string;
  address: string;
  address_complement: string;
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

/** Confere o formato do e-mail (um endereço só, com arroba e domínio com ponto). */
export function isValidEmail(value: string): boolean {
  const email = value.trim();
  if (email.length === 0 || email.length > 254) return false;
  return /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:".][^\s@<>(),;:"]*$/.test(email) && !email.endsWith(".");
}

export function validateEmail(value: string): string | undefined {
  return isValidEmail(value) ? undefined : EMAIL_MESSAGE;
}

/** RG em branco vale (na edição mantém o atual); preenchido, precisa de 5 a 14 letras ou números. */
export function validateRg(value: string): string | undefined {
  const rg = value.trim();
  if (!rg) return undefined;
  if (!/^[0-9A-Za-z./ -]+$/.test(rg)) return RG_MESSAGE;
  const count = rg.replace(/[^0-9A-Za-z]/g, "").length;
  return count >= 5 && count <= 14 ? undefined : RG_MESSAGE;
}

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
      email: "",
      whatsapp: "",
      rg: "",
      address: "",
      address_complement: "",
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
    email: driver.email ?? "",
    whatsapp: driver.whatsapp ?? "",
    rg: "",
    address: driver.address ?? "",
    address_complement: driver.address_complement ?? "",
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

export type DriverFormField = "name" | "email" | "rg" | "cpf" | "cnh_number" | "cnh_expires_at";

/** Ordem dos campos na tela: o primeiro erro vem do campo mais acima. */
const FORM_FIELD_ORDER: DriverFormField[] = ["name", "email", "cpf", "rg", "cnh_expires_at", "cnh_number"];

/** Um erro por campo, para aparecer junto dele. */
export function validateDriverFormFields(
  form: DriverFormValues,
  mode: "create" | "edit",
): Partial<Record<DriverFormField, string>> {
  const errors: Partial<Record<DriverFormField, string>> = {};
  if (!form.name.trim()) errors.name = "Informe o nome do condutor.";
  const emailError = validateEmail(form.email);
  if (emailError) errors.email = emailError;
  const cpfError = validateCpf(form.cpf, { required: mode === "create" });
  if (cpfError) errors.cpf = cpfError;
  const rgError = validateRg(form.rg);
  if (rgError) errors.rg = rgError;
  if (mode === "create" && !form.cnh_expires_at.trim()) {
    errors.cnh_expires_at = "Informe a validade da CNH.";
  } else if (form.cnh_expires_at.trim() && parseIsoDayUtcMs(form.cnh_expires_at) === null) {
    errors.cnh_expires_at = "Validade da CNH inválida.";
  }
  const cnhDigits = form.cnh_number.replace(/\D/g, "");
  if ((mode === "create" || cnhDigits.length > 0) && cnhDigits.length !== 11) {
    errors.cnh_number = "Informe os 11 dígitos da CNH.";
  }
  return errors;
}

export function validateDriverForm(
  form: DriverFormValues,
  mode: "create" | "edit",
): string | undefined {
  const errors = validateDriverFormFields(form, mode);
  const first = FORM_FIELD_ORDER.find((field) => errors[field]);
  return first ? errors[first] : undefined;
}

/** Leva um erro devolvido pelo servidor ao campo certo (o que não se encaixa fica no topo do formulário). */
export function fieldForServerMessage(message: string): DriverFormField | undefined {
  if (/e-mail/i.test(message)) return "email";
  if (/\bCPF\b/.test(message)) return "cpf";
  if (/\bRG\b/.test(message)) return "rg";
  if (/validade da CNH/i.test(message)) return "cnh_expires_at";
  return undefined;
}

export interface CnhFileLike {
  type: string;
  size: number;
}

/** Problema de um arquivo da CNH antes de enviar; `existing` é quantos o condutor já tem ou já foram escolhidos. */
export function cnhFileProblem(file: CnhFileLike, existing: number): string | undefined {
  if (existing >= CNH_FILE_MAX_COUNT) {
    return `Cada condutor aceita até ${CNH_FILE_MAX_COUNT} arquivos da CNH. Remova um para enviar outro.`;
  }
  if (!(CNH_FILE_TYPES as readonly string[]).includes(file.type)) {
    return "Envie uma imagem (JPG, PNG ou WebP) ou um PDF.";
  }
  if (file.size <= 0) return "O arquivo está vazio.";
  if (file.size > CNH_FILE_MAX_BYTES) return "O arquivo passa de 10 MB. Envie um menor.";
  return undefined;
}

export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export interface CnhPresignFile {
  content_type: string;
  bytes: number;
  sha256: string;
  name: string;
}

/** Monta o pedido de URL assinada: tipo, tamanho, impressão digital e nome (até 120 caracteres). */
export function buildCnhPresignRequest(
  items: ReadonlyArray<{ file: CnhFileLike & { name: string }; sha256: string }>,
): { files: CnhPresignFile[] } {
  return {
    files: items.map(({ file, sha256 }) => ({
      content_type: file.type,
      bytes: file.size,
      sha256,
      name: file.name.slice(0, 120),
    })),
  };
}

/** SHA-256 em hexadecimal (Web Crypto). */
export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function toDriverWritePayload(
  form: DriverFormValues,
  effectiveUnitId: string,
  mode: "create" | "edit",
): DriverWritePayload {
  const cleanCpfDigits = cpfDigits(form.cpf);
  const payload: DriverWritePayload = {
    name: form.name.trim(),
    email: form.email.trim(),
    whatsapp: form.whatsapp.trim(),
    address: form.address.trim(),
    address_complement: form.address_complement.trim(),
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
  if (form.rg.trim()) {
    payload.rg = form.rg.trim();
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

/** Confere se o administrador pode anonimizar este condutor na linha da tabela. */
export function canAnonymizeDriver(driver: Pick<DriverRecord, "name">, isAdmin: boolean): boolean {
  return canAdminAnonymizePerson({ isAdmin, name: driver.name });
}

/** Confere se a digitação do nome do condutor habilita a confirmação de anonimização. */
export function canConfirmDriverAnonymize(typedName: string, driverName: string, pending = false): boolean {
  return canConfirmPersonAnonymize({ typedName, expectedName: driverName, pending });
}

export { isAnonymizedPersonName };
