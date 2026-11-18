import { describe, expect, it } from "vitest";
import { emptyProgress, withOptOut, withRecord } from "./rules";
import { loadProgress, parseProgress, saveProgress, storageKey, type KeyValueStorage } from "./storage";
import type { Training } from "./types";

const TRAINING: Training = { id: "alertas", screen: "/alertas", version: 1, title: "Alertas", summary: "", steps: [] };

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => { data[key] = value; },
  };
}

describe("storageKey", () => {
  it("separa por empresa e por usuário", () => {
    expect(storageKey("u1", "t1")).not.toBe(storageKey("u2", "t1"));
    expect(storageKey("u1", "t1")).not.toBe(storageKey("u1", "t2"));
  });
});

describe("gravar e reler", () => {
  it("devolve o que foi gravado", () => {
    const storage = memoryStorage();
    const key = storageKey("u1", "t1");
    const progress = withOptOut(withRecord(emptyProgress(), TRAINING, "pulado", new Date("2026-01-10T12:00:00Z")), true);
    expect(saveProgress(storage, key, progress)).toBe(true);
    expect(loadProgress(storage, key)).toEqual(progress);
  });
  it("usuários diferentes não enxergam o progresso um do outro", () => {
    const storage = memoryStorage();
    saveProgress(storage, storageKey("u1", "t1"), withRecord(emptyProgress(), TRAINING, "concluido", new Date()));
    expect(loadProgress(storage, storageKey("u2", "t1"))).toEqual(emptyProgress());
  });
  it("sem armazenamento, lê vazio e não grava", () => {
    expect(loadProgress(undefined, "k")).toEqual(emptyProgress());
    expect(saveProgress(undefined, "k", emptyProgress())).toBe(false);
  });
  it("armazenamento que recusa gravar ou ler não lança erro", () => {
    const broken: KeyValueStorage = {
      getItem: () => { throw new Error("bloqueado"); },
      setItem: () => { throw new Error("cota cheia"); },
    };
    expect(loadProgress(broken, "k")).toEqual(emptyProgress());
    expect(saveProgress(broken, "k", emptyProgress())).toBe(false);
  });
});

describe("leitura tolerante a valor corrompido", () => {
  it.each([
    ["vazio", null],
    ["texto que não é JSON", "{quebrado"],
    ["JSON de outro tipo", "42"],
    ["lista", "[1,2]"],
    ["nulo", "null"],
  ])("%s volta ao progresso vazio", (_name, raw) => {
    expect(parseProgress(raw)).toEqual(emptyProgress());
  });

  it("descarta só os registros inválidos e mantém os bons", () => {
    const raw = JSON.stringify({
      optOut: true,
      records: {
        bom: { version: 2, outcome: "concluido", at: "2026-01-01T00:00:00.000Z" },
        semVersao: { outcome: "pulado" },
        resultadoDesconhecido: { version: 1, outcome: "talvez" },
        versaoZero: { version: 0, outcome: "pulado" },
        texto: "oi",
      },
    });
    const progress = parseProgress(raw);
    expect(progress.optOut).toBe(true);
    expect(Object.keys(progress.records)).toEqual(["bom"]);
  });

  it("optOut que não é verdadeiro de fato conta como desligado", () => {
    expect(parseProgress(JSON.stringify({ optOut: "sim", records: {} })).optOut).toBe(false);
  });
});
