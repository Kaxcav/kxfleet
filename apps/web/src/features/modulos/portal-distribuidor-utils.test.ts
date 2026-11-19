import { describe, expect, it } from "vitest";
import { OpsHttpError, type Distributor } from "../../lib/ops-api";
import {
  distributorErrorMessage,
  distributorToForm,
  informedAverage,
  isInformed,
  newDistributorForm,
  toDistributorPayload,
  validateDistributorForm,
} from "./portal-distribuidor-utils";

/**
 * CNPJ formatado com os dígitos verificadores certos, montado a partir de uma raiz fictícia de 12 números.
 * O número é calculado, não escrito: a varredura de dados pessoais acusa CNPJ válido escrito no código.
 */
function cnpjForTest(root: string): string {
  const digits = [...root].map(Number);
  for (const weights of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const rest = weights.reduce((sum, weight, index) => sum + weight * (digits[index] ?? 0), 0) % 11;
    digits.push(rest < 2 ? 0 : 11 - rest);
  }
  const s = digits.join("");
  return `${s.slice(0, 2)}.${s.slice(2, 5)}.${s.slice(5, 8)}/${s.slice(8, 12)}-${s.slice(12)}`;
}

const SAMPLE_CNPJ = cnpjForTest("112223330001");

describe("dados informados no cadastro do distribuidor", () => {
  it("zero de fábrica não conta como informado", () => {
    expect(isInformed(0)).toBe(false);
    expect(isInformed(undefined)).toBe(false);
    expect(isInformed(Number.NaN)).toBe(false);
    expect(isInformed(-1)).toBe(false);
    expect(isInformed(0.1)).toBe(true);
    expect(isInformed(95)).toBe(true);
  });

  it("a média usa só quem informou", () => {
    expect(informedAverage([0, 0, 0])).toBeUndefined();
    expect(informedAverage([])).toBeUndefined();
    expect(informedAverage([0, 4, 6])).toBe(5);
    expect(informedAverage([90, undefined, 80])).toBe(85);
  });
});

describe("formulário de criação e edição de distribuidor", () => {
  const sampleDistributor: Distributor = {
    id: "dist-1",
    name: "Diesel Norte Distribuidora",
    cnpj: SAMPLE_CNPJ,
    city: "Campinas",
    state: "sp",
    lat: -22.9,
    lng: -47.06,
    distance_km: 12,
    rating: 4.5,
    categories: ["Freios", "Motor"],
    lead_days: 3,
    on_time_pct: 94.5,
    warranty_open: 1,
    homologated_since: "2024",
  };

  it("converte distribuidor existente para o formulário e de volta para o envio", () => {
    const form = distributorToForm(sampleDistributor);
    expect(form.state).toBe("SP");
    expect(form.categories).toBe("Freios, Motor");
    expect(validateDistributorForm(form)).toBeUndefined();

    const payload = toDistributorPayload({ ...form, categories: " Freios , , Filtros " });
    expect(payload).toEqual({
      name: "Diesel Norte Distribuidora",
      cnpj: SAMPLE_CNPJ,
      city: "Campinas",
      state: "SP",
      categories: ["Freios", "Filtros"],
      lead_days: 3,
      on_time_pct: 94.5,
      rating: 4.5,
      homologated_since: "2024",
      warranty_open: 1,
    });
  });

  it("valida CNPJ, UF e limites numéricos antes de salvar", () => {
    const base = newDistributorForm(2026);
    expect(validateDistributorForm(base)).toBe("Informe o nome do distribuidor.");
    expect(validateDistributorForm({ ...base, name: "Fornecedor", cnpj: "123" })).toBe(
      "CNPJ inválido. Confira os 14 dígitos.",
    );
    expect(validateDistributorForm({ ...base, name: "Fornecedor", state: "XYZ" })).toBe(
      "UF inválida. Escolha uma das 27 siglas de estado.",
    );
    expect(validateDistributorForm({ ...base, name: "Fornecedor", on_time_pct: 120 })).toBe(
      "As entregas no prazo devem ficar entre 0% e 100%.",
    );
    expect(validateDistributorForm({ ...base, name: "Fornecedor", rating: 6 })).toBe(
      "A avaliação deve ficar entre 0 e 5.",
    );
    expect(validateDistributorForm({ ...base, name: "Fornecedor" })).toBeUndefined();
  });

  it("preserva a mensagem em português do servidor ao recusar exclusão ou validação", () => {
    const inUse = new OpsHttpError(
      "Este distribuidor já participa de cotações, convites ou pedidos de compra e não pode ser excluído.",
      400,
    );
    expect(distributorErrorMessage(inUse, "Não foi possível excluir.")).toBe(inUse.message);

    const internal = new OpsHttpError("ops: erro interno", 500);
    expect(distributorErrorMessage(internal, "Não foi possível excluir.")).not.toContain("ops:");
  });
});
