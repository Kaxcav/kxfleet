import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

test("capturas claro e escuro do shell", async ({ page }) => {
  await mockApi(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await page.screenshot({ path: "test-results/visual/shell-dark.png", fullPage: true });
  await page.getByRole("button", { name: "Ativar tema claro" }).click();
  await page.screenshot({ path: "test-results/visual/shell-light.png", fullPage: true });
});
