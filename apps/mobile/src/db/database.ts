import { openDatabaseSync } from "expo-sqlite";

import { discardDecision, filesToDeleteOnDiscard, isLocalFileUri, localMediaUris } from "../features/rascunho/descartar";
import { requiresFinalSignature } from "../features/vistoria/itemTypes";
import { prunedPhotos } from "../features/vistoria/payload";
import type { PresignedPhoto } from "../sync/photoQueueCore";
import type {
  AccessProjection,
  InspectionDraft,
  OutboxEntry,
  PhotoQueueEntry,
  ReferenceDelta,
  Vehicle,
} from "../types";
import { DESCARTAR } from "../ui/textos";
import { requireScope, type DataScope } from "./scope";

export type SqliteValue = string | number | null | Uint8Array;
export interface SqliteRunResult { changes: number }
export interface SqliteDatabase {
  execSync(sql: string): void;
  runSync(sql: string, ...params: SqliteValue[]): SqliteRunResult;
  getFirstSync<T>(sql: string, ...params: SqliteValue[]): T | null;
  getAllSync<T>(sql: string, ...params: SqliteValue[]): T[];
  withTransactionSync(fn: () => void): void;
}

const TABLES = [
  "meta",
  "reference_units",
  "reference_vehicles",
  "reference_templates",
  "reference_template_versions",
  "reference_nc_categories",
  "drafts",
  "outbox",
  "photo_queue",
] as const;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY(owner_user_id, owner_tenant_id, key)
);
CREATE TABLE IF NOT EXISTS reference_units (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE TABLE IF NOT EXISTS reference_vehicles (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  plate TEXT NOT NULL,
  qr_code TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_reference_vehicles_scope_plate ON reference_vehicles(owner_user_id, owner_tenant_id, plate);
CREATE INDEX IF NOT EXISTS idx_reference_vehicles_scope_qr ON reference_vehicles(owner_user_id, owner_tenant_id, qr_code);
CREATE TABLE IF NOT EXISTS reference_templates (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  current_version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE TABLE IF NOT EXISTS reference_template_versions (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  template_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  schema TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_reference_versions_scope ON reference_template_versions(owner_user_id, owner_tenant_id, template_id, version DESC);
CREATE TABLE IF NOT EXISTS reference_nc_categories (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  code TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE TABLE IF NOT EXISTS drafts (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_drafts_scope_updated ON drafts(owner_user_id, owner_tenant_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS outbox (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_batch_id TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  server_id TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(owner_user_id, owner_tenant_id, client_id)
);
CREATE INDEX IF NOT EXISTS idx_outbox_scope_pending ON outbox(owner_user_id, owner_tenant_id, status, next_attempt_at, created_at);
CREATE TABLE IF NOT EXISTS photo_queue (
  owner_user_id TEXT NOT NULL,
  owner_tenant_id TEXT NOT NULL,
  id TEXT NOT NULL,
  checklist_id TEXT NOT NULL,
  item_code TEXT,
  uri TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  content_type TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  object_key TEXT,
  upload_url TEXT,
  upload_headers TEXT,
  last_error TEXT,
  PRIMARY KEY(owner_user_id, owner_tenant_id, id)
);
CREATE INDEX IF NOT EXISTS idx_photo_queue_scope_pending ON photo_queue(owner_user_id, owner_tenant_id, status, checklist_id);
CREATE INDEX IF NOT EXISTS idx_outbox_scope_batch ON outbox(owner_user_id, owner_tenant_id, client_batch_id, created_at);
CREATE INDEX IF NOT EXISTS idx_photo_queue_scope_checklist ON photo_queue(owner_user_id, owner_tenant_id, checklist_id);
PRAGMA user_version = 3;
`;

let database: SqliteDatabase | undefined;

export function setDatabaseAdapter(adapter?: SqliteDatabase): void {
  database = adapter;
}

export function getDatabase(): SqliteDatabase {
  database ??= openDatabaseSync("kxfleet.db") as unknown as SqliteDatabase;
  return database;
}

function migrate(db: SqliteDatabase): void {
  const existing = db.getAllSync<{ name: string }>("PRAGMA table_info(drafts)");
  const legacyUnscoped = existing.length > 0 && !existing.some((column) => column.name === "owner_user_id");
  if (legacyUnscoped) {
    // Registros antigos não têm proprietário e não podem ser atribuídos sem risco
    // de vazamento. A única migração segura é remover esse cache local.
    db.withTransactionSync(() => {
      for (const table of TABLES) db.execSync(`DROP TABLE IF EXISTS ${table}`);
    });
  }
  db.execSync(SCHEMA);
}

export function initializeDatabase(): void {
  const db = getDatabase();
  migrate(db);
  reconcileDatabase();
}

export function reconcileDatabase(): void {
  const db = getDatabase();
  const timestamp = new Date().toISOString();
  db.withTransactionSync(() => {
    db.runSync("UPDATE outbox SET status = 'queued', updated_at = ? WHERE status = 'syncing'", timestamp);
    db.runSync("UPDATE photo_queue SET status = CASE WHEN object_key IS NOT NULL THEN 'presigned' ELSE 'queued' END WHERE status = 'uploading'");
    // Só as colunas que a conciliação usa (sem o payload do envio) e só reescreve o rascunho que mudou:
    // com centenas de checklists enviados, o início deixa de ler e regravar todos eles.
    const rows = db.getAllSync<OutboxRow>(
      "SELECT owner_user_id, owner_tenant_id, client_id, status, server_id, error_code, error_message FROM outbox",
    );
    for (const row of rows) {
      const scope = { userId: row.owner_user_id, tenantId: row.owner_tenant_id, deviceId: "" };
      const draft = readDraft(db, row.client_id, scope);
      if (!draft) continue;
      if (
        draft.status === row.status
        && draft.serverId === (row.server_id ?? undefined)
        && draft.rejectionCode === (row.error_code ?? undefined)
        && draft.rejectionMessage === (row.error_message ?? undefined)
      ) continue;
      writeDraft(db, {
        ...draft,
        status: row.status,
        serverId: row.server_id ?? undefined,
        rejectionCode: row.error_code ?? undefined,
        rejectionMessage: row.error_message ?? undefined,
        updatedAt: timestamp,
      }, scope);
    }
  });
}

const ACCESS_META_KEY = "access_projection";
const SCOPE_WHERE = "owner_user_id = ? AND owner_tenant_id = ?";
function scoped(scope: DataScope): [string, string] {
  return [scope.userId, scope.tenantId];
}

export async function getMeta(key: string, scope: DataScope = requireScope()): Promise<string | undefined> {
  const row = getDatabase().getFirstSync<{ value: string }>(
    `SELECT value FROM meta WHERE ${SCOPE_WHERE} AND key = ?`,
    ...scoped(scope),
    key,
  );
  return row?.value;
}

export async function setMeta(key: string, value: string, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `INSERT INTO meta(owner_user_id, owner_tenant_id, key, value) VALUES(?, ?, ?, ?)
     ON CONFLICT(owner_user_id, owner_tenant_id, key) DO UPDATE SET value = excluded.value`,
    ...scoped(scope),
    key,
    value,
  );
}

function assertReferenceTenant(delta: ReferenceDelta, scope: DataScope): void {
  const rows = [
    ...delta.units,
    ...delta.vehicles,
    ...delta.nc_categories,
    ...delta.templates.map((reference) => reference.template),
  ];
  if (rows.some((row) => row.tenant_id !== scope.tenantId)) {
    throw new Error("A referência recebida pertence a outro tenant e foi recusada.");
  }
}

export async function applyReferenceDelta(delta: ReferenceDelta, scope: DataScope = requireScope()): Promise<void> {
  assertReferenceTenant(delta, scope);
  const db = getDatabase();
  db.withTransactionSync(() => {
    for (const unit of delta.units) {
      db.runSync(
        `INSERT INTO reference_units(owner_user_id, owner_tenant_id, id, payload, updated_at) VALUES(?, ?, ?, ?, ?)
         ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at`,
        ...scoped(scope), unit.id, JSON.stringify(unit), unit.updated_at ?? null,
      );
    }
    for (const vehicle of delta.vehicles) {
      db.runSync(
        `INSERT INTO reference_vehicles(owner_user_id, owner_tenant_id, id, plate, qr_code, kind, payload, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET plate = excluded.plate, qr_code = excluded.qr_code,
         kind = excluded.kind, payload = excluded.payload, updated_at = excluded.updated_at`,
        ...scoped(scope), vehicle.id, vehicle.plate, vehicle.qr_code, vehicle.kind, JSON.stringify(vehicle), vehicle.updated_at ?? null,
      );
    }
    for (const category of delta.nc_categories) {
      db.runSync(
        `INSERT INTO reference_nc_categories(owner_user_id, owner_tenant_id, id, code, payload, updated_at) VALUES(?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET code = excluded.code, payload = excluded.payload, updated_at = excluded.updated_at`,
        ...scoped(scope), category.id, category.code, JSON.stringify(category), null,
      );
    }
    for (const reference of delta.templates) {
      const { template, versions } = reference;
      db.runSync(
        `INSERT INTO reference_templates(owner_user_id, owner_tenant_id, id, name, current_version, payload, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET name = excluded.name, current_version = excluded.current_version,
         payload = excluded.payload, updated_at = excluded.updated_at`,
        ...scoped(scope), template.id, template.name, template.current_version, JSON.stringify(template), template.updated_at ?? null,
      );
      for (const version of versions) {
        db.runSync(
          `INSERT INTO reference_template_versions(owner_user_id, owner_tenant_id, id, template_id, version, status, schema, payload) VALUES(?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET version = excluded.version, status = excluded.status,
           schema = excluded.schema, payload = excluded.payload`,
          ...scoped(scope), version.id, version.template_id, version.version, version.status, JSON.stringify(version.schema), JSON.stringify(version),
        );
      }
    }
    db.runSync(
      `INSERT INTO meta(owner_user_id, owner_tenant_id, key, value) VALUES(?, ?, 'reference_cursor', ?)
       ON CONFLICT(owner_user_id, owner_tenant_id, key) DO UPDATE SET value = excluded.value`,
      ...scoped(scope), delta.cursor,
    );
    // Projeção da Central de controle: só grava quando a resposta traz `access`; resposta sem o campo não apaga a guardada.
    if (delta.access) {
      db.runSync(
        `INSERT INTO meta(owner_user_id, owner_tenant_id, key, value) VALUES(?, ?, '${ACCESS_META_KEY}', ?)
         ON CONFLICT(owner_user_id, owner_tenant_id, key) DO UPDATE SET value = excluded.value`,
        ...scoped(scope), JSON.stringify(delta.access),
      );
    }
  });
}

/** Projeção de acesso guardada para o usuário/empresa; undefined (ou valor ilegível) = tudo ligado. */
export async function getAccessProjection(scope: DataScope = requireScope()): Promise<AccessProjection | undefined> {
  const raw = await getMeta(ACCESS_META_KEY, scope);
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as AccessProjection;
  } catch {
    // valor corrompido: trata como ausente (tudo ligado), nunca bloqueia o app
    return undefined;
  }
  return undefined;
}

interface VehicleRow { payload: string }
function parseVehicle(row: VehicleRow | null): Vehicle | undefined {
  return row ? JSON.parse(row.payload) as Vehicle : undefined;
}

export async function findVehicleByPlate(plate: string, scope: DataScope = requireScope()): Promise<Vehicle | undefined> {
  const row = getDatabase().getFirstSync<VehicleRow>(
    `SELECT payload FROM reference_vehicles WHERE ${SCOPE_WHERE} AND plate = ? LIMIT 1`,
    ...scoped(scope), plate.trim().toUpperCase(),
  );
  return parseVehicle(row);
}

export async function findVehicleByQr(qrCode: string, scope: DataScope = requireScope()): Promise<Vehicle | undefined> {
  const row = getDatabase().getFirstSync<VehicleRow>(
    `SELECT payload FROM reference_vehicles WHERE ${SCOPE_WHERE} AND qr_code = ? LIMIT 1`,
    ...scoped(scope), qrCode.trim(),
  );
  return parseVehicle(row);
}

/** Todos os veículos da referência local (para o select_plate e para o split_by_plates), por placa. */
export async function listVehicles(scope: DataScope = requireScope()): Promise<Vehicle[]> {
  const rows = getDatabase().getAllSync<VehicleRow>(
    `SELECT payload FROM reference_vehicles WHERE ${SCOPE_WHERE} ORDER BY plate`,
    ...scoped(scope),
  );
  return rows.map((row) => JSON.parse(row.payload) as Vehicle);
}

export async function searchVehicles(query: string, kind?: "trailer", scope: DataScope = requireScope()): Promise<Vehicle[]> {
  const pattern = `%${query.trim().toUpperCase()}%`;
  const kindClause = kind ? "AND kind = 'trailer'" : "AND kind != 'trailer'";
  const rows = getDatabase().getAllSync<VehicleRow>(
    `SELECT payload FROM reference_vehicles WHERE ${SCOPE_WHERE} AND plate LIKE ? ${kindClause} ORDER BY plate LIMIT 20`,
    ...scoped(scope), pattern,
  );
  return rows.map((row) => JSON.parse(row.payload) as Vehicle);
}

interface TemplateRow { name: string; schema: string; id: string }
export async function getCurrentTemplate(scope: DataScope = requireScope()): Promise<{ id: string; name: string; schema: InspectionDraft["schema"] } | undefined> {
  const row = getDatabase().getFirstSync<TemplateRow>(`
    SELECT v.id, t.name, v.schema
    FROM reference_template_versions v
    JOIN reference_templates t ON t.owner_user_id = v.owner_user_id AND t.owner_tenant_id = v.owner_tenant_id AND t.id = v.template_id
    WHERE v.owner_user_id = ? AND v.owner_tenant_id = ? AND v.status = 'published' AND t.current_version = v.version
    ORDER BY t.updated_at DESC, v.version DESC LIMIT 1
  `, ...scoped(scope));
  return row ? { id: row.id, name: row.name, schema: JSON.parse(row.schema) as InspectionDraft["schema"] } : undefined;
}

interface TemplateListRow extends TemplateRow { template_payload: string }
/** Todos os formulários ativos com versão corrente publicada (para a escolha em "Novo checklist"), do mais recente ao mais antigo. */
export async function listCurrentTemplates(scope: DataScope = requireScope()): Promise<Array<{ id: string; name: string; schema: InspectionDraft["schema"] }>> {
  const rows = getDatabase().getAllSync<TemplateListRow>(`
    SELECT v.id, t.name, v.schema, t.payload AS template_payload
    FROM reference_template_versions v
    JOIN reference_templates t ON t.owner_user_id = v.owner_user_id AND t.owner_tenant_id = v.owner_tenant_id AND t.id = v.template_id
    WHERE v.owner_user_id = ? AND v.owner_tenant_id = ? AND v.status = 'published' AND t.current_version = v.version
    ORDER BY t.updated_at DESC, v.version DESC
  `, ...scoped(scope));
  return rows
    .filter((row) => (JSON.parse(row.template_payload) as { status?: string }).status !== "archived")
    .map((row) => ({ id: row.id, name: row.name, schema: JSON.parse(row.schema) as InspectionDraft["schema"] }));
}

interface DraftRow { payload: string }
function readDraft(db: SqliteDatabase, id: string, scope: DataScope): InspectionDraft | undefined {
  const row = db.getFirstSync<DraftRow>(`SELECT payload FROM drafts WHERE ${SCOPE_WHERE} AND id = ?`, ...scoped(scope), id);
  return row ? JSON.parse(row.payload) as InspectionDraft : undefined;
}

function writeDraft(db: SqliteDatabase, draft: InspectionDraft, scope: DataScope): void {
  db.runSync(
    `INSERT INTO drafts(owner_user_id, owner_tenant_id, id, status, payload, updated_at) VALUES(?, ?, ?, ?, ?, ?)
     ON CONFLICT(owner_user_id, owner_tenant_id, id) DO UPDATE SET status = excluded.status, payload = excluded.payload, updated_at = excluded.updated_at`,
    ...scoped(scope), draft.id, draft.status, JSON.stringify(draft), draft.updatedAt,
  );
}

function assertDraftScope(draft: InspectionDraft, scope: DataScope): void {
  if (!draft.vehicles[0] || draft.vehicles[0].tenant_id !== scope.tenantId) {
    throw new Error("O rascunho não pertence ao tenant da sessão ativa.");
  }
}

export async function saveDraft(draft: InspectionDraft, scope: DataScope = requireScope()): Promise<void> {
  assertDraftScope(draft, scope);
  writeDraft(getDatabase(), draft, scope);
}

export async function getDraft(id: string, scope: DataScope = requireScope()): Promise<InspectionDraft | undefined> {
  return readDraft(getDatabase(), id, scope);
}

export async function listDrafts(scope: DataScope = requireScope()): Promise<InspectionDraft[]> {
  const rows = getDatabase().getAllSync<DraftRow>(
    `SELECT payload FROM drafts WHERE ${SCOPE_WHERE} ORDER BY updated_at DESC`,
    ...scoped(scope),
  );
  return rows.map((row) => JSON.parse(row.payload) as InspectionDraft);
}

interface OutboxRow {
  owner_user_id: string;
  owner_tenant_id: string;
  client_id: string;
  client_batch_id: string;
  payload: string;
  status: OutboxEntry["status"];
  attempts: number;
  next_attempt_at: number;
  server_id: string | null;
  error_code: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

function mapOutbox(row: OutboxRow): OutboxEntry {
  return {
    clientId: row.client_id,
    clientBatchId: row.client_batch_id,
    payload: JSON.parse(row.payload) as OutboxEntry["payload"],
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    serverId: row.server_id ?? undefined,
    errorCode: row.error_code ?? undefined,
    errorMessage: row.error_message ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function enqueueInTransaction(db: SqliteDatabase, draft: InspectionDraft, entry: OutboxEntry, scope: DataScope): void {
  const queuedDraft: InspectionDraft = { ...draft, status: "queued", updatedAt: entry.updatedAt };
  db.runSync(
    `INSERT INTO outbox(owner_user_id, owner_tenant_id, client_id, client_batch_id, payload, status, attempts, next_attempt_at, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, 'queued', 0, 0, ?, ?)`,
    ...scoped(scope), entry.clientId, entry.clientBatchId, JSON.stringify(entry.payload), entry.createdAt, entry.updatedAt,
  );
  // Arquivos de itens fora do caminho não sobem (mesma poda do payload).
  for (const photo of prunedPhotos(draft)) {
    db.runSync(
      `INSERT INTO photo_queue(owner_user_id, owner_tenant_id, id, checklist_id, item_code, uri, bytes, sha256, content_type, status)
       VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued')`,
      ...scoped(scope), photo.id, draft.id, photo.itemCode, photo.uri, photo.bytes, photo.sha256, photo.contentType,
    );
  }
  if (draft.signature && requiresFinalSignature(draft.schema)) {
    const signature = draft.signature;
    db.runSync(
      `INSERT INTO photo_queue(owner_user_id, owner_tenant_id, id, checklist_id, item_code, uri, bytes, sha256, content_type, status)
       VALUES(?, ?, ?, ?, NULL, ?, ?, ?, 'image/png', 'queued')`,
      ...scoped(scope), signature.id, draft.id, signature.uri, signature.bytes, signature.sha256,
    );
  }
  writeDraft(db, queuedDraft, scope);
}

const queueListeners = new Set<() => void>();
/** Avisa quando entra checklist novo na fila de envio (o agendador tenta enviar sem esperar). Devolve a função que cancela. */
export function onQueueChange(listener: () => void): () => void {
  queueListeners.add(listener);
  return () => { queueListeners.delete(listener); };
}
function notifyQueueChange(): void {
  for (const listener of queueListeners) {
    // um ouvinte com defeito não pode atrapalhar a gravação: o erro vai para o console e o laço segue
    try { listener(); } catch (error) { console.warn("aviso de fila de envio falhou", error); }
  }
}

export async function enqueueInspection(draft: InspectionDraft, entry: OutboxEntry, scope: DataScope = requireScope()): Promise<void> {
  assertDraftScope(draft, scope);
  if (draft.id !== entry.clientId) throw new Error("Outbox e rascunho possuem identificadores diferentes.");
  const db = getDatabase();
  db.withTransactionSync(() => enqueueInTransaction(db, draft, entry, scope));
  notifyQueueChange();
}

/**
 * Enfileira vários checklists de uma vez (settings.split_by_plates): todos na mesma transação, cada um com
 * o próprio item de fila de envio e as próprias linhas da fila de upload de mídia. Tudo ou nada.
 */
export async function enqueueInspections(items: readonly { draft: InspectionDraft; entry: OutboxEntry }[], scope: DataScope = requireScope()): Promise<void> {
  for (const { draft, entry } of items) {
    assertDraftScope(draft, scope);
    if (draft.id !== entry.clientId) throw new Error("Outbox e rascunho possuem identificadores diferentes.");
  }
  const db = getDatabase();
  db.withTransactionSync(() => {
    for (const { draft, entry } of items) enqueueInTransaction(db, draft, entry, scope);
  });
  notifyQueueChange();
}

export async function claimOutboxBatch(limit: number, now: number, scope: DataScope = requireScope()): Promise<OutboxEntry[]> {
  const db = getDatabase();
  let rows: OutboxRow[] = [];
  let batchId = "";
  db.withTransactionSync(() => {
    const first = db.getFirstSync<OutboxRow>(
      `SELECT * FROM outbox WHERE ${SCOPE_WHERE} AND (status = 'queued' OR (status = 'failed' AND next_attempt_at <= ?))
       ORDER BY created_at LIMIT 1`,
      ...scoped(scope), now,
    );
    if (!first) return;
    rows = first.client_batch_id
      ? db.getAllSync<OutboxRow>(
        `SELECT * FROM outbox WHERE ${SCOPE_WHERE} AND client_batch_id = ? ORDER BY created_at LIMIT ?`,
        ...scoped(scope), first.client_batch_id, limit,
      )
      : db.getAllSync<OutboxRow>(
        `SELECT * FROM outbox WHERE ${SCOPE_WHERE} AND client_batch_id = ''
         AND (status = 'queued' OR (status = 'failed' AND next_attempt_at <= ?)) ORDER BY created_at LIMIT ?`,
        ...scoped(scope), now, limit,
      );
    if (rows.length === 0) return;
    batchId = first.client_batch_id || rows[0]?.client_id || "";
    const timestamp = new Date().toISOString();
    for (const row of rows) {
      if (row.status === "synced" || row.status === "rejected") continue;
      db.runSync(
        `UPDATE outbox SET client_batch_id = ?, status = 'syncing', updated_at = ?
         WHERE ${SCOPE_WHERE} AND client_id = ? AND status IN ('queued', 'failed', 'syncing')`,
        batchId, timestamp, ...scoped(scope), row.client_id,
      );
      const draft = readDraft(db, row.client_id, scope);
      if (draft) writeDraft(db, { ...draft, status: "syncing", updatedAt: timestamp }, scope);
    }
  });
  return rows.map((row) => mapOutbox({
    ...row,
    client_batch_id: batchId,
    status: row.status === "synced" || row.status === "rejected" ? row.status : "syncing",
  }));
}

interface OutboxTransition {
  status: OutboxEntry["status"];
  attempts?: number;
  nextAttemptAt?: number;
  serverId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

function transitionOutbox(clientId: string, transition: OutboxTransition, scope: DataScope): void {
  const db = getDatabase();
  const timestamp = new Date().toISOString();
  db.withTransactionSync(() => {
    const current = db.getFirstSync<OutboxRow>(`SELECT * FROM outbox WHERE ${SCOPE_WHERE} AND client_id = ?`, ...scoped(scope), clientId);
    if (!current || ((current.status === "synced" || current.status === "rejected") && transition.status === "failed")) return;
    db.runSync(
      `UPDATE outbox SET status = ?, attempts = ?, next_attempt_at = ?, server_id = ?, error_code = ?, error_message = ?, updated_at = ?
       WHERE ${SCOPE_WHERE} AND client_id = ?`,
      transition.status,
      transition.attempts ?? current.attempts,
      transition.nextAttemptAt ?? current.next_attempt_at,
      transition.serverId === undefined ? current.server_id : transition.serverId,
      transition.errorCode === undefined ? current.error_code : transition.errorCode,
      transition.errorMessage === undefined ? current.error_message : transition.errorMessage,
      timestamp,
      ...scoped(scope),
      clientId,
    );
    const draft = readDraft(db, clientId, scope);
    if (draft) {
      writeDraft(db, {
        ...draft,
        status: transition.status,
        serverId: transition.serverId === undefined ? draft.serverId : transition.serverId ?? undefined,
        rejectionCode: transition.errorCode === undefined ? draft.rejectionCode : transition.errorCode ?? undefined,
        rejectionMessage: transition.errorMessage === undefined ? draft.rejectionMessage : transition.errorMessage ?? undefined,
        updatedAt: timestamp,
      }, scope);
    }
    if (transition.status === "rejected") {
      db.runSync(`DELETE FROM photo_queue WHERE ${SCOPE_WHERE} AND checklist_id = ?`, ...scoped(scope), clientId);
    }
  });
}

export async function markOutboxSynced(clientId: string, serverId: string, scope: DataScope = requireScope()): Promise<void> {
  transitionOutbox(clientId, { status: "synced", serverId, errorCode: null, errorMessage: null }, scope);
}

export async function markOutboxRejected(clientId: string, code: string, message: string, scope: DataScope = requireScope()): Promise<void> {
  transitionOutbox(clientId, { status: "rejected", errorCode: code, errorMessage: message }, scope);
}

export async function markOutboxFailed(clientId: string, attempts: number, nextAttemptAt: number, message: string, scope: DataScope = requireScope()): Promise<void> {
  transitionOutbox(clientId, { status: "failed", attempts, nextAttemptAt, errorMessage: message }, scope);
}

export async function markOutboxQueued(clientId: string, scope: DataScope = requireScope()): Promise<void> {
  transitionOutbox(clientId, { status: "queued", nextAttemptAt: 0 }, scope);
}

export async function getOutboxEntry(clientId: string, scope: DataScope = requireScope()): Promise<OutboxEntry | undefined> {
  const row = getDatabase().getFirstSync<OutboxRow>(`SELECT * FROM outbox WHERE ${SCOPE_WHERE} AND client_id = ?`, ...scoped(scope), clientId);
  return row ? mapOutbox(row) : undefined;
}

export async function countPending(scope: DataScope = requireScope()): Promise<{ checklists: number; photos: number; attention: number }> {
  const db = getDatabase();
  // Uma leitura só na fila de envio (antes eram duas), contando pelo índice de status.
  const outbox = db.getFirstSync<{ checklists: number | null; attention: number | null }>(
    `SELECT SUM(CASE WHEN status IN ('queued', 'syncing', 'failed') THEN 1 ELSE 0 END) AS checklists,
            SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS attention
     FROM outbox WHERE ${SCOPE_WHERE} AND status IN ('queued', 'syncing', 'failed', 'rejected')`,
    ...scoped(scope),
  );
  const photos = db.getFirstSync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM photo_queue WHERE ${SCOPE_WHERE} AND status != 'uploaded'`,
    ...scoped(scope),
  )?.count ?? 0;
  return { checklists: outbox?.checklists ?? 0, photos, attention: outbox?.attention ?? 0 };
}

interface PhotoRow {
  id: string;
  checklist_id: string;
  item_code: string | null;
  uri: string;
  bytes: number;
  sha256: string;
  content_type: PhotoQueueEntry["contentType"];
  status: PhotoQueueEntry["status"];
  attempts: number;
  object_key: string | null;
  upload_url: string | null;
  upload_headers: string | null;
  last_error: string | null;
}

function mapPhoto(row: PhotoRow): PhotoQueueEntry {
  return {
    id: row.id,
    checklistId: row.checklist_id,
    itemCode: row.item_code,
    uri: row.uri,
    bytes: row.bytes,
    sha256: row.sha256,
    contentType: row.content_type,
    status: row.status,
    attempts: row.attempts,
    objectKey: row.object_key ?? undefined,
    uploadUrl: row.upload_url ?? undefined,
    uploadHeaders: row.upload_headers ? JSON.parse(row.upload_headers) as Record<string, string> : undefined,
    lastError: row.last_error ?? undefined,
  };
}

export async function claimPhotos(limit: number, scope: DataScope = requireScope()): Promise<PhotoQueueEntry[]> {
  const db = getDatabase();
  const rows = db.getAllSync<PhotoRow>(
    `SELECT p.* FROM photo_queue p
     JOIN outbox o ON o.owner_user_id = p.owner_user_id AND o.owner_tenant_id = p.owner_tenant_id
       AND o.client_id = p.checklist_id AND o.status = 'synced'
     WHERE p.owner_user_id = ? AND p.owner_tenant_id = ? AND p.status IN ('queued', 'presigned', 'put_completed', 'failed')
     ORDER BY p.rowid LIMIT ?`,
    ...scoped(scope), limit,
  );
  db.withTransactionSync(() => {
    for (const row of rows) {
      if (row.status === "put_completed") continue;
      db.runSync(
        `UPDATE photo_queue SET status = 'uploading' WHERE ${SCOPE_WHERE} AND id = ?`,
        ...scoped(scope), row.id,
      );
    }
  });
  return rows.map(mapPhoto);
}

export async function markPhotoPresigned(id: string, target: PresignedPhoto, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `UPDATE photo_queue SET status = 'presigned', object_key = ?, upload_url = ?, upload_headers = ?, last_error = NULL
     WHERE ${SCOPE_WHERE} AND id = ?`,
    target.object_key,
    target.upload_url,
    JSON.stringify(target.headers ?? {}),
    ...scoped(scope),
    id,
  );
}

export async function markPhotoPutCompleted(id: string, objectKey: string, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `UPDATE photo_queue SET status = 'put_completed', object_key = ?, last_error = NULL WHERE ${SCOPE_WHERE} AND id = ?`,
    objectKey,
    ...scoped(scope),
    id,
  );
}

export async function markPhotoConfirmationPending(id: string, objectKey: string, message: string, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `UPDATE photo_queue SET status = 'put_completed', object_key = ?, last_error = ? WHERE ${SCOPE_WHERE} AND id = ?`,
    objectKey,
    message,
    ...scoped(scope),
    id,
  );
}

export async function markPhotoUploaded(id: string, objectKey: string, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `UPDATE photo_queue SET status = 'uploaded', object_key = ?, upload_url = NULL, upload_headers = NULL, last_error = NULL
     WHERE ${SCOPE_WHERE} AND id = ?`,
    objectKey,
    ...scoped(scope),
    id,
  );
}

export async function markPhotoFailed(id: string, message: string, scope: DataScope = requireScope()): Promise<void> {
  getDatabase().runSync(
    `UPDATE photo_queue SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE ${SCOPE_WHERE} AND id = ?`,
    message,
    ...scoped(scope),
    id,
  );
}

export type DiscardResult = { discarded: true; fileUris: string[] } | { discarded: false; reason: string };

/** Endereços de arquivos locais que registros OUTROS que `except` ainda usam (rascunhos de todas as contas e a fila de envio). */
function mediaUsedElsewhere(db: SqliteDatabase, except?: { id: string; scope: DataScope }): Set<string> {
  const used = new Set<string>();
  const drafts = except
    ? db.getAllSync<DraftRow>(
      "SELECT payload FROM drafts WHERE NOT (owner_user_id = ? AND owner_tenant_id = ? AND id = ?)",
      ...scoped(except.scope), except.id,
    )
    : db.getAllSync<DraftRow>("SELECT payload FROM drafts");
  for (const row of drafts) {
    for (const uri of localMediaUris(JSON.parse(row.payload) as InspectionDraft)) used.add(uri);
  }
  const queued = except
    ? db.getAllSync<{ uri: string }>(
      "SELECT uri FROM photo_queue WHERE NOT (owner_user_id = ? AND owner_tenant_id = ? AND checklist_id = ?)",
      ...scoped(except.scope), except.id,
    )
    : db.getAllSync<{ uri: string }>("SELECT uri FROM photo_queue");
  for (const row of queued) if (isLocalFileUri(row.uri)) used.add(row.uri);
  return used;
}

/**
 * Descarta um checklist que NUNCA foi enfileirado, numa transação: apaga o rascunho (e sobras da fila de upload
 * dele), solta o vínculo do recusado de origem quando o descartado era uma correção e devolve os arquivos que
 * só ele usava (para o chamador apagar do disco DEPOIS do commit). Recusa em português quando não pode.
 */
export async function discardDraft(id: string, scope: DataScope = requireScope()): Promise<DiscardResult> {
  const db = getDatabase();
  let result: DiscardResult = { discarded: false, reason: DESCARTAR.jaNaoExiste };
  db.withTransactionSync(() => {
    const draft = readDraft(db, id, scope);
    const queued = db.getFirstSync<{ client_id: string }>(
      `SELECT client_id FROM outbox WHERE ${SCOPE_WHERE} AND client_id = ?`, ...scoped(scope), id,
    );
    const decision = discardDecision(draft?.status, queued !== null);
    if (!draft || !decision.allowed) {
      result = { discarded: false, reason: decision.allowed ? DESCARTAR.jaNaoExiste : decision.reason };
      return;
    }
    const fileUris = filesToDeleteOnDiscard(draft, mediaUsedElsewhere(db, { id, scope }));
    db.runSync(`DELETE FROM photo_queue WHERE ${SCOPE_WHERE} AND checklist_id = ?`, ...scoped(scope), id);
    db.runSync(`DELETE FROM drafts WHERE ${SCOPE_WHERE} AND id = ?`, ...scoped(scope), id);
    // Correção descartada: o recusado de origem volta a pedir correção (senão sumiria da lista de recusados).
    if (draft.correctionOf) {
      const original = readDraft(db, draft.correctionOf, scope);
      if (original && original.correctedBy === id) {
        const reopened: InspectionDraft = { ...original };
        delete reopened.correctedBy;
        writeDraft(db, { ...reopened, updatedAt: new Date().toISOString() }, scope);
      }
    }
    result = { discarded: true, fileUris };
  });
  return result;
}

/** Todos os arquivos locais em uso neste aparelho (todas as contas): base da limpeza de mídia órfã. */
export async function listReferencedMediaUris(): Promise<Set<string>> {
  return mediaUsedElsewhere(getDatabase());
}
