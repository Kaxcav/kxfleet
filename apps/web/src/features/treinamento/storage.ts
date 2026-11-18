/**
 * Progresso do treinamento guardado no navegador, por usuário e empresa.
 * A leitura aceita qualquer coisa que esteja lá (valor quebrado, versão antiga, outro formato) sem lançar erro.
 */
import { emptyProgress } from "./rules";
import type { TrainingOutcome, TrainingProgress, TrainingRecord } from "./types";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const PREFIX = "kxfleet:treinamento:v1";
const OUTCOMES: readonly TrainingOutcome[] = ["iniciado", "concluido", "pulado"];

export function storageKey(userId: string, tenantId: string): string {
  return `${PREFIX}:${tenantId}:${userId}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRecord(value: unknown): TrainingRecord | undefined {
  if (!isRecord(value)) return undefined;
  const { version, outcome, at } = value;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) return undefined;
  if (typeof outcome !== "string" || !OUTCOMES.includes(outcome as TrainingOutcome)) return undefined;
  return { version, outcome: outcome as TrainingOutcome, at: typeof at === "string" ? at : "" };
}

/** Texto guardado -> progresso. Qualquer problema devolve o que for aproveitável (ou o progresso vazio). */
export function parseProgress(raw: string | null): TrainingProgress {
  if (!raw) return emptyProgress();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return emptyProgress();
  }
  if (!isRecord(data)) return emptyProgress();
  const records: Record<string, TrainingRecord> = {};
  if (isRecord(data.records)) {
    for (const [id, value] of Object.entries(data.records)) {
      const record = parseRecord(value);
      if (record) records[id] = record;
    }
  }
  return { optOut: data.optOut === true, records };
}

export function serializeProgress(progress: TrainingProgress): string {
  return JSON.stringify(progress);
}

export function loadProgress(storage: KeyValueStorage | undefined, key: string): TrainingProgress {
  if (!storage) return emptyProgress();
  try {
    return parseProgress(storage.getItem(key));
  } catch {
    return emptyProgress();
  }
}

/** Devolve falso quando o navegador recusa gravar (modo privado, cota cheia): o treinamento segue sem lembrar. */
export function saveProgress(storage: KeyValueStorage | undefined, key: string, progress: TrainingProgress): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, serializeProgress(progress));
    return true;
  } catch {
    return false;
  }
}

/** Armazenamento local do navegador, ou indefinido quando indisponível. */
export function browserStorage(): KeyValueStorage | undefined {
  try {
    return typeof window !== "undefined" ? window.localStorage : undefined;
  } catch {
    return undefined;
  }
}
