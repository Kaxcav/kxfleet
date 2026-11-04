import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const out = path.resolve('evidence/session');
await fs.mkdir(out, { recursive: true });
const login = process.env.RABBOT_LOGIN;
const password = process.env.RABBOT_PASSWORD;
if (!login || !password) throw new Error('RABBOT_LOGIN e RABBOT_PASSWORD são obrigatórios');

const network = [];
const consoleMessages = [];
const pageErrors = [];
const websockets = [];
const pendingBodies = new Set();
const startedAt = new Date().toISOString();

const sensitiveKey = /pass|secret|token|authorization|cookie|email|phone|cpf|cnpj|session|credential|api[-_]?key|access[-_]?key/i;
const identityKey = /^(id|uuid|sub|user_?id|tenant_?id|account_?id|customer_?id|company_?id|organization_?id)$/i;

function cleanUrl(raw) {
  try {
    const url = new URL(raw);
    for (const key of [...url.searchParams.keys()]) {
      if (url.searchParams.has(key)) url.searchParams.set(key, sensitiveKey.test(key) || identityKey.test(key) ? '<redacted>' : '<value>');
    }
    url.pathname = url.pathname.split('/').map((part) => {
      if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part)) return ':uuid';
      if (/^\d{5,}$/.test(part)) return ':id';
      return part;
    }).join('/');
    return url.toString();
  } catch {
    return raw;
  }
}

function sanitize(value, key = '', depth = 0) {
  if (depth > 10) return '<max-depth>';
  if (value == null) return value;
  if (sensitiveKey.test(key)) return '<redacted>';
  if (identityKey.test(key)) return '<redacted-id>';
  if (typeof value === 'string') {
    if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return '<redacted-jwt>';
    return value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '<email>').slice(0, 2000);
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 5).map((item) => sanitize(item, '', depth + 1));
  const result = {};
  for (const [childKey, childValue] of Object.entries(value).slice(0, 150)) {
    result[childKey] = sanitize(childValue, childKey, depth + 1);
  }
  return result;
}

function shape(value, depth = 0) {
  if (depth > 8) return '...';
  if (value === null) return 'null';
  if (Array.isArray(value)) return { type: 'array', length: value.length, items: value.length ? shape(value[0], depth + 1) : 'unknown' };
  if (typeof value === 'object') {
    const result = {};
    for (const [key, child] of Object.entries(value).slice(0, 150)) result[key] = shape(child, depth + 1);
    return result;
  }
  return typeof value;
}

function parseMaybeJson(text) {
  try { return JSON.parse(text); } catch { return null; }
}

function safeHeaders(headers) {
  const result = {};
  for (const [key, value] of Object.entries(headers)) {
    result[key] = /set-cookie|authorization|cookie/i.test(key) ? '<redacted>' : value;
  }
  return result;
}

async function saveJson(name, value) {
  await fs.writeFile(path.join(out, name), JSON.stringify(value, null, 2));
}

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--disable-dev-shm-usage'],
});
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  locale: 'pt-BR',
  ignoreHTTPSErrors: false,
});
const page = await context.newPage();
page.setDefaultTimeout(30000);

await page.addInitScript(() => {
  window.__architectureProbe = { longtasks: [], lcp: [], cls: [], events: [] };
  const observe = (type, callback, options = {}) => {
    try {
      const observer = new PerformanceObserver((list) => callback(list.getEntries()));
      observer.observe({ type, buffered: true, ...options });
    } catch {}
  };
  observe('longtask', (entries) => {
    for (const entry of entries) window.__architectureProbe.longtasks.push({ startTime: entry.startTime, duration: entry.duration, name: entry.name });
  });
  observe('largest-contentful-paint', (entries) => {
    for (const entry of entries) window.__architectureProbe.lcp.push({ startTime: entry.startTime, renderTime: entry.renderTime, loadTime: entry.loadTime, size: entry.size, url: entry.url, tagName: entry.element?.tagName, text: entry.element?.textContent?.slice(0, 200) });
  });
  observe('layout-shift', (entries) => {
    for (const entry of entries) if (!entry.hadRecentInput) window.__architectureProbe.cls.push({ startTime: entry.startTime, value: entry.value });
  });
  observe('event', (entries) => {
    for (const entry of entries) window.__architectureProbe.events.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration, processingStart: entry.processingStart, processingEnd: entry.processingEnd, interactionId: entry.interactionId });
  }, { durationThreshold: 16 });
});

