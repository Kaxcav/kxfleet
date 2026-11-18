import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyReferenceDelta, enqueueInspection, getAccessProjection, getOutboxEntry, initializeDatabase, setDatabaseAdapter } from "../src/db/database";
import {
  ALL_ON, appAccess, codeScanButtonVisible, historyVisible, splitByPlatesEnabled, usesOnePerScreen, vehicleQrReaderVisible, videoRecordingOffered,
  type AppAccess,
} from "../src/features/access/appAccess";
import { fillRoute } from "../src/features/vistoria/entry";
import { firstQuestionError, questionError } from "../src/features/vistoria/questionValidation";
import { checklistsToGenerate } from "../src/features/vistoria/splitByPlates";
import { validateInspection, validateSectionItem } from "../src/features/vistoria/validation";
import { draftToPayload } from "../src/features/vistoria/payload";
import { answerKey, type AccessProjection, type CapturedPhoto, type DraftAnswer, type InspectionDraft, type TemplateItem, type Vehicle } from "../src/types";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, referenceFor, scopeA, scopeB } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

const off = (...keys: string[]): AccessProjection => ({ policy_version: 3, modules: Object.fromEntries(keys.map((key) => [key, false])) });
const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
const answer = (itemCode: string, patch: Partial<DraftAnswer> = {}): DraftAnswer => ({ sectionCode: "s1", itemCode, answer: "ok", valueNumber: null, valueText: null, ...patch });
const file = (itemCode: string, extra: Partial<CapturedPhoto> = {}): CapturedPhoto => ({
  id: `f-${itemCode}`, itemCode, uri: "file:///a.mp4", bytes: 1000, sha256: "a".repeat(64), contentType: "video/mp4", takenAt: "2026-01-01T00:00:00Z", ...extra,
});

function draftWith(items: TemplateItem[], settings?: InspectionDraft["schema"]["settings"], answers: DraftAnswer[] = [], photos: CapturedPhoto[] = []): InspectionDraft {
  return {
    id: "d1",
    templateVersionId: "v1",
    templateName: "T",
    schema: { sections: [{ code: "s1", label: "S1", items }], ...(settings ? { settings } : {}) },
    vehicles: [],
    startedAt: "2026-01-01T00:00:00Z",
    odometerKm: null,
    answers: Object.fromEntries(answers.map((entry) => [answerKey(entry.sectionCode, entry.itemCode), entry])),
    photos,
    signature: { id: "sig", uri: "data:image/png;base64,", bytes: 3, sha256: "sig-hash", contentType: "image/png" },
    status: "in_progress",
    updatedAt: "2026-01-01T00:00:00Z",
  };
}

describe("appAccess (função pura)", () => {
  it("projeção ausente, vazia ou parcial: tudo ligado", () => {
    expect(appAccess(undefined)).toEqual(ALL_ON);
    expect(appAccess(null)).toEqual(ALL_ON);
    expect(appAccess({ policy_version: 1, modules: {} })).toEqual(ALL_ON);
    expect(appAccess({ policy_version: 1 })).toEqual(ALL_ON);
    // Só chaves de outros grupos desligadas: o app não muda.
    expect(appAccess(off("mod.alertas", "ia.consulta"))).toEqual(ALL_ON);
  });

  it("cada chave app.* desliga só o seu booleano", () => {
    expect(appAccess(off("app.checklists_realizados"))).toEqual({ ...ALL_ON, checklistsRealizados: false });
    expect(appAccess(off("app.leitura_codigo"))).toEqual({ ...ALL_ON, leituraCodigo: false });
    expect(appAccess(off("app.video"))).toEqual({ ...ALL_ON, video: false });
    expect(appAccess(off("app.uma_questao_por_tela"))).toEqual({ ...ALL_ON, umaQuestaoPorTela: false });
    expect(appAccess(off("app.replicar_por_placa"))).toEqual({ ...ALL_ON, replicarPorPlaca: false });
  });

  it("valor true explícito e várias chaves desligadas juntas", () => {
    expect(appAccess({ policy_version: 2, modules: { "app.video": true } }).video).toBe(true);
    const all = appAccess(off("app.checklists_realizados", "app.leitura_codigo", "app.video", "app.uma_questao_por_tela", "app.replicar_por_placa"));
    expect(Object.values(all).every((value) => value === false)).toBe(true);
  });
});

