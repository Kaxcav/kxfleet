import type { components } from "contracts/gen/ts/types";

export type ApiPaths = import("contracts/gen/ts/types").paths;
export type Vehicle = components["schemas"]["Vehicle"];
export type Unit = components["schemas"]["Unit"];
export type ReferenceDelta = components["schemas"]["ReferenceDelta"];
export type ReferenceTemplate = components["schemas"]["ReferenceTemplate"];
export type TemplateSchema = components["schemas"]["TemplateSchema"];
export type TemplateSection = components["schemas"]["TemplateSectionDef"];
export type TemplateItem = components["schemas"]["TemplateItemDef"];
export type SyncChecklist = components["schemas"]["SyncChecklist"];
export type SyncItem = components["schemas"]["SyncItem"];
export type SyncPhoto = components["schemas"]["SyncPhoto"];
export type SyncSignature = components["schemas"]["SyncSignature"];
export type SyncBatchResult = components["schemas"]["SyncBatchResult"];
export type ChecklistPayload = Omit<SyncChecklist, "payload_hash">;
export type Answer = NonNullable<SyncItem["answer"]>;
export type GeoPoint = { lat: number; lng: number };
export type PhotoContentType = "image/jpeg" | "image/webp" | "image/png";

export type DraftStatus =
  | "draft"
  | "in_progress"
  | "completed"
  | "queued"
  | "syncing"
  | "synced"
  | "failed"
  | "rejected";

export interface DraftAnswer {
  sectionCode: string;
  itemCode: string;
  answer: Answer;
  valueNumber: number | null;
  valueText: string | null;
  numberInput?: string;
  numberInvalid?: boolean;
}

export interface CapturedPhoto {
  id: string;
  itemCode: string;
  uri: string;
  bytes: number;
  sha256: string;
  contentType: Exclude<PhotoContentType, "image/png">;
  takenAt: string;
}

export interface CapturedSignature {
  id: string;
  uri: string;
  bytes: number;
  sha256: string;
  contentType: "image/png";
}

export interface InspectionDraft {
  id: string;
  templateVersionId: string;
  templateName: string;
  schema: TemplateSchema;
  vehicles: Vehicle[];
  startedAt: string;
  completedAt?: string;
  geoStart?: GeoPoint;
  geoEnd?: GeoPoint;
  odometerKm: number | null;
  sectionIndex?: number;
  answers: Record<string, DraftAnswer>;
  photos: CapturedPhoto[];
  signature?: CapturedSignature;
  status: DraftStatus;
  serverId?: string;
  rejectionCode?: string;
  rejectionMessage?: string;
  updatedAt: string;
}

export type OutboxStatus = "queued" | "syncing" | "synced" | "failed" | "rejected";

export interface OutboxEntry {
  clientId: string;
  clientBatchId: string;
  payload: SyncChecklist;
  status: OutboxStatus;
  attempts: number;
  nextAttemptAt: number;
  serverId?: string;
  errorCode?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type PhotoQueueStatus =
  | "queued"
  | "presigned"
  | "uploading"
  | "put_completed"
  | "uploaded"
  | "failed";

export interface PhotoQueueEntry {
  id: string;
  checklistId: string;
  itemCode: string | null;
  uri: string;
  bytes: number;
  sha256: string;
  contentType: PhotoContentType;
  status: PhotoQueueStatus;
  attempts: number;
  objectKey?: string;
  uploadUrl?: string;
  uploadHeaders?: Record<string, string>;
  lastError?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
}

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  deviceId: string;
  tenantId: string;
  user: SessionUser;
}

export function answerKey(sectionCode: string, itemCode: string): string {
  return `${sectionCode}:${itemCode}`;
}

export function draftToPayload(draft: InspectionDraft): ChecklistPayload {
  if (!draft.completedAt || !draft.signature) {
    throw new Error("A vistoria precisa estar finalizada e assinada.");
  }

  const photos: SyncPhoto[] = draft.photos.map((photo) => ({
    client_photo_id: photo.id,
    item_code: photo.itemCode,
    sha256: photo.sha256,
    bytes: photo.bytes,
    content_type: photo.contentType,
    taken_at: photo.takenAt,
  }));
  const signature: SyncSignature = {
    sha256: draft.signature.sha256,
    bytes: draft.signature.bytes,
    content_type: "image/png",
  };

  return {
    client_id: draft.id,
    template_version_id: draft.templateVersionId,
    vehicles: draft.vehicles.map((vehicle, index) => ({
      vehicle_id: vehicle.id,
      role: index === 0 ? "primary" : "trailer",
    })),
    started_at: draft.startedAt,
    completed_at: draft.completedAt,
    ...(draft.geoStart ? { geo_start: draft.geoStart } : {}),
    ...(draft.geoEnd ? { geo_end: draft.geoEnd } : {}),
    odometer_km: draft.odometerKm,
    items: Object.values(draft.answers).map((item) => ({
      section_code: item.sectionCode,
      item_code: item.itemCode,
      answer: item.answer,
      value_number: item.valueNumber,
      value_text: item.valueText,
    })),
    photos,
    signature,
  };
}
