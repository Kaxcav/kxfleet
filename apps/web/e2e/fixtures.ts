import type { Page } from "@playwright/test";
import type { components } from "contracts/gen/ts/types";

type Vehicle = components["schemas"]["Vehicle"];
type Nonconformity = components["schemas"]["Nonconformity"];
type Alert = components["schemas"]["Alert"];
type AlertRule = components["schemas"]["AlertRule"];

export const tenantTransnorte = { id: "tenant-transnorte", slug: "transnorte", name: "Transnorte", branding: { name: "Transnorte", primary_oklch: "oklch(0.58 0.16 250)", primary_dark_oklch: "oklch(0.78 0.14 250)" } };
export const tenantLogsul = { id: "tenant-logsul", slug: "logsul", name: "LogSul", branding: { name: "LogSul", primary_oklch: "oklch(0.55 0.16 150)", primary_dark_oklch: "oklch(0.78 0.14 150)" } };

export function bootstrap(tenant = tenantTransnorte) {
  return {
    user: { id: "user-1", email: "admin@hypercloud.demo", name: "Admin Hypercloud", status: "active", created_at: "2026-11-04T00:00:00Z" },
    csrf_token: "csrf-e2e", tenants: [tenantTransnorte, tenantLogsul], active_tenant: { ...tenant, partner_id: "partner-1", status: "active", settings: { timezone: "America/Sao_Paulo", retention_days: 730, checklist_cadence_days: 1 }, created_at: "2026-11-04T00:00:00Z" },
    units: [
      { id: "unit-sbc", tenant_id: tenant.id, code: "SBC", name: "São Bernardo/SP", timezone: "America/Sao_Paulo", created_at: "2026-11-04T00:00:00Z" },
      { id: "unit-betim", tenant_id: tenant.id, code: "BTG", name: "Betim", timezone: "America/Sao_Paulo", created_at: "2026-11-04T00:00:00Z" },
    ],
    memberships: [
      { id: "m-1", user_id: "user-1", role: "tenant_admin", scope_type: "tenant", scope_id: tenant.id, tenant_id: tenant.id, created_at: "2026-11-01T00:00:00Z" },
    ],
    permissions: ["*", "read:*", "nc:manage", "work_orders:manage", "alerts:manage", "vehicles:block", "vehicles:unblock"], data_version: 1,
  };
}

