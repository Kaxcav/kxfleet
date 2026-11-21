import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

test.beforeEach(async ({ page }) => { await mockApi(page); });

test("recuperação não revela se o e-mail existe", async ({ page }) => {
  await page.route("http://127.0.0.1:8080/v1/auth/forgot", async (route) => { await route.fulfill({ status: 202, body: "" }); });
  await page.goto("/esqueci-senha");
  await page.getByLabel("E-mail").fill("desconhecido@example.com");
  await page.getByRole("button", { name: "Enviar link" }).click();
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
  await expect(page.getByRole("heading", { name: "Início" })).toBeVisible();
});

// --- Formulário por link (tela pública /checklist/aberto/$token) ---

const API = "http://127.0.0.1:8080/v1/public/forms/tok-e2e";

const readyForm = {
  situation: "ready", message: "Pronto para preencher.", expires_at: "2026-11-25T02:57:43-03:00", require_email_code: false,
  company: { name: "Transnorte" },
  form: {
    name: "Vistoria externa", version_id: "ver-1", version: 1,
    schema: { sections: [{ code: "s", label: "Seção", items: [
      { code: "freio", label: "O freio está bom?", type: "single_choice", required: true, options: [{ code: "sim", label: "Sim", attention: false }, { code: "nao", label: "Não", attention: true }] },
      { code: "obs", label: "Alguma observação?", type: "text", required: true },
    ] }], settings: { presentation: "one_per_screen", require_final_signature: false } },
  },
  asset: { plate: "ABC1D23", description: "Volvo FH" }, header_fields: [],
  limits: { max_files: 30, max_image_bytes: 2097152, max_document_bytes: 15728640, max_video_bytes: 52428800, max_items: 2000, max_submit_bytes: 1048576 },
};

test("terceiro responde o formulário por link: uma questão por tela, auto-avanço e envio", async ({ page }) => {
  let submitted: Record<string, unknown> | undefined;
  await page.route(API, async (route) => { await route.fulfill({ json: readyForm }); });
  await page.route(`${API}/submit`, async (route) => {
    submitted = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({ json: { accepted: true, replay: false, result: "approved_with_restrictions", protocol: "01a1ed3b-87ab-71fe-ae85-95f1012168cb", answered_at: "2026-11-18T05:57:43Z" } });
  });
  await page.goto("/checklist/aberto/tok-e2e");
  await expect(page.getByRole("heading", { name: "Vistoria externa" })).toBeVisible();
  await expect(page.getByText("ABC1D23")).toBeVisible();
  await page.getByLabel("Seu nome").fill("João da Oficina");
  await page.getByRole("button", { name: "Começar" }).click();
  await expect(page.getByRole("heading", { name: /O freio está bom\?/ })).toBeVisible();
  await page.getByRole("radio", { name: "Não" }).click();
  await expect(page.getByRole("heading", { name: /Alguma observação\?/ })).toBeVisible();
  await page.getByRole("button", { name: "Anterior" }).click();
  await expect(page.getByRole("radio", { name: "Não", checked: true })).toBeVisible();
  await page.getByRole("radio", { name: "Não" }).click();
  await page.getByPlaceholder("Digite a resposta aqui").fill("Pastilha gasta");
  await page.getByRole("button", { name: "Confirmar resposta" }).click();
  await expect(page.getByRole("heading", { name: "Confira e finalize o formulário" })).toBeVisible();
  await page.getByRole("button", { name: "Finalizar formulário" }).click();
  await expect(page.getByRole("heading", { name: "Formulário enviado com sucesso!" })).toBeVisible();
  expect(submitted).toMatchObject({ version_id: "ver-1", responder: { name: "João da Oficina" }, items: [
    { item_code: "freio", answer: "nok", value_options: ["nao"] }, { item_code: "obs", answer: "ok", value_text: "Pastilha gasta" },
  ] });
  expect(typeof submitted?.client_id).toBe("string");
});

test("link já respondido mostra a mensagem clara, sem erro técnico", async ({ page }) => {
  await page.route(API, async (route) => { await route.fulfill({ json: { situation: "answered", message: "Já respondido." } }); });
  await page.goto("/checklist/aberto/tok-e2e");
  await expect(page.getByRole("heading", { name: "Esse formulário já foi preenchido!" })).toBeVisible();
});

test("link vencido, cancelado e desligado têm telas próprias", async ({ page }) => {
  for (const [situation, title] of [["expired", "Este link venceu"], ["cancelled", "Este link foi cancelado"], ["disabled", "Este formulário não está disponível agora"]] as const) {
    await page.route(API, async (route) => { await route.fulfill({ json: { situation, message: "x" } }); });
    await page.goto("/checklist/aberto/tok-e2e");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await page.unroute(API);
  }
});

test("link que exige código por e-mail: pede o código, confere e abre o formulário", async ({ page }) => {
  const receipts: (string | undefined)[] = [];
  await page.route(API, async (route) => {
    const receipt = route.request().headers()["x-form-receipt"];
    receipts.push(receipt);
    await route.fulfill({ json: receipt ? { ...readyForm, require_email_code: true } : { situation: "code_required", message: "x", recipient_hint: "o***@exemplo.com.br" } });
  });
  await page.route(`${API}/code/request`, async (route) => { await route.fulfill({ status: 202, json: { message: "ok", sent: true } }); });
  await page.route(`${API}/code/verify`, async (route) => {
    const { code } = route.request().postDataJSON() as { code: string };
    if (code !== "483920") await route.fulfill({ status: 400, contentType: "application/problem+json", json: { type: "urn:kxfleet:invalid_code", title: "x", status: 400 } });
    else await route.fulfill({ json: { receipt: "rec-1", receipt_expires_at: "2026-11-18T06:57:43Z" } });
  });
  await page.goto("/checklist/aberto/tok-e2e");
  await page.getByRole("button", { name: "Enviar código por e-mail" }).click();
  await expect(page.getByText(/o\*\*\*@exemplo\.com\.br/).first()).toBeVisible();
  await page.getByLabel("Código de 6 números").fill("111111");
  await page.getByRole("button", { name: "Confirmar código" }).click();
  await expect(page.getByText("Código inválido ou expirado.")).toBeVisible();
  await page.getByLabel("Código de 6 números").fill("483920");
  await page.getByRole("button", { name: "Confirmar código" }).click();
  await expect(page.getByRole("heading", { name: "Vistoria externa" })).toBeVisible();
  expect(receipts).toContain("rec-1");
});

test("link desconhecido não mostra erro técnico", async ({ page }) => {
  await page.route(API, async (route) => { await route.fulfill({ json: { situation: "unavailable", message: "x" } }); });
  await page.route("http://127.0.0.1:8080/v1/public/ext/checklist_open/tok-e2e", async (route) => { await route.fulfill({ status: 404, json: { error: "not found" } }); });
  await page.goto("/checklist/aberto/tok-e2e");
  await expect(page.getByRole("heading", { name: "Esse link não funciona" })).toBeVisible();
});
