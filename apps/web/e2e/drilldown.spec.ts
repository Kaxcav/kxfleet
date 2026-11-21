import { test, expect } from "@playwright/test";
import { mockApi } from "./fixtures";

const cases = [
  { tab: "vistorias", title: "Checklists no período", path: "/checklists", param: null },
  { tab: "vistorias", title: "Aprovadas", path: "/checklists", param: ["result", "approved"] },
  { tab: "vistorias", title: "Reprovadas", path: "/checklists", param: ["result", "rejected"] },
  { tab: "vistorias", title: "Dias entre checklists", path: "/checklists", param: null },
  { tab: "vistorias", title: "Checklists por filial", path: "/checklists", param: ["unit_id", "unit-sbc"] },
  { tab: "vistorias", title: "Distribuição por resultado", path: "/checklists", param: ["result", "approved"] },
  { tab: "vistorias", title: "Checklists por operador", path: "/checklists", param: ["inspector_user_id", "user-1"] },
  { tab: "nao-conformidades", title: "Não conformidades no período", path: "/nao-conformidades", param: null },
  { tab: "nao-conformidades", title: "Não conformidades no mês", path: "/nao-conformidades", param: null },
  { tab: "nao-conformidades", title: "Índice de não conformidades", path: "/nao-conformidades", param: null },
  { tab: "nao-conformidades", title: "Não conformidades por categoria", path: "/nao-conformidades", param: ["nc_category_id", "cat-freios"] },
  { tab: "nao-conformidades", title: "Não conformidades por período", path: "/nao-conformidades", param: null },
  { tab: "nao-conformidades", title: "Índice de não conformidades por ativo", path: "/nao-conformidades", param: ["vehicle_id", "vehicle-e2e"] },
] as const;

for (const item of cases) test(`drill-down: ${item.title}`, async ({ page }) => {
  await mockApi(page);
  await page.goto(`/indicadores?tab=${item.tab}`);
  const button = page.getByRole("button", { name: `Detalhar ${item.title}`, exact: true });
  await expect(button).toBeVisible();
  const filteredRequest = item.param ? page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === `/v1${item.path === "/checklists" ? "/checklists" : "/nonconformities"}` && url.searchParams.get(item.param[0]) === item.param[1];
  }) : undefined;
  await button.click();
  const url = new URL(page.url());
  expect(url.pathname).toBe(item.path);
  if (item.param) {
    expect(url.searchParams.get(item.param[0])).toBe(item.param[1]);
    await filteredRequest;
  }
  await expect(page.getByRole("heading", { name: item.path === "/checklists" ? "Checklists realizados" : "Não conformidades", level: 1, exact: true })).toBeVisible();
});


test("drill-down remove filtros de telas anteriores", async ({ page }) => {
  await mockApi(page);
  await page.goto("/indicadores?tab=vistorias&vehicle_id=veiculo-antigo&status=open&severity=critical&result=rejected");
  await page.getByRole("button", { name: "Detalhar Checklists no período", exact: true }).click();
  const url = new URL(page.url());
  expect(url.pathname).toBe("/checklists");
  expect(url.searchParams.has("vehicle_id")).toBe(false);
  expect(url.searchParams.has("status")).toBe(false);
  expect(url.searchParams.has("severity")).toBe(false);
  expect(url.searchParams.has("result")).toBe(false);
});
