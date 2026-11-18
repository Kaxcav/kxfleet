import { describe, expect, it, vi } from "vitest";

import { canonicalizeChecklist } from "../src/sync/hash";
import { answerKey, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../src/types";
import { draftToPayload } from "../src/features/vistoria/payload";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { UTF8: "UTF8" },
  digestStringAsync: vi.fn(),
}));

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });

function draftWith(items: TemplateItem[], answers: DraftAnswer[], photos: InspectionDraft["photos"] = []): InspectionDraft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    templateVersionId: "version-1",
    templateName: "Pré-viagem",
    schema: { sections: [{ code: "s1", label: "S1", items }] },
    vehicles: [{ id: "veh-1", tenant_id: "t1", plate: "ABC1D23" } as InspectionDraft["vehicles"][number]],
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T01:00:00Z",
    odometerKm: 1000,
    answers: Object.fromEntries(answers.map((answer) => [answerKey(answer.sectionCode, answer.itemCode), answer])),
    photos,
    signature: { id: "sig", uri: "data:image/png;base64,", bytes: 3, sha256: "sig-hash", contentType: "image/png" },
    status: "completed",
    updatedAt: "2026-01-01T01:00:00Z",
  };
}

const photo = (itemCode: string, id: string) => ({
  id,
  itemCode,
  uri: "file:///x.jpg",
  bytes: 10,
  sha256: `hash-${id}`,
  contentType: "image/jpeg" as const,
  takenAt: "2026-01-01T00:30:00Z",
});

describe("payload dos 6 tipos antigos (byte a byte, entra no payload_hash)", () => {
  const items = [item("freio", "ok_nok", { photo_required_on_nok: true }), item("pneu", "ok_nok_na"), item("km", "number"), item("obs", "text")];
  const answers: DraftAnswer[] = [
    { sectionCode: "s1", itemCode: "freio", answer: "nok", valueNumber: null, valueText: "Pedal baixo" },
    { sectionCode: "s1", itemCode: "pneu", answer: "na", valueNumber: null, valueText: null },
    { sectionCode: "s1", itemCode: "km", answer: "ok", valueNumber: 12.5, valueText: null, numberInput: "12,5", numberInvalid: false },
    { sectionCode: "s1", itemCode: "obs", answer: "ok", valueNumber: null, valueText: "" },
  ];
  const reference = {
    client_id: "11111111-1111-4111-8111-111111111111",
    template_version_id: "version-1",
    vehicles: [{ vehicle_id: "veh-1", role: "primary" }],
    started_at: "2026-01-01T00:00:00Z",
    completed_at: "2026-01-01T01:00:00Z",
    odometer_km: 1000,
    items: [
      { section_code: "s1", item_code: "freio", answer: "nok", value_number: null, value_text: "Pedal baixo" },
      { section_code: "s1", item_code: "pneu", answer: "na", value_number: null, value_text: null },
      { section_code: "s1", item_code: "km", answer: "ok", value_number: 12.5, value_text: null },
      { section_code: "s1", item_code: "obs", answer: "ok", value_number: null, value_text: "" },
    ],
    photos: [{ client_photo_id: "p1", item_code: "freio", sha256: "hash-p1", bytes: 10, content_type: "image/jpeg", taken_at: "2026-01-01T00:30:00Z" }],
    signature: { sha256: "sig-hash", bytes: 3, content_type: "image/png" },
  };

  it("sai idêntico ao payload de referência, com as mesmas chaves e a mesma ordem", () => {
    const payload = draftToPayload(draftWith(items, answers, [photo("freio", "p1")]));
    expect(JSON.stringify(payload)).toBe(JSON.stringify(reference));
    expect(canonicalizeChecklist(payload as never)).toBe(canonicalizeChecklist(reference as never));
  });

  it("não introduz chaves novas nos itens antigos", () => {
    const payload = draftToPayload(draftWith(items, answers));
    for (const sent of payload.items) {
      expect(Object.keys(sent)).toEqual(["section_code", "item_code", "answer", "value_number", "value_text"]);
    }
  });
});

