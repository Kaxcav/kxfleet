import { test, expect } from "@playwright/test";
import { mockApi, mockLiveEventSource } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockLiveEventSource(page); await mockApi(page); });

test("login → Hoje → NC crítica → criar OS → abrir checklist e foto", async ({ page }) => {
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
  await expect(page.getByRole("button", { name: "Criar OS", exact: true }).first()).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await page.getByRole("button", { name: "Criar O.S.", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Criar O.S.", exact: true }).click();
  await expect(page.getByText("O.S. criada para ABC1D23.")).toBeVisible();
  await page.getByRole("button", { name: "Abrir checklist", exact: true }).click();
  await expect(page).toHaveURL(/\/checklists\?.*vehicle_id=vehicle-e2e/);
  await page.getByRole("link", { name: /ABC1D23 Reprovado/ }).click();
  await expect(page.getByRole("heading", { name: "Checklist ABC1D23" })).toBeVisible();
  await expect(page.getByText("Integridade")).toBeVisible();
  await page.getByRole("button", { name: "Ampliar foto de freio_servico" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("img", { name: "Evidência 1 da vistoria" })).toBeVisible();
});

test("reduced motion desliga a entrada animada do feed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const row = page.locator(".animate-feed-enter").first();
  await expect(row).toBeVisible();
  await expect(row).toHaveCSS("animation-name", "none");
});
