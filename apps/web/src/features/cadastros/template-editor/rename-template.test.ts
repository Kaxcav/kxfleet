import { describe, expect, it } from "vitest";
import {
  canSubmitRenameTemplate, MAX_RENAME_NAME_LENGTH, MIN_RENAME_NAME_LENGTH,
  renameNameLength, renameTemplateError,
} from "./rename-template";

describe("validação ao renomear formulário", () => {
  it("aceita de 1 a 120 caracteres (incluindo acentos) quando diferente do nome atual", () => {
    expect(MIN_RENAME_NAME_LENGTH).toBe(1);
    expect(MAX_RENAME_NAME_LENGTH).toBe(120);
    expect(renameTemplateError("A")).toBeUndefined();
    expect(renameTemplateError("á".repeat(120))).toBeUndefined();
    expect(renameNameLength("á".repeat(120))).toBe(120);
    expect(canSubmitRenameTemplate("A", "Antigo")).toBe(true);
    expect(canSubmitRenameTemplate("Pré-viagem", "pré-viagem")).toBe(true);
  });

  it("recusa nome vazio ou só de espaços", () => {
    expect(renameTemplateError("")).toBe("Informe o nome do formulário.");
    expect(renameTemplateError("   ")).toBe("Informe o nome do formulário.");
    expect(canSubmitRenameTemplate("   ", "Atual")).toBe(false);
  });

  it("recusa acima de 120 caracteres e desabilita quando igual ao atual", () => {
    expect(renameTemplateError("X".repeat(121))).toBe("O nome do formulário pode ter no máximo 120 caracteres.");
    expect(canSubmitRenameTemplate("X".repeat(121), "Atual")).toBe(false);
    expect(canSubmitRenameTemplate("Pré-viagem", "Pré-viagem")).toBe(false);
    expect(canSubmitRenameTemplate("  Pré-viagem  ", "Pré-viagem")).toBe(false);
  });
});