describe("persistência da projeção", () => {
  let db: TestSqlite;
  beforeEach(async () => {
    db = new TestSqlite();
    setDatabaseAdapter(db);
    await initializeDatabase();
  });
  afterEach(() => {
    setDatabaseAdapter(undefined);
    db.close();
  });

  it("sem projeção guardada = undefined (tudo ligado)", async () => {
    expect(await getAccessProjection(scopeA)).toBeUndefined();
    expect(appAccess(await getAccessProjection(scopeA))).toEqual(ALL_ON);
  });

  it("grava, relê e uma resposta SEM access não apaga a projeção", async () => {
    const projection = off("app.video");
    await applyReferenceDelta({ ...referenceFor(scopeA), access: projection }, scopeA);
    expect(await getAccessProjection(scopeA)).toEqual(projection);
    expect(appAccess(await getAccessProjection(scopeA)).video).toBe(false);

    await applyReferenceDelta({ ...referenceFor(scopeA), cursor: "cursor-2" }, scopeA);
    expect(await getAccessProjection(scopeA)).toEqual(projection);

    // Chave religada pelo admin: a nova projeção substitui a anterior.
    await applyReferenceDelta({ ...referenceFor(scopeA), cursor: "cursor-3", access: { policy_version: 4, modules: { "app.video": true } } }, scopeA);
    expect(appAccess(await getAccessProjection(scopeA)).video).toBe(true);
  });

  it("fica separada por usuário/empresa", async () => {
    await applyReferenceDelta({ ...referenceFor(scopeA), access: off("app.leitura_codigo") }, scopeA);
    await applyReferenceDelta(referenceFor(scopeB), scopeB);
    expect(appAccess(await getAccessProjection(scopeA)).leituraCodigo).toBe(false);
    expect(await getAccessProjection(scopeB)).toBeUndefined();
  });

  it("valor corrompido não bloqueia: vale tudo ligado", async () => {
    db.runSync("INSERT INTO meta(owner_user_id, owner_tenant_id, key, value) VALUES(?, ?, 'access_projection', ?)", scopeA.userId, scopeA.tenantId, "{não é json");
    expect(await getAccessProjection(scopeA)).toBeUndefined();
  });

  it("item de fila já enfileirado não é alterado por mudança de chave", async () => {
    const draft = draftFor(scopeA, "queued-1");
    const entry = entryFor(draft);
    await enqueueInspection(draft, entry, scopeA);
    const before = JSON.stringify((await getOutboxEntry("queued-1", scopeA))?.payload);
    await applyReferenceDelta({ ...referenceFor(scopeA), access: off("app.video", "app.replicar_por_placa", "app.uma_questao_por_tela") }, scopeA);
    expect(JSON.stringify((await getOutboxEntry("queued-1", scopeA))?.payload)).toBe(before);
  });
});

describe("app.checklists_realizados, app.leitura_codigo e app.video: visibilidade", () => {
  it("histórico", () => {
    expect(historyVisible(ALL_ON)).toBe(true);
    expect(historyVisible(appAccess(off("app.checklists_realizados")))).toBe(false);
  });

  it("leitor de QR do veículo e botão Ler etiqueta (só scan_code); digitação não depende da chave", () => {
    const desligada = appAccess(off("app.leitura_codigo"));
    expect(vehicleQrReaderVisible(ALL_ON)).toBe(true);
    expect(vehicleQrReaderVisible(desligada)).toBe(false);
    expect(codeScanButtonVisible(item("c", "scan_code"), ALL_ON)).toBe(true);
    expect(codeScanButtonVisible(item("c", "scan_code"), desligada)).toBe(false);
    expect(codeScanButtonVisible(item("t", "text"), ALL_ON)).toBe(false);
  });

  it("vídeo: só o item de vídeo deixa de oferecer gravar", () => {
    const desligada = appAccess(off("app.video"));
    expect(videoRecordingOffered(item("v", "video"), ALL_ON)).toBe(true);
    expect(videoRecordingOffered(item("v", "video"), desligada)).toBe(false);
    expect(videoRecordingOffered(item("p", "photo"), desligada)).toBe(true);
    expect(videoRecordingOffered(item("a", "attachment"), desligada)).toBe(true);
  });
});

describe("app.video desligada: vídeo obrigatório não bloqueia o envio", () => {
  const video = item("v", "video");
  const semVideo = appAccess(off("app.video"));

  it("validateSectionItem", () => {
    expect(validateSectionItem(video, undefined, [])).toContain("vídeo");
    expect(validateSectionItem(video, undefined, [], new Date(), false, true, ALL_ON)).toContain("vídeo");
    expect(validateSectionItem(video, undefined, [], new Date(), false, true, semVideo)).toBeUndefined();
  });

  it("validateInspection (envio)", () => {
    const draft = draftWith([video, item("n", "text")], undefined, [answer("n", { valueText: "ok" })]);
    expect(validateInspection(draft)).toContain("vídeo");
    expect(validateInspection(draft, new Date(), semVideo)).toBeUndefined();
  });

  it("fluxo por questão (questionError e firstQuestionError)", () => {
    const draft = draftWith([video], { presentation: "one_per_screen" });
    expect(questionError(video, undefined, [])).toBeTruthy();
    expect(questionError(video, undefined, [], new Date(), false, semVideo)).toBeUndefined();
    expect(firstQuestionError(draft)?.code).toBe("v");
    expect(firstQuestionError(draft, new Date(), semVideo)).toBeUndefined();
  });

  it("vídeo já gravado continua validado (limite/tipo/tamanho) com a chave desligada", () => {
    const grande = file("v", { bytes: 60 * 1024 * 1024 });
    expect(validateSectionItem(video, undefined, [grande], new Date(), false, true, semVideo)).toContain("50 MiB");
    expect(validateSectionItem(video, undefined, [file("v")], new Date(), false, true, semVideo)).toBeUndefined();
  });

  it("outros itens obrigatórios continuam cobrados e o vídeo desligado não afeta foto", () => {
    expect(validateSectionItem(item("p", "photo"), undefined, [], new Date(), false, true, semVideo)).toBeTruthy();
    const draft = draftWith([video, item("n", "text")]);
    expect(validateInspection(draft, new Date(), semVideo)).toContain("“n”");
  });
});

