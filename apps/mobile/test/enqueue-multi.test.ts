import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { enqueueInspection, enqueueInspections, getDraft, getOutboxEntry, initializeDatabase, listDrafts, setDatabaseAdapter } from "../src/db/database";
import { checklistsToGenerate } from "../src/features/vistoria/splitByPlates";
import { answerKey, type InspectionDraft, type TemplateItem, type Vehicle } from "../src/types";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, scopeA, scopeB } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const plateItem = (code: string): TemplateItem => ({ code, label: code, type: "select_plate", ...flags });
const vehicle = (id: string, plate: string): Vehicle => ({ id, tenant_id: scopeA.tenantId, plate, kind: "tractor", status: "active", qr_code: `qr-${id}`, created_at: "2026-01-01T00:00:00Z" } as Vehicle);
const known = [vehicle("v1", "ABC1D23"), vehicle("v2", "BCD2E34"), vehicle("v3", "XYZ9K88")];

function splitDraft(plates: string[], split = true): InspectionDraft {
  const base = draftFor(scopeA, "orig", 2);
  const items = plates.map((_, index) => plateItem(`p${index}`));
  return {
    ...base,
    schema: { sections: [{ code: "s1", label: "S1", items }], ...(split ? { settings: { split_by_plates: true } } : {}) } as InspectionDraft["schema"],
    answers: Object.fromEntries(plates.map((plate, index) => [answerKey("s1", `p${index}`), { sectionCode: "s1", itemCode: `p${index}`, answer: "ok", valueNumber: null, valueText: plate }])),
  };
}

function generate(plates: string[]): { draft: InspectionDraft; entry: ReturnType<typeof entryFor> }[] {
  let n = 0;
  return checklistsToGenerate(splitDraft(plates), known, () => `gen-${++n}`).map((draft) => ({ draft, entry: entryFor(draft) }));
}

