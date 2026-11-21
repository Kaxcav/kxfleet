import { describe, expect, it, vi } from "vitest";

import { finishSummary, pendenciasTexto, questionPosition, sectionPendencies, sectionPosition, sendOutcome, vehicleKindError } from "../src/features/vistoria/progresso";
import { draftReachable } from "../src/features/vistoria/validation";
import type { InspectionDraft, TemplateItem, TemplateSchema, TemplateSection } from "../src/types";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  CryptoEncoding: { UTF8: "UTF8" },
  digestStringAsync: vi.fn(),
}));

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: `Item ${code}`, type: "ok_nok", ...flags, ...extra }) as TemplateItem;

const schema: TemplateSchema = {
  sections: [
    { code: "s1", label: "Cabine", items: [item("a"), item("b", { photo_required_on_nok: true }), item("c", { required: false })] },
    { code: "s2", label: "Motor", items: [item("d")] },
  ],
};

function sec(index: number): TemplateSection {
  const found = schema.sections[index];
  if (!found) throw new Error("seção inexistente no teste");
  return found;
}

function draftWith(answers: InspectionDraft["answers"], photos: InspectionDraft["photos"] = []): InspectionDraft {
  return {
    id: "d1",
    templateVersionId: "v1",
    templateName: "T",
    schema,
    vehicles: [{ id: "veh", tenant_id: "t", plate: "ABC1D23" } as InspectionDraft["vehicles"][number]],
    startedAt: "2026-01-01T00:00:00Z",
    odometerKm: null,
    answers,
    photos,
    status: "in_progress",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}
const ans = (itemCode: string, answer: "ok" | "nok" | "na", valueText: string | null = null, sectionCode = "s1") => ({
  [`${sectionCode}:${itemCode}`]: { sectionCode, itemCode, answer, valueNumber: null, valueText },
});

describe("sectionPosition", () => {
  it("conta a seção atual como andada e identifica 'Seção X de Y'", () => {
    expect(sectionPosition(0, 5)).toMatchObject({ label: "Seção 1 de 5", percent: 20 });
    expect(sectionPosition(1, 5)).toMatchObject({ label: "Seção 2 de 5", percent: 40 });
    expect(sectionPosition(4, 5)).toMatchObject({ label: "Seção 5 de 5", percent: 100 });
  });
  it("limita valores fora da faixa", () => {
    expect(sectionPosition(9, 3).label).toBe("Seção 3 de 3");
    expect(sectionPosition(-2, 3).label).toBe("Seção 1 de 3");
    expect(sectionPosition(0, 0).label).toBe("Seção 1 de 1");
  });
});

describe("sectionPendencies", () => {
  it("marca item obrigatório sem resposta e deixa o opcional passar", () => {
    const draft = draftWith({});
    const pend = sectionPendencies(draft, sec(0), draftReachable(draft));
    expect(Object.keys(pend)).toEqual(["a", "b"]);
    expect(pend.a).toContain("Item a");
  });
  it("Não OK sem observação e sem a foto pedida fica pendente; com os dois, some", () => {
    const sem = draftWith({ ...ans("a", "ok"), ...ans("b", "nok") });
    expect(sectionPendencies(sem, sec(0), draftReachable(sem)).b).toContain("Descreva");
    const semFoto = draftWith({ ...ans("a", "ok"), ...ans("b", "nok", "pneu careca") });
    expect(sectionPendencies(semFoto, sec(0), draftReachable(semFoto)).b).toContain("foto");
    const completo = draftWith(
      { ...ans("a", "ok"), ...ans("b", "nok", "pneu careca") },
      [{ id: "p", itemCode: "b", uri: "x", bytes: 1, sha256: "h", contentType: "image/jpeg", takenAt: "2026-01-01T00:00:00Z" }],
    );
    expect(sectionPendencies(completo, sec(0), draftReachable(completo))).toEqual({});
  });
  it("não cobra itens fora do caminho", () => {
    const draft = draftWith({});
    expect(sectionPendencies(draft, sec(0), new Set(["a"]))).toHaveProperty("a");
    expect(sectionPendencies(draft, sec(0), new Set(["a"]))).not.toHaveProperty("b");
  });
  it("frase do topo no singular e no plural", () => {
    expect(pendenciasTexto(0)).toBe("");
    expect(pendenciasTexto(1)).toContain("Falta 1 item");
    expect(pendenciasTexto(3)).toContain("Faltam 3 itens");
  });
});

describe("vehicleKindError", () => {
  it("carreta antes do cavalo avisa junto da placa", () => {
    expect(vehicleKindError("trailer", false)).toBe("Selecione primeiro um cavalo, caminhão, van ou utilitário.");
  });
  it("veículo que não é carreta no modo carreta é recusado", () => {
    expect(vehicleKindError("tractor", true)).toBe("Selecione uma carreta para o segundo veículo.");
  });
  it("combinações válidas passam", () => {
    expect(vehicleKindError("tractor", false)).toBeUndefined();
    expect(vehicleKindError("trailer", true)).toBeUndefined();
  });
});

describe("questionPosition", () => {
  it("numera a questão dentro da sua seção", () => {
    const draft = draftWith({});
    expect(questionPosition(draft, "b")).toMatchObject({ number: 2, total: 3, label: "Questão 2 de 3", sectionLabel: "Seção 1 de 2" });
    expect(questionPosition(draft, "d")).toMatchObject({ number: 1, total: 1, sectionLabel: "Seção 2 de 2" });
    expect(questionPosition(draft, "nao-existe")).toBeUndefined();
  });
});

describe("finishSummary", () => {
  it("conta respondidas, Não OK, fotos e o que falta", () => {
    const draft = draftWith(
      { ...ans("a", "ok"), ...ans("b", "nok", "ruim") },
      [{ id: "p", itemCode: "b", uri: "x", bytes: 1, sha256: "h", contentType: "image/jpeg", takenAt: "2026-01-01T00:00:00Z" }],
    );
    const summary = finishSummary(draft);
    expect(summary).toMatchObject({ nonConformities: 1, photos: 1 });
    expect(summary.answered).toBeLessThan(summary.total);
    expect(summary.missing).toBe(summary.total - summary.answered);
    expect(summary.lines[1]).toBe("1 Não OK");
    expect(summary.lines[2]).toBe("1 foto");
  });
  it("sem nada respondido: zero Não OK, zero fotos e plural certo", () => {
    const summary = finishSummary(draftWith({}));
    expect(summary.lines).toEqual([`0 de ${summary.total} itens respondidos`, "0 Não OK", "0 fotos"]);
  });
});

describe("sendOutcome", () => {
  it("com internet envia agora", () => {
    expect(sendOutcome(true).actionLabel).toBe("Enviar checklist");
  });
  it("sem internet guarda para enviar depois e explica", () => {
    const outcome = sendOutcome(false);
    expect(outcome.actionLabel).toBe("Guardar e enviar depois");
    expect(outcome.note).toContain("sozinho");
  });
});
