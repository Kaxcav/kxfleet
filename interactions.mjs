import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';

const out = 'evidence/interactions';
await fs.mkdir(out, { recursive: true });
const cleanUrl = (raw) => {
  const url = new URL(raw);
  for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, '<redacted>');
  url.pathname = url.pathname.split('/').map((part) => /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part) ? ':uuid' : /^[0-9a-f]{24}$/i.test(part) ? ':objectId' : /^\d{5,}$/.test(part) ? ':id' : part).join('/');
  return url.toString();
};
const shape = (value, depth = 0) => {
  if (depth > 7) return '...';
  if (value === null) return 'null';
  if (Array.isArray(value)) return { type: 'array', length: value.length, items: value.length ? shape(value[0], depth + 1) : 'unknown' };
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, child]) => [key, shape(child, depth + 1)]));
  return typeof value;
};
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'pt-BR' });
await context.addInitScript(() => {
  window.__events = [];
  window.__longtasks = [];
  try { new PerformanceObserver((list) => list.getEntries().forEach((entry) => window.__events.push({ name: entry.name, duration: entry.duration, startTime: entry.startTime, processingStart: entry.processingStart, processingEnd: entry.processingEnd, interactionId: entry.interactionId }))).observe({ type: 'event', buffered: true, durationThreshold: 16 }); } catch {}
  try { new PerformanceObserver((list) => list.getEntries().forEach((entry) => window.__longtasks.push({ startTime: entry.startTime, duration: entry.duration }))).observe({ type: 'longtask', buffered: true }); } catch {}
});
const page = await context.newPage();
const responses = [];
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));
page.on('response', (response) => {
  const request = response.request();
  const url = cleanUrl(response.url());
  if (/api-v3|powerbi|powerapps|analysiswindows|pbivisuals|appsource/.test(url)) responses.push({ at: Date.now(), method: request.method(), url, status: response.status(), type: request.resourceType(), timing: request.timing(), contentLength: response.headers()['content-length'], contentType: response.headers()['content-type'], cacheControl: response.headers()['cache-control'], server: response.headers().server, postDataShape: request.postData() ? shape((() => { try { return JSON.parse(request.postData()); } catch { return '<non-json>'; } })()) : null });
});
await page.goto('https://app-v3.rabbot.co/indicators', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(5000);
await page.locator('input[type="email"], input[name*="email" i], input[name*="login" i], input[name*="user" i]').first().fill(process.env.RABBOT_LOGIN);
await page.locator('input[type="password"]').first().fill(process.env.RABBOT_PASSWORD);
await page.locator('button[type="submit"], button:has-text("Entrar")').first().click();
await page.waitForURL(/app-v3\.rabbot\.co\/(?!auth\/login)/, { timeout: 60000 });
await page.waitForTimeout(3000);
const remind = page.getByRole('button', { name: /Lembrar mais tarde/i });
if (await remind.count()) await remind.click();
const cdp = await context.newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
const loadStarted = Date.now();
await page.goto('https://app-v3.rabbot.co/indicators', { waitUntil: 'domcontentloaded', timeout: 60000 });
let reportReadyMs = null;
let reportText = '';
for (let attempt = 0; attempt < 90; attempt++) {
  const frame = page.frames().find((item) => /app\.powerbi\.com/.test(item.url()));
  if (frame) {
    try {
      reportText = await frame.locator('body').innerText();
      if (/Total de Vistorias/.test(reportText) && /Resultado inspeção/.test(reportText)) { reportReadyMs = Date.now() - loadStarted; break; }
    } catch {}
  }
  await page.waitForTimeout(1000);
}
await page.screenshot({ path: `${out}/01-ready.png`, fullPage: true });
const controls = page.locator('app-dashboard-controls');
const pbuttons = controls.locator('p-button');
const controlHtml = await controls.evaluate((element) => element.outerHTML);
const pbuttonCount = await pbuttons.count();
const steps = [];
async function step(name, action) {
  const started = Date.now();
  let error = null;
  try { await action(); } catch (caught) { error = String(caught); }
  await page.waitForTimeout(750);
  steps.push({ name, durationMs: Date.now() - started, error, text: (await page.locator('body').innerText()).slice(-500), fullscreen: await page.evaluate(() => Boolean(document.fullscreenElement)) });
}
if (pbuttonCount >= 6) {
  await step('zoom-in', () => pbuttons.nth(1).click());
  await step('zoom-out', () => pbuttons.nth(0).click());
  await step('reset-zoom', () => pbuttons.nth(2).click());
  await step('next-dashboard', () => pbuttons.nth(4).click());
  await page.waitForTimeout(5000);
  await step('previous-dashboard', () => pbuttons.nth(3).click());
  await page.waitForTimeout(5000);
  await step('fullscreen-enter', () => pbuttons.nth(5).click());
  await step('fullscreen-exit', () => pbuttons.nth(5).click());
}
const powerBiFrame = page.frames().find((item) => /app\.powerbi\.com/.test(item.url()));
if (powerBiFrame) {
  const byOperator = powerBiFrame.getByText('Por Operador', { exact: true });
  if (await byOperator.count()) {
    await step('powerbi-by-operator', () => byOperator.first().click());
    await page.waitForTimeout(3000);
    const byUnit = powerBiFrame.getByText('Por Unidade', { exact: true });
    if (await byUnit.count()) await step('powerbi-by-unit', () => byUnit.first().click());
  }
}
await page.screenshot({ path: `${out}/02-after-interactions.png`, fullPage: true });
const result = {
  reportReadyMs,
  pbuttonCount,
  controlHtml,
  steps,
  reportTextPreview: reportText.slice(0, 3000),
  performance: await page.evaluate(() => ({ events: window.__events, longtasks: window.__longtasks, navigation: performance.getEntriesByType('navigation').map((entry) => entry.toJSON()) })),
  responses,
  errors,
};
await fs.writeFile(`${out}/results.json`, JSON.stringify(result, null, 2));
await browser.close();
console.log(JSON.stringify({ reportReadyMs, pbuttonCount, steps: steps.map((step) => ({ name: step.name, error: step.error, fullscreen: step.fullscreen })), maxInteractionMs: Math.max(...result.performance.events.filter((entry) => entry.interactionId).map((entry) => entry.duration), 0), responses: responses.length, errors }, null, 2));
