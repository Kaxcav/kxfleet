import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockApi } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockApi(page); });

test("detalhe do veículo reúne health, timeline, NCs, OS e QR", async ({ page }) => {
  await page.goto("/veiculos/vehicle-e2e");
  await expect(page.getByRole("heading", { name: "ABC1D23", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Health score 41 de 100" })).toBeVisible();
  await expect(page.getByText("NC crítica de freio")).toBeVisible();
  await expect(page.getByText("Revisar freio de serviço").first()).toBeVisible();
  await expect(page.getByRole("img", { name: "QR do veículo ABC1D23" })).toBeVisible();
  await page.getByRole("button", { name: "Bloquear", exact: true }).click();
  await page.getByLabel("Motivo (obrigatório)").fill("Freio com defeito");
  await page.getByRole("button", { name: "Bloquear ativo" }).click();
  await expect(page.getByText("Ativo ABC1D23 bloqueado.")).toBeVisible();
});

test("alertas reconhecem e resolvem; regras podem ser criadas", async ({ page }) => {
  await page.goto("/alertas");
  await page.getByRole("button", { name: "Reconhecer", exact: true }).first().click();
  await expect(page.getByText("Alerta reconhecido.")).toBeVisible();
  await page.getByRole("button", { name: "Resolver", exact: true }).first().click();
  await expect(page.getByText("Alerta resolvido.")).toBeVisible();
  await page.goto("/alertas/regras");
  await page.getByRole("button", { name: "Nova regra", exact: true }).click();
  await page.getByLabel("Nome").fill("Atraso de vistoria na frota");
  await page.getByLabel("Condição").click();
  await page.getByRole("option", { name: "Sem vistoria por dias" }).click();
  await page.getByLabel("Dias sem vistoria").fill("2");
  await page.getByRole("button", { name: "Salvar regra" }).click();
  await expect(page.getByText("Regra criada.")).toBeVisible();
  await expect(page.getByText("Atraso de vistoria na frota")).toBeVisible();
});

test("lista keyset carrega a próxima página automaticamente", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/checklists**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/v1/checklists") return route.fallback();
    const cursor = url.searchParams.get("cursor");
    await route.fulfill({ json: { items: [{ id: cursor ? "checklist-page-2" : "checklist-page-1", result: "approved", started_at: "2026-11-05T10:00:00Z", completed_at: "2026-11-05T10:05:00Z", vehicle_plate: cursor ? "XYZ9K88" : "ABC1D23", unit_name: "SBC", inspector_name: "Operador" }], next_cursor: cursor ? null : "page-2" } });
  });
  await page.goto("/checklists");
  await expect(page.getByText("XYZ9K88")).toBeVisible();
  await page.getByRole("button", { name: "Próxima página" }).click();
  await expect(page.getByText("Exibindo 2 - 2")).toBeVisible();
});

test("erro oferece retry e dados stale exibem aviso", async ({ page }) => {
  let attempts = 0;
  await page.route("http://127.0.0.1:8080/v1/today**", async (route) => {
    attempts += 1;
    if (attempts <= 2) return route.fulfill({ status: 500, contentType: "application/problem+json", json: { type: "urn:kxfleet:internal", title: "Falha temporária", status: 500 } });
    return route.fallback();
  });
  await page.goto("/");
  await expect(page.getByText("Não foi possível carregar os dados")).toBeVisible();
  await page.getByRole("button", { name: "Tentar novamente" }).click();
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await page.unroute("http://127.0.0.1:8080/v1/today**");
  await page.route("http://127.0.0.1:8080/v1/today**", async (route) => route.fulfill({ json: { summary: { checklists_today: 0, expected: 0, rejected_today: 0, critical_nc_open: 0, vehicles_blocked: 0, vehicles_overdue: 0 }, attention: [], recent_checklists: [], alerts_open: [], generated_at: new Date().toISOString(), data_version: 1, freshness_s: 91 } }));
  await page.reload();
  await expect(page.getByText("Dados desatualizados")).toBeVisible();
});