page.on('console', (message) => consoleMessages.push({ at: Date.now(), type: message.type(), text: message.text().slice(0, 5000), location: message.location() }));
page.on('pageerror', (error) => pageErrors.push({ at: Date.now(), message: error.message, stack: error.stack }));
page.on('requestfailed', (request) => network.push({ phase: 'failed', at: Date.now(), method: request.method(), url: cleanUrl(request.url()), resourceType: request.resourceType(), failure: request.failure() }));
page.on('websocket', (socket) => {
  const ws = { url: cleanUrl(socket.url()), openedAt: Date.now(), framesSent: [], framesReceived: [], errors: [], closedAt: null };
  websockets.push(ws);
  socket.on('framesent', (event) => {
    const raw = typeof event.payload === 'string' ? event.payload : `<binary:${event.payload.length} bytes>`;
    const parsed = typeof event.payload === 'string' ? parseMaybeJson(event.payload) : null;
    ws.framesSent.push({ at: Date.now(), bytes: typeof event.payload === 'string' ? event.payload.length : event.payload.length, data: parsed ? sanitize(parsed) : raw.slice(0, 3000) });
  });
  socket.on('framereceived', (event) => {
    const raw = typeof event.payload === 'string' ? event.payload : `<binary:${event.payload.length} bytes>`;
    const parsed = typeof event.payload === 'string' ? parseMaybeJson(event.payload) : null;
    ws.framesReceived.push({ at: Date.now(), bytes: typeof event.payload === 'string' ? event.payload.length : event.payload.length, data: parsed ? sanitize(parsed) : raw.slice(0, 3000) });
  });
  socket.on('socketerror', (error) => ws.errors.push(String(error)));
  socket.on('close', () => { ws.closedAt = Date.now(); });
});

page.on('response', (response) => {
  const request = response.request();
  const entry = {
    phase: 'response',
    at: Date.now(),
    method: request.method(),
    url: cleanUrl(response.url()),
    status: response.status(),
    resourceType: request.resourceType(),
    fromServiceWorker: response.fromServiceWorker(),
    headers: safeHeaders(response.headers()),
    requestHeaders: safeHeaders(request.headers()),
    timing: request.timing(),
    postDataShape: request.postData() ? shape(parseMaybeJson(request.postData()) ?? '<non-json>') : null,
  };
  network.push(entry);
  const contentType = response.headers()['content-type'] || '';
  if ((request.resourceType() === 'xhr' || request.resourceType() === 'fetch' || contentType.includes('json')) && response.status() < 400) {
    const task = (async () => {
      try {
        const body = await response.body();
        entry.responseBytes = body.length;
        const text = body.toString('utf8');
        const json = parseMaybeJson(text);
        if (json !== null) {
          entry.responseShape = shape(json);
          const hash = crypto.createHash('sha256').update(response.url()).digest('hex').slice(0, 12);
          await saveJson(`response-${hash}.json`, { url: cleanUrl(response.url()), method: request.method(), status: response.status(), responseBytes: body.length, sample: sanitize(json) });
        } else {
          entry.responseTextPreview = sanitize(text.slice(0, 1000));
        }
      } catch (error) {
        entry.bodyCaptureError = String(error);
      }
    })();
    pendingBodies.add(task);
    task.finally(() => pendingBodies.delete(task));
  }
});

