import { describe, expect, it } from "vitest";
import { NetworkError, PublicApiError } from "./problem";
import { classifySubmitError, findItemCode, itemFromFieldPath, presignFailureMessage } from "./submit-outcome";
import { item, schemaOf } from "./test-helpers";
import type { SubmitBody } from "./types";

const schema = schemaOf([item({ code: "pulado", type: "text" }), item({ code: "foto", type: "photo" }), item({ code: "a", type: "text" })]);
const body = { photos: [{ item_code: "foto" }], items: [{ item_code: "pulado" }] } as unknown as SubmitBody;

describe("resposta do envio", () => {
  it("409 já respondido", () => {
    expect(classifySubmitError(new PublicApiError(409, "already_answered", "", []), schema, body)).toEqual({ kind: "already_answered" });
  });

  it("422 mostra a mensagem do servidor e leva à questão quando dá para identificar", () => {
    const error = new PublicApiError(422, "submission_rejected", "item pulado está fora do caminho condicional do checklist", [{ field: "unreachable_item", message: "item pulado está fora do caminho condicional do checklist" }]);
    expect(classifySubmitError(error, schema, body)).toEqual({ kind: "validation", message: "item pulado está fora do caminho condicional do checklist", itemCode: "pulado" });
  });

  it("422 com a pergunta informada pelo servidor (item_code) vence a adivinhação pelo texto", () => {
    const fields = [
      { field: "invalid_answer", message: "a resposta de pulado não é válida" },
      { field: "item_code", message: "foto" },
    ];
    const error = new PublicApiError(422, "submission_rejected", "a resposta de pulado não é válida", fields);
    expect(classifySubmitError(error, schema, body)).toMatchObject({ kind: "validation", itemCode: "foto" });
  });

  it("422 com item_code que não existe no formulário cai na reserva", () => {
    const fields = [
      { field: "invalid_answer", message: "item pulado inválido" },
      { field: "item_code", message: "nao_existe" },
    ];
    const error = new PublicApiError(422, "submission_rejected", "item pulado inválido", fields);
    expect(classifySubmitError(error, schema, body)).toMatchObject({ kind: "validation", itemCode: "pulado" });
  });

  it("422 por posição do arquivo ou do item", () => {
    const media = new PublicApiError(422, "submission_rejected", "arquivo recusado", [{ field: "photos[0]", message: "x" }]);
    expect(classifySubmitError(media, schema, body)).toMatchObject({ kind: "validation", itemCode: "foto" });
    expect(itemFromFieldPath("items[0].answer", body)).toBe("pulado");
    expect(itemFromFieldPath("responder.name", body)).toBeUndefined();
  });

  it("422 sem mensagem usa texto do código de rejeição; sem item identificável não aponta questão", () => {
    const error = new PublicApiError(422, "submission_rejected", "", [{ field: "media_not_uploaded", message: "" }]);
    const result = classifySubmitError(error, schema, body);
    expect(result).toMatchObject({ kind: "validation" });
    expect((result as { message: string }).message).toContain("arquivos não chegou");
    expect((result as { itemCode?: string }).itemCode).toBeUndefined();
  });

  it("400 de validação do corpo mostra a mensagem do campo", () => {
    const error = new PublicApiError(400, "validation_failed", "", [{ field: "responder.name", message: "nome obrigatório (até 120 caracteres)" }]);
    expect(classifySubmitError(error, schema, body)).toMatchObject({ kind: "validation", message: "nome obrigatório (até 120 caracteres)" });
  });

  it("403 função desligada, 401 volta ao código, 429 e rede mantêm tudo e oferecem tentar de novo", () => {
    expect(classifySubmitError(new PublicApiError(403, "module_disabled", "", []), schema, body)).toEqual({ kind: "disabled" });
    expect(classifySubmitError(new PublicApiError(401, "receipt_required", "", []), schema, body)).toEqual({ kind: "receipt_required" });
    expect(classifySubmitError(new PublicApiError(429, "rate_limited", "", [], 60), schema, body)).toMatchObject({ kind: "retry", message: expect.stringContaining("1 minuto") });
    expect(classifySubmitError(new NetworkError(), schema, body)).toMatchObject({ kind: "retry", message: expect.stringContaining("Sem conexão") });
    expect(classifySubmitError(new PublicApiError(503, "storage_unavailable", "pilha interna", []), schema, body)).toMatchObject({ kind: "retry" });
  });

  it("achar o item no texto usa palavra inteira (não casa dentro de outra palavra)", () => {
    expect(findItemCode(schema, "o item pulado fora do caminho")).toBe("pulado");
    expect(findItemCode(schema, "os pulados e a fotografia")).toBeUndefined();
  });
});

describe("falha de arquivo", () => {
  it("usa a mensagem do servidor na validação e texto claro nos demais casos", () => {
    expect(presignFailureMessage(new PublicApiError(400, "validation_failed", "", [{ field: "files[0]", message: "tipo não aceito" }]))).toBe("tipo não aceito");
    expect(presignFailureMessage(new PublicApiError(503, "storage_unavailable", "", []))).toContain("Tentar de novo");
    expect(presignFailureMessage(new NetworkError())).toContain("Sem conexão");
  });
});
