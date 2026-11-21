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

test("administrador do parceiro troca de empresa e a aparência acompanha", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Trocar de empresa").click();
  await page.getByRole("option", { name: "LogSul" }).click();
  await expect(page).toHaveURL(new RegExp(`tenant=${tenantLogsul.id}`));
  await expect(page.locator("html")).toHaveCSS("--primary", "oklch(0.78 0.14 150)");
});

const routes = [
  { path: "/cadastros/unidades", heading: "Filiais e setores" },
  { path: "/cadastros/usuarios", heading: "Usuários" },
  { path: "/cadastros/templates", heading: "Formulários" },
  { path: "/cadastros/templates/template-e2e", heading: "Checklist Pré-Viagem" },
  { path: "/configuracoes", heading: "Configurações" },
  { path: "/ajuda", heading: "Ajuda" },
  { path: "/configuracoes/marca", heading: "Aparência da empresa" },
  { path: "/configuracoes/notificacoes", heading: "Notificações" },
  { path: "/configuracoes/retencao", heading: "Guarda de fotos e dados" },
  { path: "/configuracoes/auditoria", heading: "Histórico de ações" },
  { path: "/modulos/gestao-diaria", heading: "Gestão diária" },
  { path: "/modulos/pecas", heading: "Peças" },
  { path: "/modulos/almoxarifado", heading: "Almoxarifado" },
  { path: "/modulos/dados-operacao", heading: "Utilização da frota" },
  { path: "/modulos/visao-historica", heading: "Visão histórica" },
  { path: "/modulos/portal-distribuidor", heading: "Portal Distribuidor" },
  { path: "/modulos/servicos", heading: "Serviços" },
] as const;

for (const route of routes) test(`rota ${route.path} sem erro de console`, async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.goto(route.path);
  await expect(page.getByRole("heading", { name: route.heading, level: 1, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Em construção" })).toHaveCount(0);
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
  await expect(page.locator(".animate-route-enter")).toHaveCSS("opacity", "1");
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]).analyze();
  expect(result.violations.filter((violation) => violation.impact === "critical" || violation.impact === "serious")).toEqual([]);
});