describe("answer derivado (SPEC §2) e value_options/value_json", () => {
  const choice = item("carga", "single_choice", {
    options: [
      { code: "ok", label: "Boa", attention: false },
      { code: "ruim", label: "Ruim", attention: true },
    ],
  });
  const multi = item("extras", "multiple_choice", {
    options: [
      { code: "a", label: "A", attention: false },
      { code: "b", label: "B", attention: true },
    ],
  });
  const appt = item("os", "os_appointment", {
    config: { appointments: [{ code: "luz", label: "Luz", critical: false }, { code: "buzina", label: "Buzina", critical: false }] },
  });

  it("escolha com opção de atenção vira nok e leva value_options", () => {
    const answers: DraftAnswer[] = [
      { sectionCode: "s1", itemCode: "carga", answer: "ok", valueNumber: null, valueText: "Avaria", valueOptions: ["ruim"] },
      { sectionCode: "s1", itemCode: "extras", answer: "ok", valueNumber: null, valueText: null, valueOptions: ["a"] },
    ];
    const payload = draftToPayload(draftWith([choice, multi], answers));
    expect(payload.items[0]).toEqual({ section_code: "s1", item_code: "carga", answer: "nok", value_number: null, value_text: "Avaria", value_options: ["ruim"] });
    expect(payload.items[1]).toMatchObject({ answer: "ok", value_options: ["a"] });
  });

  it("múltipla escolha vira nok se qualquer opção escolhida for de atenção", () => {
    const answers: DraftAnswer[] = [{ sectionCode: "s1", itemCode: "extras", answer: "ok", valueNumber: null, valueText: "x", valueOptions: ["a", "b"] }];
    expect(draftToPayload(draftWith([multi], answers)).items[0]?.answer).toBe("nok");
  });

  it("os_appointment vira nok se algum apontamento for não OK e leva value_json", () => {
    const answers: DraftAnswer[] = [{
      sectionCode: "s1",
      itemCode: "os",
      answer: "ok",
      valueNumber: null,
      valueText: null,
      valueJson: { appointments: [{ code: "luz", ok: true }, { code: "buzina", ok: false, note: " Quebrada " }], description: "  " },
    }];
    const sent = draftToPayload(draftWith([appt], answers)).items[0];
    expect(sent?.answer).toBe("nok");
    expect(sent?.value_json).toEqual({ appointments: [{ code: "luz", ok: true }, { code: "buzina", ok: false, note: "Quebrada" }] });
  });

  it("tipos numéricos e de texto novos enviam answer ok", () => {
    const items = [item("rt", "rating"), item("em", "email_address"), item("pc", "part_items")];
    const answers: DraftAnswer[] = [
      { sectionCode: "s1", itemCode: "rt", answer: "nok", valueNumber: 4, valueText: null },
      { sectionCode: "s1", itemCode: "em", answer: "ok", valueNumber: null, valueText: "a@b.com" },
      { sectionCode: "s1", itemCode: "pc", answer: "ok", valueNumber: null, valueText: null, valueJson: { text: " parafuso " } },
    ];
    const sent = draftToPayload(draftWith(items, answers)).items;
    expect(sent.map((entry) => entry.answer)).toEqual(["ok", "ok", "ok"]);
    expect(sent[2]?.value_json).toEqual({ text: "parafuso" });
  });

  it("resposta vazia de tipo novo não é enviada", () => {
    const answers: DraftAnswer[] = [{ sectionCode: "s1", itemCode: "em", answer: "ok", valueNumber: null, valueText: "  " }];
    expect(draftToPayload(draftWith([item("em", "email_address", { required: false })], answers)).items).toEqual([]);
  });
});

describe("poda de itens fora do caminho", () => {
  const items = [
    item("freio", "single_choice", {
      options: [
        { code: "sim", label: "Sim", attention: false, next_item_code: "fim" },
        { code: "nao", label: "Não", attention: true },
      ],
    }),
    item("foto_freio", "photo"),
    item("detalhe", "text"),
    item("fim", "text"),
  ];
  const base: DraftAnswer[] = [
    { sectionCode: "s1", itemCode: "detalhe", answer: "ok", valueNumber: null, valueText: "texto" },
    { sectionCode: "s1", itemCode: "fim", answer: "ok", valueNumber: null, valueText: "fim" },
  ];

  it("remove respostas e fotos de itens que o salto deixou de fora", () => {
    const answers: DraftAnswer[] = [{ sectionCode: "s1", itemCode: "freio", answer: "ok", valueNumber: null, valueText: null, valueOptions: ["sim"] }, ...base];
    const draft = draftWith(items, answers, [photo("foto_freio", "p1"), photo("fim", "p2")]);
    const payload = draftToPayload(draft);
    expect(payload.items.map((entry) => entry.item_code)).toEqual(["freio", "fim"]);
    expect(payload.photos?.map((entry) => entry.item_code)).toEqual(["fim"]);
    // O rascunho em si não é alterado: o usuário pode voltar atrás.
    expect(Object.keys(draft.answers)).toHaveLength(3);
    expect(draft.photos).toHaveLength(2);
  });

  it("mantém tudo quando o caminho passa por todos os itens", () => {
    const answers: DraftAnswer[] = [{ sectionCode: "s1", itemCode: "freio", answer: "nok", valueNumber: null, valueText: "x", valueOptions: ["nao"] }, ...base];
    const payload = draftToPayload(draftWith(items, answers, [photo("foto_freio", "p1")]));
    expect(payload.items.map((entry) => entry.item_code)).toEqual(["freio", "detalhe", "fim"]);
    expect(payload.photos).toHaveLength(1);
  });
});
