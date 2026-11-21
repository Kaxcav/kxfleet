import { makeApi, Zodios, type ZodiosOptions } from "@zodios/core";
import { z } from "zod";

type Problem = {
  type: string;
  title: string;
  status: number;
  detail?: string | undefined;
  instance?: string | undefined;
  errors?: Array<FieldError> | undefined;
};
type FieldError = {
  field: string;
  message: string;
};
type TenantSSOConfigInput = {
  entra_tenant_id: string;
  client_id: string;
  client_secret?: string | undefined;
  redirect_uri: string;
  issuer?: string | undefined;
  group_role_map?: {} | undefined;
  allowed_email_domains?: Array<string> | undefined;
  enabled: boolean;
};
type TenantSSORoleMapping = {
  role: "tenant_admin" | "manager" | "inspector" | "driver" | "viewer";
  caps?: Array<string> | undefined;
};
type TenantSSOConfigView = {
  provider: string;
  entra_tenant_id: string;
  client_id: string;
  redirect_uri: string;
  issuer?: string | undefined;
  group_role_map: {};
  allowed_email_domains: Array<string>;
  enabled: boolean;
  secret_set: boolean;
};
type LoginRequest = {
  email: string;
  password: string;
  device?: DeviceInput | undefined;
};
type DeviceInput = {
  platform: string;
  app_version: string;
  push_token?: string | undefined;
};
type LoginResponse = {
  user: User;
  csrf_token?: string | undefined;
  access_token?: string | undefined;
  expires_in?: number | undefined;
  refresh_token?: string | undefined;
};
type User = {
  id: string;
  email: string;
  name: string;
  phone?: (string | null) | undefined;
  status: "active" | "suspended";
  last_login_at?: (string | null) | undefined;
  created_at: string;
  invite_pending?: boolean | undefined;
};
type InviteInfo = {
  email: string;
  name?: string | undefined;
  tenant_name?: string | undefined;
  memberships: Array<MembershipInput>;
  expires_at?: string | undefined;
};
type MembershipInput = {
  scope_type: ScopeType;
  scope_id: string;
  role: MembershipRole;
};
type ScopeType = "partner" | "tenant" | "unit";
type MembershipRole =
  | "partner_admin"
  | "tenant_admin"
  | "manager"
  | "inspector"
  | "driver"
  | "viewer";
type Membership = {
  id: string;
  user_id?: string | undefined;
  scope_type: ScopeType;
  scope_id: string;
  tenant_id?: (string | null) | undefined;
  role: MembershipRole;
};
type UserWithMemberships = {
  user: User;
  memberships: Array<Membership>;
  can_reveal_confidential?: boolean | undefined;
};
type UserPage = {
  items: Array<UserWithMemberships>;
  next_cursor?: (string | null) | undefined;
};
type InviteUserRequest = {
  email: string;
  name?: string | undefined;
  memberships: Array<MembershipInput>;
};
type InviteUserResult = {
  email: string;
  invited: boolean;
  existing_user: boolean;
  user?: User | undefined;
  invite_url?: string | undefined;
};
type SetMembershipsRequest = {
  memberships: Array<MembershipInput>;
  can_reveal_confidential?: boolean | undefined;
};
type Bootstrap = {
  user: User;
  csrf_token: string;
  tenants: Array<TenantSummary>;
  active_tenant: Tenant;
  units: Array<Unit>;
  memberships?: Array<Membership> | undefined;
  permissions: Array<string>;
  can_reveal_confidential?: boolean | undefined;
  data_version: number;
};
type TenantSummary = {
  id: string;
  slug: string;
  name: string;
  branding?: Branding | undefined;
};
type Branding = Partial<{
  primary_oklch: string;
  primary_dark_oklch: string;
  logo_url: string;
  name: string;
}>;
type Tenant = {
  id: string;
  partner_id: string;
  slug: string;
  name: string;
  cnpj?: (string | null) | undefined;
  branding?: Branding | undefined;
  settings?: TenantSettings | undefined;
  features?: {} | undefined;
  status: "active" | "suspended";
  created_at: string;
  updated_at?: string | undefined;
};
type TenantSettings = Partial<{
  timezone: string;
  locale: string;
  retention_days: number;
  checklist_cadence_days: number;
  notification_sender_name: string;
}>;
type Unit = {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  address?: (string | null) | undefined;
  lat?: (number | null) | undefined;
  lng?: (number | null) | undefined;
  timezone: string;
  created_at: string;
  updated_at?: string | undefined;
};
type MeExport = {
  user: User;
  memberships: Array<Membership>;
  devices?: Array<Device> | undefined;
  checklists?: Array<ChecklistSummary> | undefined;
};
type Device = {
  id: string;
  user_id: string;
  tenant_id?: (string | null) | undefined;
  platform: string;
  push_token?: (string | null) | undefined;
  app_version?: string | undefined;
  last_seen_at?: (string | null) | undefined;
  created_at: string;
};
type ChecklistSummary = {
  id: string;
  tenant_id?: string | undefined;
  unit_id?: (string | null) | undefined;
  template_version_id?: string | undefined;
  inspector_user_id?: (string | null) | undefined;
  result: ChecklistResult;
  started_at: string;
  completed_at: string;
  submitted_at?: string | undefined;
  odometer_km?: (number | null) | undefined;
  vehicle_plate?: string | undefined;
  unit_name?: string | undefined;
  inspector_name?: (string | null) | undefined;
  template_id?: string | undefined;
  template_name?: string | undefined;
  nok_count?: number | undefined;
  synced_at?: string | undefined;
  address?: string | undefined;
  origin?: string | undefined;
  responder_name?: string | undefined;
};
type ChecklistResult = "approved" | "approved_with_restrictions" | "rejected";
type AuditLogPage = {
  items: Array<AuditEntry>;
  next_cursor?: (string | null) | undefined;
};
type AuditEntry = {
  id: string;
  actor_user_id?: (string | null) | undefined;
  action: string;
  target_type: string;
  target_id?: (string | null) | undefined;
  diff?: {} | undefined;
  ip?: (string | null) | undefined;
  created_at: string;
};
type TenantInput = {
  slug: string;
  name: string;
  cnpj?: string | undefined;
  branding?: Branding | undefined;
  settings?: TenantSettings | undefined;
};
type TenantPatch = Partial<{
  name: string;
  cnpj: string;
  branding: Branding;
  settings: TenantSettings;
}>;
type UnitPage = {
  items: Array<Unit>;
  next_cursor?: (string | null) | undefined;
};
type Vehicle = {
  id: string;
  tenant_id: string;
  unit_id?: (string | null) | undefined;
  plate: string;
  kind: VehicleKind;
  brand?: (string | null) | undefined;
  model?: (string | null) | undefined;
  year?: (number | null) | undefined;
  fleet_number?: (string | null) | undefined;
  status: VehicleStatus;
  odometer_km?: (number | null) | undefined;
  qr_code: string;
  metadata?: {} | undefined;
  created_at: string;
  updated_at?: string | undefined;
};
type VehicleKind =
  | "tractor"
  | "trailer"
  | "truck"
  | "van"
  | "utility"
  | "other";
type VehicleStatus = "active" | "blocked" | "maintenance" | "inactive";
type VehicleInput = {
  plate: string;
  kind: VehicleKind;
  unit_id?: string | undefined;
  brand?: string | undefined;
  model?: string | undefined;
  year?: number | undefined;
  fleet_number?: string | undefined;
  metadata?: {} | undefined;
};
type VehiclePatch = Partial<{
  plate: string;
  kind: VehicleKind;
  unit_id: string | null;
  brand: string;
  model: string;
  year: number;
  fleet_number: string;
  status: VehicleStatus;
  odometer_km: number;
  metadata: {};
}>;
type VehiclePage = {
  items: Array<Vehicle>;
  next_cursor?: (string | null) | undefined;
};
type TemplateItemDef = {
  code: string;
  label: string;
  type: ItemType;
  required?: boolean | undefined;
  severity?: Severity | undefined;
  nc_category_code?: string | undefined;
  photo_required_on_nok?: boolean | undefined;
  blocks_vehicle_on_nok?: boolean | undefined;
  confidential?: boolean | undefined;
  classification?: LgpdClassification | undefined;
  help_text?: string | undefined;
  options?: Array<TemplateOptionDef> | undefined;
  next_item_code?: string | undefined;
  update_custom_field_code?: string | undefined;
  config?: TemplateItemConfig | undefined;
  source_key?: string | undefined;
};
type ItemType =
  | "ok_nok"
  | "ok_nok_na"
  | "number"
  | "text"
  | "photo"
  | "signature"
  | "long_text"
  | "email_address"
  | "decimal"
  | "currency"
  | "hour_meter"
  | "rating"
  | "date_only"
  | "date_time"
  | "time_only"
  | "single_choice"
  | "dropdown"
  | "multiple_choice"
  | "video"
  | "attachment"
  | "scan_code"
  | "plate_chassis"
  | "select_plate"
  | "part_items"
  | "os_category"
  | "os_appointment"
  | "change_operation"
  | "intro"
  | "conclusion"
  | "preview";
