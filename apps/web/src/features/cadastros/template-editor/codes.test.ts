import { describe, expect, it } from "vitest";
import { autoCodeFor, slugifyCode } from "./codes";

describe("slugifyCode", () => {
  it("tira acentos, põe minúsculas e troca separadores por sublinhado", () => {
    expect(slugifyCode("Verificar Freio de Serviço", [])).toBe("verificar_freio_de_servico");
    expect(slugifyCode("  Pneus / Calibragem (dianteiro)  ", [])).toBe("pneus_calibragem_dianteiro");
  });

  it("devolve vazio quando não sobra letra nem número", () => {
    expect(slugifyCode("", [])).toBe("");
    expect(slugifyCode("???", [])).toBe("");
  });

  it("garante unicidade dentro do conjunto", () => {
    expect(slugifyCode("Freio", ["freio"])).toBe("freio_2");
    expect(slugifyCode("Freio", ["freio", "freio_2"])).toBe("freio_3");
    expect(slugifyCode("Freio", ["luz"])).toBe("freio");
  });
});

describe("autoCodeFor", () => {
  const base = { others: [] as string[], locked: new Set<string>() };

  it("acompanha o nome enquanto o código está vazio ou igual ao gerado", () => {
    expect(autoCodeFor({ ...base, code: "", previousLabel: "", nextLabel: "Freio" })).toBe("freio");
    expect(autoCodeFor({ ...base, code: "freio", previousLabel: "Freio", nextLabel: "Freio de mão" })).toBe("freio_de_mao");
  });

  it("não mexe em código editado à mão", () => {
    expect(autoCodeFor({ ...base, code: "fr_01", previousLabel: "Freio", nextLabel: "Freio de mão" })).toBeUndefined();
  });

  it("não mexe em código que já vinha da versão carregada", () => {
    expect(autoCodeFor({ ...base, code: "freio", previousLabel: "Freio", nextLabel: "Freio de mão", locked: new Set(["freio"]) })).toBeUndefined();
  });

  it("mantém a unicidade ao acompanhar", () => {
    expect(autoCodeFor({ ...base, code: "", previousLabel: "", nextLabel: "Freio", others: ["freio"] })).toBe("freio_2");
    expect(autoCodeFor({ ...base, code: "freio_2", previousLabel: "Freio", nextLabel: "Freio", others: ["freio"] })).toBe("freio_2");
  });
});
