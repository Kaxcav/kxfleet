import type { components } from "contracts/gen/ts/types";

export type ApiPaths = import("contracts/gen/ts/types").paths;
export type Vehicle = components["schemas"]["Vehicle"];
export type Unit = components["schemas"]["Unit"];
export type AccessProjection = components["schemas"]["AccessProjection"];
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
export type PhotoContentType = components["schemas"]["PhotoContentType"];
export type TemplateSettings = components["schemas"]["TemplateSettings"];
export type TemplateHeaderField = components["schemas"]["TemplateHeaderFieldDef"];
export type TemplateTimePeriod = components["schemas"]["TemplateTimePeriod"];
export type Branding = components["schemas"]["Branding"];

export interface SessionBranding {
  name?: string;
  primary_oklch?: string;
  primary_dark_oklch?: string;
}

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
  /** Códigos das opções escolhidas (single_choice/dropdown/os_category/multiple_choice). Ausente em rascunhos antigos. */
  valueOptions?: string[];
  /** Resposta estruturada (os_appointment, part_items, change_operation). Ausente em rascunhos antigos. */
  valueJson?: Record<string, unknown>;
}

export interface CapturedPhoto {
  id: string;
  itemCode: string;
  uri: string;
  bytes: number;
  sha256: string;
  /** Foto/vídeo/PDF/PNG de assinatura de item. Rascunhos antigos só têm jpeg/webp. */
  contentType: PhotoContentType;
  takenAt: string;
  /** Nome original (anexos escolhidos no seletor). Ausente em rascunhos antigos. */
  fileName?: string;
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
  /** Última questão aberta no fluxo "uma questão por tela" (retomada). Ausente nas telas por seção. */
  questionCode?: string;
  answers: Record<string, DraftAnswer>;
  /** Respostas dos campos de cabeçalho (código -> texto). Ausente em rascunhos antigos. */
  headerValues?: Record<string, string>;
  photos: CapturedPhoto[];
  signature?: CapturedSignature;
  status: DraftStatus;
  serverId?: string;
  rejectionCode?: string;
  rejectionMessage?: string;
  /** Id do rascunho novo criado por "Corrigir e enviar de novo" (o registro recusado original é preservado). */
  correctedBy?: string;
  /** Id do checklist recusado do qual este rascunho é a correção. */
  correctionOf?: string;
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
  tenantName?: string;
  branding?: SessionBranding;
  user: SessionUser;
}

export function answerKey(sectionCode: string, itemCode: string): string {
  return `${sectionCode}:${itemCode}`;
}
