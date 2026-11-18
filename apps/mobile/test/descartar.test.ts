import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { discardDraft, enqueueInspection, enqueueInspections, getDraft, initializeDatabase, listDrafts, listReferencedMediaUris, saveDraft, setDatabaseAdapter } from "../src/db/database";
import { cloneForCorrection, needsCorrection } from "../src/features/envio/correct";
import {
  discardDecision, filesToDeleteOnDiscard, isLocalFileUri, localMediaUris, normalizeUri, orphanMediaFiles, ORPHAN_GRACE_MS,
} from "../src/features/rascunho/descartar";
import type { CapturedPhoto, DraftStatus, InspectionDraft } from "../src/types";
import { DESCARTAR, descartarPergunta } from "../src/ui/textos";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, scopeA, scopeB } from "./helpers/fixtures";

vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

const file = (name: string) => `file:///data/user/0/app/files/media/${name}`;
const photo = (id: string, uri: string): CapturedPhoto => ({ id, itemCode: "freio", uri, bytes: 10, sha256: "a".repeat(64), contentType: "video/mp4", takenAt: "2026-01-01T00:00:00Z" });
const inProgress = (id: string, uris: string[], signatureUri?: string): InspectionDraft => {
  const { signature: removed, ...rest } = draftFor(scopeA, id, 0);
  void removed;
  return {
    ...rest,
    status: "in_progress",
    photos: uris.map((uri, index) => photo(`${id}-p${index}`, uri)),
    ...(signatureUri ? { signature: { id: `${id}-sig`, uri: signatureUri, bytes: 1, sha256: "f".repeat(64), contentType: "image/png" as const } } : {}),
  };
};

describe("pode descartar?", () => {
  it("só rascunho que nunca foi enfileirado", () => {
    for (const status of ["draft", "in_progress", "completed"] as DraftStatus[]) expect(discardDecision(status, false)).toEqual({ allowed: true });
  });

  it("recusa esperando, enviando, com nova tentativa, enviado e recusado, cada um com a sua frase", () => {
    for (const status of ["queued", "syncing", "failed"] as DraftStatus[]) {
      expect(discardDecision(status, true)).toEqual({ allowed: false, reason: DESCARTAR.recusaNaFila });
    }
    expect(discardDecision("synced", true)).toEqual({ allowed: false, reason: DESCARTAR.recusaEnviado });
    expect(discardDecision("rejected", true)).toEqual({ allowed: false, reason: DESCARTAR.recusaRecusado });
  });

  it("linha na fila de envio recusa mesmo com o estado do rascunho desatualizado", () => {
    expect(discardDecision("in_progress", true)).toEqual({ allowed: false, reason: DESCARTAR.recusaNaFila });
  });

  it("rascunho que não existe", () => {
    expect(discardDecision(undefined, false)).toEqual({ allowed: false, reason: DESCARTAR.jaNaoExiste });
  });

  it("a pergunta diz o que será apagado e o que não é afetado", () => {
    const text = descartarPergunta("ABC1D23", 1);
    expect(text).toContain("ABC1D23");
    expect(text).toContain("1 resposta");
    expect(text).toContain("fotos");
    expect(text).toContain("já foram enviados não são afetados");
    expect(descartarPergunta(undefined, 3)).toContain("este checklist: 3 respostas");
  });
});

describe("arquivos de mídia", () => {
  it("reconhece arquivo local e ignora imagem embutida e endereço remoto", () => {
    expect(isLocalFileUri(file("a.mp4"))).toBe(true);
    expect(isLocalFileUri("/data/a.mp4")).toBe(true);
    expect(isLocalFileUri("data:image/png;base64,AA==")).toBe(false);
    expect(isLocalFileUri("https://exemplo.test/a.png")).toBe(false);
    expect(isLocalFileUri("")).toBe(false);
  });

  it("normaliza file://, %20 e barras duplicadas", () => {
    expect(normalizeUri("file:///data/a%20b.mp4")).toBe(normalizeUri("/data/a b.mp4"));
    expect(normalizeUri("file:///data//a.mp4")).toBe("/data/a.mp4");
  });

  it("lista os arquivos do rascunho sem repetição, incluindo a assinatura", () => {
    const draft = inProgress("d", [file("a.mp4"), file("a.mp4"), "data:image/webp;base64,AA==", file("b.pdf")], file("sig.png"));
    expect(localMediaUris(draft)).toEqual([file("a.mp4"), file("b.pdf"), file("sig.png")]);
  });

  it("só apaga o que nenhum outro registro usa", () => {
    const draft = inProgress("d", [file("a.mp4"), file("b.pdf")]);
    expect(filesToDeleteOnDiscard(draft, [file("b.pdf")])).toEqual([file("a.mp4")]);
    expect(filesToDeleteOnDiscard(draft, ["/data/user/0/app/files/media/a.mp4"])).toEqual([file("b.pdf")]);
    expect(filesToDeleteOnDiscard(draft, [])).toEqual([file("a.mp4"), file("b.pdf")]);
  });
});

