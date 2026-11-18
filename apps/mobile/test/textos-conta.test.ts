import { createHash } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { claimOutboxBatch, enqueueInspection, getDraft, initializeDatabase, listDrafts, saveDraft, setDatabaseAdapter } from "../src/db/database";
import { logoutConfirmation } from "../src/features/conta/sair";
import { pinLockMessage } from "../src/features/conta/pinMensagens";
import { permissionCopy } from "../src/features/permissoes/mensagens";
import { formatDateTime, formatTime, salvoLabel, SITUACAO_CHECKLIST, tipoDoAtivo } from "../src/ui/textos";
import { TestSqlite } from "./helpers/sqlite";
import { draftFor, entryFor, scopeA } from "./helpers/fixtures";

const secure = vi.hoisted(() => ({ values: new Map<string, string>() }));
vi.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => secure.values.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => { secure.values.set(key, value); },
  deleteItemAsync: async (key: string) => { secure.values.delete(key); },
}));
vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: { SHA256: "SHA-256" },
  digestStringAsync: async (_algorithm: string, value: string) => createHash("sha256").update(value).digest("hex"),
}));
vi.mock("expo-sqlite", () => ({ openDatabaseSync: vi.fn() }));

describe("sair da conta: confirmação diz a verdade", () => {
  it("sem nada esperando", () => {
    const confirmation = logoutConfirmation({ checklists: 0, photos: 0 });
    expect(confirmation).toMatchObject({ title: "Sair da conta?", confirmLabel: "Sair", cancelLabel: "Cancelar", pending: false });
    expect(confirmation.message).toContain("entre de novo");
  });

  it("com fila: diz quantos são, no plural certo, e que continuam no aparelho", () => {
    const two = logoutConfirmation({ checklists: 2, photos: 3 });
    expect(two.pending).toBe(true);
    expect(two.message).toContain("2 checklists e 3 fotos que ainda não foram enviados");
    expect(two.message).toContain("continuam guardados neste aparelho");
    expect(two.message).toContain("mesma conta");
    expect(logoutConfirmation({ checklists: 1, photos: 0 }).message).toContain("1 checklist que ainda não foi enviado");
    expect(logoutConfirmation({ checklists: 0, photos: 1 }).message).toContain("1 foto que ainda não foi enviado");
  });
});

describe("PIN esquecido: sair e entrar de novo não apaga o trabalho do aparelho", () => {
  let db: TestSqlite;
  beforeEach(async () => {
    secure.values.clear();
    vi.resetModules();
    db = new TestSqlite();
    setDatabaseAdapter(db);
    await initializeDatabase();
  });
  afterEach(() => {
    setDatabaseAdapter(undefined);
    db.close();
  });

  it("rascunho e fila continuam na mesma conta mesmo com outro aparelho registrado e PIN novo", async () => {
    const pin = await import("../src/api/pin");
    await pin.setPin("2468", scopeA);
    const draft = draftFor(scopeA, "d1");
    await saveDraft({ ...draft, status: "in_progress" }, scopeA);
    const queued = draftFor(scopeA, "d2");
    await enqueueInspection(queued, entryFor(queued), scopeA);

    // O login (depois de "Esqueci meu PIN") zera o PIN e registra o aparelho de novo (deviceId novo).
    await pin.resetPin(scopeA);
    expect(await pin.hasPin(scopeA)).toBe(false);
    const reentered = { ...scopeA, deviceId: "device-novo" };
    await pin.setPin("1357", reentered);
    expect((await pin.verifyPin("1357", Date.now(), reentered)).ok).toBe(true);

    expect((await listDrafts(reentered)).map((item) => item.id).sort()).toEqual(["d1", "d2"]);
    expect((await getDraft("d1", reentered))?.status).toBe("in_progress");
    const claimed = await claimOutboxBatch(20, Date.now(), reentered);
    expect(claimed.map((entry) => entry.clientId)).toEqual(["d2"]);
  });
});

describe("permissões", () => {
  it("explica por que pede; negado de vez leva aos ajustes", () => {
    expect(permissionCopy("camera_foto").why).toContain("câmera");
    expect(permissionCopy("localizacao").why).toContain("localização");
    const first = permissionCopy("localizacao", { granted: false, canAskAgain: true });
    expect(first.showSettings).toBe(false);
    expect(first.denied).toContain("Toque em Permitir");
    const blocked = permissionCopy("camera_microfone", { granted: false, canAskAgain: false });
    expect(blocked.showSettings).toBe(true);
    expect(blocked.denied).toContain("ajustes do celular");
    expect(blocked.denied).toContain("a câmera e o microfone");
  });
});

describe("textos e formatos", () => {
  it("data e hora no padrão dd/MM/aaaa HH:mm", () => {
    expect(formatDateTime(new Date(2026, 10, 7, 9, 5))).toBe("07/11/2026 09:05");
    expect(formatDateTime("lixo")).toBe("--");
    expect(formatTime(new Date(2026, 0, 1, 14, 32))).toBe("14:32");
  });

  it("confirmação de salvamento", () => {
    expect(salvoLabel(new Date(2026, 0, 1, 14, 32))).toBe("✓ Salvo neste aparelho às 14:32");
    expect(salvoLabel(undefined)).toBe("Suas respostas são salvas automaticamente.");
  });

  it("contagem regressiva do PIN", () => {
    expect(pinLockMessage(30_000)).toBe("Muitas tentativas. Aguarde 30 s para tentar de novo.");
    expect(pinLockMessage(100)).toBe("Muitas tentativas. Aguarde 1 s para tentar de novo.");
    expect(pinLockMessage(90_000)).toBe("Muitas tentativas. Aguarde 1 min 30 s para tentar de novo.");
  });

  it("tipo do ativo em português e situação sem jargão", () => {
    expect(tipoDoAtivo("truck")).toBe("Caminhão");
    expect(tipoDoAtivo("tractor")).toBe("Cavalo mecânico");
    expect(tipoDoAtivo("novo_tipo")).toBe("novo tipo");
    for (const label of Object.values(SITUACAO_CHECKLIST)) expect(label).not.toMatch(/fila|sincroniz|status|vistoria/i);
  });
});