type Severity = "low" | "medium" | "high" | "critical";
type LgpdClassification = "PII_ART5" | "SENSITIVE_ART11" | "OPERATIONAL_SECRET";
type TemplateOptionDef = {
  code: string;
  label: string;
  attention?: boolean | undefined;
  next_item_code?: string | undefined;
  source_key?: string | undefined;
};
type TemplateItemConfig = Partial<{
  min_length: number;
  max_length: number;
  block_past_date: boolean;
  limit_days: number;
  media_limit: number;
  media_min: number;
  photo_guide: string;
  guide_image_url: string;
  rating_format: string;
  rating_left_label: string;
  rating_right_label: string;
  link_label: string;
  link_url: string;
  use_as_block: boolean;
  fixed_category_code: string;
  resolution: boolean;
  asset_ref_item_code: string;
  appointments: Array<TemplateAppointmentDef>;
  allow_dynamic_appointments: boolean;
  note_required_on_nok: boolean;
  description_enabled: boolean;
  part_list_code: string;
  part_search: boolean;
}>;
type TemplateAppointmentDef = {
  code: string;
  label: string;
  critical?: boolean | undefined;
  source_key?: string | undefined;
};
type TemplateSettings = Partial<{
  description: string;
  usage: string;
  asset_kinds: Array<string>;
  split_by_plates: boolean;
  only_online: boolean;
  time_restriction_enabled: boolean;
  time_periods: Array<TemplateTimePeriod>;
  header_fields: Array<TemplateHeaderFieldDef>;
  presentation: string;
  require_final_signature: boolean;
  source_system: string;
  source_form_id: string;
  source_version: number;
}>;
type TemplateTimePeriod = {
  week_day: string;
  hours: Array<{
    from: string;
    to: string;
  }>;
};
type TemplateHeaderFieldDef = {
  code: string;
  label: string;
  choice_list?: boolean | undefined;
  required?: boolean | undefined;
  options?: Array<string> | undefined;
};
type TemplateSectionDef = {
  code: string;
  label: string;
  items: Array<TemplateItemDef>;
};
type TemplateSchema = {
  sections: Array<TemplateSectionDef>;
  settings?: TemplateSettings | undefined;
};
type Template = {
  id: string;
  tenant_id: string;
  name: string;
  kind: TemplateKind;
  status: TemplateStatus;
  current_version: number;
  created_at: string;
  updated_at?: string | undefined;
  description?: string | undefined;
  checklists_last_30d?: number | undefined;
  has_draft?: boolean | undefined;
};
type TemplateKind = "pre_trip" | "post_trip" | "periodic" | "custom";
type TemplateStatus = "active" | "archived";
type TemplateInput = {
  name: string;
  kind: TemplateKind;
};
type TemplateVersion = {
  id: string;
  template_id: string;
  version: number;
  status: TemplateVersionStatus;
  schema: TemplateSchema;
  published_at?: (string | null) | undefined;
  published_by?: (string | null) | undefined;
  superseded_at?: (string | null) | undefined;
  created_at: string;
};
type TemplateVersionStatus = "draft" | "published" | "superseded";
type AccessCatalog = {
  toggles: Array<AccessToggle>;
};
type AccessToggle = {
  id: string;
  label: string;
  description?: string | undefined;
  group: string;
  core: boolean;
  origin: string;
  default_enabled: boolean;
  consequence?: string | undefined;
  parent_id?: string | undefined;
};
type AccessPolicyVersion = {
  version: number;
  status: string;
  document: AccessPolicyDocument;
  note?: string | undefined;
  created_at: string;
  published_at?: (string | null) | undefined;
  published_by_name?: string | undefined;
  changes?: Array<AccessChange> | undefined;
};
type AccessPolicyDocument = Partial<{
  modules: {};
}>;
type AccessChange = {
  toggle_id: string;
  label: string;
  from: boolean;
  to: boolean;
  consequence?: string | undefined;
};
type AccessPolicyDraft = {
  document: AccessPolicyDocument;
  base_version: number;
  updated_at: string;
  updated_by_name?: string | undefined;
  changes: Array<AccessChange>;
};
type AccessPolicyState = {
  published: AccessPolicyVersion;
  draft?: AccessPolicyDraft | undefined;
};
type AccessPolicyDraftInput = {
  document: AccessPolicyDocument;
  expected_updated_at?: string | undefined;
};
type AccessPolicyVersionList = {
  items: Array<AccessPolicyVersion>;
};
type TemplateVersionList = {
  items: Array<TemplateVersion>;
};
type TemplatePage = {
  items: Array<Template>;
  next_cursor?: (string | null) | undefined;
};
type NCCategoryList = {
  items: Array<NCCategory>;
};
type NCCategory = {
  id: string;
  tenant_id: string;
  code: string;
  label: string;
  group?: (string | null) | undefined;
};
type ReferenceDelta = {
  cursor: string;
  units: Array<Unit>;
  vehicles: Array<Vehicle>;
  templates: Array<ReferenceTemplate>;
  nc_categories: Array<NCCategory>;
  access?: AccessProjection | undefined;
};
type ReferenceTemplate = {
  template: Template;
  versions: Array<TemplateVersion>;
};
type AccessProjection = {
  policy_version: number;
  modules: {};
};
type SyncVehicle = {
  vehicle_id: string;
  role: VehicleRole;
};
type VehicleRole = "primary" | "trailer";
type SyncItem = {
  section_code: string;
  item_code: string;
  answer: Answer;
  value_number?: (number | null) | undefined;
  value_text?: (string | null) | undefined;
  value_options?: Array<string> | undefined;
  value_json?: {} | undefined;
  confidential?: boolean | undefined;
  classification?: LgpdClassification | undefined;
};
type Answer = "ok" | "nok" | "na";
type SyncPhoto = {
  client_photo_id: string;
  item_code?: (string | null) | undefined;
  sha256: string;
  bytes: number;
  content_type: PhotoContentType;
  taken_at?: string | undefined;
};
type PhotoContentType =
  | "image/jpeg"
  | "image/webp"
  | "image/png"
  | "video/mp4"
  | "video/quicktime"
  | "video/webm"
  | "application/pdf"
  | "text/plain"
  | "text/csv"
  | "application/vnd.ms-excel"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "application/msword"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/xml"
  | "application/json"
  | "application/zip";
type SyncChecklist = {
  client_id: string;
  template_version_id: string;
  vehicles: Array<SyncVehicle>;
  started_at: string;
  completed_at: string;
  geo_start?: GeoPoint | undefined;
  geo_end?: GeoPoint | undefined;
  odometer_km?: (number | null) | undefined;
  items: Array<SyncItem>;
  photos?: Array<SyncPhoto> | undefined;
  signature?: SyncSignature | undefined;
  header_values?: {} | undefined;
  payload_hash: string;
};
type GeoPoint = {
  lat: number;
  lng: number;
};
type SyncSignature = {
  sha256: string;
  bytes: number;
  content_type: "image/png";
};
type SyncBatchRequest = {
  client_batch_id: string;
  device_id: string;
  checklists: Array<SyncChecklist>;
};
type SyncAccepted = {
  client_id: string;
  id: string;
  result: ChecklistResult;
};
type SyncBatchResult = {
  accepted: Array<SyncAccepted>;
  rejected: Array<SyncRejected>;
};
type SyncRejected = {
  client_id: string;
  code: string;
  message: string;
};
type PhotoRequest = {
  sha256: string;
  bytes: number;
  content_type: PhotoContentType;
};
type PhotoPresignItem = PhotoRequest &
  Partial<{
    client_photo_id: string;
  }>;
type PhotoPresignRequest = {
  photos: Array<PhotoPresignItem>;
};
type PhotoPresignResponse = {
  uploads: Array<PresignedUpload>;
};
type PresignedUpload = {
  upload_url: string;
  object_key: string;
  headers?: {} | undefined;
  expires_at: string;
  client_photo_id?: string | undefined;
};
type ChecklistPhoto = {
  id: string;
  checklist_id: string;
  item_code?: (string | null) | undefined;
  object_key: string;
  sha256: string;
  bytes: number;
  content_type: PhotoContentType;
  status: PhotoStatus;
  taken_at?: (string | null) | undefined;
  lat?: (number | null) | undefined;
  lng?: (number | null) | undefined;
  url?: string | undefined;
};
type PhotoStatus = "pending" | "uploaded";
type ChecklistVehicle = {
  vehicle_id: string;
  role: VehicleRole;
  plate?: string | undefined;
  fleet_number?: (string | null) | undefined;
};
type ChecklistItem = {
  section_code: string;
  item_code: string;
  answer: Answer;
  value_number?: (number | null) | undefined;
  value_text?: (string | null) | undefined;
  value_options?: Array<string> | undefined;
  value_json?: {} | undefined;
  severity?: Severity | undefined;
  confidential?: boolean | undefined;
  classification?: LgpdClassification | undefined;
  masked?: boolean | undefined;
  value_sha256?: string | undefined;
  photos?: Array<ChecklistPhoto> | undefined;
};
type RevealResult = {
  value_text?: (string | null) | undefined;
  value_number?: (number | null) | undefined;
  classification: LgpdClassification;
  value_sha256?: string | undefined;
  photos?: Array<ChecklistPhoto> | undefined;
  revealed_at: string;
  expires_at: string;
};
type ConfidentialReveal = {
  id: string;
  checklist_id: string;
  item_code: string;
  classification: LgpdClassification;
  actor_user_id: string;
  justification?: string | undefined;
  value_sha256?: string | undefined;
  created_at: string;
};
type ChecklistSeries = {
  bucket: string;
  points: Array<ChecklistSeriesPoint>;
};
type ChecklistSeriesPoint = {
  bucket_start: string;
  count: number;
  nok_count?: number | undefined;
};
type ChecklistDetail = {
  checklist: ChecklistSummary &
    Partial<{
      geo_start: GeoPoint;
      geo_end: GeoPoint;
      days_since_prev: number | null;
      payload_hash: string;
      signature_url: string;
      header_values: {};
      service_order_codes: Array<string>;
    }>;
  template_schema?: TemplateSchema | undefined;
  vehicles: Array<ChecklistVehicle>;
  items: Array<ChecklistItem>;
  photos: Array<ChecklistPhoto>;
  hidden_media?: Array<HiddenMedia> | undefined;
  nonconformities: Array<Nonconformity>;
};
type HiddenMedia = {
  item_code: string;
  section_code?: string | undefined;
  count: number;
};
type Nonconformity = {
  id: string;
  tenant_id: string;
  unit_id?: (string | null) | undefined;
  checklist_id: string;
  vehicle_id: string;
  item_code: string;
  item_label?: string | undefined;
  nc_category_id?: (string | null) | undefined;
  nc_category_code?: string | undefined;
  severity: Severity;
  status: NCStatus;
  work_order_id?: (string | null) | undefined;
  resolved_at?: (string | null) | undefined;
  resolved_by?: (string | null) | undefined;
  note?: (string | null) | undefined;
  vehicle_plate?: string | undefined;
  unit_name?: string | undefined;
  created_at: string;
};
type NCStatus = "open" | "in_progress" | "resolved" | "dismissed";
type ChecklistPage = {
  items: Array<ChecklistSummary>;
  next_cursor?: (string | null) | undefined;
};
type NonconformityPage = {
  items: Array<Nonconformity>;
  next_cursor?: (string | null) | undefined;
};
type WorkOrder = {
  id: string;
  tenant_id: string;
  unit_id?: (string | null) | undefined;
  vehicle_id: string;
  source_nc_id?: (string | null) | undefined;
  status: WorkOrderStatus;
  title: string;
  note?: (string | null) | undefined;
  created_by?: (string | null) | undefined;
  done_at?: (string | null) | undefined;
  created_at: string;
};
type WorkOrderStatus = "open" | "in_progress" | "done" | "cancelled";
type AttentionItem = {
  vehicle: Vehicle;
  open_nc_checklist_id?: (string | null) | undefined;
  health_score: number;
  reason: string;
  actions: Array<TodayAction>;
};
type TodayAction = "open_checklist" | "create_work_order" | "block" | "unblock";
type RecentChecklist = {
  id: string;
  vehicle_plate: string;
  unit_name: string;
  inspector_name?: (string | null) | undefined;
  result: ChecklistResult;
  completed_at: string;
};
type TodayResponse = {
  summary: TodaySummary;
  attention: Array<AttentionItem>;
  recent_checklists: Array<RecentChecklist>;
  alerts_open: Array<Alert>;
  generated_at: string;
  data_version: number;
  freshness_s: number;
};
type TodaySummary = {
  checklists_today: number;
  expected: number;
  rejected_today: number;
  critical_nc_open: number;
  vehicles_blocked: number;
  vehicles_overdue: number;
};
type Alert = {
  id: string;
  tenant_id: string;
  rule_id?: (string | null) | undefined;
  rule_name?: string | undefined;
  unit_id?: (string | null) | undefined;
  subject_type: AlertSubjectType;
  subject_id: string;
  subject_label?: string | undefined;
  severity: Severity;
  status: AlertStatus;
  explanation: AlertExplanation;
  triggered_at: string;
  acknowledged_by?: (string | null) | undefined;
  acknowledged_at?: (string | null) | undefined;
  resolved_at?: (string | null) | undefined;
};
type AlertSubjectType = "vehicle" | "unit" | "category";
type AlertStatus = "triggered" | "acknowledged" | "resolved";
type AlertExplanation = Partial<{
  observed: number;
  baseline: number;
  window: string;
  threshold: number;
}>;
type DashboardQueryRequest = {
  from: string;
  to: string;
  unit_ids?: Array<string> | undefined;
  group_by?: DashboardGroupBy | undefined;
  widgets: Array<WidgetId>;
};
type DashboardGroupBy = "unit" | "inspector" | "category" | "vehicle" | "day";
type WidgetId =
  | "kpi_total"
  | "kpi_approved"
  | "kpi_rejected"
  | "kpi_nc"
  | "kpi_nc_month"
  | "kpi_days_between"
  | "kpi_nc_index"
  | "by_unit"
  | "nc_by_type"
  | "nc_by_period"
  | "result_breakdown"
  | "nc_index_by_vehicle"
  | "by_inspector";