describe("mídia órfã", () => {
  const now = 10 * ORPHAN_GRACE_MS;
  const old = now - ORPHAN_GRACE_MS - 1;

  it("só os arquivos sem dono e fora da carência", () => {
    const onDisk = [
      { uri: file("usado.mp4"), modifiedAt: old },
      { uri: file("orfao.mp4"), modifiedAt: old },
      { uri: file("recente.mp4"), modifiedAt: now - 1000 },
      { uri: file("sem-data.mp4") },
    ];
    expect(orphanMediaFiles(onDisk, [file("usado.mp4")], now)).toEqual([file("orfao.mp4")]);
  });

  it("endereço escrito de outro jeito ainda conta como em uso", () => {
    expect(orphanMediaFiles([{ uri: file("a b.mp4"), modifiedAt: old }], ["/data/user/0/app/files/media/a%20b.mp4"], now)).toEqual([]);
  });

  it("sem registro nenhum, tudo que passou da carência é órfão; data inválida nunca é", () => {
    expect(orphanMediaFiles([{ uri: file("x.mp4"), modifiedAt: now - ORPHAN_GRACE_MS }], [], now)).toEqual([file("x.mp4")]);
    expect(orphanMediaFiles([{ uri: file("x.mp4"), modifiedAt: Number.NaN }], [], now)).toEqual([]);
  });
});

