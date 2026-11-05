import { test, expect } from "@playwright/test";

const enabled = Boolean(process.env.KXFLEET_INTEGRATION);
const api = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";

test.skip(!enabled, "Integração real só roda com KXFLEET_INTEGRATION=1 e seed/stack disponíveis.");

test("CSRF é obrigatório no injetor real", async ({ page }) => {
  const response = await page.context().request.post(`${api}/v1/demo/live`, {
    data: { rate_per_min: 1, duration_min: 1 },
  });
  expect(response.status()).toBe(403);
});

test("login, injetor, NC crítica, OS, checklist e RUM na stack real", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Hoje" })).toBeVisible();
  const kpi = page.getByRole("link", { name: /Vistorias hoje:/ });
  const before = await kpi.textContent();

  const bootstrapResponse = await page.context().request.get(`${api}/v1/bootstrap`);
  expect(bootstrapResponse.ok()).toBe(true);
  const bootstrap = await bootstrapResponse.json() as { csrf_token: string; active_tenant: { id: string } };
  const injected = await page.context().request.post(`${api}/v1/demo/live`, {
    headers: { "X-CSRF-Token": bootstrap.csrf_token, "X-Tenant-Id": bootstrap.active_tenant.id },
    data: { rate_per_min: 60, duration_min: 1 },
  });
  expect(injected.status()).toBe(202);
  await expect(kpi).not.toHaveText(before ?? "", { timeout: 2_000 });

  await page.getByRole("link", { name: /NC críticas abertas:/ }).click();
  await expect(page.getByRole("heading", { name: "Não conformidades" })).toBeVisible();
  await page.getByRole("button", { name: "Criar OS", exact: true }).first().click();
  await expect(page.getByText(/OS criada\(s\)|Ordem de serviço criada/)).toBeVisible();
  await page.getByRole("button", { name: "Abrir checklist", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: /Vistoria/ })).toBeVisible();
  const photo = page.getByRole("button", { name: /Ampliar foto/ }).first();
  await expect(photo).toBeVisible();
  await photo.click();
  await expect(page.getByRole("dialog")).toBeVisible();

  const rum = await page.context().request.post(`${api}/v1/rum`, {
    headers: { "X-CSRF-Token": bootstrap.csrf_token, "X-Tenant-Id": bootstrap.active_tenant.id },
    data: { route: "/integration", lcp_ms: 1000, inp_ms: 100, cls: 0.01, ua: "playwright-integration" },
  });
  expect(rum.status()).toBe(202);
});
