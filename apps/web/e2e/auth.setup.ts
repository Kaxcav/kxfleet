import { test as setup, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

setup("login reutilizável", async ({ page }) => {
  await mockApi(page);
  await page.route("http://127.0.0.1:8080/v1/auth/login**", async (route) => {
    await route.fulfill({ json: { user: { id: "user-1", email: "admin@hypercloud.demo", name: "Admin Hypercloud", status: "active", created_at: "2026-11-04T00:00:00Z" }, csrf_token: "csrf-e2e" }, headers: { "set-cookie": "kx_session=e2e; Path=/; HttpOnly; SameSite=Lax" } });
  });
  await page.goto("/login");
  await page.getByLabel("E-mail").fill("admin@hypercloud.demo");
  await page.getByLabel("Senha", { exact: true }).fill("senha-de-teste-e2e");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL("http://127.0.0.1:5173/");
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
  await page.context().storageState({ path: "playwright/.auth/user.json" });
});