type WidgetResult = Partial<{
  type: "kpi" | "series" | "table";
  data: {};
  error: Problem;
}>;
type DashboardQueryResponse = {
  results: {};
  generated_at: string;
  data_version: number;
  freshness_s: number;
};
type VehicleHealth = {
  vehicle_id: string;
  health_score: number;
  components: Array<HealthComponent>;
  open_nc?: number | undefined;
  open_nc_critical?: number | undefined;
  last_checklist_at?: (string | null) | undefined;
  last_result?: ChecklistResult | undefined;
  blocked: boolean;
  data_version: number;
};
type HealthComponent = {
  kind: string;
  label: string;
  delta: number;
};
type TimelineEvent = {
  type: string;
  occurred_at: string;
  checklist_id?: string | undefined;
  nonconformity_id?: string | undefined;
  work_order_id?: string | undefined;
  result?: ChecklistResult | undefined;
  severity?: Severity | undefined;
  description?: string | undefined;
};
type VehicleTimelinePage = {
  items: Array<TimelineEvent>;
  next_cursor?: (string | null) | undefined;
};
type AlertRule = {
  id: string;
  tenant_id: string;
  name: string;
  type: AlertRuleType;
  params?: {} | undefined;
  channels: Array<NotificationChannel>;
  unit_ids: Array<string>;
  enabled: boolean;
  created_at: string;
  updated_at?: string | undefined;
};
type AlertRuleType =
  | "no_checklist_days"
  | "nc_rate_above_baseline"
  | "category_spike"
  | "critical_nc"
  | "vehicle_blocked";
type NotificationChannel = "push" | "email" | "inapp";
type AlertRuleInput = {
  name: string;
  type: AlertRuleType;
  params?: {} | undefined;
  channels?: Array<NotificationChannel> | undefined;
  unit_ids?: Array<string> | undefined;
  enabled?: boolean | undefined;
};
type AlertRulePatch = Partial<{
  name: string;
  params: {};
  channels: Array<NotificationChannel>;
  unit_ids: Array<string>;
  enabled: boolean;
}>;
type AlertRulePage = {
  items: Array<AlertRule>;
  next_cursor?: (string | null) | undefined;
};
type AlertPage = {
  items: Array<Alert>;
  next_cursor?: (string | null) | undefined;
};
type Notification = {
  id: string;
  channel: NotificationChannel;
  alert_id?: (string | null) | undefined;
  payload: {};
  status: NotificationStatus;
  sent_at?: (string | null) | undefined;
  read_at?: (string | null) | undefined;
  created_at: string;
};
type NotificationStatus = "queued" | "sent" | "failed" | "read";
type NotificationPage = {
  items: Array<Notification>;
  next_cursor?: (string | null) | undefined;
};

const HealthStatus = z.object({ status: z.string() }).passthrough();
const DeviceInput: z.ZodType<DeviceInput> = z
  .object({
    platform: z.string(),
    app_version: z.string(),
    push_token: z.string().optional(),
  })
  .passthrough();
const LoginRequest: z.ZodType<LoginRequest> = z
  .object({
    email: z.string().email(),
    password: z.string(),
    device: DeviceInput.optional(),
  })
  .passthrough();
const User: z.ZodType<User> = z
  .object({
    id: z.string().uuid(),
    email: z.string().email(),
    name: z.string(),
    phone: z.string().nullish(),
    status: z.enum(["active", "suspended"]),
    last_login_at: z.string().datetime({ offset: true }).nullish(),
    created_at: z.string().datetime({ offset: true }),
    invite_pending: z.boolean().optional(),
  })
  .passthrough();
const LoginResponse: z.ZodType<LoginResponse> = z
  .object({
    user: User,
    csrf_token: z.string().optional(),
    access_token: z.string().optional(),
    expires_in: z.number().int().optional(),
    refresh_token: z.string().optional(),
  })
  .passthrough();
const RefreshRequest = z
  .object({ refresh_token: z.string(), device_id: z.string().uuid() })
  .passthrough();
const TokenPair = z
  .object({
    access_token: z.string(),
    expires_in: z.number().int(),
    refresh_token: z.string(),
  })
  .passthrough();
const ForgotRequest = z.object({ email: z.string().email() }).passthrough();
const ResetRequest = z
  .object({ token: z.string(), password: z.string() })
  .passthrough();
const ScopeType = z.enum(["partner", "tenant", "unit"]);
const MembershipRole = z.enum([
  "partner_admin",
  "tenant_admin",
  "manager",
  "inspector",
  "driver",
  "viewer",
]);
const MembershipInput: z.ZodType<MembershipInput> = z
  .object({
    scope_type: ScopeType,
    scope_id: z.string().uuid(),
    role: MembershipRole,
  })
  .passthrough();
