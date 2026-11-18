import { describe, expect, it } from "vitest";
import { buildSubmitBody, type BuildInput } from "./payload";
import { answer, item, options, schemaOf, text } from "./test-helpers";
import type { FillFile } from "./types";

const doneFile = (over: Partial<FillFile>): FillFile => ({ id: "f1", itemCode: "foto", name: "a.jpg", contentType: "image/jpeg", bytes: 600, sha256: "aa", status: "done", progress: 100, ...over });

const schema = schemaOf([
  item({ code: "esc", type: "single_choice", options: [{ code: "bom", label: "Bom", attention: false }, { code: "gasto", label: "Gasto", attention: true, next_item_code: "fim" }] }),
  item({ code: "pulado", type: "text" }),
  item({ code: "foto", type: "photo" }),
  item({ code: "apo", type: "os_appointment", config: { appointments: [{ code: "a1", label: "Freio", critical: false }] } }),
  item({ code: "valor", type: "currency", required: false }),
  item({ code: "fim", type: "long_text" }),
]);

const base: BuildInput = {
  schema, versionId: "v1", clientId: "cid", responder: { name: " João ", email: "", phone: " 11999990000 " },
  headerFields: [{ code: "turno", label: "Turno", choice_list: false, required: true }, { code: "obra", label: "Obra", choice_list: false, required: false }],
  headerValues: { turno: " Manhã ", obra: "", fora: "x" }, answers: {}, files: [], startedAt: "2026-11-18T02:53:43Z", completedAt: "2026-11-18T02:57:43Z", withSignature: false,
};

describe("corpo do envio", () => {
  it("só as respostas do caminho, com a resposta derivada nok quando há opção de atenção", () => {
    const body = buildSubmitBody({
      ...base,
      answers: { esc: options("gasto"), pulado: text("não deveria ir"), fim: text("tudo anotado"), apo: answer({ valueJson: { appointments: [{ code: "a1", ok: true }] } }) },
      files: [doneFile({}), doneFile({ id: "f2", sha256: "bb", itemCode: "pulado" })],
    });
    expect(body.items).toEqual([
      { section_code: "s", item_code: "esc", answer: "nok", value_options: ["gasto"] },
      { section_code: "s", item_code: "fim", answer: "ok", value_text: "tudo anotado" },
    ]);
    // O salto de "gasto" vai direto ao fim: texto pulado, foto e apontamento ficam de fora.
    expect(body.photos).toEqual([]);
  });

  it("apontamento não OK deriva nok e vai como value_json sem notas vazias", () => {
    const body = buildSubmitBody({ ...base, answers: { apo: answer({ valueJson: { appointments: [{ code: "a1", ok: false, note: "  " }] } }) }, files: [doneFile({})] });
    expect(body.items).toEqual([{ section_code: "s", item_code: "apo", answer: "nok", value_json: { appointments: [{ code: "a1", ok: false }] } }]);
    expect(body.photos).toEqual([{ client_photo_id: "f1", item_code: "foto", sha256: "aa", bytes: 600, content_type: "image/jpeg", }]);
  });

  it("cabeçalho, quem respondeu, início e identificador de idempotência", () => {
    const body = buildSubmitBody(base);
    expect(body.client_id).toBe("cid");
    expect(body.version_id).toBe("v1");
    expect(body.responder).toEqual({ name: "João", phone: "11999990000" });
    expect(body.header_values).toEqual({ turno: "Manhã" });
    expect(body.started_at).toBe("2026-11-18T02:53:43Z");
    expect(Object.keys(body)).not.toContain("vehicle_id");
  });

  it("moeda vai como número; item opcional em branco é omitido", () => {
    const body = buildSubmitBody({ ...base, answers: { valor: answer({ valueNumber: 1234.56, numberInput: "R$ 1.234,56" }), fim: text("   ") } });
    expect(body.items).toEqual([{ section_code: "s", item_code: "valor", answer: "ok", value_number: 1234.56 }]);
  });

  it("só cita arquivos já enviados e a assinatura final só quando exigida", () => {
    const files = [doneFile({}), doneFile({ id: "up", sha256: "cc", status: "uploading" }), doneFile({ id: "sig", itemCode: null, contentType: "image/png", sha256: "dd", bytes: 4096 })];
    const open = buildSubmitBody({ ...base, answers: { esc: options("bom") }, files });
    expect(open.photos.map((photo) => photo.client_photo_id)).toEqual(["f1"]);
    expect(open.signature).toBeUndefined();
    const signed = buildSubmitBody({ ...base, answers: { esc: options("bom") }, files, withSignature: true });
    expect(signed.signature).toEqual({ sha256: "dd", bytes: 4096, content_type: "image/png" });
  });
});