let loginError = null;
try {
  await page.goto('https://app-v3.rabbot.co/indicators', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(5000);
  await saveJson('login-page.json', {
    url: page.url(),
    title: await page.title(),
    text: sanitize(await page.locator('body').innerText()),
    inputs: await page.locator('input').evaluateAll((inputs) => inputs.map((input) => ({ type: input.type, name: input.name, id: input.id, placeholder: input.placeholder, autocomplete: input.autocomplete }))),
    buttons: await page.locator('button').evaluateAll((buttons) => buttons.map((button) => ({ type: button.type, text: button.innerText, disabled: button.disabled }))),
  });
  await page.screenshot({ path: path.join(out, '01-login.png'), fullPage: true });

  const emailInput = page.locator('input[type="email"], input[name*="email" i], input[name*="login" i], input[name*="user" i]').first();
  const passwordInput = page.locator('input[type="password"]').first();
  if (await emailInput.count() && await passwordInput.count()) {
    await emailInput.fill(login);
    await passwordInput.fill(password);
    const submit = page.locator('button[type="submit"], button:has-text("Entrar"), button:has-text("Login"), button:has-text("Acessar")').first();
    if (await submit.count()) await submit.click();
    else await passwordInput.press('Enter');
    await page.waitForTimeout(12000);
  } else {
    loginError = 'Campos de login não encontrados automaticamente';
  }
} catch (error) {
  loginError = String(error);
}

await page.waitForTimeout(30000);
await page.screenshot({ path: path.join(out, '02-current.png'), fullPage: true });

const runtime = await page.evaluate(async () => {
  const storageData = (storage) => Object.fromEntries(Object.keys(storage).map((key) => {
    const value = storage.getItem(key) || '';
    const jwt = value.match(/^eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/);
    let jwtPayload = null;
    if (jwt) {
      try { jwtPayload = JSON.parse(decodeURIComponent(escape(atob(jwt[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch {}
    }
    let parsed = null;
    try { parsed = JSON.parse(value); } catch {}
    return [key, { length: value.length, jwtPayload, jsonKeys: parsed && typeof parsed === 'object' ? Object.keys(parsed) : null, preview: /token|secret|pass|session|auth|credential/i.test(key) ? '<redacted>' : value.slice(0, 1000) }];
  }));
  let serviceWorkers = [];
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations();
    serviceWorkers = (registrations || []).map((registration) => ({ scope: registration.scope, active: registration.active?.scriptURL, waiting: registration.waiting?.scriptURL, installing: registration.installing?.scriptURL }));
  } catch {}
  let caches = [];
  try {
    const names = await window.caches?.keys();
    caches = [];
    for (const name of names || []) {
      const cache = await window.caches.open(name);
      const requests = await cache.keys();
      caches.push({ name, entries: requests.length, urls: requests.slice(0, 100).map((request) => request.url) });
    }
  } catch {}
  const reactRoots = [...document.querySelectorAll('*')].filter((element) => Object.keys(element).some((key) => key.startsWith('__reactContainer') || key.startsWith('__reactFiber'))).length;
  const devtoolsHook = window.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  return {
    url: location.href,
    title: document.title,
    userAgent: navigator.userAgent,
    bodyText: document.body.innerText.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '<email>').slice(0, 50000),
    scripts: [...document.scripts].map((script) => ({ src: script.src, type: script.type, async: script.async, defer: script.defer, crossOrigin: script.crossOrigin })),
    links: [...document.querySelectorAll('link')].map((link) => ({ rel: link.rel, href: link.href, as: link.as, type: link.type })),
    htmlAttributes: Object.fromEntries([...document.documentElement.attributes].map((attribute) => [attribute.name, attribute.value])),
    bodyAttributes: Object.fromEntries([...document.body.attributes].map((attribute) => [attribute.name, attribute.value])),
    frameworkHints: {
      reactRoots,
      reactRenderers: devtoolsHook?.renderers ? [...devtoolsHook.renderers.values()].map((renderer) => ({ version: renderer.version, bundleType: renderer.bundleType })) : [],
      nextData: Boolean(document.getElementById('__NEXT_DATA__')),
      nuxt: Boolean(window.__NUXT__),
      vueApps: [...document.querySelectorAll('*')].filter((element) => element.__vue_app__).length,
      angularVersion: window.ng?.version?.full || document.querySelector('[ng-version]')?.getAttribute('ng-version'),
      svelteKeys: [...document.querySelectorAll('*')].slice(0, 500).flatMap((element) => Object.keys(element).filter((key) => /svelte/i.test(key))).slice(0, 20),
      webpackChunkGlobals: Object.keys(window).filter((key) => /webpack|vite|parcel|rollup/i.test(key)),
      globalKeys: Object.keys(window).filter((key) => /redux|zustand|pinia|mobx|apollo|query|store|pusher|socket|sentry|pendo|intercom/i.test(key)),
    },
    localStorage: storageData(localStorage),
    sessionStorage: storageData(sessionStorage),
    indexedDBDatabases: indexedDB.databases ? await indexedDB.databases() : [],
    serviceWorkers,
    caches,
    navigation: performance.getEntriesByType('navigation').map((entry) => entry.toJSON()),
    resources: performance.getEntriesByType('resource').map((entry) => entry.toJSON()),
    paints: performance.getEntriesByType('paint').map((entry) => entry.toJSON()),
    probe: window.__architectureProbe,
  };
});

runtime.cookies = (await context.cookies()).map((cookie) => ({ name: cookie.name, domain: cookie.domain, path: cookie.path, expires: cookie.expires, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, valueLength: cookie.value.length, jwtLike: /^eyJ[^.]+\.[^.]+\.[^.]+$/.test(cookie.value) }));
runtime.browserVersion = browser.version();
runtime.loginError = loginError;

const cdp = await context.newCDPSession(page);
await cdp.send('Performance.enable');
const cdpMetrics = await cdp.send('Performance.getMetrics');
runtime.cdpMetrics = cdpMetrics.metrics;

await saveJson('runtime.json', sanitize(runtime));
await saveJson('network.json', network);
await saveJson('websockets.json', websockets);
await saveJson('console.json', { startedAt, finishedAt: new Date().toISOString(), messages: consoleMessages, pageErrors });
await saveJson('summary.json', { startedAt, finishedAt: new Date().toISOString(), finalUrl: cleanUrl(page.url()), loginError, networkEntries: network.length, websockets: websockets.length, consoleMessages: consoleMessages.length, pageErrors: pageErrors.length });

await Promise.allSettled([...pendingBodies]);
await saveJson('network.json', network);
await browser.close();
console.log(JSON.stringify({ finalUrl: page.url(), loginError, networkEntries: network.length, websockets: websockets.length, out }, null, 2));