const vehicle: Vehicle = { id: "vehicle-e2e", tenant_id: "tenant-transnorte", unit_id: "unit-sbc", plate: "ABC1D23", kind: "tractor", brand: "Volvo", model: "FH 460", year: 2024, fleet_number: "F-042", status: "active", odometer_km: 412880, qr_code: "kx-vehicle-e2e", metadata: {}, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-04T00:00:00Z" };
const overdueVehicle: Vehicle = { ...vehicle, id: "vehicle-overdue", plate: "OLD1D23", created_at: "2026-10-01T00:00:00Z" };
const logsulVehicle: Vehicle = { ...vehicle, tenant_id: "tenant-logsul", plate: "LOG9B99", model: "VNL 860" };
const checklist = { id: "checklist-e2e", tenant_id: "tenant-transnorte", unit_id: "unit-sbc", template_version_id: "template-v1", inspector_user_id: "user-1", result: "rejected", started_at: "2026-11-05T11:00:00Z", completed_at: "2026-11-05T11:08:00Z", submitted_at: "2026-11-05T11:08:10Z", odometer_km: 412880, vehicle_plate: "ABC1D23", unit_name: "São Bernardo/SP", inspector_name: "Admin Hypercloud" };
const betimChecklist = { ...checklist, id: "checklist-betim", unit_id: "unit-betim", vehicle_plate: "XYZ9K88", unit_name: "Betim" };
const nc: Nonconformity & { completed_at: string } = { id: "nc-e2e", tenant_id: "tenant-transnorte", unit_id: "unit-sbc", checklist_id: "checklist-e2e", completed_at: "2026-11-05T11:08:00Z", vehicle_id: "vehicle-e2e", item_code: "freio_servico", nc_category_id: "cat-freios", nc_category_code: "freios", severity: "critical", status: "open", work_order_id: null, resolved_at: null, resolved_by: null, note: null, vehicle_plate: "ABC1D23", unit_name: "São Bernardo/SP", created_at: "2026-11-05T11:08:00Z" };
const alert: Alert = { id: "alert-e2e", tenant_id: "tenant-transnorte", rule_id: "rule-e2e", rule_name: "Não conformidade crítica de segurança", unit_id: "unit-sbc", subject_type: "vehicle", subject_id: "vehicle-e2e", subject_label: "ABC1D23", severity: "critical", status: "triggered", explanation: { observed: 1, baseline: 0, threshold: 0, window: "hoje" }, triggered_at: "2026-11-05T11:09:00Z", acknowledged_by: null, acknowledged_at: null, resolved_at: null };
const alertBetim: Alert = { ...alert, id: "alert-betim", rule_name: "Alerta de Betim", unit_id: "unit-betim", subject_label: "XYZ9K88" };
const rule: AlertRule = { id: "rule-e2e", tenant_id: "tenant-transnorte", name: "Não conformidade crítica de segurança", type: "critical_nc", params: {}, channels: ["inapp", "push"], unit_ids: [], enabled: true, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-01T00:00:00Z" };
const photo = { id: "photo-e2e", checklist_id: "checklist-e2e", item_code: "freio_servico", object_key: "t/tenant/c/checklist/photo.jpg", sha256: "abc123", bytes: 1024, content_type: "image/jpeg", status: "uploaded", taken_at: "2026-11-05T11:05:00Z", lat: -23.69, lng: -46.56, url: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='360'%3E%3Crect width='100%25' height='100%25' fill='%23444'/%3E%3Ctext x='50%25' y='50%25' fill='white' text-anchor='middle' font-size='32'%3EFreio de servico%3C/text%3E%3C/svg%3E" };
const detail = { checklist: { ...checklist, geo_start: { lat: -23.69, lng: -46.56 }, geo_end: { lat: -23.691, lng: -46.561 }, days_since_prev: 1, payload_hash: "f3a2c19d84507a2f19c2f1e2f2a2f75e2f1a2f19c2f1e2f2a2f75e2f1a2f19", signature_url: photo.url }, vehicles: [{ vehicle_id: vehicle.id, role: "primary", plate: vehicle.plate, fleet_number: vehicle.fleet_number }], items: [{ section_code: "seguranca", item_code: "freio_servico", answer: "nok", value_text: "Pedal baixo", severity: "critical" }, { section_code: "cabine", item_code: "painel", answer: "ok" }], photos: [photo], nonconformities: [nc] };
const logsulDetail = { ...detail, checklist: { ...detail.checklist, tenant_id: "tenant-logsul", vehicle_plate: logsulVehicle.plate, unit_name: "LogSul/RS", payload_hash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", signature_url: undefined }, vehicles: [{ vehicle_id: logsulVehicle.id, role: "primary", plate: logsulVehicle.plate, fleet_number: logsulVehicle.fleet_number }], photos: [], nonconformities: [] };

function dashboardWidget(id: string) {
  const kpis: Record<string, number> = { kpi_total: 312, kpi_approved: 304, kpi_rejected: 4, kpi_nc: 27, kpi_nc_month: 91, kpi_days_between: 1.4, kpi_nc_index: 0.086 };
  if (id in kpis) return { type: "kpi", data: { value: kpis[id] } };
  if (id === "by_unit") return { type: "series", data: { rows: [{ unit_id: "unit-sbc", unit_name: "São Bernardo/SP", total: 312, approved: 304, rejected: 4 }, { unit_id: "unit-betim", unit_name: "Betim", total: 18, approved: 17, rejected: 1 }] } };
  if (id === "result_breakdown") return { type: "series", data: { rows: [{ result: "approved", n: 304 }, { result: "approved_with_restrictions", n: 4 }, { result: "rejected", n: 4 }] } };
  if (id === "nc_by_type") return { type: "series", data: { rows: [{ nc_category_id: "cat-freios", label: "Freios", opened: 12, resolved: 5, critical: 3 }] } };
  if (id === "nc_by_period") return { type: "series", data: { rows: [{ day: "2026-11-04", opened: 8, resolved: 4 }, { day: "2026-11-05", opened: 12, resolved: 5 }] } };
  if (id === "nc_index_by_vehicle") return { type: "table", data: { rows: [{ vehicle_id: "vehicle-e2e", plate: "ABC1D23", total: 10, nc_opened: 3, index: 0.3 }] } };
  return { type: "series", data: { rows: [{ inspector_user_id: "user-1", inspector_name: "Admin Hypercloud", total: 18, approved: 17, rejected: 1 }] } };
}

export async function mockApi(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const optOut = JSON.stringify({ optOut: true, records: {} });
    window.localStorage.setItem("kxfleet:treinamento:v1:tenant-transnorte:user-1", optOut);
    window.localStorage.setItem("kxfleet:treinamento:v1:tenant-logsul:user-1", optOut);
  });
  let liveCount = 0;
  let currentNc = { ...nc };
  let currentAlert = { ...alert };
  let currentVehicle = { ...vehicle };
  const rules = [{ ...rule }];
  const today = () => ({
    summary: { checklists_today: 312 + liveCount, expected: 348, rejected_today: 4, critical_nc_open: 7, vehicles_blocked: 3, vehicles_overdue: 11 },
    attention: [{ vehicle: currentVehicle, health_score: 41, reason: "Não conformidade crítica: freio de serviço", actions: ["open_checklist", "create_work_order", "block"] }],
    recent_checklists: liveCount > 0 ? [{ id: "checklist-live", vehicle_plate: "XYZ9K88", unit_name: "Betim", inspector_name: "Operador Ao Vivo", result: "approved", completed_at: new Date().toISOString() }, checklist] : [checklist],
    alerts_open: currentAlert.status === "triggered" ? [currentAlert] : [], generated_at: new Date().toISOString(), data_version: 1 + liveCount, freshness_s: 2,
  });
  await page.route("http://127.0.0.1:8080/v1/bootstrap**", async (route) => {
    const url = new URL(route.request().url());
    const tenant = url.searchParams.get("tenant") === tenantLogsul.id || route.request().headers()["x-tenant-id"] === tenantLogsul.id ? tenantLogsul : tenantTransnorte;
    await route.fulfill({ json: bootstrap(tenant) });
  });
  await page.route("http://127.0.0.1:8080/v1/me/access**", async (route) => {
    const tenantId = route.request().headers()["x-tenant-id"] === tenantLogsul.id ? tenantLogsul.id : tenantTransnorte.id;
    await route.fulfill({ json: { tenant_id: tenantId, role: "tenant_admin", can_reveal_confidential: true, version: 1, modules: {} } });
  });
  await page.route("http://127.0.0.1:8080/v1/notifications**", async (route) => {
    await route.fulfill({ json: { items: [], next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/stream**", async (route) => { await route.fulfill({ status: 200, contentType: "text/event-stream", body: "id: 1\nevent: metrics.updated\ndata: {\"data_version\":1}\n\n" }); });
  await page.route("http://127.0.0.1:8080/v1/rum", async (route) => { await route.fulfill({ status: 202, body: "" }); });
  await page.route("http://127.0.0.1:8080/v1/auth/logout", async (route) => { await route.fulfill({ status: 204, body: "" }); });
  await page.route("http://127.0.0.1:8080/v1/today**", async (route) => { await route.fulfill({ json: today() }); });
  await page.route("http://127.0.0.1:8080/v1/demo/live", async (route) => { liveCount += 1; await route.fulfill({ status: 202, json: { accepted: true } }); });
  await page.route("http://127.0.0.1:8080/v1/dashboards/*/query", async (route) => {
    const body = route.request().postDataJSON() as { widgets: string[] };
    const results = Object.fromEntries(body.widgets.map((id) => [id, dashboardWidget(id)]));
    await route.fulfill({ json: { results, generated_at: new Date().toISOString(), data_version: 1, freshness_s: 2 } });
  });
  await page.route("http://127.0.0.1:8080/v1/checklists**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/checklists/series")) {
      return route.fulfill({ json: { points: [] } });
    }
    if (url.pathname.endsWith("/checklists/checklist-e2e")) {
      const logsul = route.request().headers()["x-tenant-id"] === tenantLogsul.id;
      return route.fulfill({ json: logsul ? logsulDetail : detail });
    }
    if (url.pathname.endsWith("/checklists/checklist-live")) return route.fulfill({ json: { ...detail, checklist: { ...detail.checklist, id: "checklist-live", result: "approved", vehicle_plate: "XYZ9K88" }, nonconformities: [] } });
    const unitId = url.searchParams.get("unit_id");
    const from = url.searchParams.get("from") ?? "";
    const base = unitId === "unit-betim" ? betimChecklist : from.startsWith("2026-11-04") ? { ...checklist, completed_at: "2026-11-04T12:00:00Z" } : checklist;
    const result = url.searchParams.get("result");
    const items = result ? [base].filter((item) => item.result === result) : [base];
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/vehicles**", async (route) => {
    const url = new URL(route.request().url());
    const logsul = route.request().headers()["x-tenant-id"] === tenantLogsul.id;
    if (url.pathname.endsWith("/health")) return route.fulfill({ json: { vehicle_id: vehicle.id, health_score: logsul ? 77 : 41, components: logsul ? [{ kind: "days_without_checklist", label: "Sem checklist há 3 dias (cadência: 1)", delta: -5 }] : [{ kind: "nc_open_critical", label: "1 NC crítica aberta", delta: -25 }, { kind: "last_result_rejected", label: "Último checklist rejeitado", delta: -15 }], open_nc: logsul ? 0 : 2, open_nc_critical: logsul ? 0 : 1, last_checklist_at: checklist.completed_at, last_result: "rejected", blocked: currentVehicle.status === "blocked", data_version: 1 } });
    if (url.pathname.endsWith("/timeline")) return route.fulfill({ json: { items: logsul ? [] : [{ type: "work_order.created", occurred_at: "2026-11-05T11:10:00Z", work_order_id: "os-e2e", description: "Revisar freio de serviço" }, { type: "nonconformity.opened", occurred_at: "2026-11-05T11:08:00Z", nonconformity_id: nc.id, checklist_id: checklist.id, severity: "critical", description: "Freio de serviço com pedal baixo" }, { type: "checklist.submitted", occurred_at: checklist.completed_at, checklist_id: checklist.id, result: "rejected" }], next_cursor: null } });
    if (url.pathname.endsWith("/block") || url.pathname.endsWith("/unblock")) { currentVehicle = { ...currentVehicle, status: url.pathname.endsWith("/block") ? "blocked" : "active" }; return route.fulfill({ json: currentVehicle }); }
    if (url.pathname.endsWith("/vehicles/vehicle-e2e")) return route.fulfill({ json: logsul ? logsulVehicle : currentVehicle });
    if (url.searchParams.get("overdue") === "true") return route.fulfill({ json: { items: [overdueVehicle], next_cursor: null } });
    const status = url.searchParams.get("status");
    return route.fulfill({ json: { items: status ? [currentVehicle].filter((item) => item.status === status) : [currentVehicle], next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/nonconformities**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/work-order")) { currentNc = { ...currentNc, status: "in_progress", work_order_id: "os-e2e" }; return route.fulfill({ status: 201, json: { id: "os-e2e", tenant_id: vehicle.tenant_id, unit_id: vehicle.unit_id, vehicle_id: vehicle.id, source_nc_id: nc.id, status: "open", title: "Revisar freio de serviço", created_at: new Date().toISOString() } }); }
    if (route.request().method() === "PATCH") { const body = route.request().postDataJSON() as { status: Nonconformity["status"]; note?: string }; currentNc = { ...currentNc, status: body.status, note: body.note ?? null, resolved_at: new Date().toISOString() }; return route.fulfill({ json: currentNc }); }
    if (route.request().headers()["x-tenant-id"] === tenantLogsul.id) return route.fulfill({ json: { items: [], next_cursor: null } });
    const status = url.searchParams.get("status");
    const severity = url.searchParams.get("severity");
    const to = url.searchParams.get("to");
    const items = [currentNc].filter((item) => (!status || item.status === status) && (!severity || item.severity === severity) && (!to || (item.completed_at ?? "") < to));
    return route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/alerts**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/ack")) { currentAlert = { ...currentAlert, status: "acknowledged", acknowledged_at: new Date().toISOString() }; return route.fulfill({ json: currentAlert }); }
    if (url.pathname.endsWith("/resolve")) { currentAlert = { ...currentAlert, status: "resolved", resolved_at: new Date().toISOString() }; return route.fulfill({ json: currentAlert }); }
    const status = url.searchParams.get("status");
    const unitId = url.searchParams.get("unit_id");
    const source = unitId === "unit-betim" ? [alertBetim] : unitId === "unit-sbc" ? [currentAlert] : [currentAlert, alertBetim];
    return route.fulfill({ json: { items: status ? source.filter((item) => item.status === status) : source, next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/alert-rules**", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "DELETE") return route.fulfill({ status: 204, body: "" });
    if (route.request().method() === "POST") { const body = route.request().postDataJSON() as Partial<AlertRule>; const created: AlertRule = { ...rule, ...body, id: `rule-${rules.length + 1}` }; rules.push(created); return route.fulfill({ status: 201, json: created }); }
    if (route.request().method() === "PATCH") { const body = route.request().postDataJSON() as Partial<AlertRule>; const firstRule = rules[0]; if (firstRule) Object.assign(firstRule, body); return route.fulfill({ json: firstRule }); }
    if (url.pathname !== "/v1/alert-rules") return route.fulfill({ json: rules[0] });
    return route.fulfill({ json: { items: rules, next_cursor: null } });
  });
  const templateMock = { id: "template-e2e", tenant_id: "tenant-transnorte", name: "Checklist Pré-Viagem", kind: "pre_trip", status: "active", current_version: 1, active_version: 1, latest_version: 1, created_at: "2026-11-01T00:00:00Z", updated_at: "2026-11-04T00:00:00Z" };
  const templateVersionMock = { id: "template-v1", template_id: "template-e2e", version: 1, status: "draft", schema: { sections: [{ code: "seguranca", label: "Segurança", items: [{ code: "freio_servico", label: "Freio de serviço", type: "ok_nok_na", required: true, severity: "critical", photo_required_on_nok: true, blocks_vehicle_on_nok: false, nc_category_code: "freios" }] }] }, created_at: "2026-11-01T00:00:00Z", published_at: null };
  await page.route("http://127.0.0.1:8080/v1/units**", async (route) => {
    const units = bootstrap(tenantTransnorte).units;
    if (route.request().method() === "POST" || route.request().method() === "PATCH") return route.fulfill({ status: route.request().method() === "POST" ? 201 : 200, json: units[0] });
    return route.fulfill({ json: { items: units, next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/users**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/template-access")) {
      return route.fulfill({ json: { user_id: "user-1", mode: "all_templates", template_ids: [] } });
    }
    const userItem = { user: bootstrap(tenantTransnorte).user, memberships: [{ id: "m-1", user_id: "user-1", role: "tenant_admin", scope_type: "tenant", scope_id: tenantTransnorte.id, tenant_id: tenantTransnorte.id, created_at: "2026-11-01T00:00:00Z" }] };
    if (route.request().method() !== "GET") return route.fulfill({ status: 200, json: userItem });
    return route.fulfill({ json: { items: [userItem], next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/templates**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes("/versions")) {
      if (route.request().method() === "GET") return route.fulfill({ json: { items: [templateVersionMock] } });
      return route.fulfill({ status: route.request().method() === "POST" ? 201 : 200, json: templateVersionMock });
    }
    if (route.request().method() === "POST") return route.fulfill({ status: 201, json: templateMock });
    if (url.pathname.endsWith("/templates/template-e2e")) return route.fulfill({ json: templateMock });
    return route.fulfill({ json: { items: [templateMock], next_cursor: null } });
  });
  await page.route("http://127.0.0.1:8080/v1/sync/reference**", async (route) => {
    return route.fulfill({ json: { units: bootstrap(tenantTransnorte).units, vehicles: [currentVehicle], templates: [{ template: templateMock, active_version: { ...templateVersionMock, status: "published" }, versions: [{ ...templateVersionMock, status: "published" }] }], nc_categories: [{ id: "cat-freios", tenant_id: tenantTransnorte.id, code: "freios", name: "Freios", default_severity: "critical" }], data_version: 1 } });
  });
  await page.route("http://127.0.0.1:8080/v1/nc-categories**", async (route) => {
    return route.fulfill({ json: { items: [{ id: "cat-freios", tenant_id: tenantTransnorte.id, code: "freios", name: "Freios", label: "Freios", default_severity: "critical" }] } });
  });
  await page.route("http://127.0.0.1:8080/v1/tenant**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/logo/presign")) return route.fulfill({ json: { upload_url: "http://127.0.0.1:8080/v1/mock-upload", object_key: "t/tenant/logo.png", public_url: photo.url } });
    const baseTenant = bootstrap(tenantTransnorte).active_tenant;
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      return route.fulfill({ json: { ...baseTenant, ...body, updated_at: new Date().toISOString() } });
    }
    return route.fulfill({ json: baseTenant });
  });
  await page.route("http://127.0.0.1:8080/v1/audit-log**", async (route) => {
    return route.fulfill({ json: { items: [{ id: 1, tenant_id: tenantTransnorte.id, actor_user_id: "user-1", actor_type: "user", action: "vehicle.blocked", target_type: "vehicle", target_id: vehicle.id, diff: { status: "blocked" }, ip: "127.0.0.1", user_agent: "Playwright", occurred_at: "2026-11-05T11:09:00Z" }], next_cursor: null } });
  });
  const serviceOrderMock = {
    id: "os-e2e",
    code: "OS-0001",
    vehicle_id: "vehicle-e2e",
    vehicle_plate: "ABC1D23",
    unit_id: "unit-sbc",
    unit_name: "São Bernardo/SP",
    title: "Revisar freio de serviço",
    description: "Freio de serviço com pedal baixo",
    kind: "corrective",
    origin: "internal",
    step: "open",
    criticality: "high",
    complexity: "medium",
    sos: false,
    started_at: "2026-11-05T11:10:00Z",
    created_at: "2026-11-05T11:10:00Z",
    sla_hours: 24,
    elapsed_hours: 1,
    overdue: false,
    odometer_km: 412880,
    estimated_cost: 0,
    actual_cost: 0,
    parts_cost: 0,
    labor_cost: 0,
    service_center_id: "",
    service_center_name: "",
    responsible_id: "user-1",
    responsible_name: "Admin Hypercloud",
    executor_id: "",
    executor_name: "",
    nc_id: "nc-e2e",
    checklist_id: "checklist-e2e",
    appointments_total: 1,
    appointments_open: 1,
    appointments: [],
    categories: ["Freios"],
    chat_messages: [],
  };
  await page.route("http://127.0.0.1:8080/v1/ops/**", async (route) => {
    const url = new URL(route.request().url());
    const logsul = route.request().headers()["x-tenant-id"] === tenantLogsul.id;
    if (url.pathname.endsWith("/ops/registries")) {
      return route.fulfill({ json: { drivers: [], service_centers: [], distributors: [], custom_fields: [], comm_templates: [], uploads: [], ml_models: [] } });
    }
    if (url.pathname.includes("/ops/boards")) {
      const method = route.request().method();
      if (url.pathname.endsWith("/ops/boards/assets/search") && method === "POST") {
        return route.fulfill({
          json: {
            items: [{ id: vehicle.id, plate: vehicle.plate, description: `${vehicle.brand} ${vehicle.model}`, unit_name: "São Bernardo/SP" }],
          },
        });
      }
      if (url.pathname.endsWith("/ops/boards/cards/move-batch") && method === "POST") {
        const body = route.request().postDataJSON() as { card_ids?: string[] };
        return route.fulfill({ json: { moved: body.card_ids?.length ?? 0, failed: [] } });
      }
      if (url.pathname.endsWith("/ops/boards/cards/remove-batch") && method === "POST") {
        const body = route.request().postDataJSON() as { card_ids?: string[] };
        return route.fulfill({ json: { removed: body.card_ids?.length ?? 0, failed: [] } });
      }
      if (url.pathname.endsWith("/detail-os") && method === "POST") {
        return route.fulfill({
          json: {
            id: "os:os-e2e",
            kind: "corrective",
            board_id: "gestao-diaria",
            column_id: "col-open",
            vehicle_id: vehicle.id,
            vehicle_plate: vehicle.plate,
            unit_id: vehicle.unit_id,
            unit_name: "São Bernardo/SP",
            title: `Manutenção do ativo ${vehicle.plate}`,
            description: "",
            criticality: null,
            sla_breached: false,
            tags: [],
            assignee_name: "",
            sos: false,
            cancelled: false,
            appointments_open: 0,
            appointments_total: 0,
            work_order_id: "OS-0001",
            comments: [],
            entered_stage_at: "2026-11-05T11:10:00Z",
            created_at: "2026-11-05T11:10:00Z",
            due_state: "none",
            due_remaining_minutes: null,
            sla_state: "on_time",
            sla_limit_minutes: 120,
            time_in_stage_minutes: 0,
            time_in_process_minutes: 0,
            last_moved_at: "2026-11-05T11:10:00Z",
            labels: [],
            tasks: [],
            tasks_total: 0,
            tasks_done: 0,
            tasks_overdue: 0,
            comments_count: 0,
          },
        });
      }
      if (url.pathname.endsWith("/cards") && method === "POST") {
        return route.fulfill({
          status: 201,
          json: {
            id: `asset:${vehicle.id}`,
            kind: "asset",
            board_id: "gestao-diaria",
            column_id: "col-open",
            vehicle_id: vehicle.id,
            vehicle_plate: vehicle.plate,
            unit_id: vehicle.unit_id,
            unit_name: "São Bernardo/SP",
            title: vehicle.plate,
            description: `${vehicle.brand} ${vehicle.model}`,
            criticality: null,
            sla_breached: false,
            tags: [],
            assignee_name: "",
            sos: false,
            cancelled: false,
            appointments_open: 0,
            appointments_total: 0,
            comments: [],
            entered_stage_at: "2026-11-05T11:10:00Z",
            created_at: "2026-11-05T11:10:00Z",
            due_state: "none",
            due_remaining_minutes: null,
            sla_state: "on_time",
            sla_limit_minutes: 120,
            time_in_stage_minutes: 0,
            time_in_process_minutes: 0,
            last_moved_at: "2026-11-05T11:10:00Z",
            labels: [],
            tasks: [],
            tasks_total: 0,
            tasks_done: 0,
            tasks_overdue: 0,
            comments_count: 0,
          },
        });
      }
      if (method === "DELETE") {
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({
        json: {
          items: [
            {
              id: "gestao-diaria",
              name: "Manutenção",
              kind: "maintenance",
              description: "Quadro de manutenção",
              position: 1,
              is_default: true,
              columns: [
                { id: "col-open", key: "open", step: "open", title: "Aberta", kind: "triage", position: 1, sla_minutes: 120, sla_value: 2, sla_unit: "hours", wip_limit: null, card_count: 0, avg_minutes_in_stage: null, overdue_count: 0 },
                { id: "col-progress", key: "in_progress", step: "in_progress", title: "Em execução", kind: "work", position: 2, sla_minutes: 240, sla_value: 4, sla_unit: "hours", wip_limit: null, card_count: 0, avg_minutes_in_stage: null, overdue_count: 0 },
                { id: "col-done", key: "completed", step: "completed", title: "Concluída", kind: "done", position: 3, sla_minutes: null, sla_value: null, sla_unit: "hours", wip_limit: null, card_count: 0, avg_minutes_in_stage: null, overdue_count: 0 },
              ],
              cards: [],
            },
          ],
          offenders: [],
          labels: [],
          members: [],
          deadline_rule: { sla_near_percent: 80, due_near_percent: 80 },
        },
      });
    }
    if (url.pathname.includes("/ops/service-orders")) {
      return route.fulfill({ json: { items: logsul ? [] : [serviceOrderMock], service_centers: [] } });
    }
    if (url.pathname.includes("/ops/parts-catalog/requests") || url.pathname.includes("/ops/part-lists") || url.pathname.includes("/ops/distributors")) {
      return route.fulfill({ json: { items: [] } });
    }
    if (url.pathname.endsWith("/ops/parts")) {
      return route.fulfill({ json: { catalog: [], requests: [] } });
    }
    if (url.pathname.endsWith("/ops/stock/inventory")) {
      return route.fulfill({ json: { items: [] } });
    }
    if (url.pathname.endsWith("/ops/stock/lookups")) {
      return route.fulfill({ json: { units: bootstrap(tenantTransnorte).units.map((u) => ({ id: u.id, name: u.name })), parts: [], service_orders: [] } });
    }
    if (url.pathname.endsWith("/ops/stock/kanban")) {
      return route.fulfill({ json: { requests: [] } });
    }
    if (url.pathname.includes("/ops/stock/movements")) {
      return route.fulfill({ json: { movements: [] } });
    }
    if (url.pathname.includes("/ops/org")) {
      return route.fulfill({ json: { companies: [], departments: [], sectors: [] } });
    }
    if (url.pathname.endsWith("/ops/setup/os/levels")) {
      return route.fulfill({ json: { criticalities: [], complexities: [] } });
    }
    if (url.pathname.includes("/ops/setup/")) {
      return route.fulfill({ json: { items: [] } });
    }
    if (url.pathname.endsWith("/ops/bi/aggregate")) {
      return route.fulfill({ json: { dataPoints: [] } });
    }
    return route.fulfill({ status: 200, json: { items: [] } });
  });
  await page.route("http://127.0.0.1:8080/v1/public/ext/**", async (route) => {
    return route.fulfill({ status: 200, json: { __use_fallback: true } });
  });
}

/** EventSource determinístico para provar invalidação SSE sem depender de timing de rede. */
export async function mockLiveEventSource(page: Page): Promise<void> {
  await page.addInitScript(() => {
    class LiveEventSource {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      private listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
      constructor(public url: string) { queueMicrotask(() => this.onopen?.()); }
      addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void { this.listeners.set(type, [...this.listeners.get(type) ?? [], listener]); }
      close(): void { this.listeners.clear(); }
      emit(type: string, data: Record<string, unknown>, id: string): void { for (const listener of this.listeners.get(type) ?? []) listener({ data: JSON.stringify(data), lastEventId: id } as MessageEvent<string>); }
    }
    const testWindow = window as unknown as { EventSource: typeof LiveEventSource; __kxSource?: LiveEventSource; __kxEmit?: () => void };
    testWindow.EventSource = class extends LiveEventSource { constructor(url: string) { super(url); testWindow.__kxSource = this; } };
    testWindow.__kxEmit = () => { testWindow.__kxSource?.emit("metrics.updated", { data_version: 2 }, "2"); testWindow.__kxSource?.emit("checklist.accepted", { id: "checklist-live", data_version: 2 }, "3"); };
  });
}
