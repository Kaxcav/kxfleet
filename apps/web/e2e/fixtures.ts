import type { Page } from "@playwright/test";

export const tenantTransnorte = { id: "tenant-transnorte", slug: "transnorte", name: "Transnorte", branding: { name: "Transnorte", primary_oklch: "oklch(0.58 0.16 250)", primary_dark_oklch: "oklch(0.78 0.14 250)" } };
export const tenantLogsul = { id: "tenant-logsul", slug: "logsul", name: "LogSul", branding: { name: "LogSul", primary_oklch: "oklch(0.55 0.16 150)", primary_dark_oklch: "oklch(0.78 0.14 150)" } };

export function bootstrap(tenant = tenantTransnorte) {
  return {
    user: { id: "user-1", email: "admin@hypercloud.demo", name: "Admin Hypercloud", status: "active", created_at: "2026-11-04T00:00:00Z" },
    csrf_token: "csrf-e2e",
    tenants: [tenantTransnorte, tenantLogsul],
    active_tenant: { ...tenant, partner_id: "partner-1", status: "active", created_at: "2026-11-04T00:00:00Z" },
    units: [{ id: "unit-sbc", tenant_id: tenant.id, code: "SBC", name: "São Bernardo/SP", timezone: "America/Sao_Paulo", created_at: "2026-11-04T00:00:00Z" }],
    permissions: ["read:*"], data_version: 1,
  };
}

export async function mockApi(page: Page): Promise<void> {
  await page.route("http://127.0.0.1:8080/v1/bootstrap**", async (route) => {
    const url = new URL(route.request().url());
    const tenant = url.searchParams.get("tenant") === tenantLogsul.id || route.request().headers()["x-tenant-id"] === tenantLogsul.id ? tenantLogsul : tenantTransnorte;
    await route.fulfill({ json: bootstrap(tenant) });
  });
  await page.route("http://127.0.0.1:8080/v1/stream**", async (route) => {
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: "id: 1\nevent: metrics.updated\ndata: {\"data_version\":1}\n\n" });
  });
  await page.route("http://127.0.0.1:8080/v1/rum", async (route) => { await route.fulfill({ status: 202, body: "" }); });
  await page.route("http://127.0.0.1:8080/v1/auth/logout", async (route) => { await route.fulfill({ status: 204, body: "" }); });
}
