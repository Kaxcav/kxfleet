import { describe, expect, it } from "vitest";
import {
  classifyCnhExpiry,
  CPF_INVALID_MESSAGE,
  formatCpfInput,
  isValidCpf,
  NO_UNIT_VALUE,
  resolveInitialUnitId,
  summarizeBulkDelete,
  toDriverWritePayload,
  validateCpf,
  validateDriverForm,
} from "./condutores-logic";

/** Gera um CPF válido formatado a partir de 9 dígitos fictícios, sem gravar CPF literal no código. */
function cpfForTest(root9: string): string {
  const nums = Array.from(root9, (ch) => Number(ch));
  for (const startWeight of [10, 11]) {
    let sum = 0;
    for (let i = 0; i < nums.length; i += 1) {
      sum += (nums[i] ?? 0) * (startWeight - i);
    }
    const rem = sum % 11;
    nums.push(rem < 2 ? 0 : 11 - rem);
  }
  const s = nums.join("");
  return `${s.slice(0, 3)}.${s.slice(3, 6)}.${s.slice(6, 9)}-${s.slice(9, 11)}`;
}

function wrongLastDigit(cpf: string): string {
  const last = Number(cpf.slice(-1));
  return `${cpf.slice(0, -1)}${(last + 1) % 10}`;
}

describe("validação de CPF de condutores", () => {
  it("aceita CPF válido com e sem pontuação e formata durante a digitação", () => {
    const valid = cpfForTest("529982247");
    const rawDigits = valid.replace(/\D/g, "");
    expect(isValidCpf(valid)).toBe(true);
    expect(isValidCpf(rawDigits)).toBe(true);
    expect(validateCpf(valid, { required: true })).toBeUndefined();
    expect(formatCpfInput(rawDigits)).toBe(valid);
  });

  it("recusa sequências de 11 dígitos iguais, dígito verificador incorreto e CPF mascarado", () => {
    const valid = cpfForTest("123456789");
    for (const invalid of [
      "",
      "123",
      "000.000.000-00",
      "111.111.111-11",
      "22222222222",
      "999.999.999-99",
      "***.456.789-**",
      wrongLastDigit(valid),
      `${valid}a`,
    ]) {
      expect(validateCpf(invalid, { required: true })).toBe(CPF_INVALID_MESSAGE);
    }
  });

  it("permite CPF em branco na edição (mantém o atual), mas valida quando preenchido", () => {
    expect(validateCpf("", { required: false })).toBeUndefined();
    expect(validateCpf("   ", { required: false })).toBeUndefined();
    expect(validateCpf("111.111.111-11", { required: false })).toBe(CPF_INVALID_MESSAGE);
  });
});

describe("situação da validade da CNH", () => {
  const refDay = "2026-11-19";

  it("marca como Vencida quando a data já passou", () => {
    expect(classifyCnhExpiry("2026-11-18", refDay)).toEqual({
      status: "expired",
      daysRemaining: -1,
      badgeLabel: "Vencida",
    });
    expect(classifyCnhExpiry("2025-05-01", refDay).badgeLabel).toBe("Vencida");
  });

  it("avisa quando vence hoje ou em até 30 dias", () => {
    expect(classifyCnhExpiry("2026-11-19", refDay)).toEqual({
      status: "expiring_soon",
      daysRemaining: 0,
      badgeLabel: "Vence hoje",
    });
    expect(classifyCnhExpiry("2026-11-20", refDay)).toEqual({
      status: "expiring_soon",
      daysRemaining: 1,
      badgeLabel: "Vence em 1 dia",
    });
    expect(classifyCnhExpiry("2026-12-04", refDay)).toEqual({
      status: "expiring_soon",
      daysRemaining: 15,
      badgeLabel: "Vence em 15 dias",
    });
    expect(classifyCnhExpiry("2026-12-19", refDay)).toEqual({
      status: "expiring_soon",
      daysRemaining: 30,
      badgeLabel: "Vence em 30 dias",
    });
  });

  it("mostra só a data quando faltam mais de 30 dias e trata data vazia", () => {
    expect(classifyCnhExpiry("2026-12-20", refDay)).toEqual({
      status: "valid",
      daysRemaining: 31,
      badgeLabel: null,
    });
    expect(classifyCnhExpiry("", refDay)).toEqual({
      status: "empty",
      daysRemaining: null,
      badgeLabel: null,
    });
  });
});

describe("formulário e exclusão em lote de condutores", () => {
  it("monta o payload com os 11 dígitos do CPF no cadastro e omite CPF vazio na edição", () => {
    const valid = cpfForTest("987654321");
    const createForm = {
      name: "  João Motorista  ",
      cpf: valid,
      cnh_number: "01234567890",
      cnh_category: "AE",
      cnh_expires_at: "2028-10-01",
      phone: " (51) 99999-0000 ",
      status: "active" as const,
    };
    expect(validateDriverForm(createForm, "create")).toBeUndefined();
    const createdPayload = toDriverWritePayload(createForm, "unit-1", "create");
    expect(createdPayload.cpf).toBe(valid.replace(/\D/g, ""));
    expect("cpf_masked" in createdPayload).toBe(false);

    const editForm = { ...createForm, cpf: "", status: "inactive" as const };
    expect(validateDriverForm(editForm, "edit")).toBeUndefined();
    const editPayload = toDriverWritePayload(editForm, NO_UNIT_VALUE, "edit");
    expect(editPayload.cpf).toBeUndefined();
    expect(editPayload.status).toBe("inactive");
    expect(editPayload.unit_id).toBe("");
  });

  it("resolve a filial inicial pelo nome e resume exclusões com sucessos e falhas", () => {
    const units = [{ id: "u1", name: "Porto Alegre" }, { id: "u2", name: "Curitiba" }];
    expect(resolveInitialUnitId("Curitiba", units)).toBe("u2");
    expect(resolveInitialUnitId("", units)).toBe(NO_UNIT_VALUE);

    expect(
      summarizeBulkDelete([
        { id: "1", name: "Ana", ok: true },
        { id: "2", name: "Bruno", ok: false, reason: "Sem permissão" },
      ]),
    ).toEqual({
      tone: "warning",
      message: "1 condutor excluído. Falha ao excluir 1 condutor: Bruno (Sem permissão).",
    });
  });
});
