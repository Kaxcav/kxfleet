import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import { classifyPublishError } from "./publish-errors";

const problem = (status: number, extra: Record<string, unknown> = {}) => new ApiError(status, { type: "urn:kxfleet:x", title: "t", status, ...extra });

describe("classifyPublishError", () => {
  it("409 pede para recarregar", () => {
    expect(classifyPublishError(problem(409)).kind).toBe("conflict");
  });
  it("422 junta os problemas campo a campo", () => {
    const failure = classifyPublishError(problem(422, { errors: [{ field: "note", message: "Informe a nota." }, { field: "x", message: "" }] }));
    expect(failure.kind).toBe("validation");
    expect(failure.details).toEqual(["Informe a nota."]);
  });
  it("422 sem lista usa o detalhe (ex.: rascunho sem mudança)", () => {
    expect(classifyPublishError(problem(422, { detail: "Nada mudou." })).details).toEqual(["Nada mudou."]);
  });
  it("401 e 403 são confirmação de identidade", () => {
    expect(classifyPublishError(problem(401)).kind).toBe("identity");
    expect(classifyPublishError(problem(403)).kind).toBe("identity");
  });
  it("429 diz que foram muitas tentativas de senha", () => {
    const failure = classifyPublishError(problem(429));
    expect(failure.kind).toBe("rate_limit");
    expect(failure.message).toBe("Muitas tentativas de senha. Tente de novo em alguns minutos.");
    expect(failure.details).toEqual([]);
  });
  it("erro do servidor não mostra o texto técnico", () => {
    const failure = classifyPublishError(problem(500, { detail: "pq: deadlock detected" }));
    expect(failure.kind).toBe("other");
    expect(failure.message).not.toContain("deadlock");
  });
  it("erro de rede vira mensagem genérica amigável", () => {
    expect(classifyPublishError(new TypeError("Failed to fetch")).kind).toBe("other");
  });
});
