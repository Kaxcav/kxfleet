import snapshotRaw from "./cloud-seed-snapshot.json";

interface GenericRecord {
  [key: string]: unknown;
}

interface ListEnvelope {
  items: GenericRecord[];
  next_cursor?: string | null;
}

interface SnapshotData {
  login: GenericRecord;
  bootstrap: GenericRecord;
  today: GenericRecord;
  vehicles: ListEnvelope;
  checklists: ListEnvelope;
  checklistDetail: GenericRecord;
  vehicleDetail: GenericRecord;
  vehicleHealth: GenericRecord;
  vehicleTimeline: ListEnvelope;
  nonconformities: ListEnvelope;
  alerts: ListEnvelope;
  alertRules: ListEnvelope;
  units: ListEnvelope;
  users: ListEnvelope;
  templates: ListEnvelope;
  tenant: GenericRecord;
  auditLog: ListEnvelope;
  ncCategories: ListEnvelope;
  syncReference: GenericRecord;
}

const seed = snapshotRaw as unknown as SnapshotData;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function buildDashboardResults(requestedWidgets: string[]) {
  const widgetIds =
    requestedWidgets.length > 0
      ? requestedWidgets
      : [
          "checklists_total",
          "approval_rate",
          "rejected_total",
          "avg_duration_s",
          "checklists_by_day",
          "checklists_by_unit",
          "checklists_by_hour",
          "nc_open",
          "nc_critical_open",
          "mttr_hours",
          "sla_breach_pct",
          "nc_by_category",
          "nc_by_severity",
          "top_failing_items",
          "vehicles_active",
          "vehicles_blocked",
          "coverage_7d_pct",
          "avg_health_score",
          "top_vehicles_nc",
          "overdue_by_unit",
          "inspectors_active",
          "avg_per_inspector",
          "median_duration_s",
          "suspect_fast_pct",
          "checklists_by_inspector",
          "rejection_rate_by_inspector",
        ];

  const results: Record<string, GenericRecord> = {};
  for (const wid of widgetIds) {
    if (
      wid === "checklists_total" ||
      wid === "approval_rate" ||
      wid === "rejected_total" ||
      wid === "avg_duration_s" ||
      wid === "nc_open" ||
      wid === "nc_critical_open" ||
      wid === "mttr_hours" ||
      wid === "sla_breach_pct" ||
      wid === "vehicles_active" ||
      wid === "vehicles_blocked" ||
      wid === "coverage_7d_pct" ||
      wid === "avg_health_score" ||
      wid === "inspectors_active" ||
      wid === "avg_per_inspector" ||
      wid === "median_duration_s" ||
      wid === "suspect_fast_pct"
    ) {
      const valueMap: Record<string, number> = {
        checklists_total: 1284,
        approval_rate: 91.4,
        rejected_total: 42,
        avg_duration_s: 385,
        nc_open: 18,
        nc_critical_open: 3,
        mttr_hours: 6.4,
        sla_breach_pct: 4.2,
        vehicles_active: 1182,
        vehicles_blocked: 3,
        coverage_7d_pct: 96.8,
        avg_health_score: 88.5,
        inspectors_active: 58,
        avg_per_inspector: 22.1,
        median_duration_s: 360,
        suspect_fast_pct: 1.8,
      };
      results[wid] = {
        kind: "kpi",
        kpi: {
          value: valueMap[wid] ?? 100,
          delta_pct: 4.8,
        },
      };
    } else if (wid === "checklists_by_day") {
      results[wid] = {
        kind: "timeseries",
        series: [
          {
            name: "Aprovadas",
            points: [
              { t: "2026-11-01T00:00:00Z", v: 172 },
              { t: "2026-11-02T00:00:00Z", v: 185 },
              { t: "2026-11-03T00:00:00Z", v: 194 },
              { t: "2026-11-04T00:00:00Z", v: 189 },
              { t: "2026-11-05T00:00:00Z", v: 204 },
              { t: "2026-11-06T00:00:00Z", v: 215 },
            ],
          },
        ],
      };
    } else if (wid === "checklists_by_hour") {
      results[wid] = {
        kind: "heatmap",
        cells: [
          { x: "06h", y: "Seg", v: 42 },
          { x: "07h", y: "Seg", v: 68 },
          { x: "08h", y: "Ter", v: 54 },
          { x: "06h", y: "Qua", v: 61 },
          { x: "07h", y: "Qui", v: 73 },
          { x: "06h", y: "Sex", v: 65 },
        ],
      };
    } else {
      results[wid] = {
        kind: "bar",
        rows: [
          { key: "u1", label: "Matriz Operacional — Pátio Norte", value: 342, extra: { total: 360 } },
          { key: "u2", label: "Filial Rodoviária — Oficina Pesada", value: 278, extra: { total: 295 } },
          { key: "u3", label: "Terminal Intermodal — Portaria", value: 214, extra: { total: 225 } },
          { key: "u4", label: "CD Logístico — QSMS & Compliance", value: 165, extra: { total: 180 } },
        ],
      };
    }
  }

  return {
    dashboard_id: "00000000-0000-4000-8000-000000000101",
    generated_at: new Date().toISOString(),
    results,
  };
}

