import { test as setup, expect } from "@playwright/test";

setup.skip(!process.env.KXFLEET_INTEGRATION, "Defina KXFLEET_INTEGRATION=1 com a stack e o seed reais.");

setup("login real reutilizável", async ({ page }) => {
  const email = process.env.KXFLEET_EMAIL;
  const password = process.env.KXFLEET_PASSWORD;
  if (!email || !password) throw new Error("Defina KXFLEET_EMAIL e KXFLEET_PASSWORD para a integração real.");
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hoje" })).toBeVisible();
  await page.context().storageState({ path: "playwright/.auth/integration.json" });
});
