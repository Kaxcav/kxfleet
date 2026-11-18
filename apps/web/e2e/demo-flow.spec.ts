import { test, expect } from "@playwright/test";
import { mockApi, mockLiveEventSource } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockLiveEventSource(page); await mockApi(page); });

test("Início → não conformidade crítica → criar O.S. → abrir checklist no painel e ampliar a foto", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Checklists feitos hoje/ })).toBeVisible();

  await page.evaluate(async () => { await fetch("http://127.0.0.1:8080/v1/demo/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rate_per_min: 60, duration_min: 1 }) }); });
  await page.evaluate(() => { (window as unknown as { __kxEmit(): void }).__kxEmit(); });
  await expect(page.getByText("XYZ9K88").first()).toBeVisible({ timeout: 2_000 });
  await expect(page.getByRole("link", { name: /Checklists feitos hoje/ })).toBeVisible({ timeout: 2_000 });

  await page.getByRole("link", { name: /Não conformidades críticas abertas/ }).click();
  await expect(page).toHaveURL(/\/nao-conformidades\?.*status=open.*severity=critical|\/nao-conformidades\?.*severity=critical.*status=open/);
  await expect(page.getByText("freio servico").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Criar O.S.", exact: true }).first()).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await page.getByRole("button", { name: "Criar O.S.", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Criar O.S.", exact: true }).click();
  await expect(page.getByText("O.S. criada para ABC1D23.")).toBeVisible();
  await page.getByRole("button", { name: "Abrir checklist", exact: true }).click();
  await expect(page).toHaveURL(/\/checklists\?.*vehicle_id=vehicle-e2e/);
  // A lista abre o detalhe num painel lateral (não numa página nova).
  await page.getByRole("row", { name: /ABC1D23/ }).click();
  const panel = page.getByRole("dialog");
  await expect(panel.getByText("Selo de autenticidade")).toBeVisible();
  await panel.getByRole("button", { name: "Ampliar foto desta resposta" }).first().click();
  await expect(page.getByRole("heading", { name: "Foto do checklist" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Foto 1 do checklist" })).toBeVisible();
});

test("reduced motion desliga a entrada animada do alerta crítico", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/alertas");
  const row = page.locator(".animate-critical-enter").first();
  await expect(row).toBeVisible();
  await expect(row).toHaveCSS("animation-name", "none");
});