describe("descartar no banco (transação)", () => {
  let db: TestSqlite;
  beforeEach(() => {
    db = new TestSqlite();
    setDatabaseAdapter(db);
    initializeDatabase();
  });
  afterEach(() => {
    setDatabaseAdapter(undefined);
    db.close();
  });
  const count = (table: string) => db.getFirstSync<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`)?.count;

  it("apaga o rascunho e devolve os arquivos que só ele usava", async () => {
    await saveDraft(inProgress("d1", [file("a.mp4")], file("sig.png")), scopeA);
    await saveDraft(inProgress("d2", [file("outro.mp4")]), scopeA);
    expect(await discardDraft("d1", scopeA)).toEqual({ discarded: true, fileUris: [file("a.mp4"), file("sig.png")] });
    expect(await getDraft("d1", scopeA)).toBeUndefined();
    expect((await listDrafts(scopeA)).map((draft) => draft.id)).toEqual(["d2"]);
  });

  it("não devolve arquivo compartilhado com outro rascunho (replicar por placa ou correção) nem com a fila de envio", async () => {
    await saveDraft(inProgress("d1", [file("a.mp4"), file("b.mp4"), file("c.mp4")]), scopeA);
    await saveDraft(inProgress("d2", [file("a.mp4")]), scopeA);
    const queued = { ...draftFor(scopeA, "q1", 0), photos: [photo("qp", file("b.mp4"))] };
    await enqueueInspection(queued, entryFor(queued), scopeA);
    expect(await discardDraft("d1", scopeA)).toEqual({ discarded: true, fileUris: [file("c.mp4")] });
  });

  it("arquivo usado por rascunho de OUTRA conta no mesmo aparelho também é preservado", async () => {
    await saveDraft({ ...inProgress("o1", [file("a.mp4")]), vehicles: draftFor(scopeB, "o1").vehicles }, scopeB);
    await saveDraft(inProgress("d1", [file("a.mp4"), file("z.mp4")]), scopeA);
    expect(await discardDraft("d1", scopeA)).toEqual({ discarded: true, fileUris: [file("z.mp4")] });
  });

  it("recusa o que já foi enfileirado e não apaga nada", async () => {
    const queued = draftFor(scopeA, "q1", 1);
    await enqueueInspection(queued, entryFor(queued), scopeA);
    expect(await discardDraft("q1", scopeA)).toEqual({ discarded: false, reason: DESCARTAR.recusaNaFila });
    expect(await getDraft("q1", scopeA)).toBeDefined();
    expect(count("outbox")).toBe(1);
    expect(count("photo_queue")).toBeGreaterThan(0);
  });

  it("recusa checklist enviado, recusado ou inexistente", async () => {
    await saveDraft({ ...inProgress("s1", []), status: "synced" }, scopeA);
    await saveDraft({ ...inProgress("r1", []), status: "rejected" }, scopeA);
    expect(await discardDraft("s1", scopeA)).toEqual({ discarded: false, reason: DESCARTAR.recusaEnviado });
    expect(await discardDraft("r1", scopeA)).toEqual({ discarded: false, reason: DESCARTAR.recusaRecusado });
    expect(await discardDraft("nao-existe", scopeA)).toEqual({ discarded: false, reason: DESCARTAR.jaNaoExiste });
    expect(await listDrafts(scopeA)).toHaveLength(2);
  });

  it("não alcança rascunho de outra conta", async () => {
    await saveDraft({ ...inProgress("o1", [file("a.mp4")]), vehicles: draftFor(scopeB, "o1").vehicles }, scopeB);
    expect(await discardDraft("o1", scopeA)).toEqual({ discarded: false, reason: DESCARTAR.jaNaoExiste });
    expect(await getDraft("o1", scopeB)).toBeDefined();
  });

  it("falha no meio desfaz tudo (transação)", async () => {
    await saveDraft(inProgress("d1", [file("a.mp4")]), scopeA);
    db.failNext("DELETE FROM drafts");
    await expect(discardDraft("d1", scopeA)).rejects.toThrow("falha injetada");
    expect(await getDraft("d1", scopeA)).toBeDefined();
  });

  it("descartar a correção devolve o recusado de origem à lista de correção", async () => {
    const rejected: InspectionDraft = { ...inProgress("rej", [file("a.mp4")]), status: "rejected", rejectionCode: "invalid_answer" };
    const clone = cloneForCorrection(rejected, { newId: "fix", nextId: () => "novo-id", now: "2026-02-01T00:00:00Z" });
    await saveDraft(clone, scopeA);
    await saveDraft({ ...rejected, correctedBy: "fix" }, scopeA);
    const linked = await getDraft("rej", scopeA);
    expect(linked && needsCorrection(linked)).toBe(false);
    // o arquivo é compartilhado com o recusado original: nada a apagar do disco
    expect(await discardDraft("fix", scopeA)).toEqual({ discarded: true, fileUris: [] });
    const original = await getDraft("rej", scopeA);
    expect(original?.correctedBy).toBeUndefined();
    expect(original && needsCorrection(original)).toBe(true);
  });

  it("checklists gerados por replicar por placa nunca são descartáveis", async () => {
    const first = { ...draftFor(scopeA, "g1", 0), photos: [photo("p1", file("a.mp4"))] };
    const second = { ...draftFor(scopeA, "g2", 0), photos: [photo("p2", file("a.mp4"))] };
    await enqueueInspections([{ draft: first, entry: entryFor(first) }, { draft: second, entry: entryFor(second) }], scopeA);
    expect(await discardDraft("g1", scopeA)).toMatchObject({ discarded: false });
    expect(await discardDraft("g2", scopeA)).toMatchObject({ discarded: false });
  });

  it("a lista de arquivos em uso reúne rascunhos de todas as contas e a fila, sem imagens embutidas", async () => {
    await saveDraft(inProgress("d1", [file("a.mp4"), "data:image/webp;base64,AA=="]), scopeA);
    await saveDraft({ ...inProgress("o1", [file("b.mp4")]), vehicles: draftFor(scopeB, "o1").vehicles }, scopeB);
    const queued = { ...draftFor(scopeA, "q1", 0), photos: [photo("qp", file("c.mp4"))] };
    await enqueueInspection(queued, entryFor(queued), scopeA);
    expect([...(await listReferencedMediaUris())].sort()).toEqual([file("a.mp4"), file("b.mp4"), file("c.mp4")]);
  });
});

describe("limpeza de mídia: endereço escrito de formas diferentes", () => {
  // O sistema pode devolver o mesmo arquivo como file:///…, file:/… ou caminho puro. Um arquivo
  // em uso NUNCA pode virar órfão por causa disso.
  const antigo = Date.UTC(2026, 0, 1);
  const agora = antigo + 10 * 24 * 60 * 60 * 1000;
  const emUso = "file:///data/user/0/app/files/media/0195aa00-0000-7000-8000-000000000001.mp4";

  it("não apaga arquivo em uso quando o prefixo do endereço difere", async () => {
    const { orphanMediaFiles } = await import("../src/features/rascunho/descartar");
    for (const noDisco of [
      "/data/user/0/app/files/media/0195aa00-0000-7000-8000-000000000001.mp4",
      "file:/data/user/0/app/files/media/0195aa00-0000-7000-8000-000000000001.mp4",
      "file:///storage/emulated/0/Android/data/app/files/media/0195AA00-0000-7000-8000-000000000001.mp4",
      "file:///data/user/0/app/files/media/0195aa00-0000-7000-8000-000000000001.mp4?v=1",
    ]) {
      expect(orphanMediaFiles([{ uri: noDisco, modifiedAt: antigo }], [emUso], agora)).toEqual([]);
    }
  });

  it("continua apagando o que ninguém usa depois da carência", async () => {
    const { orphanMediaFiles } = await import("../src/features/rascunho/descartar");
    const sobrando = "file:///data/user/0/app/files/media/0195aa00-0000-7000-8000-0000000000ff.mp4";
    expect(orphanMediaFiles([{ uri: sobrando, modifiedAt: antigo }], [emUso], agora)).toEqual([sobrando]);
  });
});