function handleCloudFallback(urlStr: string, init?: RequestInit): Response {
  const url = new URL(urlStr, "http://localhost:8080");
  const path = url.pathname.replace(/^\/v1/, "");
  const method = (init?.method ?? "GET").toUpperCase();

  if (path === "/bootstrap") {
    return jsonResponse(seed.bootstrap);
  }
  if (path === "/auth/login") {
    return jsonResponse(seed.login);
  }
  if (path === "/auth/logout" || path === "/auth/forgot" || path === "/auth/reset" || path === "/rum") {
    return new Response("", { status: 204 });
  }
  if (path === "/demo/live") {
    return jsonResponse({ status: "started", rate_per_min: 12, duration_min: 1 });
  }
  if (path === "/today") {
    return jsonResponse(seed.today);
  }
  if (path.startsWith("/dashboards/") && path.endsWith("/query")) {
    let widgets: string[] = [];
    if (typeof init?.body === "string") {
      try {
        const parsed = JSON.parse(init.body) as { widgets?: string[] };
        if (Array.isArray(parsed.widgets)) widgets = parsed.widgets;
      } catch {
        widgets = [];
      }
    }
    return jsonResponse(buildDashboardResults(widgets));
  }
  if (path === "/vehicles" && method === "GET") {
    return jsonResponse(seed.vehicles);
  }
  if (path === "/vehicles" && method === "POST") {
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as GenericRecord) : {};
    const created: GenericRecord = {
      ...(seed.vehicles.items[0] ?? {}),
      ...body,
      id: crypto.randomUUID(),
      status: "active",
      created_at: new Date().toISOString(),
    };
    seed.vehicles.items.unshift(created);
    return jsonResponse(created, 201);
  }
  if (path.startsWith("/vehicles/")) {
    const parts = path.split("/").filter(Boolean);
    const vehicleId = parts[1];
    const sub = parts[2];
    const found =
      seed.vehicles.items.find((v) => String(v.id) === vehicleId) ??
      seed.vehicleDetail ??
      seed.vehicles.items[0];
    if (!sub) {
      if (method === "PATCH" && typeof init?.body === "string") {
        Object.assign(found, JSON.parse(init.body) as GenericRecord);
      }
      return jsonResponse(found);
    }
    if (sub === "health") {
      return jsonResponse({
        ...seed.vehicleHealth,
        vehicle_id: vehicleId,
      });
    }
    if (sub === "timeline") {
      return jsonResponse(seed.vehicleTimeline);
    }
    if (sub === "block" || sub === "unblock") {
      if (found) found.status = sub === "block" ? "blocked" : "active";
      return jsonResponse(found);
    }
  }
  if (path === "/checklists" && method === "GET") {
    return jsonResponse(seed.checklists);
  }
  if (path.startsWith("/checklists/")) {
    const checklistId = path.split("/")[2];
    const summary = seed.checklists.items.find((c) => String(c.id) === checklistId);
    return jsonResponse({
      ...seed.checklistDetail,
      ...(summary ?? {}),
      id: checklistId,
      items: seed.checklistDetail.items,
    });
  }
  if (path === "/nonconformities" && method === "GET") {
    return jsonResponse(seed.nonconformities);
  }
  if (path.startsWith("/nonconformities/")) {
    const parts = path.split("/").filter(Boolean);
    const ncId = parts[1];
    const found =
      seed.nonconformities.items.find((n) => String(n.id) === ncId) ??
      seed.nonconformities.items[0];
    if (parts[2] === "work-order") {
      if (found) found.status = "in_progress";
      return jsonResponse({ work_order_id: crypto.randomUUID(), nc: found }, 201);
    }
    if (method === "PATCH" && found && typeof init?.body === "string") {
      Object.assign(found, JSON.parse(init.body) as GenericRecord);
    }
    return jsonResponse(found);
  }
  if (path === "/alerts" && method === "GET") {
    return jsonResponse(seed.alerts);
  }
  if (path.startsWith("/alerts/")) {
    const parts = path.split("/").filter(Boolean);
    const alertId = parts[1];
    const action = parts[2];
    const found = seed.alerts.items.find((a) => String(a.id) === alertId) ?? seed.alerts.items[0];
    if (found) {
      found.status = action === "ack" ? "acknowledged" : "resolved";
    }
    return jsonResponse(found);
  }
  if (path === "/alert-rules") {
    if (method === "POST" && typeof init?.body === "string") {
      const created: GenericRecord = {
        ...(seed.alertRules.items[0] ?? {}),
        ...(JSON.parse(init.body) as GenericRecord),
        id: crypto.randomUUID(),
      };
      seed.alertRules.items.unshift(created);
      return jsonResponse(created, 201);
    }
    return jsonResponse(seed.alertRules);
  }
  if (path.startsWith("/alert-rules/")) {
    const ruleId = path.split("/")[2];
    if (method === "DELETE") {
      seed.alertRules.items = seed.alertRules.items.filter((r) => String(r.id) !== ruleId);
      return new Response("", { status: 204 });
    }
    const found =
      seed.alertRules.items.find((r) => String(r.id) === ruleId) ?? seed.alertRules.items[0];
    if (found && typeof init?.body === "string") {
      Object.assign(found, JSON.parse(init.body) as GenericRecord);
    }
    return jsonResponse(found);
  }
  if (path === "/units") {
    if (method === "POST" && typeof init?.body === "string") {
      const created: GenericRecord = {
        ...(seed.units.items[0] ?? {}),
        ...(JSON.parse(init.body) as GenericRecord),
        id: crypto.randomUUID(),
        vehicle_count: 0,
      };
      seed.units.items.push(created);
      return jsonResponse(created, 201);
    }
    return jsonResponse(seed.units);
  }
  if (path.startsWith("/units/")) {
    const unitId = path.split("/")[2];
    const found = seed.units.items.find((u) => String(u.id) === unitId) ?? seed.units.items[0];
    if (found && typeof init?.body === "string") {
      Object.assign(found, JSON.parse(init.body) as GenericRecord);
    }
    return jsonResponse(found);
  }
  if (path === "/users") {
    if (method === "POST" && typeof init?.body === "string") {
      const body = JSON.parse(init.body) as GenericRecord;
      const created: GenericRecord = {
        user: {
          id: crypto.randomUUID(),
          email: body.email ?? "novo@transnorte.com.br",
          name: body.name ?? "Novo Colaborador",
          status: "active",
          created_at: new Date().toISOString(),
        },
        memberships: Array.isArray(body.memberships) ? body.memberships : [],
      };
      seed.users.items.unshift(created);
      return jsonResponse(created, 201);
    }
    return jsonResponse(seed.users);
  }
  if (path.startsWith("/users/")) {
    const parts = path.split("/").filter(Boolean);
    const userId = parts[1];
    const found =
      seed.users.items.find((u) => {
        const usr = u.user as GenericRecord | undefined;
        return String(usr?.id) === userId;
      }) ?? seed.users.items[0];
    if (parts[2] === "driver-profile" || parts[2] === "suspend") {
      return new Response("", { status: 204 });
    }
    return jsonResponse(found);
  }
  if (path === "/templates") {
    if (method === "POST" && typeof init?.body === "string") {
      const body = JSON.parse(init.body) as GenericRecord;
      const created: GenericRecord = {
        ...(seed.templates.items[0] ?? {}),
        id: crypto.randomUUID(),
        name: body.name ?? "Novo Checklist",
        kind: body.kind ?? "pre_trip",
        published_version: 1,
        draft_version: 1,
        updated_at: new Date().toISOString(),
      };
      seed.templates.items.unshift(created);
      return jsonResponse(created, 201);
    }
    return jsonResponse(seed.templates);
  }
  if (path.startsWith("/templates/")) {
    const tpl = seed.templates.items[0] ?? {};
    const refTemplates = (seed.syncReference.templates as GenericRecord[] | undefined) ?? [];
    const firstRef = refTemplates[0] ?? {};
    return jsonResponse({
      ...tpl,
      version: 1,
      status: "published",
      schema: firstRef.schema ?? { sections: [] },
    });
  }
  if (path === "/tenant") {
    if (method === "PATCH" && typeof init?.body === "string") {
      const patch = JSON.parse(init.body) as GenericRecord;
      Object.assign(seed.tenant, patch);
    }
    return jsonResponse(seed.tenant);
  }
  if (path === "/tenant/logo/presign") {
    return jsonResponse({
      upload_url: "https://firebase-cloud-demo.local/upload",
      object_key: `logos/${crypto.randomUUID()}.png`,
    });
  }
  if (path === "/audit-log") {
    return jsonResponse(seed.auditLog);
  }
  if (path === "/nc-categories") {
    return jsonResponse(seed.ncCategories);
  }
  if (path === "/sync/reference") {
    return jsonResponse(seed.syncReference);
  }

  return jsonResponse({});
}

export async function cloudResilientFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const urlStr =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const isBrowserRemoteHost =
    typeof window !== "undefined" &&
    window.location.hostname !== "localhost" &&
    window.location.hostname !== "127.0.0.1";

  const targetsLocalhostApi =
    urlStr.includes("localhost:8080") || urlStr.includes("127.0.0.1:8080");

  if (isBrowserRemoteHost && targetsLocalhostApi) {
    return handleCloudFallback(urlStr, init);
  }

  try {
    const response = await fetch(input, init);
    if (response.status === 401 && urlStr.includes("/bootstrap") && isBrowserRemoteHost) {
      return handleCloudFallback(urlStr, init);
    }
    return response;
  } catch {
    return handleCloudFallback(urlStr, init);
  }
}
