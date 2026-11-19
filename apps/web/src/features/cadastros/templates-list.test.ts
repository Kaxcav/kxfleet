import { describe, expect, it } from "vitest";
import {
  canSubmitTemplateName, filterByTitle, MAX_TEMPLATE_NAME_LENGTH, realizedText, situationText, templateNameError,
  templateNameLength, templateSituation,
} from "./templates-list";

describe("situação do formulário", () => {
  it("arquivado vence qualquer versão", () => {
    expect(templateSituation({ status: "archived", current_version: 3 })).toBe("archived");
  });
  it("sem versão publicada é rascunho; com versão é publicado", () => {
    expect(templateSituation({ status: "active", current_version: 0 })).toBe("draft");
    expect(templateSituation({ status: "active", current_version: 2 })).toBe("published");
  });
  it("escreve o texto em português", () => {
    expect(situationText({ status: "active", current_version: 4 })).toBe("Publicado · versão 4");
    expect(situationText({ status: "active", current_version: 0 })).toBe("Rascunho");
    expect(situationText({ status: "archived", current_version: 1 })).toBe("Arquivado");
  });
});

describe("busca por título", () => {
  const list = [{ name: "Vistoria diária de cavalo" }, { name: "Pós-viagem" }, { name: "Inspeção periódica" }];
  it("ignora maiúsculas e acentos", () => {
    expect(filterByTitle(list, "POS-viagem")).toEqual([{ name: "Pós-viagem" }]);
    expect(filterByTitle(list, "inspecao")).toEqual([{ name: "Inspeção periódica" }]);
  });
  it("busca vazia devolve tudo", () => {
    expect(filterByTitle(list, "  ")).toHaveLength(3);
  });
});

describe("realizados", () => {
  it("mostra -- quando não há contagem e formata em pt-BR", () => {
    expect(realizedText(undefined)).toBe("--");
    expect(realizedText(0)).toBe("0");
    expect(realizedText(1234)).toBe("1.234");
  });
});

describe("validação do nome do formulário", () => {
  it("recusa vazio e menos de 3 caracteres", () => {
    expect(canSubmitTemplateName("")).toBe(false);
    expect(canSubmitTemplateName("   ")).toBe(false);
    expect(canSubmitTemplateName("ab")).toBe(false);
    expect(templateNameError("ab")).toContain("3 caracteres");
  });

  it("aceita de 3 até 120 caracteres (incluindo acentos)", () => {
    expect(MAX_TEMPLATE_NAME_LENGTH).toBe(120);
    expect(canSubmitTemplateName("ABC")).toBe(true);
    expect(canSubmitTemplateName("á".repeat(120))).toBe(true);
    expect(templateNameLength("á".repeat(120))).toBe(120);
  });

  it("recusa acima de 120 caracteres com aviso em português", () => {
    expect(canSubmitTemplateName("X".repeat(121))).toBe(false);
    expect(canSubmitTemplateName("X".repeat(300))).toBe(false);
    expect(templateNameError("X".repeat(121))).toBe("O nome do formulário pode ter no máximo 120 caracteres.");
  });
});