const InviteInfo: z.ZodType<InviteInfo> = z
  .object({
    email: z.string().email(),
    name: z.string().optional(),
    tenant_name: z.string().optional(),
    memberships: z.array(MembershipInput),
    expires_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const AcceptInviteRequest = z
  .object({ name: z.string(), password: z.string() })
  .passthrough();
const TenantSSORoleMapping: z.ZodType<TenantSSORoleMapping> = z
  .object({
    role: z.enum(["tenant_admin", "manager", "inspector", "driver", "viewer"]),
    caps: z.array(z.string()).optional(),
  })
  .passthrough();
const TenantSSOConfigView: z.ZodType<TenantSSOConfigView> = z
  .object({
    provider: z.string(),
    entra_tenant_id: z.string(),
    client_id: z.string(),
    redirect_uri: z.string(),
    issuer: z.string().optional(),
    group_role_map: z.record(TenantSSORoleMapping),
    allowed_email_domains: z.array(z.string()),
    enabled: z.boolean(),
    secret_set: z.boolean(),
  })
  .passthrough();
const TenantSSOConfigInput: z.ZodType<TenantSSOConfigInput> = z
  .object({
    entra_tenant_id: z.string(),
    client_id: z.string(),
    client_secret: z.string().optional(),
    redirect_uri: z.string(),
    issuer: z.string().optional(),
    group_role_map: z.record(TenantSSORoleMapping).optional(),
    allowed_email_domains: z.array(z.string()).optional(),
    enabled: z.boolean(),
  })
  .passthrough();
const Branding: z.ZodType<Branding> = z
  .object({
    primary_oklch: z.string(),
    primary_dark_oklch: z.string(),
    logo_url: z.string(),
    name: z.string(),
  })
  .partial()
  .passthrough();
const TenantSummary: z.ZodType<TenantSummary> = z
  .object({
    id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    branding: Branding.optional(),
  })
  .passthrough();
const TenantSettings: z.ZodType<TenantSettings> = z
  .object({
    timezone: z.string(),
    locale: z.string(),
    retention_days: z.number().int().default(730),
    checklist_cadence_days: z.number().int().default(1),
    notification_sender_name: z.string().max(60),
  })
  .partial()
  .passthrough();
const Tenant: z.ZodType<Tenant> = z
  .object({
    id: z.string().uuid(),
    partner_id: z.string().uuid(),
    slug: z.string(),
    name: z.string(),
    cnpj: z.string().nullish(),
    branding: Branding.optional(),
    settings: TenantSettings.optional(),
    features: z.object({}).partial().passthrough().optional(),
    status: z.enum(["active", "suspended"]),
    created_at: z.string().datetime({ offset: true }),
    updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const Unit: z.ZodType<Unit> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    code: z.string(),
    name: z.string(),
    address: z.string().nullish(),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
    timezone: z.string(),
    created_at: z.string().datetime({ offset: true }),
    updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const Membership: z.ZodType<Membership> = z
  .object({
    id: z.string().uuid(),
    user_id: z.string().uuid().optional(),
    scope_type: ScopeType,
    scope_id: z.string().uuid(),
    tenant_id: z.string().uuid().nullish(),
    role: MembershipRole,
  })
  .passthrough();
const Bootstrap: z.ZodType<Bootstrap> = z
  .object({
    user: User,
    csrf_token: z.string(),
    tenants: z.array(TenantSummary),
    active_tenant: Tenant,
    units: z.array(Unit),
    memberships: z.array(Membership).optional(),
    permissions: z.array(z.string()),
    can_reveal_confidential: z.boolean().optional(),
    data_version: z.number().int(),
  })
  .passthrough();
const Device: z.ZodType<Device> = z
  .object({
    id: z.string().uuid(),
    user_id: z.string().uuid(),
    tenant_id: z.string().uuid().nullish(),
    platform: z.string(),
    push_token: z.string().nullish(),
    app_version: z.string().optional(),
    last_seen_at: z.string().datetime({ offset: true }).nullish(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const ChecklistResult = z.enum([
  "approved",
  "approved_with_restrictions",
  "rejected",
]);
const ChecklistSummary: z.ZodType<ChecklistSummary> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid().optional(),
    unit_id: z.string().uuid().nullish(),
    template_version_id: z.string().uuid().optional(),
    inspector_user_id: z.string().uuid().nullish(),
    result: ChecklistResult,
    started_at: z.string().datetime({ offset: true }),
    completed_at: z.string().datetime({ offset: true }),
    submitted_at: z.string().datetime({ offset: true }).optional(),
    odometer_km: z.number().int().nullish(),
    vehicle_plate: z.string().optional(),
    unit_name: z.string().optional(),
    inspector_name: z.string().nullish(),
    template_id: z.string().uuid().optional(),
    template_name: z.string().optional(),
    nok_count: z.number().int().optional(),
    synced_at: z.string().datetime({ offset: true }).optional(),
    address: z.string().optional(),
    origin: z.string().optional(),
    responder_name: z.string().optional(),
  })
  .passthrough();
const MeExport: z.ZodType<MeExport> = z
  .object({
    user: User,
    memberships: z.array(Membership),
    devices: z.array(Device).optional(),
    checklists: z.array(ChecklistSummary).optional(),
  })
  .passthrough();
const AuditEntry: z.ZodType<AuditEntry> = z
  .object({
    id: z.string().uuid(),
    actor_user_id: z.string().uuid().nullish(),
    action: z.string(),
    target_type: z.string(),
    target_id: z.string().uuid().nullish(),
    diff: z.object({}).partial().passthrough().optional(),
    ip: z.string().nullish(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const AuditLogPage: z.ZodType<AuditLogPage> = z
  .object({ items: z.array(AuditEntry), next_cursor: z.string().nullish() })
  .passthrough();
const TenantInput: z.ZodType<TenantInput> = z
  .object({
    slug: z.string(),
    name: z.string(),
    cnpj: z.string().optional(),
    branding: Branding.optional(),
    settings: TenantSettings.optional(),
  })
  .passthrough();
const TenantPatch: z.ZodType<TenantPatch> = z
  .object({
    name: z.string(),
    cnpj: z.string(),
    branding: Branding,
    settings: TenantSettings,
  })
  .partial()
  .passthrough();
const PhotoContentType = z.enum([
  "image/jpeg",
  "image/webp",
  "image/png",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "application/pdf",
  "text/plain",
  "text/csv",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/xml",
  "application/json",
  "application/zip",
]);
const PhotoRequest: z.ZodType<PhotoRequest> = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.number().int().lte(52428800),
    content_type: PhotoContentType,
  })
  .passthrough();
const PresignedUpload: z.ZodType<PresignedUpload> = z
  .object({
    upload_url: z.string().url(),
    object_key: z.string(),
    headers: z.record(z.string()).optional(),
    expires_at: z.string().datetime({ offset: true }),
    client_photo_id: z.string().uuid().optional(),
  })
  .passthrough();
const UnitPage: z.ZodType<UnitPage> = z
  .object({ items: z.array(Unit), next_cursor: z.string().nullish() })
  .passthrough();
const UnitInput = z
  .object({
    code: z.string(),
    name: z.string(),
    address: z.string().optional(),
    lat: z.number().optional(),
    lng: z.number().optional(),
    timezone: z.string().optional(),
  })
  .passthrough();
const UnitPatch = z
  .object({
    code: z.string(),
    name: z.string(),
    address: z.string(),
    lat: z.number(),
    lng: z.number(),
    timezone: z.string(),
  })
  .partial()
  .passthrough();
const VehicleKind = z.enum([
  "tractor",
  "trailer",
  "truck",
  "van",
  "utility",
  "other",
]);
const VehicleStatus = z.enum(["active", "blocked", "maintenance", "inactive"]);
const Vehicle: z.ZodType<Vehicle> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    unit_id: z.string().uuid().nullish(),
    plate: z.string(),
    kind: VehicleKind,
    brand: z.string().nullish(),
    model: z.string().nullish(),
    year: z.number().int().nullish(),
    fleet_number: z.string().nullish(),
    status: VehicleStatus,
    odometer_km: z.number().int().nullish(),
    qr_code: z.string(),
    metadata: z.object({}).partial().passthrough().optional(),
    created_at: z.string().datetime({ offset: true }),
    updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const VehiclePage: z.ZodType<VehiclePage> = z
  .object({ items: z.array(Vehicle), next_cursor: z.string().nullish() })
  .passthrough();
const VehicleInput: z.ZodType<VehicleInput> = z
  .object({
    plate: z.string(),
    kind: VehicleKind,
    unit_id: z.string().uuid().optional(),
    brand: z.string().optional(),
    model: z.string().optional(),
    year: z.number().int().optional(),
    fleet_number: z.string().optional(),
    metadata: z.object({}).partial().passthrough().optional(),
  })
  .passthrough();
const VehiclePatch: z.ZodType<VehiclePatch> = z
  .object({
    plate: z.string(),
    kind: VehicleKind,
    unit_id: z.string().uuid().nullable(),
    brand: z.string(),
    model: z.string(),
    year: z.number().int(),
    fleet_number: z.string(),
    status: VehicleStatus,
    odometer_km: z.number().int(),
    metadata: z.object({}).partial().passthrough(),
  })
  .partial()
  .passthrough();
const VehicleBlockRequest = z
  .object({ reason: z.string() })
  .partial()
  .passthrough();
const HealthComponent: z.ZodType<HealthComponent> = z
  .object({ kind: z.string(), label: z.string(), delta: z.number().int() })
  .passthrough();
const VehicleHealth: z.ZodType<VehicleHealth> = z
  .object({
    vehicle_id: z.string().uuid(),
    health_score: z.number().int().gte(0).lte(100),
    components: z.array(HealthComponent),
    open_nc: z.number().int().optional(),
    open_nc_critical: z.number().int().optional(),
    last_checklist_at: z.string().datetime({ offset: true }).nullish(),
    last_result: ChecklistResult.optional(),
    blocked: z.boolean(),
    data_version: z.number().int(),
  })
  .passthrough();
const Severity = z.enum(["low", "medium", "high", "critical"]);
const TimelineEvent: z.ZodType<TimelineEvent> = z
  .object({
    type: z.string(),
    occurred_at: z.string().datetime({ offset: true }),
    checklist_id: z.string().uuid().optional(),
    nonconformity_id: z.string().uuid().optional(),
    work_order_id: z.string().uuid().optional(),
    result: ChecklistResult.optional(),
    severity: Severity.optional(),
    description: z.string().optional(),
  })
  .passthrough();
const VehicleTimelinePage: z.ZodType<VehicleTimelinePage> = z
  .object({ items: z.array(TimelineEvent), next_cursor: z.string().nullish() })
  .passthrough();
const UserWithMemberships: z.ZodType<UserWithMemberships> = z
  .object({
    user: User,
    memberships: z.array(Membership),
    can_reveal_confidential: z.boolean().optional(),
  })
  .passthrough();
const UserPage: z.ZodType<UserPage> = z
  .object({
    items: z.array(UserWithMemberships),
    next_cursor: z.string().nullish(),
  })
  .passthrough();
const InviteUserRequest: z.ZodType<InviteUserRequest> = z
  .object({
    email: z.string().email(),
    name: z.string().optional(),
    memberships: z.array(MembershipInput).min(1),
  })
  .passthrough();
const InviteUserResult: z.ZodType<InviteUserResult> = z
  .object({
    email: z.string().email(),
    invited: z.boolean(),
    existing_user: z.boolean(),
    user: User.optional(),
    invite_url: z.string().optional(),
  })
  .passthrough();
const SetMembershipsRequest: z.ZodType<SetMembershipsRequest> = z
  .object({
    memberships: z.array(MembershipInput),
    can_reveal_confidential: z.boolean().optional(),
  })
  .passthrough();
const DriverProfileInput = z
  .object({
    cnh_number: z.string(),
    cnh_category: z.string(),
    cnh_expiry: z.string(),
    document_base64: z.string(),
  })
  .partial()
  .passthrough();
const TemplateKind = z.enum(["pre_trip", "post_trip", "periodic", "custom"]);
const TemplateStatus = z.enum(["active", "archived"]);
const Template: z.ZodType<Template> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    name: z.string(),
    kind: TemplateKind,
    status: TemplateStatus,
    current_version: z.number().int(),
    created_at: z.string().datetime({ offset: true }),
    updated_at: z.string().datetime({ offset: true }).optional(),
    description: z.string().optional(),
    checklists_last_30d: z.number().int().optional(),
    has_draft: z.boolean().optional(),
  })
  .passthrough();
const TemplatePage: z.ZodType<TemplatePage> = z
  .object({ items: z.array(Template), next_cursor: z.string().nullish() })
  .passthrough();
const TemplateInput: z.ZodType<TemplateInput> = z
  .object({ name: z.string(), kind: TemplateKind })
  .passthrough();
const AccessToggle: z.ZodType<AccessToggle> = z
  .object({
    id: z.string(),
    label: z.string(),
    description: z.string().optional(),
    group: z.string(),
    core: z.boolean(),
    origin: z.string(),
    default_enabled: z.boolean(),
    consequence: z.string().optional(),
    parent_id: z.string().optional(),
  })
  .passthrough();
const AccessCatalog: z.ZodType<AccessCatalog> = z
  .object({ toggles: z.array(AccessToggle) })
  .passthrough();
const AccessProjection: z.ZodType<AccessProjection> = z
  .object({ policy_version: z.number().int(), modules: z.record(z.boolean()) })
  .passthrough();
const AccessPolicyDocument: z.ZodType<AccessPolicyDocument> = z
  .object({ modules: z.record(z.boolean()) })
  .partial()
  .passthrough();
const AccessChange: z.ZodType<AccessChange> = z
  .object({
    toggle_id: z.string(),
    label: z.string(),
    from: z.boolean(),
    to: z.boolean(),
    consequence: z.string().optional(),
  })
  .passthrough();
const AccessPolicyVersion: z.ZodType<AccessPolicyVersion> = z
  .object({
    version: z.number().int(),
    status: z.string(),
    document: AccessPolicyDocument,
    note: z.string().optional(),
    created_at: z.string().datetime({ offset: true }),
    published_at: z.string().datetime({ offset: true }).nullish(),
    published_by_name: z.string().optional(),
    changes: z.array(AccessChange).optional(),
  })
  .passthrough();
const AccessPolicyDraft: z.ZodType<AccessPolicyDraft> = z
  .object({
    document: AccessPolicyDocument,
    base_version: z.number().int(),
    updated_at: z.string().datetime({ offset: true }),
    updated_by_name: z.string().optional(),
    changes: z.array(AccessChange),
  })
  .passthrough();
const AccessPolicyState: z.ZodType<AccessPolicyState> = z
  .object({
    published: AccessPolicyVersion,
    draft: AccessPolicyDraft.optional(),
  })
  .passthrough();
const AccessPolicyDraftInput: z.ZodType<AccessPolicyDraftInput> = z
  .object({
    document: AccessPolicyDocument,
    expected_updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const AccessPolicyPublishInput = z
  .object({
    note: z.string().max(500),
    password: z.string().optional(),
    expected_updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const AccessPolicyVersionList: z.ZodType<AccessPolicyVersionList> = z
  .object({ items: z.array(AccessPolicyVersion) })
  .passthrough();
const TemplateRename = z.object({ name: z.string() }).passthrough();
const UserTemplateAccess = z
  .object({
    mode: z.string(),
    template_ids: z.array(z.string().uuid()).optional(),
  })
  .passthrough();
const TemplateVersionStatus = z.enum(["draft", "published", "superseded"]);
const ItemType = z.enum([
  "ok_nok",
  "ok_nok_na",
  "number",
  "text",
  "photo",
  "signature",
  "long_text",
  "email_address",
  "decimal",
  "currency",
  "hour_meter",
  "rating",
  "date_only",
  "date_time",
  "time_only",
  "single_choice",
  "dropdown",
  "multiple_choice",
  "video",
  "attachment",
  "scan_code",
  "plate_chassis",
  "select_plate",
  "part_items",
  "os_category",
  "os_appointment",
  "change_operation",
  "intro",
  "conclusion",
  "preview",
]);
const LgpdClassification = z.enum([
  "PII_ART5",
  "SENSITIVE_ART11",
  "OPERATIONAL_SECRET",
]);
const TemplateOptionDef: z.ZodType<TemplateOptionDef> = z
  .object({
    code: z.string(),
    label: z.string(),
    attention: z.boolean().optional().default(false),
    next_item_code: z.string().optional(),
    source_key: z.string().optional(),
  })
  .passthrough();
const TemplateAppointmentDef: z.ZodType<TemplateAppointmentDef> = z
  .object({
    code: z.string(),
    label: z.string(),
    critical: z.boolean().optional().default(false),
    source_key: z.string().optional(),
  })
  .passthrough();
const TemplateItemConfig: z.ZodType<TemplateItemConfig> = z
  .object({
    min_length: z.number().int().gte(0),
    max_length: z.number().int().gte(1),
    block_past_date: z.boolean(),
    limit_days: z.number().int().gte(0),
    media_limit: z.number().int().gte(1).lte(5),
    media_min: z.number().int().gte(1).lte(5),
    photo_guide: z.string(),
    guide_image_url: z.string(),
    rating_format: z.string(),
    rating_left_label: z.string(),
    rating_right_label: z.string(),
    link_label: z.string(),
    link_url: z.string(),
    use_as_block: z.boolean(),
    fixed_category_code: z.string(),
    resolution: z.boolean(),
    asset_ref_item_code: z.string(),
    appointments: z.array(TemplateAppointmentDef),
    allow_dynamic_appointments: z.boolean(),
    note_required_on_nok: z.boolean(),
    description_enabled: z.boolean(),
    part_list_code: z.string(),
    part_search: z.boolean(),
  })
  .partial()
  .passthrough();
const TemplateItemDef: z.ZodType<TemplateItemDef> = z
  .object({
    code: z.string(),
    label: z.string(),
    type: ItemType,
    required: z.boolean().optional().default(true),
    severity: Severity.optional(),
    nc_category_code: z.string().optional(),
    photo_required_on_nok: z.boolean().optional().default(false),
    blocks_vehicle_on_nok: z.boolean().optional().default(false),
    confidential: z.boolean().optional(),
    classification: LgpdClassification.optional(),
    help_text: z.string().max(250).optional(),
    options: z.array(TemplateOptionDef).optional(),
    next_item_code: z.string().optional(),
    update_custom_field_code: z.string().optional(),
    config: TemplateItemConfig.optional(),
    source_key: z.string().optional(),
  })
  .passthrough();
const TemplateSectionDef: z.ZodType<TemplateSectionDef> = z
  .object({
    code: z.string(),
    label: z.string(),
    items: z.array(TemplateItemDef),
  })
  .passthrough();
const TemplateTimePeriod: z.ZodType<TemplateTimePeriod> = z
  .object({
    week_day: z.string(),
    hours: z.array(
      z
        .object({
          from: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/),
          to: z.string().regex(/^[0-2][0-9]:[0-5][0-9]$/),
        })
        .passthrough()
    ),
  })
  .passthrough();
const TemplateHeaderFieldDef: z.ZodType<TemplateHeaderFieldDef> = z
  .object({
    code: z.string(),
    label: z.string(),
    choice_list: z.boolean().optional().default(false),
    required: z.boolean().optional().default(true),
    options: z.array(z.string()).optional(),
  })
  .passthrough();
const TemplateSettings: z.ZodType<TemplateSettings> = z
  .object({
    description: z.string(),
    usage: z.string(),
    asset_kinds: z.array(z.string()),
    split_by_plates: z.boolean(),
    only_online: z.boolean(),
    time_restriction_enabled: z.boolean(),
    time_periods: z.array(TemplateTimePeriod),
    header_fields: z.array(TemplateHeaderFieldDef),
    presentation: z.string(),
    require_final_signature: z.boolean(),
    source_system: z.string(),
    source_form_id: z.string(),
    source_version: z.number().int(),
  })
  .partial()
  .passthrough();
const TemplateSchema: z.ZodType<TemplateSchema> = z
  .object({
    sections: z.array(TemplateSectionDef).min(1),
    settings: TemplateSettings.optional(),
  })
  .passthrough();
const TemplateVersion: z.ZodType<TemplateVersion> = z
  .object({
    id: z.string().uuid(),
    template_id: z.string().uuid(),
    version: z.number().int(),
    status: TemplateVersionStatus,
    schema: TemplateSchema,
    published_at: z.string().datetime({ offset: true }).nullish(),
    published_by: z.string().uuid().nullish(),
    superseded_at: z.string().datetime({ offset: true }).nullish(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const TemplateVersionList: z.ZodType<TemplateVersionList> = z
  .object({ items: z.array(TemplateVersion) })
  .passthrough();
const NCCategory: z.ZodType<NCCategory> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    code: z.string(),
    label: z.string(),
    group: z.string().nullish(),
  })
  .passthrough();
const NCCategoryList: z.ZodType<NCCategoryList> = z
  .object({ items: z.array(NCCategory) })
  .passthrough();
const ReferenceTemplate: z.ZodType<ReferenceTemplate> = z
  .object({ template: Template, versions: z.array(TemplateVersion) })
  .passthrough();
const ReferenceDelta: z.ZodType<ReferenceDelta> = z
  .object({
    cursor: z.string(),
    units: z.array(Unit),
    vehicles: z.array(Vehicle),
    templates: z.array(ReferenceTemplate),
    nc_categories: z.array(NCCategory),
    access: AccessProjection.optional(),
  })
  .passthrough();
const VehicleRole = z.enum(["primary", "trailer"]);
const SyncVehicle: z.ZodType<SyncVehicle> = z
  .object({ vehicle_id: z.string().uuid(), role: VehicleRole })
  .passthrough();
const GeoPoint: z.ZodType<GeoPoint> = z
  .object({ lat: z.number(), lng: z.number() })
  .passthrough();
const Answer = z.enum(["ok", "nok", "na"]);
const SyncItem: z.ZodType<SyncItem> = z
  .object({
    section_code: z.string(),
    item_code: z.string(),
    answer: Answer,
    value_number: z.number().nullish(),
    value_text: z.string().nullish(),
    value_options: z.array(z.string()).optional(),
    value_json: z.object({}).partial().passthrough().optional(),
    confidential: z.boolean().optional(),
    classification: LgpdClassification.optional(),
  })
  .passthrough();
const SyncPhoto: z.ZodType<SyncPhoto> = z
  .object({
    client_photo_id: z.string().uuid(),
    item_code: z.string().nullish(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.number().int().lte(52428800),
    content_type: PhotoContentType,
    taken_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const SyncSignature: z.ZodType<SyncSignature> = z
  .object({
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.number().int().lte(2097152),
    content_type: z.literal("image/png"),
  })
  .passthrough();
const SyncChecklist: z.ZodType<SyncChecklist> = z
  .object({
    client_id: z.string().uuid(),
    template_version_id: z.string().uuid(),
    vehicles: z.array(SyncVehicle).min(1),
    started_at: z.string().datetime({ offset: true }),
    completed_at: z.string().datetime({ offset: true }),
    geo_start: GeoPoint.optional(),
    geo_end: GeoPoint.optional(),
    odometer_km: z.number().int().nullish(),
    items: z.array(SyncItem),
    photos: z.array(SyncPhoto).optional(),
    signature: SyncSignature.optional(),
    header_values: z.record(z.string()).optional(),
    payload_hash: z.string().regex(/^[0-9a-f]{64}$/),
  })
  .passthrough();
const SyncBatchRequest: z.ZodType<SyncBatchRequest> = z
  .object({
    client_batch_id: z.string().uuid(),
    device_id: z.string().uuid(),
    checklists: z.array(SyncChecklist).max(20),
  })
  .passthrough();
const SyncAccepted: z.ZodType<SyncAccepted> = z
  .object({
    client_id: z.string().uuid(),
    id: z.string().uuid(),
    result: ChecklistResult,
  })
  .passthrough();
const SyncRejected: z.ZodType<SyncRejected> = z
  .object({
    client_id: z.string().uuid(),
    code: z.string(),
    message: z.string(),
  })
  .passthrough();
const SyncBatchResult: z.ZodType<SyncBatchResult> = z
  .object({ accepted: z.array(SyncAccepted), rejected: z.array(SyncRejected) })
  .passthrough();
const PhotoPresignItem: z.ZodType<PhotoPresignItem> = PhotoRequest.and(
  z.object({ client_photo_id: z.string().uuid() }).partial().passthrough()
);
const PhotoPresignRequest: z.ZodType<PhotoPresignRequest> = z
  .object({ photos: z.array(PhotoPresignItem).min(1) })
  .passthrough();
const PhotoPresignResponse: z.ZodType<PhotoPresignResponse> = z
  .object({ uploads: z.array(PresignedUpload) })
  .passthrough();
const PhotoConfirmRequest = z
  .object({ object_keys: z.array(z.string()).min(1) })
  .passthrough();
const ChecklistPage: z.ZodType<ChecklistPage> = z
  .object({
    items: z.array(ChecklistSummary),
    next_cursor: z.string().nullish(),
  })
  .passthrough();
const ChecklistSeriesPoint: z.ZodType<ChecklistSeriesPoint> = z
  .object({
    bucket_start: z.string().datetime({ offset: true }),
    count: z.number().int(),
    nok_count: z.number().int().optional(),
  })
  .passthrough();
const ChecklistSeries: z.ZodType<ChecklistSeries> = z
  .object({ bucket: z.string(), points: z.array(ChecklistSeriesPoint) })
  .passthrough();
const ChecklistVehicle: z.ZodType<ChecklistVehicle> = z
  .object({
    vehicle_id: z.string().uuid(),
    role: VehicleRole,
    plate: z.string().optional(),
    fleet_number: z.string().nullish(),
  })
  .passthrough();
const PhotoStatus = z.enum(["pending", "uploaded"]);
const ChecklistPhoto: z.ZodType<ChecklistPhoto> = z
  .object({
    id: z.string().uuid(),
    checklist_id: z.string().uuid(),
    item_code: z.string().nullish(),
    object_key: z.string(),
    sha256: z.string(),
    bytes: z.number().int(),
    content_type: PhotoContentType,
    status: PhotoStatus,
    taken_at: z.string().datetime({ offset: true }).nullish(),
    lat: z.number().nullish(),
    lng: z.number().nullish(),
    url: z.string().url().optional(),
  })
  .passthrough();
const ChecklistItem: z.ZodType<ChecklistItem> = z
  .object({
    section_code: z.string(),
    item_code: z.string(),
    answer: Answer,
    value_number: z.number().nullish(),
    value_text: z.string().nullish(),
    value_options: z.array(z.string()).optional(),
    value_json: z.object({}).partial().passthrough().optional(),
    severity: Severity.optional(),
    confidential: z.boolean().optional(),
    classification: LgpdClassification.optional(),
    masked: z.boolean().optional(),
    value_sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    photos: z.array(ChecklistPhoto).optional(),
  })
  .passthrough();
const HiddenMedia: z.ZodType<HiddenMedia> = z
  .object({
    item_code: z.string(),
    section_code: z.string().optional(),
    count: z.number().int().gte(1),
  })
  .passthrough();
const NCStatus = z.enum(["open", "in_progress", "resolved", "dismissed"]);
const Nonconformity: z.ZodType<Nonconformity> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    unit_id: z.string().uuid().nullish(),
    checklist_id: z.string().uuid(),
    vehicle_id: z.string().uuid(),
    item_code: z.string(),
    item_label: z.string().optional(),
    nc_category_id: z.string().uuid().nullish(),
    nc_category_code: z.string().optional(),
    severity: Severity,
    status: NCStatus,
    work_order_id: z.string().uuid().nullish(),
    resolved_at: z.string().datetime({ offset: true }).nullish(),
    resolved_by: z.string().uuid().nullish(),
    note: z.string().nullish(),
    vehicle_plate: z.string().optional(),
    unit_name: z.string().optional(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const ChecklistDetail: z.ZodType<ChecklistDetail> = z
  .object({
    checklist: ChecklistSummary.and(
      z
        .object({
          geo_start: GeoPoint,
          geo_end: GeoPoint,
          days_since_prev: z.number().int().nullable(),
          payload_hash: z.string(),
          signature_url: z.string().url(),
          header_values: z.record(z.string()),
          service_order_codes: z.array(z.string()),
        })
        .partial()
        .passthrough()
    ),
    template_schema: TemplateSchema.optional(),
    vehicles: z.array(ChecklistVehicle),
    items: z.array(ChecklistItem),
    photos: z.array(ChecklistPhoto),
    hidden_media: z.array(HiddenMedia).optional(),
    nonconformities: z.array(Nonconformity),
  })
  .passthrough();
const RevealInput = z
  .object({ justification: z.string().min(10).max(500) })
  .passthrough();
const RevealResult: z.ZodType<RevealResult> = z
  .object({
    value_text: z.string().nullish(),
    value_number: z.number().nullish(),
    classification: LgpdClassification,
    value_sha256: z.string().optional(),
    photos: z.array(ChecklistPhoto).optional(),
    revealed_at: z.string().datetime({ offset: true }),
    expires_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const ConfidentialReveal: z.ZodType<ConfidentialReveal> = z
  .object({
    id: z.string().uuid(),
    checklist_id: z.string().uuid(),
    item_code: z.string(),
    classification: LgpdClassification,
    actor_user_id: z.string().uuid(),
    justification: z.string().optional(),
    value_sha256: z.string().optional(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const NonconformityPage: z.ZodType<NonconformityPage> = z
  .object({ items: z.array(Nonconformity), next_cursor: z.string().nullish() })
  .passthrough();
const NCPatch = z
  .object({
    status: z.enum(["resolved", "dismissed"]),
    note: z.string().optional(),
  })
  .passthrough();
const WorkOrderInput = z
  .object({ title: z.string(), note: z.string().optional() })
  .passthrough();
const WorkOrderStatus = z.enum(["open", "in_progress", "done", "cancelled"]);
const WorkOrder: z.ZodType<WorkOrder> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    unit_id: z.string().uuid().nullish(),
    vehicle_id: z.string().uuid(),
    source_nc_id: z.string().uuid().nullish(),
    status: WorkOrderStatus,
    title: z.string(),
    note: z.string().nullish(),
    created_by: z.string().uuid().nullish(),
    done_at: z.string().datetime({ offset: true }).nullish(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const TodaySummary: z.ZodType<TodaySummary> = z
  .object({
    checklists_today: z.number().int(),
    expected: z.number().int(),
    rejected_today: z.number().int(),
    critical_nc_open: z.number().int(),
    vehicles_blocked: z.number().int(),
    vehicles_overdue: z.number().int(),
  })
  .passthrough();
const TodayAction = z.enum([
  "open_checklist",
  "create_work_order",
  "block",
  "unblock",
]);
const AttentionItem: z.ZodType<AttentionItem> = z
  .object({
    vehicle: Vehicle,
    open_nc_checklist_id: z.string().uuid().nullish(),
    health_score: z.number().int().gte(0).lte(100),
    reason: z.string(),
    actions: z.array(TodayAction),
  })
  .passthrough();
const RecentChecklist: z.ZodType<RecentChecklist> = z
  .object({
    id: z.string().uuid(),
    vehicle_plate: z.string(),
    unit_name: z.string(),
    inspector_name: z.string().nullish(),
    result: ChecklistResult,
    completed_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const AlertSubjectType = z.enum(["vehicle", "unit", "category"]);
const AlertStatus = z.enum(["triggered", "acknowledged", "resolved"]);
const AlertExplanation: z.ZodType<AlertExplanation> = z
  .object({
    observed: z.number(),
    baseline: z.number(),
    window: z.string(),
    threshold: z.number(),
  })
  .partial()
  .passthrough();
const Alert: z.ZodType<Alert> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    rule_id: z.string().uuid().nullish(),
    rule_name: z.string().optional(),
    unit_id: z.string().uuid().nullish(),
    subject_type: AlertSubjectType,
    subject_id: z.string().uuid(),
    subject_label: z.string().optional(),
    severity: Severity,
    status: AlertStatus,
    explanation: AlertExplanation,
    triggered_at: z.string().datetime({ offset: true }),
    acknowledged_by: z.string().uuid().nullish(),
    acknowledged_at: z.string().datetime({ offset: true }).nullish(),
    resolved_at: z.string().datetime({ offset: true }).nullish(),
  })
  .passthrough();
const TodayResponse: z.ZodType<TodayResponse> = z
  .object({
    summary: TodaySummary,
    attention: z.array(AttentionItem),
    recent_checklists: z.array(RecentChecklist),
    alerts_open: z.array(Alert),
    generated_at: z.string().datetime({ offset: true }),
    data_version: z.number().int(),
    freshness_s: z.number(),
  })
  .passthrough();
const DashboardGroupBy = z.enum([
  "unit",
  "inspector",
  "category",
  "vehicle",
  "day",
]);
const WidgetId = z.enum([
  "kpi_total",
  "kpi_approved",
  "kpi_rejected",
  "kpi_nc",
  "kpi_nc_month",
  "kpi_days_between",
  "kpi_nc_index",
  "by_unit",
  "nc_by_type",
  "nc_by_period",
  "result_breakdown",
  "nc_index_by_vehicle",
  "by_inspector",
]);
const DashboardQueryRequest: z.ZodType<DashboardQueryRequest> = z
  .object({
    from: z.string(),
    to: z.string(),
    unit_ids: z.array(z.string().uuid()).optional(),
    group_by: DashboardGroupBy.optional(),
    widgets: z.array(WidgetId).min(1),
  })
  .passthrough();
const FieldError: z.ZodType<FieldError> = z
  .object({ field: z.string(), message: z.string() })
  .passthrough();
const Problem: z.ZodType<Problem> = z
  .object({
    type: z.string(),
    title: z.string(),
    status: z.number().int(),
    detail: z.string().optional(),
    instance: z.string().optional(),
    errors: z.array(FieldError).optional(),
  })
  .passthrough();
const WidgetResult: z.ZodType<WidgetResult> = z
  .object({
    type: z.enum(["kpi", "series", "table"]),
    data: z.object({}).partial().passthrough(),
    error: Problem,
  })
  .partial()
  .passthrough();
const DashboardQueryResponse: z.ZodType<DashboardQueryResponse> = z
  .object({
    results: z.record(WidgetResult),
    generated_at: z.string().datetime({ offset: true }),
    data_version: z.number().int(),
    freshness_s: z.number(),
  })
  .passthrough();
const AlertRuleType = z.enum([
  "no_checklist_days",
  "nc_rate_above_baseline",
  "category_spike",
  "critical_nc",
  "vehicle_blocked",
]);
const NotificationChannel = z.enum(["push", "email", "inapp"]);
const AlertRule: z.ZodType<AlertRule> = z
  .object({
    id: z.string().uuid(),
    tenant_id: z.string().uuid(),
    name: z.string(),
    type: AlertRuleType,
    params: z.object({}).partial().passthrough().optional(),
    channels: z.array(NotificationChannel),
    unit_ids: z.array(z.string().uuid()),
    enabled: z.boolean(),
    created_at: z.string().datetime({ offset: true }),
    updated_at: z.string().datetime({ offset: true }).optional(),
  })
  .passthrough();
const AlertRulePage: z.ZodType<AlertRulePage> = z
  .object({ items: z.array(AlertRule), next_cursor: z.string().nullish() })
  .passthrough();
const AlertRuleInput: z.ZodType<AlertRuleInput> = z
  .object({
    name: z.string(),
    type: AlertRuleType,
    params: z.object({}).partial().passthrough().optional(),
    channels: z.array(NotificationChannel).optional(),
    unit_ids: z.array(z.string().uuid()).optional(),
    enabled: z.boolean().optional().default(true),
  })
  .passthrough();
const AlertRulePatch: z.ZodType<AlertRulePatch> = z
  .object({
    name: z.string(),
    params: z.object({}).partial().passthrough(),
    channels: z.array(NotificationChannel),
    unit_ids: z.array(z.string().uuid()),
    enabled: z.boolean(),
  })
  .partial()
  .passthrough();
const AlertPage: z.ZodType<AlertPage> = z
  .object({ items: z.array(Alert), next_cursor: z.string().nullish() })
  .passthrough();
const NotificationStatus = z.enum(["queued", "sent", "failed", "read"]);
const Notification: z.ZodType<Notification> = z
  .object({
    id: z.string().uuid(),
    channel: NotificationChannel,
    alert_id: z.string().uuid().nullish(),
    payload: z.object({}).partial().passthrough(),
    status: NotificationStatus,
    sent_at: z.string().datetime({ offset: true }).nullish(),
    read_at: z.string().datetime({ offset: true }).nullish(),
    created_at: z.string().datetime({ offset: true }),
  })
  .passthrough();
const NotificationPage: z.ZodType<NotificationPage> = z
  .object({ items: z.array(Notification), next_cursor: z.string().nullish() })
  .passthrough();
const RUMSample = z
  .object({
    route: z.string(),
    lcp_ms: z.number().int().optional(),
    inp_ms: z.number().int().optional(),
    cls: z.number().optional(),
    ua: z.string().optional(),
  })
  .passthrough();
const DemoLiveRequest = z
  .object({
    rate_per_min: z.number().int().gte(1).lte(120),
    duration_min: z.number().int().gte(1).lte(60),
  })
  .passthrough();
const AuthClient = z.enum(["web", "mobile"]);

export const schemas = {
  HealthStatus,
  DeviceInput,
  LoginRequest,
  User,
  LoginResponse,
  RefreshRequest,
  TokenPair,
  ForgotRequest,
  ResetRequest,
  ScopeType,
  MembershipRole,
  MembershipInput,
  InviteInfo,
  AcceptInviteRequest,
  TenantSSORoleMapping,
  TenantSSOConfigView,
  TenantSSOConfigInput,
  Branding,
  TenantSummary,
  TenantSettings,
  Tenant,
  Unit,
  Membership,
  Bootstrap,
  Device,
  ChecklistResult,
  ChecklistSummary,
  MeExport,
  AuditEntry,
  AuditLogPage,
  TenantInput,
  TenantPatch,
  PhotoContentType,
  PhotoRequest,
  PresignedUpload,
  UnitPage,
  UnitInput,
  UnitPatch,
  VehicleKind,
  VehicleStatus,
  Vehicle,
  VehiclePage,
  VehicleInput,
  VehiclePatch,
  VehicleBlockRequest,
  HealthComponent,
  VehicleHealth,
  Severity,
  TimelineEvent,
  VehicleTimelinePage,
  UserWithMemberships,
  UserPage,
  InviteUserRequest,
  InviteUserResult,
  SetMembershipsRequest,
  DriverProfileInput,
  TemplateKind,
  TemplateStatus,
  Template,
  TemplatePage,
  TemplateInput,
  AccessToggle,
  AccessCatalog,
  AccessProjection,
  AccessPolicyDocument,
  AccessChange,
  AccessPolicyVersion,
  AccessPolicyDraft,
  AccessPolicyState,
  AccessPolicyDraftInput,
  AccessPolicyPublishInput,
  AccessPolicyVersionList,
  TemplateRename,
  UserTemplateAccess,
  TemplateVersionStatus,
  ItemType,
  LgpdClassification,
  TemplateOptionDef,
  TemplateAppointmentDef,
  TemplateItemConfig,
  TemplateItemDef,
  TemplateSectionDef,
  TemplateTimePeriod,
  TemplateHeaderFieldDef,
  TemplateSettings,
  TemplateSchema,
  TemplateVersion,
  TemplateVersionList,
  NCCategory,
  NCCategoryList,
  ReferenceTemplate,
  ReferenceDelta,
  VehicleRole,
  SyncVehicle,
  GeoPoint,
  Answer,
  SyncItem,
  SyncPhoto,
  SyncSignature,
  SyncChecklist,
  SyncBatchRequest,
  SyncAccepted,
  SyncRejected,
  SyncBatchResult,
  PhotoPresignItem,
  PhotoPresignRequest,
  PhotoPresignResponse,
  PhotoConfirmRequest,
  ChecklistPage,
  ChecklistSeriesPoint,
  ChecklistSeries,
  ChecklistVehicle,
  PhotoStatus,
  ChecklistPhoto,
  ChecklistItem,
  HiddenMedia,
  NCStatus,
  Nonconformity,
  ChecklistDetail,
  RevealInput,
  RevealResult,
  ConfidentialReveal,
  NonconformityPage,
  NCPatch,
  WorkOrderInput,
  WorkOrderStatus,
  WorkOrder,
  TodaySummary,
  TodayAction,
  AttentionItem,
  RecentChecklist,
  AlertSubjectType,
  AlertStatus,
  AlertExplanation,
  Alert,
  TodayResponse,
  DashboardGroupBy,
  WidgetId,
  DashboardQueryRequest,
  FieldError,
  Problem,
  WidgetResult,
  DashboardQueryResponse,
  AlertRuleType,
  NotificationChannel,
  AlertRule,
  AlertRulePage,
  AlertRuleInput,
  AlertRulePatch,
  AlertPage,
  NotificationStatus,
  Notification,
  NotificationPage,
  RUMSample,
  DemoLiveRequest,
  AuthClient,
};

const endpoints = makeApi([
  {
    method: "get",
    path: "/access/catalog",
    alias: "getAccessCatalog",
    requestFormat: "json",
    response: AccessCatalog,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/access/policy",
    alias: "getAccessPolicy",
    requestFormat: "json",
    response: AccessPolicyState,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "put",
    path: "/access/policy/draft",
    alias: "putAccessPolicyDraft",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: AccessPolicyDraftInput,
      },
    ],
    response: AccessPolicyState,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `O rascunho foi alterado por outra pessoa`,
        schema: z.void(),
      },
      {
        status: 422,
        description: `Entidade não processável (ex.: justificativa ausente/curta)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "delete",
    path: "/access/policy/draft",
    alias: "deleteAccessPolicyDraft",
    requestFormat: "json",
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/access/policy/draft/publish",
    alias: "publishAccessPolicyDraft",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: AccessPolicyPublishInput,
      },
    ],
    response: AccessPolicyState,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `O rascunho foi alterado por outra pessoa`,
        schema: z.void(),
      },
      {
        status: 422,
        description: `Entidade não processável (ex.: justificativa ausente/curta)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/access/policy/versions",
    alias: "listAccessPolicyVersions",
    requestFormat: "json",
    response: AccessPolicyVersionList,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/access/policy/versions/:v",
    alias: "getAccessPolicyVersion",
    requestFormat: "json",
    parameters: [
      {
        name: "v",
        type: "Path",
        schema: z.number().int().gte(1),
      },
    ],
    response: AccessPolicyVersion,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/access/policy/versions/:v/restore",
    alias: "restoreAccessPolicyVersion",
    requestFormat: "json",
    parameters: [
      {
        name: "v",
        type: "Path",
        schema: z.number().int().gte(1),
      },
    ],
    response: AccessPolicyState,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/alert-rules",
    alias: "listAlertRules",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: AlertRulePage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/alert-rules",
    alias: "createAlertRule",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: AlertRuleInput,
      },
    ],
    response: AlertRule,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/alert-rules/:id",
    alias: "getAlertRule",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: AlertRule,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/alert-rules/:id",
    alias: "updateAlertRule",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: AlertRulePatch,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: AlertRule,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "delete",
    path: "/alert-rules/:id",
    alias: "deleteAlertRule",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/alerts",
    alias: "listAlerts",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "status",
        type: "Query",
        schema: z.enum(["triggered", "acknowledged", "resolved"]).optional(),
      },
      {
        name: "severity",
        type: "Query",
        schema: z.enum(["low", "medium", "high", "critical"]).optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: AlertPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/alerts/:id/ack",
    alias: "ackAlert",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Alert,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Transição de estado inválida`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/alerts/:id/resolve",
    alias: "resolveAlert",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Alert,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Transição de estado inválida`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/audit-log",
    alias: "listAuditLog",
    requestFormat: "json",
    parameters: [
      {
        name: "actor_user_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "action",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: AuditLogPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/auth/entra/callback",
    alias: "entraCallback",
    requestFormat: "json",
    parameters: [
      {
        name: "code",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "state",
        type: "Query",
        schema: z.string().optional(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 302,
        description: `Redirect para o app com sessão iniciada`,
        schema: z.void(),
      },
      {
        status: 501,
        description: `Não implementado na fase A`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/auth/entra/start",
    alias: "entraStart",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 302,
        description: `Redirect para o autorizador do Entra ID`,
        schema: z.void(),
      },
      {
        status: 501,
        description: `Não implementado na fase A`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/forgot",
    alias: "forgotPassword",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: z.object({ email: z.string().email() }).passthrough(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 429,
        description: `Rate limit excedido (headers RateLimit-* e Retry-After)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/auth/invite/:token",
    alias: "getInvite",
    requestFormat: "json",
    parameters: [
      {
        name: "token",
        type: "Path",
        schema: z.string(),
      },
    ],
    response: InviteInfo,
    errors: [
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 410,
        description: `Token expirado ou já usado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/invite/:token",
    alias: "acceptInvite",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: AcceptInviteRequest,
      },
      {
        name: "token",
        type: "Path",
        schema: z.string(),
      },
    ],
    response: LoginResponse,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 410,
        description: `Token expirado ou já usado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/login",
    alias: "login",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: LoginRequest,
      },
      {
        name: "client",
        type: "Query",
        schema: z.enum(["web", "mobile"]).optional().default("web"),
      },
    ],
    response: LoginResponse,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 429,
        description: `Rate limit excedido (headers RateLimit-* e Retry-After)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/logout",
    alias: "logout",
    requestFormat: "json",
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/refresh",
    alias: "refresh",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: RefreshRequest,
      },
    ],
    response: TokenPair,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/auth/reset",
    alias: "resetPassword",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: ResetRequest,
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 410,
        description: `Token expirado ou já usado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/bootstrap",
    alias: "bootstrap",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: Bootstrap,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/checklists",
    alias: "listChecklists",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "vehicle_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "inspector_user_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "result",
        type: "Query",
        schema: z
          .enum(["approved", "approved_with_restrictions", "rejected"])
          .optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "template_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "attention",
        type: "Query",
        schema: z.boolean().optional(),
      },
      {
        name: "origin",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "item_code",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "answer_contains",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "answer_not_contains",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: ChecklistPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/checklists/:id",
    alias: "getChecklist",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: ChecklistDetail,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/checklists/:id/items/:itemCode/reveal",
    alias: "revealConfidentialItem",
    description: `Serve questão sigilosa pela linha de resposta ou pelo formulário (questão só de foto,
vídeo, anexo ou assinatura não tem linha). Devolve o valor, quando existe, e os arquivos
enviados da questão com endereço assinado que vale 5 minutos. A revelação fica na trilha
com a justificativa, a quantidade de arquivos e o sha256 de cada um. Questão que não é
sigilosa, ou sigilosa sem valor e sem arquivo, responde 404. Resposta com Cache-Control: no-store.
`,
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: z
          .object({ justification: z.string().min(10).max(500) })
          .passthrough(),
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
      {
        name: "itemCode",
        type: "Path",
        schema: z.string(),
      },
    ],
    response: RevealResult,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 422,
        description: `Entidade não processável (ex.: justificativa ausente/curta)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/checklists/:id/pdf",
    alias: "getChecklistPDF",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/checklists/:id/reveals",
    alias: "listChecklistReveals",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.object({ items: z.array(ConfidentialReveal) }).passthrough(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/checklists/series",
    alias: "getChecklistSeries",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "template_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "vehicle_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "inspector_user_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "result",
        type: "Query",
        schema: z
          .enum(["approved", "approved_with_restrictions", "rejected"])
          .optional(),
      },
      {
        name: "attention",
        type: "Query",
        schema: z.boolean().optional(),
      },
      {
        name: "origin",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "item_code",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "answer_contains",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "answer_not_contains",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }),
      },
      {
        name: "bucket",
        type: "Query",
        schema: z.string().optional(),
      },
    ],
    response: ChecklistSeries,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/dashboards/:id/query",
    alias: "queryDashboard",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: DashboardQueryRequest,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: DashboardQueryResponse,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/demo/live",
    alias: "demoLive",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: DemoLiveRequest,
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/demo/seed",
    alias: "demoSeed",
    requestFormat: "json",
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/devices",
    alias: "registerDevice",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: DeviceInput,
      },
    ],
    response: Device,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/export/checklists.csv",
    alias: "exportChecklistsCSV",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "vehicle_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "result",
        type: "Query",
        schema: z
          .enum(["approved", "approved_with_restrictions", "rejected"])
          .optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/export/checklists.xlsx",
    alias: "exportChecklistsXLSX",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "vehicle_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "result",
        type: "Query",
        schema: z
          .enum(["approved", "approved_with_restrictions", "rejected"])
          .optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/healthz",
    alias: "healthz",
    requestFormat: "json",
    response: z.object({ status: z.string() }).passthrough(),
  },
  {
    method: "get",
    path: "/me/access",
    alias: "getMyAccess",
    requestFormat: "json",
    response: AccessProjection,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/me/export",
    alias: "exportMe",
    requestFormat: "json",
    response: MeExport,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/nc-categories",
    alias: "listNCCategories",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: NCCategoryList,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/nonconformities",
    alias: "listNonconformities",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "status",
        type: "Query",
        schema: z
          .enum(["open", "in_progress", "resolved", "dismissed"])
          .optional(),
      },
      {
        name: "severity",
        type: "Query",
        schema: z.enum(["low", "medium", "high", "critical"]).optional(),
      },
      {
        name: "vehicle_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "nc_category_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "from",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "to",
        type: "Query",
        schema: z.string().datetime({ offset: true }).optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: NonconformityPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/nonconformities/:id",
    alias: "getNonconformity",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Nonconformity,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/nonconformities/:id",
    alias: "updateNonconformity",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: NCPatch,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Nonconformity,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Transição de estado inválida`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/nonconformities/:id/work-order",
    alias: "createWorkOrderFromNC",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: WorkOrderInput,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: WorkOrder,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `NC já possui OS ou não está aberta`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/notifications",
    alias: "listNotifications",
    requestFormat: "json",
    parameters: [
      {
        name: "status",
        type: "Query",
        schema: z.enum(["queued", "sent", "failed", "read"]).optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: NotificationPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/notifications/:id/read",
    alias: "markNotificationRead",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/photos/confirm",
    alias: "confirmPhotos",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: PhotoConfirmRequest,
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/photos/presign",
    alias: "presignPhotos",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: PhotoPresignRequest,
      },
    ],
    response: PhotoPresignResponse,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 429,
        description: `Rate limit excedido (headers RateLimit-* e Retry-After)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/rum",
    alias: "ingestRUM",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: RUMSample,
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/stream",
    alias: "stream",
    description: `Declarado como text/event-stream; implementado fora do strict handler. Eventos: metrics.updated, checklist.accepted, alert.triggered, vehicle.state.`,
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "Last-Event-ID",
        type: "Header",
        schema: z.string().optional(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/sync/batches",
    alias: "ingestSyncBatch",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: SyncBatchRequest,
      },
    ],
    response: SyncBatchResult,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 429,
        description: `Rate limit excedido (headers RateLimit-* e Retry-After)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/sync/reference",
    alias: "syncReference",
    requestFormat: "json",
    parameters: [
      {
        name: "since",
        type: "Query",
        schema: z.string().optional(),
      },
    ],
    response: ReferenceDelta,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/templates",
    alias: "listTemplates",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "status",
        type: "Query",
        schema: z.enum(["active", "archived"]).optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: TemplatePage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/templates",
    alias: "createTemplate",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: TemplateInput,
      },
    ],
    response: Template,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/templates/:id",
    alias: "getTemplate",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Template,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/templates/:id",
    alias: "renameTemplate",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: z.object({ name: z.string() }).passthrough(),
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Template,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/templates/:id/archive",
    alias: "archiveTemplate",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Template,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/templates/:id/versions",
    alias: "listTemplateVersions",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: TemplateVersionList,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/templates/:id/versions",
    alias: "createTemplateVersion",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: TemplateVersion,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Já existe uma versão draft`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/templates/:id/versions/:v",
    alias: "updateTemplateVersionSchema",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: TemplateSchema,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
      {
        name: "v",
        type: "Path",
        schema: z.number().int().gte(1),
      },
    ],
    response: TemplateVersion,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Versão não está em draft`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/templates/:id/versions/:v/publish",
    alias: "publishTemplateVersion",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
      {
        name: "v",
        type: "Path",
        schema: z.number().int().gte(1),
      },
    ],
    response: TemplateVersion,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Versão não está em draft`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/tenant",
    alias: "getTenant",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: Tenant,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/tenant",
    alias: "updateTenant",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: TenantPatch,
      },
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: Tenant,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/tenant/logo/presign",
    alias: "presignTenantLogo",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: PhotoRequest,
      },
    ],
    response: PresignedUpload,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/tenant/sso",
    alias: "getTenantSSO",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: TenantSSOConfigView,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "put",
    path: "/tenant/sso",
    alias: "putTenantSSO",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: TenantSSOConfigInput,
      },
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: TenantSSOConfigView,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 422,
        description: `Entidade não processável (ex.: justificativa ausente/curta)`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/tenants",
    alias: "createTenant",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: TenantInput,
      },
    ],
    response: Tenant,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Conflito de estado ou unicidade`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/today",
    alias: "getToday",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
    ],
    response: TodayResponse,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/units",
    alias: "listUnits",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: UnitPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/units",
    alias: "createUnit",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: UnitInput,
      },
    ],
    response: Unit,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Conflito de estado ou unicidade`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/units/:id",
    alias: "updateUnit",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: UnitPatch,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Unit,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/users",
    alias: "listUsers",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "q",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: UserPage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/users",
    alias: "inviteUser",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: InviteUserRequest,
      },
    ],
    response: InviteUserResult,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "put",
    path: "/users/:id/driver-profile",
    alias: "setDriverProfile",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: DriverProfileInput,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "put",
    path: "/users/:id/memberships",
    alias: "setMemberships",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: SetMembershipsRequest,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: UserWithMemberships,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/users/:id/suspend",
    alias: "suspendUserInTenant",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: z.void(),
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/users/:id/template-access",
    alias: "getUserTemplateAccess",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: UserTemplateAccess,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "put",
    path: "/users/:id/template-access",
    alias: "setUserTemplateAccess",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: UserTemplateAccess,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: UserTemplateAccess,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/vehicles",
    alias: "listVehicles",
    requestFormat: "json",
    parameters: [
      {
        name: "tenant",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "unit_id",
        type: "Query",
        schema: z.string().uuid().optional(),
      },
      {
        name: "status",
        type: "Query",
        schema: z
          .enum(["active", "blocked", "maintenance", "inactive"])
          .optional(),
      },
      {
        name: "overdue",
        type: "Query",
        schema: z.boolean().optional(),
      },
      {
        name: "q",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: VehiclePage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/vehicles",
    alias: "createVehicle",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: VehicleInput,
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 409,
        description: `Conflito de estado ou unicidade`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/vehicles/:id",
    alias: "getVehicle",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "patch",
    path: "/vehicles/:id",
    alias: "updateVehicle",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: VehiclePatch,
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 400,
        description: `Entrada inválida (validation_failed)`,
        schema: z.void(),
      },
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/vehicles/:id/block",
    alias: "blockVehicle",
    requestFormat: "json",
    parameters: [
      {
        name: "body",
        type: "Body",
        schema: z.object({ reason: z.string() }).partial().passthrough(),
      },
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/vehicles/:id/health",
    alias: "getVehicleHealth",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: VehicleHealth,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/vehicles/:id/qr/rotate",
    alias: "rotateVehicleQR",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/vehicles/:id/timeline",
    alias: "getVehicleTimeline",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
      {
        name: "cursor",
        type: "Query",
        schema: z.string().optional(),
      },
      {
        name: "limit",
        type: "Query",
        schema: z.number().int().gte(1).lte(200).optional().default(50),
      },
    ],
    response: VehicleTimelinePage,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "post",
    path: "/vehicles/:id/unblock",
    alias: "unblockVehicle",
    requestFormat: "json",
    parameters: [
      {
        name: "id",
        type: "Path",
        schema: z.string().uuid(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 403,
        description: `Sem permissão para o recurso/escopo`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
  {
    method: "get",
    path: "/vehicles/qr/:code",
    alias: "getVehicleByQR",
    requestFormat: "json",
    parameters: [
      {
        name: "code",
        type: "Path",
        schema: z.string(),
      },
    ],
    response: Vehicle,
    errors: [
      {
        status: 401,
        description: `Não autenticado`,
        schema: z.void(),
      },
      {
        status: 404,
        description: `Recurso inexistente ou fora do escopo do tenant`,
        schema: z.void(),
      },
    ],
  },
]);

export const api = new Zodios(endpoints);

export function createApiClient(baseUrl: string, options?: ZodiosOptions) {
  return new Zodios(baseUrl, endpoints, options);
}