const count = (db: TestSqlite, table: string) => db.getFirstSync<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`)?.count;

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

describe("enqueueInspections (split_by_plates)", () => {
  it("2 e 3 checklists entram todos, cada um com seu client_id e suas linhas de upload", async () => {
    for (const plates of [["ABC1D23", "BCD2E34"], ["ABC1D23", "BCD2E34", "XYZ9K88"]]) {
      const fresh = new TestSqlite();
      setDatabaseAdapter(fresh);
      await initializeDatabase();
      const items = generate(plates);
      expect(items).toHaveLength(plates.length);
      await enqueueInspections(items, scopeA);

      const ids = items.map((item) => item.draft.id);
      expect(new Set(ids).size).toBe(plates.length);
      expect(count(fresh, "outbox")).toBe(plates.length);
      for (const id of ids) expect((await getOutboxEntry(id, scopeA))?.status).toBe("queued");

      // 2 fotos + 1 assinatura por checklist, ids todos distintos, mesmo arquivo local
      const rows = fresh.getAllSync<{ id: string; checklist_id: string; uri: string }>("SELECT id, checklist_id, uri FROM photo_queue");
      expect(rows).toHaveLength(plates.length * 3);
      expect(new Set(rows.map((row) => row.id)).size).toBe(plates.length * 3);
      for (const id of ids) expect(rows.filter((row) => row.checklist_id === id)).toHaveLength(3);
      expect(new Set(rows.filter((row) => row.uri.startsWith("data:image/webp")).map((row) => row.uri)).size).toBe(1);
      expect(new Set(rows.filter((row) => row.uri.startsWith("data:image/png")).map((row) => row.uri)).size).toBe(1);
      fresh.close();
    }
    setDatabaseAdapter(db);
  });

  it("atomicidade: item inválido (id diferente do client_id) faz NENHUM entrar", async () => {
    const items = generate(["ABC1D23", "BCD2E34", "XYZ9K88"]);
    const second = items[1];
    if (!second) throw new Error("esperava 3 itens");
    second.entry = { ...second.entry, clientId: "outro" };
    await expect(enqueueInspections(items, scopeA)).rejects.toThrow();
    expect(count(db, "outbox")).toBe(0);
    expect(count(db, "photo_queue")).toBe(0);
    expect(await listDrafts(scopeA)).toEqual([]);
  });

  it("atomicidade: escopo errado no segundo item deixa a fila como estava", async () => {
    const existing = draftFor(scopeA, "existente", 1);
    await enqueueInspection(existing, entryFor(existing), scopeA);
    const items = generate(["ABC1D23", "BCD2E34"]);
    const foreign = draftFor(scopeB, "estrangeiro", 1);
    const first = items[0];
    if (!first) throw new Error("esperava 2 itens");
    await expect(enqueueInspections([first, { draft: foreign, entry: entryFor(foreign) }], scopeA)).rejects.toThrow();
    expect(count(db, "outbox")).toBe(1);
    expect(count(db, "photo_queue")).toBe(2);
    expect((await listDrafts(scopeA)).map((draft) => draft.id)).toEqual(["existente"]);
  });

  it("atomicidade: falha de escrita no meio desfaz tudo (rollback da transação)", async () => {
    const items = generate(["ABC1D23", "BCD2E34"]);
    // o primeiro item grava outbox/photo_queue/drafts; a falha injetada no INSERT de drafts derruba a transação inteira
    db.failNext("INSERT INTO drafts", "crash no meio");
    await expect(enqueueInspections(items, scopeA)).rejects.toThrow("crash");
    expect(count(db, "outbox")).toBe(0);
    expect(count(db, "photo_queue")).toBe(0);
    expect(count(db, "drafts")).toBe(0);
  });

  it("rascunho original fica queued e cada gerado também; sem rascunho órfão nem duplicado", async () => {
    const items = generate(["ABC1D23", "BCD2E34"]);
    await enqueueInspections(items, scopeA);
    const drafts = await listDrafts(scopeA);
    expect(drafts.map((draft) => draft.id).sort()).toEqual(items.map((item) => item.draft.id).sort());
    expect(drafts.every((draft) => draft.status === "queued")).toBe(true);
    expect((await getDraft("orig", scopeA))?.vehicles.map((v) => v.id)).toEqual(["v1"]);
    expect((await getDraft("gen-1", scopeA))?.vehicles.map((v) => v.id)).toEqual(["v2"]);
    // enfileirar de novo o mesmo rascunho não duplica: a chave primária recusa e nada muda
    await expect(enqueueInspections(items, scopeA)).rejects.toThrow();
    expect(count(db, "outbox")).toBe(2);
    expect(count(db, "photo_queue")).toBe(6);
  });
});

describe("template sem split_by_plates", () => {
  it("gera só o original e enqueueInspection grava exatamente como antes", async () => {
    const draft = splitDraft(["ABC1D23", "BCD2E34"], false);
    const generated = checklistsToGenerate(draft, known, () => "nunca");
    expect(generated).toEqual([draft]);
    const [only] = generated;
    if (!only) throw new Error("esperava 1");
    await enqueueInspection(only, entryFor(only), scopeA);
    expect(count(db, "outbox")).toBe(1);
    expect(count(db, "photo_queue")).toBe(3);
    expect((await getOutboxEntry("orig", scopeA))?.status).toBe("queued");
    expect(await getDraft("orig", scopeA)).toMatchObject({ id: "orig", status: "queued", vehicles: [{ id: "vehicle-1" }] });
    expect(await listDrafts(scopeA)).toHaveLength(1);
  });

  it("enqueueInspections com um único item dá o mesmo resultado que enqueueInspection", async () => {
    const draft = draftFor(scopeA, "um", 2);
    await enqueueInspections([{ draft, entry: entryFor(draft) }], scopeA);
    const viaBatch = { outbox: db.getAllSync("SELECT client_id, status, payload FROM outbox"), photos: db.getAllSync("SELECT id, checklist_id, status FROM photo_queue ORDER BY id"), draft: await getDraft("um", scopeA) };

    const other = new TestSqlite();
    setDatabaseAdapter(other);
    await initializeDatabase();
    await enqueueInspection(draft, entryFor(draft), scopeA);
    const viaSingle = { outbox: other.getAllSync("SELECT client_id, status, payload FROM outbox"), photos: other.getAllSync("SELECT id, checklist_id, status FROM photo_queue ORDER BY id"), draft: await getDraft("um", scopeA) };
    other.close();
    setDatabaseAdapter(db);
    expect(viaBatch).toEqual(viaSingle);
  });
});
