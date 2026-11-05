import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mockApi, tenantLogsul } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockApi(page); });

test("troca de tema sem perder a preferência", async ({ page }) => {
  await page.goto("/");
  const root = page.locator("html");
  await expect(root).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Ativar tema claro" }).click();
  await expect(root).not.toHaveClass(/dark/);
  await page.reload();
  await expect(root).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "Ativar tema escuro" }).click();
  await expect(root).toHaveClass(/dark/);
});

test("partner_admin alterna tenant e atualiza marca", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Selecionar tenant").click();
  await page.getByRole("option", { name: "LogSul" }).click();
  await expect(page).toHaveURL(new RegExp(`tenant=${tenantLogsul.id}`));
  await expect(page.locator("html")).toHaveCSS("--primary", "oklch(0.78 0.14 150)");
});

const routes = [
  "/", "/indicadores", "/checklists", "/checklists/checklist-e2e", "/veiculos", "/veiculos/vehicle-e2e",
  "/nao-conformidades", "/alertas", "/alertas/regras", "/cadastros/unidades", "/cadastros/usuarios",
  "/cadastros/templates", "/cadastros/templates/template-e2e", "/configuracoes/marca", "/configuracoes/notificacoes",
  "/configuracoes/retencao", "/configuracoes/auditoria", "/modulos/gestao-diaria", "/modulos/pecas",
  "/modulos/almoxarifado", "/modulos/dados-operacao", "/modulos/visao-historica", "/modulos/portal-distribuidor", "/modulos/servicos",
];

for (const route of routes) test(`rota ${route} sem erro de console`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(route);
  await expect(page.getByRole("heading", { name: "Em construção" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("galeria /dev/ui renderiza os dois temas", async ({ page }) => {
  await page.goto("/dev/ui");
  await expect(page.getByRole("heading", { name: "Tema claro" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Tema escuro" })).toBeVisible();
  await expect(page.getByText("ABC1D23").first()).toBeVisible();
});

test("shell não tem violações sérias de acessibilidade", async ({ page }) => {
  await page.goto("/");
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.filter((violation) => violation.impact === "critical" || violation.impact === "serious")).toEqual([]);
});