test("KPIs de Hoje não herdam um período diferente da URL", async ({ page }) => {
  await page.goto("/?period=30d&from=2026-10-01&to=2026-10-31");
  await page.getByRole("link", { name: /Checklists feitos hoje/ }).click();
  const url = new URL(page.url());
  expect(url.pathname).toBe("/checklists");
  expect(url.searchParams.get("period")).toBe("today");
  expect(url.searchParams.has("from")).toBe(false);
  expect(url.searchParams.has("to")).toBe(false);
});

test("NCs carregam a próxima página keyset sem truncar a tabela", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/nonconformities**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/v1/nonconformities") return route.fallback();
    const cursor = url.searchParams.get("cursor");
    await route.fulfill({ json: { items: [{ id: cursor ? "nc-page-2" : "nc-page-1", checklist_id: "checklist-e2e", vehicle_id: "vehicle-e2e", vehicle_plate: "ABC1D23", item_code: cursor ? "luzes" : "freio_servico", severity: "critical", status: "open", created_at: "2026-11-05T11:08:00Z" }], next_cursor: cursor ? null : "page-2" } });
  });
  await page.goto("/nao-conformidades");
  await page.getByRole("button", { name: "Carregar mais NCs" }).click();
  await expect(page.getByRole("link", { name: "luzes", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Carregar mais NCs" })).toHaveCount(0);
});

test("descarte em lote registra o motivo e atualiza a NC", async ({ page }) => {
  await page.goto("/nao-conformidades");
  const checkbox = page.getByLabel("Selecionar NC freio_servico");
  await checkbox.click();
  await expect(checkbox).toBeChecked();
  await page.getByRole("button", { name: "Descartar com motivo" }).click();
  await page.getByLabel("Motivo do descarte").fill("Duplicidade confirmada na vistoria original");
  const patchRequest = page.waitForRequest((request) => new URL(request.url()).pathname === "/v1/nonconformities/nc-e2e" && request.method() === "PATCH");
  await page.getByRole("button", { name: "Descartar NCs", exact: true }).click();
  const request = await patchRequest;
  expect(request.postDataJSON()).toMatchObject({ status: "dismissed", note: "Duplicidade confirmada na vistoria original" });
  await expect(page.getByText("NCs descartadas.")).toBeVisible();
});

test("alertas carregam a próxima página keyset", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/alerts**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname !== "/v1/alerts") return route.fallback();
    const cursor = url.searchParams.get("cursor");
    await route.fulfill({ json: { items: [{ id: cursor ? "alert-page-2" : "alert-page-1", rule_name: cursor ? "Regra da página 2" : "Regra da página 1", subject_type: "vehicle", subject_id: "vehicle-e2e", subject_label: "ABC1D23", severity: "critical", status: "triggered", explanation: {}, triggered_at: "2026-11-05T11:09:00Z" }], next_cursor: cursor ? null : "page-2" } });
  });
  await page.goto("/alertas");
  await page.getByRole("button", { name: "Carregar mais alertas" }).click();
  await expect(page.getByRole("heading", { name: "Regra da página 2" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Carregar mais alertas" })).toHaveCount(0);
});

const accessibilityRoutes = [
  { path: "/", heading: "Início" },
  { path: "/indicadores", heading: "Indicadores" },
  { path: "/checklists", heading: "Checklists realizados" },
  { path: "/checklists/checklist-e2e", heading: "Checklist ABC1D23" },
  { path: "/veiculos", heading: "Ativos" },
  { path: "/veiculos/vehicle-e2e", heading: "ABC1D23" },
  { path: "/nao-conformidades", heading: "Não conformidades" },
  { path: "/alertas", heading: "Alertas" },
  { path: "/alertas/regras", heading: "Regras de alertas" },
] as const;

for (const route of accessibilityRoutes) test(`${route.path} não tem violações sérias de acessibilidade`, async ({ page }) => {
  await page.goto(route.path);
  await page.getByRole("heading", { name: route.heading, exact: true }).waitFor();
  await expect(page.locator(".animate-route-enter")).toHaveCSS("opacity", "1");
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.filter((violation) => violation.impact === "critical" || violation.impact === "serious")).toEqual([]);
});
