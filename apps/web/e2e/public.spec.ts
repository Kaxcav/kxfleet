import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockApi(page); });

test("recuperação não revela se o e-mail existe", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/auth/forgot", async (route) => { await route.fulfill({ status: 202, body: "" }); });
  await page.goto("/esqueci-senha");
  await page.getByLabel("E-mail").fill("desconhecido@example.com");
  await page.getByRole("button", { name: "Enviar instruções" }).click();
  await expect(page.getByRole("heading", { name: "Verifique seu e-mail" })).toBeVisible();
});

test("convite cria conta e inicia sessão", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/auth/invite/token-e2e", async (route) => {
    if (route.request().method() === "GET") await route.fulfill({ json: { email: "novo@transnorte.demo", tenant_name: "Transnorte", memberships: [] } });
    else await route.fulfill({ json: { user: { id: "user-2", email: "novo@transnorte.demo", name: "Novo Usuário", status: "active", created_at: "2026-11-05T00:00:00Z" }, csrf_token: "csrf-e2e" } });
  });
  await page.goto("/convite/token-e2e");
  await page.getByLabel("Nome completo").fill("Novo Usuário");
  await page.getByLabel("Senha", { exact: true }).fill("senha-segura-e2e");
  await page.getByLabel("Confirmar senha").fill("senha-segura-e2e");
  await page.getByRole("button", { name: "Criar conta e entrar" }).click();
  await expect(page).toHaveURL("http://127.0.0.1:5173/");
  await expect(page.getByRole("heading", { name: "Hoje" })).toBeVisible();
});
