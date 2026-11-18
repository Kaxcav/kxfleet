import type { DataScope } from "../../src/db/scope";
import { type InspectionDraft, type OutboxEntry, type ReferenceDelta, type StoredSession, type Vehicle } from "../../src/types";
import { draftToPayload } from "../../src/features/vistoria/payload";

export const scopeA: DataScope = { userId: "user-a", tenantId: "tenant-a", deviceId: "device-a" };
export const scopeB: DataScope = { userId: "user-b", tenantId: "tenant-b", deviceId: "device-b" };

export function sessionFor(scope: DataScope): StoredSession {
  return {
    accessToken: "access",
    refreshToken: "refresh",
    expiresAt: Date.now() + 900_000,
    deviceId: scope.deviceId,
    tenantId: scope.tenantId,
    user: { id: scope.userId, email: `${scope.userId}@example.test`, name: scope.userId },
  };
}

export function vehicleFor(scope: DataScope, id = "vehicle-1"): Vehicle {
  return {
    id,
    tenant_id: scope.tenantId,
    plate: scope === scopeA ? "ABC1D23" : "XYZ9K88",
    kind: "tractor",
    status: "active",
    qr_code: `qr-${scope.tenantId}-${id}`,
    created_at: "2026-01-01T00:00:00Z",
  } as Vehicle;
}

export function draftFor(scope: DataScope, id = "draft-1", photoCount = 1): InspectionDraft {
  return {
    id,
    templateVersionId: "template-version-1",
    templateName: "Pré-viagem",
    schema: { sections: [{ code: "cabine", label: "Cabine", items: [] }] },
    vehicles: [vehicleFor(scope)],
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T00:01:00Z",
    odometerKm: 100,
    answers: {},
    photos: Array.from({ length: photoCount }, (_, index) => ({
      id: `photo-${id}-${index + 1}`,
      itemCode: "freio",
      uri: "data:image/webp;base64,AA==",
      bytes: 1,
      sha256: `${index + 1}`.repeat(64).slice(0, 64),
      contentType: "image/webp",
      takenAt: "2026-01-01T00:00:30Z",
    })),
    signature: {
      id: `signature-${id}`,
      uri: "data:image/png;base64,AA==",
      bytes: 1,
      sha256: "f".repeat(64),
      contentType: "image/png",
    },
    status: "completed",
    updatedAt: "2026-01-01T00:01:00Z",
  };
}

export function entryFor(draft: InspectionDraft): OutboxEntry {
  return {
    clientId: draft.id,
    clientBatchId: "",
    payload: { ...draftToPayload(draft), payload_hash: "a".repeat(64) },
    status: "queued",
    attempts: 0,
    nextAttemptAt: 0,
    createdAt: draft.updatedAt,
    updatedAt: draft.updatedAt,
  };
}

export function referenceFor(scope: DataScope): ReferenceDelta {
  return { cursor: `cursor-${scope.tenantId}`, units: [], vehicles: [vehicleFor(scope)], templates: [], nc_categories: [] };
}
