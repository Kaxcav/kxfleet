import { test, expect } from "@playwright/test";

const enabled = Boolean(process.env.KXFLEET_INTEGRATION);
const api = process.env.API_ORIGIN ?? "http://127.0.0.1:8080";

test.skip(!enabled, "Integração real só roda com KXFLEET_INTEGRATION=1 e seed/stack disponíveis.");

test("bootstrap e UI selecionam tenants A/B reais sem misturar a marca", async ({ page }) => {
  const tenantA = process.env.KXFLEET_TENANT_A;
  const tenantB = process.env.KXFLEET_TENANT_B;
  test.skip(!tenantA || !tenantB, "Defina KXFLEET_TENANT_A e KXFLEET_TENANT_B para a prova A/B.");
  const responseA = await page.context().request.get(`${api}/v1/bootstrap?tenant=${tenantA}`);
  const responseB = await page.context().request.get(`${api}/v1/bootstrap?tenant=${tenantB}`);
  expect(responseA.ok()).toBe(true);
  expect(responseB.ok()).toBe(true);
  const a = await responseA.json() as { active_tenant: { id: string; name: string } };
  const b = await responseB.json() as { active_tenant: { id: string; name: string } };
  expect(a.active_tenant.id).toBe(tenantA);
  expect(b.active_tenant.id).toBe(tenantB);
  expect(b.active_tenant.name).not.toBe(a.active_tenant.name);

  await page.goto(`/?tenant=${tenantB}`);
  await expect(page.getByLabel("Selecionar tenant")).toContainText(b.active_tenant.name);
  await expect(page.getByLabel("Selecionar tenant")).not.toContainText(a.active_tenant.name);
});

test("queda real do EventSource recupera o evento após reconnect/replay", async ({ page }) => {
  await page.goto("/");
  const kpi = page.getByRole("link", { name: /Vistorias hoje:/ });
  const before = await kpi.textContent();
  const bootstrapResponse = await page.context().request.get(`${api}/v1/bootstrap`);
  const bootstrap = await bootstrapResponse.json() as { csrf_token: string; active_tenant: { id: string } };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  try {
    await cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await expect(page.getByText("Você está offline")).toBeVisible();
    const injected = await page.context().request.post(`${api}/v1/demo/live`, {
      headers: { "X-CSRF-Token": bootstrap.csrf_token, "X-Tenant-Id": bootstrap.active_tenant.id },
      data: { rate_per_min: 60, duration_min: 1 },
    });
    expect(injected.status()).toBe(202);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await expect(kpi).not.toHaveText(before ?? "", { timeout: 2_000 });
  } finally {
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  }
});
