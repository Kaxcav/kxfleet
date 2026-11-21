import { test, expect, type Page } from "@playwright/test";
import { mockApi, mockLiveEventSource, tenantLogsul } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockApi(page); });

async function selectLogsul(page: Page): Promise<void> {
  await page.getByLabel("Trocar de empresa").click();
  await page.getByRole("option", { name: tenantLogsul.name, exact: true }).click();
}

test("detalhe de ativo isola cache e dados ao trocar de empresa", async ({ page }) => {
  await page.goto("/veiculos/vehicle-e2e?tab=gestao-diaria");
  await expect(page.getByRole("heading", { name: "ABC1D23", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Saúde do ativo 41 de 100" })).toBeVisible();
  await expect(page.getByText("Revisar freio de serviço").first()).toBeVisible();
  await selectLogsul(page);
  await expect(page.getByRole("heading", { name: "LOG9B99", exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "Saúde do ativo 77 de 100" })).toBeVisible();
  await expect(page.getByText("Sem checklist há 3 dias (cadência: 1)")).toBeVisible();
  await expect(page.getByText("ABC1D23", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Revisar freio de serviço")).toHaveCount(0);
});

test("detalhe de checklist não preserva evidências da empresa anterior", async ({ page }) => {
  await page.goto("/checklists/checklist-e2e");
  await expect(page.getByRole("heading", { name: "Checklist ABC1D23" })).toBeVisible();
  await selectLogsul(page);
  await expect(page.getByRole("heading", { name: "Checklist LOG9B99" })).toBeVisible();
  await expect(page.getByText("ABC1D23", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/f3a2c19d/)).toHaveCount(0);
  await expect(page.getByText(/bbbbbbbb/)).toBeVisible();
});

test("overdue filtra o resultado e envia o parâmetro à API", async ({ page }) => {
  const request = page.waitForRequest((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname === "/v1/vehicles" && url.searchParams.get("overdue") === "true";
  });
  await page.goto("/veiculos?attention=overdue");
  await request;
  await expect(page.getByText("OLD1D23", { exact: true })).toBeVisible();
  await expect(page.getByText("ABC1D23", { exact: true })).toHaveCount(0);
  await expect(page.getByText("A API atual não expõe")).toHaveCount(0);
  await expect(page.getByText("Mostrando os ativos em uso que passaram do prazo de checklist da filial.")).toBeVisible();
});

test("seletor de filial altera os alertas efetivamente exibidos", async ({ page }) => {
  await page.goto("/alertas?unit=unit-sbc");
  await expect(page.getByRole("heading", { name: "Não conformidade crítica de segurança" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Alerta de Betim" })).toHaveCount(0);
  await page.getByLabel("Selecionar filial").click();
  const request = page.waitForRequest((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname === "/v1/alerts" && url.searchParams.get("unit_id") === "unit-betim";
  });
  await page.getByRole("option", { name: "Betim", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Alerta de Betim" })).toBeVisible();
  await request;
  await expect(page.getByRole("heading", { name: "Não conformidade crítica de segurança" })).toHaveCount(0);
});

test("clique na segunda categoria usa o dado do gráfico e filtra a lista resultante", async ({ page }) => {
  await page.goto("/indicadores?tab=vistorias");
  const widget = page.locator('[data-widget="Checklists por filial"]');
  await widget.locator(".recharts-bar-rectangle").nth(1).click();
  await expect(page).toHaveURL(/unit_id=unit-betim/);
  await expect(page.getByRole("heading", { name: "Checklists realizados", level: 1 })).toBeVisible();
  await expect(page.getByText("XYZ9K88", { exact: true })).toBeVisible();
  await expect(page.getByText("ABC1D23", { exact: true })).toHaveCount(0);
});

test("detalhamento diário de não conformidades aplica datas civis e muda o resultado", async ({ page }) => {
  await page.goto("/indicadores?tab=nao-conformidades");
  const request = page.waitForRequest((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname === "/v1/nonconformities" && url.searchParams.get("from") === "2026-11-04T03:00:00.000Z" && url.searchParams.get("to") === "2026-11-05T03:00:00.000Z";
  });
  await page.getByRole("button", { name: "Detalhar Não conformidades por período", exact: true }).click();
  await request;
  await expect(page).toHaveURL(/from=2026-11-04/);
  await expect(page).toHaveURL(/to=2026-11-04/);
  await expect(page.getByText("Nenhuma não conformidade com esses filtros")).toBeVisible();

  await page.goto("/checklists?from=2026-11-05&to=2026-11-05");
  const checklistRequest = page.waitForRequest((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname === "/v1/checklists" && url.searchParams.get("from") === "2026-11-05T03:00:00.000Z" && url.searchParams.get("to") === "2026-11-06T03:00:00.000Z";
  });
  await checklistRequest;
  await expect(page.getByText("ABC1D23", { exact: true })).toBeVisible();
});

test("lote misto pede confirmação, informa o parcial e a repetição não reenvia sucessos", async ({ page }) => {
  const base = { tenant_id: "tenant-transnorte", unit_id: "unit-sbc", checklist_id: "checklist-e2e", completed_at: "2026-11-05T11:08:00Z", vehicle_id: "vehicle-e2e", nc_category_id: "cat-freios", nc_category_code: "freios", severity: "critical", work_order_id: null, resolved_at: null, resolved_by: null, note: null, vehicle_plate: "ABC1D23", unit_name: "São Bernardo/SP", created_at: "2026-11-05T11:08:00Z" };
  const open = { ...base, id: "nc-open", item_code: "freio_servico", status: "open" };
  const failure = { ...base, id: "nc-fail", item_code: "luzes", status: "open" };
  const done = { ...base, id: "nc-done", item_code: "pneus", status: "resolved" };
  const patches = new Map<string, number>();
  await page.route("http://127.0.0.1:8080/v1/nonconformities**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1/nonconformities") return route.fulfill({ json: { items: [open, failure, done], next_cursor: null } });
    if (route.request().method() === "PATCH") {
      const id = url.pathname.split("/").at(-1) ?? "";
      patches.set(id, (patches.get(id) ?? 0) + 1);
      if (id === "nc-fail") return route.fulfill({ status: 409, contentType: "application/problem+json", json: { type: "urn:kxfleet:conflict", title: "Transição inválida", status: 409 } });
      return route.fulfill({ json: { ...open, status: "resolved" } });
    }
    return route.fallback();
  });
  await page.goto("/nao-conformidades");
  await page.getByLabel("Selecionar não conformidade Freio servico").click();
  await page.getByLabel("Selecionar não conformidade Luzes").click();
  await page.getByLabel("Selecionar não conformidade Pneus").click();
  const bar = page.getByRole("region", { name: "Ações em lote" });
  // Resolver em lote pede confirmação antes de enviar qualquer coisa.
  await bar.getByRole("button", { name: "Resolver", exact: true }).click();
  expect(patches.size).toBe(0);
  await page.getByRole("dialog").getByLabel("Como foi resolvida?").fill("Reparo concluído na oficina");
  await page.getByRole("dialog").getByRole("button", { name: "Marcar como resolvida" }).click();
  await expect(page.getByText(/1 não conformidade resolvida.*1 não foi alterada porque a situação atual não permite.*1 falhou; tente de novo/).last()).toBeVisible();
  expect(patches.get("nc-open")).toBe(1);
  expect(patches.get("nc-fail")).toBe(1);
  expect(patches.has("nc-done")).toBe(false);

  await bar.getByRole("button", { name: "Resolver", exact: true }).click();
  await page.getByRole("dialog").getByLabel("Como foi resolvida?").fill("Reparo concluído na oficina");
  await page.getByRole("dialog").getByRole("button", { name: "Marcar como resolvida" }).click();
  await expect(page.getByText(/1 falhou; tente de novo/).last()).toBeVisible();
  expect(patches.get("nc-open")).toBe(1);
  expect(patches.get("nc-fail")).toBe(2);
});

test("contador visual não altera a live region a cada segundo", async ({ page }) => {
  await mockLiveEventSource(page);
  await page.clock.install({ time: new Date("2026-11-05T12:00:00.000Z") });
  await page.goto("/");
  const status = page.locator("[data-live-status]");
  await expect(status).toContainText("Ao vivo");
  const accessibleBefore = await status.textContent();
  await page.clock.runFor(5_000);
  await expect(page.getByText(/atualizado há 5 s/)).toBeVisible();
  expect(await status.textContent()).toBe(accessibleBefore);
});

test("sino lista os alertas abertos e leva para a tela de alertas", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Notificações/ }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Ver todos os alertas" }).click();
  await expect(page.getByRole("heading", { name: "Alertas", level: 1 })).toBeVisible();
  await expect(page.getByText("Nenhuma notificação nova nesta sessão.")).toHaveCount(0);
});
