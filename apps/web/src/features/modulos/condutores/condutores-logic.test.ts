import { describe, expect, it } from "vitest";
import {
  buildCnhPresignRequest,
  canAnonymizeDriver,
  canConfirmDriverAnonymize,
  classifyCnhExpiry,
  cnhFileProblem,
  EMAIL_MESSAGE,
  fieldForServerMessage,
  isValidEmail,
  RG_MESSAGE,
  validateDriverFormFields,
  validateRg,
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
      email: " joao@empresa.com.br ",
      whatsapp: "(51) 98888-7777",
      rg: "12.345.678-9",
      address: "Rua das Flores, 100, Centro, Porto Alegre, RS",
      address_complement: "Bloco 1, Apto. 1",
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

describe("e-mail, RG e campos novos do condutor", () => {
  const base = {
    name: "João Motorista",
    email: "joao@empresa.com.br",
    whatsapp: "",
    rg: "",
    address: "",
    address_complement: "",
    cpf: cpfForTest("529982247"),
    cnh_number: "01234567890",
    cnh_category: "AE",
    cnh_expires_at: "2028-10-01",
    phone: "",
    status: "active" as const,
  };

  it("confere o formato do e-mail", () => {
    for (const ok of ["nome@email.com", " ana.souza+frota@empresa.com.br "]) {
      expect(isValidEmail(ok)).toBe(true);
    }
    for (const bad of ["", "   ", "semarroba", "a@b", "a@.com", "a b@empresa.com", "Ana <ana@empresa.com>", "@empresa.com", "a@empresa."]) {
      expect(isValidEmail(bad)).toBe(false);
    }
  });

  it("pede o e-mail nos dois modos, junto do campo e com a mensagem do servidor", () => {
    for (const mode of ["create", "edit"] as const) {
      expect(validateDriverFormFields({ ...base, email: "" }, mode).email).toBe(EMAIL_MESSAGE);
      expect(validateDriverFormFields({ ...base, email: "joao@" }, mode).email).toBe(EMAIL_MESSAGE);
      expect(validateDriverFormFields(base, mode)).toEqual({});
    }
    expect(validateDriverForm({ ...base, email: "" }, "edit")).toBe(
      "Informe o e-mail do condutor, como nome@empresa.com.br.",
    );
  });

  it("aceita RG em branco e recusa RG curto, longo ou com símbolo estranho", () => {
    expect(validateRg("")).toBeUndefined();
    expect(validateRg("12.345.678-9")).toBeUndefined();
    expect(validateRg("MG-12.345.678")).toBeUndefined();
    for (const bad of ["1234", "***.456.78", "12.345.678-9!", "123456789012345"]) {
      expect(validateRg(bad)).toBe(RG_MESSAGE);
    }
  });

  it("leva o erro do servidor ao campo certo", () => {
    expect(fieldForServerMessage("Informe o e-mail do condutor, como nome@empresa.com.br.")).toBe("email");
    expect(fieldForServerMessage("RG inválido. Digite o número completo, como 00.000.000-0.")).toBe("rg");
    expect(fieldForServerMessage("CPF inválido. Confira os 11 dígitos.")).toBe("cpf");
    expect(fieldForServerMessage("Filial não encontrada.")).toBeUndefined();
  });

  it("monta o pedido com os campos novos, sem RG vazio e com e-mail limpo", () => {
    const payload = toDriverWritePayload(
      { ...base, email: " joao@empresa.com.br ", rg: " 12.345.678-9 ", whatsapp: " (51) 98888-7777 " },
      NO_UNIT_VALUE,
      "create",
    );
    expect(payload.email).toBe("joao@empresa.com.br");
    expect(payload.rg).toBe("12.345.678-9");
    expect(payload.whatsapp).toBe("(51) 98888-7777");
    expect(toDriverWritePayload(base, NO_UNIT_VALUE, "edit").rg).toBeUndefined();
  });

  it("confere os arquivos da CNH (tipo, tamanho e quantidade) e monta o pedido de envio", () => {
    expect(cnhFileProblem({ type: "image/jpeg", size: 1000 }, 0)).toBeUndefined();
    expect(cnhFileProblem({ type: "application/pdf", size: 10 * 1024 * 1024 }, 3)).toBeUndefined();
    expect(cnhFileProblem({ type: "text/plain", size: 10 }, 0)).toBe("Envie uma imagem (JPG, PNG ou WebP) ou um PDF.");
    expect(cnhFileProblem({ type: "image/png", size: 10 * 1024 * 1024 + 1 }, 0)).toBe("O arquivo passa de 10 MB. Envie um menor.");
    expect(cnhFileProblem({ type: "image/png", size: 0 }, 0)).toBe("O arquivo está vazio.");
    expect(cnhFileProblem({ type: "image/png", size: 10 }, 4)).toContain("até 4 arquivos");

    const longName = `${"a".repeat(130)}.pdf`;
    expect(
      buildCnhPresignRequest([
        { file: { type: "image/jpeg", size: 500, name: "frente.jpg" }, sha256: "ab".repeat(32) },
        { file: { type: "application/pdf", size: 900, name: longName }, sha256: "cd".repeat(32) },
      ]),
    ).toEqual({
      files: [
        { content_type: "image/jpeg", bytes: 500, sha256: "ab".repeat(32), name: "frente.jpg" },
        { content_type: "application/pdf", bytes: 900, sha256: "cd".repeat(32), name: longName.slice(0, 120) },
      ],
    });
  });

  it("só permite anonimizar condutor para administrador e exige digitar o nome do condutor", () => {
    expect(canAnonymizeDriver({ name: "João Motorista" }, true)).toBe(true);
    expect(canAnonymizeDriver({ name: "João Motorista" }, false)).toBe(false);
    expect(canAnonymizeDriver({ name: "Pessoa anonimizada 1234ABCD" }, true)).toBe(false);

    expect(canConfirmDriverAnonymize("João Motorista", "João Motorista")).toBe(true);
    expect(canConfirmDriverAnonymize("  joão motorista ", "João Motorista")).toBe(true);
    expect(canConfirmDriverAnonymize("Maria", "João Motorista")).toBe(false);
    expect(canConfirmDriverAnonymize("João Motorista", "João Motorista", true)).toBe(false);
  });
});
