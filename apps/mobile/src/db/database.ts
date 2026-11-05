import { openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";

import type {
  InspectionDraft,
  OutboxEntry,
  PhotoQueueEntry,
  ReferenceDelta,
  Vehicle,
} from "../types";

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reference_units (
  id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS reference_vehicles (
  id TEXT PRIMARY KEY NOT NULL,
  plate TEXT NOT NULL,
  qr_code TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reference_vehicles_plate ON reference_vehicles(plate);
CREATE INDEX IF NOT EXISTS idx_reference_vehicles_qr ON reference_vehicles(qr_code);
CREATE TABLE IF NOT EXISTS reference_templates (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  current_version INTEGER NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS reference_template_versions (
  id TEXT PRIMARY KEY NOT NULL,
  template_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT NOT NULL,
  schema TEXT NOT NULL,
  payload TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reference_versions_template ON reference_template_versions(template_id, version DESC);
CREATE TABLE IF NOT EXISTS reference_nc_categories (
  id TEXT PRIMARY KEY NOT NULL,
  code TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT
);
CREATE TABLE IF NOT EXISTS drafts (
  id TEXT PRIMARY KEY NOT NULL,
  status TEXT NOT NULL,
  payload TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drafts_updated ON drafts(updated_at DESC);
CREATE TABLE IF NOT EXISTS outbox (
  client_id TEXT PRIMARY KEY NOT NULL,
  client_batch_id TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT 0,
  server_id TEXT,
  error_code TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON outbox(status, next_attempt_at, created_at);
CREATE TABLE IF NOT EXISTS photo_queue (
  id TEXT PRIMARY KEY NOT NULL,
  checklist_id TEXT NOT NULL,
  item_code TEXT,
  uri TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  content_type TEXT NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  object_key TEXT,
  last_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_photo_queue_pending ON photo_queue(status, checklist_id);
`;

let database: SQLiteDatabase | undefined;

export function getDatabase(): SQLiteDatabase {
  database ??= openDatabaseSync("kxfleet.db");
  return database;
}

export function initializeDatabase(): void {
  const db = getDatabase();
  db.execSync(SCHEMA);
  db.runSync("UPDATE outbox SET status = 'queued', updated_at = ? WHERE status = 'syncing'", new Date().toISOString());
  db.runSync("UPDATE photo_queue SET status = 'queued' WHERE status = 'uploading'");
}

export async function getMeta(key: string): Promise<string | undefined> {
  const row = getDatabase().getFirstSync<{ value: string }>("SELECT value FROM meta WHERE key = ?", key);
  return row?.value;
}

export async function setMeta(key: string, value: string): Promise<void> {
  getDatabase().runSync("INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}

export async function applyReferenceDelta(delta: ReferenceDelta): Promise<void> {
  const db = getDatabase();
  db.withTransactionSync(() => {
    for (const unit of delta.units) {
      db.runSync(
        "INSERT INTO reference_units(id, payload, updated_at) VALUES(?, ?, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at",
        unit.id,
        JSON.stringify(unit),
        unit.updated_at ?? null,
      );
    }
    for (const vehicle of delta.vehicles) {
      db.runSync(
        "INSERT INTO reference_vehicles(id, plate, qr_code, kind, payload, updated_at) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET plate = excluded.plate, qr_code = excluded.qr_code, kind = excluded.kind, payload = excluded.payload, updated_at = excluded.updated_at",
        vehicle.id,
        vehicle.plate,
        vehicle.qr_code,
        vehicle.kind,
        JSON.stringify(vehicle),
        vehicle.updated_at ?? null,
      );
    }
    for (const category of delta.nc_categories) {
      db.runSync(
        "INSERT INTO reference_nc_categories(id, code, payload, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET code = excluded.code, payload = excluded.payload, updated_at = excluded.updated_at",
        category.id,
        category.code,
        JSON.stringify(category),
        null,
      );
    }
    for (const reference of delta.templates) {
      const { template, versions } = reference;
      db.runSync(
        "INSERT INTO reference_templates(id, name, current_version, payload, updated_at) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, current_version = excluded.current_version, payload = excluded.payload, updated_at = excluded.updated_at",
        template.id,
        template.name,
        template.current_version,
        JSON.stringify(template),
        template.updated_at ?? null,
      );
      for (const version of versions) {
        db.runSync(
          "INSERT INTO reference_template_versions(id, template_id, version, status, schema, payload) VALUES(?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET version = excluded.version, status = excluded.status, schema = excluded.schema, payload = excluded.payload",
          version.id,
          version.template_id,
          version.version,
          version.status,
          JSON.stringify(version.schema),
          JSON.stringify(version),
        );
      }
    }
    db.runSync("INSERT INTO meta(key, value) VALUES('reference_cursor', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", delta.cursor);
  });
}

interface VehicleRow { payload: string }

function parseVehicle(row: VehicleRow | null): Vehicle | undefined {
  return row ? JSON.parse(row.payload) as Vehicle : undefined;
}

export async function findVehicleByPlate(plate: string): Promise<Vehicle | undefined> {
  const row = getDatabase().getFirstSync<VehicleRow>(
    "SELECT payload FROM reference_vehicles WHERE plate = ? LIMIT 1",
    plate.trim().toUpperCase(),
  );
  return parseVehicle(row);
}

export async function findVehicleByQr(qrCode: string): Promise<Vehicle | undefined> {
  const row = getDatabase().getFirstSync<VehicleRow>(
    "SELECT payload FROM reference_vehicles WHERE qr_code = ? LIMIT 1",
    qrCode.trim(),
  );
  return parseVehicle(row);
}

export async function searchVehicles(query: string, kind?: "trailer"): Promise<Vehicle[]> {
  const pattern = `%${query.trim().toUpperCase()}%`;
  const rows = kind
    ? getDatabase().getAllSync<VehicleRow>("SELECT payload FROM reference_vehicles WHERE plate LIKE ? AND kind = 'trailer' ORDER BY plate LIMIT 20", pattern)
    : getDatabase().getAllSync<VehicleRow>("SELECT payload FROM reference_vehicles WHERE plate LIKE ? AND kind != 'trailer' ORDER BY plate LIMIT 20", pattern);
  return rows.map((row) => JSON.parse(row.payload) as Vehicle);
}

interface TemplateRow { name: string; schema: string; id: string }

export async function getCurrentTemplate(): Promise<{ id: string; name: string; schema: InspectionDraft["schema"] } | undefined> {
  const row = getDatabase().getFirstSync<TemplateRow>(`
    SELECT v.id, t.name, v.schema
    FROM reference_template_versions v
    JOIN reference_templates t ON t.id = v.template_id
    WHERE v.status = 'published' AND t.current_version = v.version
    ORDER BY t.updated_at DESC, v.version DESC LIMIT 1
  `);
  return row ? { id: row.id, name: row.name, schema: JSON.parse(row.schema) as InspectionDraft["schema"] } : undefined;
}

export async function saveDraft(draft: InspectionDraft): Promise<void> {
  getDatabase().runSync(
    "INSERT INTO drafts(id, status, payload, updated_at) VALUES(?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload = excluded.payload, updated_at = excluded.updated_at",
    draft.id,
    draft.status,
    JSON.stringify(draft),
    draft.updatedAt,
  );
}

interface DraftRow { payload: string }

export async function getDraft(id: string): Promise<InspectionDraft | undefined> {
  const row = getDatabase().getFirstSync<DraftRow>("SELECT payload FROM drafts WHERE id = ?", id);
  return row ? JSON.parse(row.payload) as InspectionDraft : undefined;
}

export async function listDrafts(): Promise<InspectionDraft[]> {
  const rows = getDatabase().getAllSync<DraftRow>("SELECT payload FROM drafts ORDER BY updated_at DESC");
  return rows.map((row) => JSON.parse(row.payload) as InspectionDraft);
}

interface OutboxRow {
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

export async function enqueueInspection(draft: InspectionDraft, entry: OutboxEntry): Promise<void> {
  const db = getDatabase();
  const queuedDraft: InspectionDraft = { ...draft, status: "queued", updatedAt: entry.updatedAt };
  db.withTransactionSync(() => {
    db.runSync(
      `INSERT INTO outbox(client_id, client_batch_id, payload, status, attempts, next_attempt_at, created_at, updated_at)
       VALUES(?, ?, ?, 'queued', 0, 0, ?, ?)`,
      entry.clientId,
      entry.clientBatchId,
      JSON.stringify(entry.payload),
      entry.createdAt,
      entry.updatedAt,
    );
    for (const photo of draft.photos) {
      db.runSync(
        `INSERT INTO photo_queue(id, checklist_id, item_code, uri, bytes, sha256, content_type, status)
         VALUES(?, ?, ?, ?, ?, ?, ?, 'queued')`,
        photo.id,
        draft.id,
        photo.itemCode,
        photo.uri,
        photo.bytes,
        photo.sha256,
        photo.contentType,
      );
    }
    if (draft.signature) {
      const signature = draft.signature;
      db.runSync(
        `INSERT INTO photo_queue(id, checklist_id, item_code, uri, bytes, sha256, content_type, status)
         VALUES(?, ?, NULL, ?, ?, ?, 'image/png', 'queued')`,
        signature.id,
        draft.id,
        signature.uri,
        signature.bytes,
        signature.sha256,
      );
    }
    db.runSync(
      "UPDATE drafts SET status = 'queued', payload = ?, updated_at = ? WHERE id = ?",
      JSON.stringify(queuedDraft),
      queuedDraft.updatedAt,
      draft.id,
    );
  });
}

export async function claimOutboxBatch(limit: number, now: number): Promise<OutboxEntry[]> {
  const db = getDatabase();
  const first = db.getFirstSync<OutboxRow>(
    `SELECT * FROM outbox
     WHERE status = 'queued' OR (status = 'failed' AND next_attempt_at <= ?)
     ORDER BY created_at LIMIT 1`,
    now,
  );
  if (!first) return [];
  const rows = first.client_batch_id
    ? db.getAllSync<OutboxRow>(
      // Reenvia o lote original completo: após um crash no processamento da
      // resposta, o servidor idempotente pode devolver também itens já marcados.
      "SELECT * FROM outbox WHERE client_batch_id = ? ORDER BY created_at LIMIT ?",
      first.client_batch_id,
      limit,
    )
    : db.getAllSync<OutboxRow>(
      `SELECT * FROM outbox WHERE client_batch_id = ''
       AND (status = 'queued' OR (status = 'failed' AND next_attempt_at <= ?)) ORDER BY created_at LIMIT ?`,
      now,
      limit,
    );
  if (rows.length === 0) return [];
  const batchId = first.client_batch_id || rows[0]?.client_id;
  if (!batchId) return [];
  const timestamp = new Date().toISOString();
  db.withTransactionSync(() => {
    for (const row of rows) {
      db.runSync(
        `UPDATE outbox SET client_batch_id = ?, status = 'syncing', updated_at = ?
         WHERE client_id = ? AND status IN ('queued', 'failed', 'syncing')`,
        batchId,
        timestamp,
        row.client_id,
      );
    }
  });
  return rows.map((row) => mapOutbox({
    ...row,
    client_batch_id: batchId,
    status: row.status === "synced" || row.status === "rejected" ? row.status : "syncing",
  }));
}

async function updateOutboxDraft(clientId: string, status: InspectionDraft["status"], patch: Partial<InspectionDraft> = {}): Promise<void> {
  const draft = await getDraft(clientId);
  if (draft) await saveDraft({ ...draft, ...patch, status, updatedAt: new Date().toISOString() });
}

export async function markOutboxSynced(clientId: string, serverId: string): Promise<void> {
  const timestamp = new Date().toISOString();
  getDatabase().runSync(
    "UPDATE outbox SET status = 'synced', server_id = ?, error_code = NULL, error_message = NULL, updated_at = ? WHERE client_id = ?",
    serverId,
    timestamp,
    clientId,
  );
  await updateOutboxDraft(clientId, "synced", { serverId, rejectionCode: undefined, rejectionMessage: undefined });
}

export async function markOutboxRejected(clientId: string, code: string, message: string): Promise<void> {
  const timestamp = new Date().toISOString();
  const db = getDatabase();
  db.withTransactionSync(() => {
    db.runSync(
      "UPDATE outbox SET status = 'rejected', error_code = ?, error_message = ?, updated_at = ? WHERE client_id = ?",
      code,
      message,
      timestamp,
      clientId,
    );
    // O rascunho conserva as evidências; não há checklist aceito para receber upload.
    db.runSync("DELETE FROM photo_queue WHERE checklist_id = ?", clientId);
  });
  await updateOutboxDraft(clientId, "rejected", { rejectionCode: code, rejectionMessage: message });
}

export async function markOutboxFailed(clientId: string, attempts: number, nextAttemptAt: number, message: string): Promise<void> {
  const timestamp = new Date().toISOString();
  const result = getDatabase().runSync(
    `UPDATE outbox SET status = 'failed', attempts = ?, next_attempt_at = ?, error_message = ?, updated_at = ?
     WHERE client_id = ? AND status NOT IN ('synced', 'rejected')`,
    attempts,
    nextAttemptAt,
    message,
    timestamp,
    clientId,
  );
  if (result.changes > 0) await updateOutboxDraft(clientId, "failed", { rejectionMessage: message });
}

export async function markOutboxQueued(clientId: string): Promise<void> {
  getDatabase().runSync("UPDATE outbox SET status = 'queued', next_attempt_at = 0, updated_at = ? WHERE client_id = ?", new Date().toISOString(), clientId);
  await updateOutboxDraft(clientId, "queued");
}

export async function getOutboxEntry(clientId: string): Promise<OutboxEntry | undefined> {
  const row = getDatabase().getFirstSync<OutboxRow>("SELECT * FROM outbox WHERE client_id = ?", clientId);
  return row ? mapOutbox(row) : undefined;
}

export async function countPending(): Promise<{ checklists: number; photos: number; attention: number }> {
  const db = getDatabase();
  const checklists = db.getFirstSync<{ count: number }>("SELECT COUNT(*) AS count FROM outbox WHERE status IN ('queued', 'syncing', 'failed')")?.count ?? 0;
  const photos = db.getFirstSync<{ count: number }>("SELECT COUNT(*) AS count FROM photo_queue WHERE status IN ('queued', 'uploading', 'failed')")?.count ?? 0;
  const attention = db.getFirstSync<{ count: number }>("SELECT COUNT(*) AS count FROM outbox WHERE status = 'rejected'")?.count ?? 0;
  return { checklists, photos, attention };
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
    lastError: row.last_error ?? undefined,
  };
}

export async function claimPhotos(limit: number): Promise<PhotoQueueEntry[]> {
  const db = getDatabase();
  const rows = db.getAllSync<PhotoRow>(
    `SELECT p.* FROM photo_queue p
     JOIN outbox o ON o.client_id = p.checklist_id AND o.status = 'synced'
     WHERE p.status IN ('queued', 'failed') ORDER BY p.rowid LIMIT ?`,
    limit,
  );
  db.withTransactionSync(() => {
    for (const row of rows) db.runSync("UPDATE photo_queue SET status = 'uploading' WHERE id = ?", row.id);
  });
  return rows.map((row) => mapPhoto({ ...row, status: "uploading" }));
}

export async function markPhotoUploaded(id: string, objectKey: string): Promise<void> {
  getDatabase().runSync("UPDATE photo_queue SET status = 'uploaded', object_key = ?, last_error = NULL WHERE id = ?", objectKey, id);
}

export async function markPhotoFailed(id: string, message: string): Promise<void> {
  getDatabase().runSync("UPDATE photo_queue SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?", message, id);
}
