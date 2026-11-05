/* eslint-disable @typescript-eslint/no-require-imports -- o hook do LHCI é carregado como CommonJS. */
const fs = require("node:fs");
const path = require("node:path");

// LHCI executa este script antes de cada URL. O estado é gerado pelo setup
// Playwright (mock para desenvolvimento ou integration para stack real).
module.exports = async (page, { url }) => {
  const statePath = process.env.KXFLEET_STORAGE_STATE ?? path.join(__dirname, "playwright", ".auth", "user.json");
  if (!fs.existsSync(statePath)) {
    throw new Error(`storageState não encontrado: ${statePath}. Rode o setup Playwright antes do Lighthouse.`);
  }
  const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
  const origin = new URL(url).origin;
  const cookies = (state.cookies ?? []).map((cookie) => ({
    name: cookie.name,
    value: cookie.value,
    url: origin,
    path: cookie.path ?? "/",
    httpOnly: Boolean(cookie.httpOnly),
    secure: Boolean(cookie.secure),
    sameSite: cookie.sameSite ?? "Lax",
  }));
  if (cookies.length > 0) await page.setCookie(...cookies);

  const storedOrigin = (state.origins ?? []).find((entry) => entry.origin === origin);
  await page.evaluateOnNewDocument((entries) => {
    for (const [key, value] of entries) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
    }
  }, storedOrigin?.localStorage ?? []);
};