describe("app.uma_questao_por_tela: escolha do fluxo", () => {
  const onePerScreen = { presentation: "one_per_screen" } as const;
  const items = [item("a", "text"), item("b", "text")];

  it("usesOnePerScreen considera formulário E chave", () => {
    const schema = draftWith(items, onePerScreen).schema;
    expect(usesOnePerScreen(schema)).toBe(true);
    expect(usesOnePerScreen(schema, ALL_ON)).toBe(true);
    expect(usesOnePerScreen(schema, appAccess(off("app.uma_questao_por_tela")))).toBe(false);
    expect(usesOnePerScreen(draftWith(items).schema, ALL_ON)).toBe(false);
  });

  it("fillRoute: ligada = questão; desligada = seção salva; sem access mantém o comportamento antigo", () => {
    const draft = draftWith(items, onePerScreen);
    const desligada = appAccess(off("app.uma_questao_por_tela"));
    expect(fillRoute(draft)).toEqual({ pathname: "/vistoria/[id]/questao/[code]", params: { id: "d1", code: "a" } });
    expect(fillRoute(draft, desligada)).toEqual({ pathname: "/vistoria/[id]/secao/[n]", params: { id: "d1", n: "0" } });
    expect(fillRoute({ ...draft, sectionIndex: 1 }, desligada)).toEqual({ pathname: "/vistoria/[id]/secao/[n]", params: { id: "d1", n: "1" } });
  });

  it("não perde respostas: rascunho do fluxo por questão abre no fluxo por seções e é enviável", () => {
    const draft = { ...draftWith(items, onePerScreen, [answer("a", { valueText: "x" }), answer("b", { valueText: "y" })]), questionCode: "b" };
    const desligada = appAccess(off("app.uma_questao_por_tela"));
    expect(fillRoute(draft, desligada).pathname).toBe("/vistoria/[id]/secao/[n]");
    expect(validateInspection(draft, new Date(), desligada)).toBeUndefined();
    const payload = draftToPayload({ ...draft, completedAt: "2026-01-01T01:00:00Z" });
    expect(payload.items.map((entry) => entry.item_code).sort()).toEqual(["a", "b"]);
    // Voltando a ligar: retoma na questão salva.
    expect(fillRoute(draft, ALL_ON)).toEqual({ pathname: "/vistoria/[id]/questao/[code]", params: { id: "d1", code: "b" } });
  });
});

describe("app.replicar_por_placa: finalizar", () => {
  const vehicle = (id: string, plate: string): Vehicle => ({ id, tenant_id: scopeA.tenantId, plate, kind: "tractor", status: "active", qr_code: `qr-${id}`, created_at: "2026-01-01T00:00:00Z" } as Vehicle);
  const known = [vehicle("v1", "ABC1D23"), vehicle("v2", "BCD2E34")];
  const draft = draftWith(
    [item("p0", "select_plate"), item("p1", "select_plate")],
    { split_by_plates: true },
    [answer("p0", { valueText: "ABC1D23" }), answer("p1", { valueText: "BCD2E34" })],
  );
  const newId = () => `gen-${Math.random()}`;

  it("ligada gera um por placa; desligada gera um único (o original)", () => {
    expect(checklistsToGenerate(draft, known, newId)).toHaveLength(2);
    expect(checklistsToGenerate(draft, known, newId, ALL_ON)).toHaveLength(2);
    const unico = checklistsToGenerate(draft, known, newId, appAccess(off("app.replicar_por_placa")));
    expect(unico).toEqual([draft]);
  });

  it("splitByPlatesEnabled", () => {
    expect(splitByPlatesEnabled(draft.schema)).toBe(true);
    expect(splitByPlatesEnabled(draft.schema, appAccess(off("app.replicar_por_placa")))).toBe(false);
    expect(splitByPlatesEnabled(draftWith([]).schema, ALL_ON)).toBe(false);
  });
});

describe("tipo AppAccess", () => {
  it("expõe exatamente as cinco chaves app.*", () => {
    const keys: (keyof AppAccess)[] = ["checklistsRealizados", "leituraCodigo", "video", "umaQuestaoPorTela", "replicarPorPlaca"];
    expect(Object.keys(ALL_ON).sort()).toEqual([...keys].sort());
  });
});
