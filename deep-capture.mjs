import { chromium } from 'playwright-core';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const baseOut = path.resolve('evidence/deep');
await fs.mkdir(baseOut, { recursive: true });
const login = process.env.RABBOT_LOGIN;
const password = process.env.RABBOT_PASSWORD;
if (!login || !password) throw new Error('Credenciais ausentes');

const sensitive = /pass|secret|token|authorization|cookie|email|phone|cpf|cnpj|session|credential|api[-_]?key|access[-_]?key/i;
const ids = /^(id|uuid|sub|user_?id|tenant_?id|account_?id|customer_?id|company_?id|organization_?id)$/i;
const cleanUrl = (raw) => {
  try {
    const url = new URL(raw);
    for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, '<redacted>');
    url.pathname = url.pathname.split('/').map((part) => {
      if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(part)) return ':uuid';
      if (/^[0-9a-f]{24}$/i.test(part)) return ':objectId';
      if (/^\d{5,}$/.test(part)) return ':id';
      return part;
    }).join('/');
    return url.toString();
  } catch { return raw; }
};
const sanitize = (value, key = '', depth = 0) => {
  if (depth > 9) return '<max-depth>';
  if (value == null) return value;
  if (sensitive.test(key)) return '<redacted>';
  if (ids.test(key)) return '<redacted-id>';
  if (/^(name|userName|by)$/i.test(key) && typeof value === 'string') return '<redacted-person-or-name>';
  if (typeof value === 'string') {
    if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) return '<redacted-jwt>';
    return value.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '<email>').replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '<uuid>').replace(/\b[0-9a-f]{24}\b/gi, '<objectId>').slice(0, 1500);
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 4).map((item) => sanitize(item, '', depth + 1));
  const output = {};
  for (const [childKey, child] of Object.entries(value).slice(0, 150)) output[childKey] = sanitize(child, childKey, depth + 1);
  return output;
};
const shape = (value, depth = 0) => {
  if (depth > 8) return '...';
  if (value === null) return 'null';
  if (Array.isArray(value)) return { type: 'array', length: value.length, items: value.length ? shape(value[0], depth + 1) : 'unknown' };
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 150).map(([key, child]) => [key, shape(child, depth + 1)]));
  return typeof value;
};
const json = (text) => { try { return JSON.parse(text); } catch { return null; } };
const write = (out, name, value) => fs.writeFile(path.join(out, name), JSON.stringify(value, null, 2));
const safeHeaders = (headers) => Object.fromEntries(Object.entries(headers).map(([key, value]) => [key, /authorization|cookie|token/i.test(key) ? '<redacted>' : key.toLowerCase() === 'tenant-id' ? '<redacted-tenant-id>' : value]));

const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--disable-dev-shm-usage'] });

async function instrument(context, page, out, disableCache = false) {
  await fs.mkdir(out, { recursive: true });
  const state = { startedAt: new Date().toISOString(), cdp: [], responses: [], websockets: [], console: [], errors: [], failed: [] };
  const requests = new Map();
  const bodies = new Set();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (disableCache) await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  cdp.on('Network.requestWillBeSent', (event) => {
    const entry = {
      requestId: event.requestId,
      wallTime: event.wallTime,
      timestamp: event.timestamp,
      frameId: event.frameId,
      method: event.request.method,
      url: cleanUrl(event.request.url),
      type: event.type,
      initiator: event.initiator?.type,
      postDataShape: event.request.postData ? shape(json(event.request.postData) ?? '<non-json>') : null,
    };
    requests.set(event.requestId, entry);
    state.cdp.push(entry);
  });
  cdp.on('Network.responseReceived', (event) => {
    const entry = requests.get(event.requestId) || { requestId: event.requestId, url: cleanUrl(event.response.url) };
    Object.assign(entry, {
      responseTimestamp: event.timestamp,
      status: event.response.status,
      protocol: event.response.protocol,
      remoteIPAddress: event.response.remoteIPAddress,
      mimeType: event.response.mimeType,
      responseHeaders: safeHeaders(event.response.headers),
      timing: event.response.timing,
      fromDiskCache: event.response.fromDiskCache,
      fromServiceWorker: event.response.fromServiceWorker,
      fromPrefetchCache: event.response.fromPrefetchCache,
    });
  });
  cdp.on('Network.dataReceived', (event) => {
    const entry = requests.get(event.requestId);
    if (entry) entry.dataLength = (entry.dataLength || 0) + event.dataLength;
  });
  cdp.on('Network.loadingFinished', (event) => {
    const entry = requests.get(event.requestId);
    if (entry) Object.assign(entry, { finishedTimestamp: event.timestamp, encodedDataLength: event.encodedDataLength });
  });
  cdp.on('Network.loadingFailed', (event) => state.failed.push(sanitize(event)));
  page.on('console', (message) => state.console.push({ at: Date.now(), type: message.type(), text: sanitize(message.text()), location: sanitize(message.location()) }));
  page.on('pageerror', (error) => state.errors.push({ at: Date.now(), message: sanitize(error.message), stack: sanitize(error.stack) }));
  page.on('websocket', (socket) => {
    const ws = { url: cleanUrl(socket.url()), openedAt: Date.now(), sent: [], received: [], errors: [], closedAt: null };
    state.websockets.push(ws);
    const frame = (event, direction) => {
      const text = typeof event.payload === 'string' ? event.payload : null;
      const records = text?.split('\x1e').filter(Boolean).map((part) => json(part) ?? part) ?? [`<binary:${event.payload.length} bytes>`];
      for (let record of records) {
        if (record?.target === 'AddUser') record = { ...record, arguments: ['<user-id>', '<tenant-id>', null] };
        ws[direction].push({ at: Date.now(), bytes: event.payload.length, data: sanitize(record) });
      }
    };
    socket.on('framesent', (event) => frame(event, 'sent'));
    socket.on('framereceived', (event) => frame(event, 'received'));
    socket.on('socketerror', (error) => ws.errors.push(String(error)));
    socket.on('close', () => { ws.closedAt = Date.now(); });
  });
  page.on('response', (response) => {
    const request = response.request();
    const entry = { at: Date.now(), method: request.method(), url: cleanUrl(response.url()), status: response.status(), type: request.resourceType(), headers: safeHeaders(response.headers()), requestHeaders: safeHeaders(request.headers()), timing: request.timing(), postDataShape: request.postData() ? shape(json(request.postData()) ?? '<non-json>') : null };
    state.responses.push(entry);
    const type = response.headers()['content-type'] || '';
    if ((request.resourceType() === 'xhr' || request.resourceType() === 'fetch' || type.includes('json')) && response.status() < 400) {
      const task = (async () => {
        try {
          const body = await response.body();
          entry.responseBytes = body.length;
          if (body.length > 15_000_000) return;
          const parsed = json(body.toString('utf8'));
          if (parsed !== null) {
            entry.responseShape = shape(parsed);
            const hash = crypto.createHash('sha256').update(response.url()).digest('hex').slice(0, 12);
            await write(out, `response-${hash}.json`, { url: entry.url, method: entry.method, status: entry.status, responseBytes: body.length, sample: sanitize(parsed) });
          }
        } catch (error) { entry.bodyError = String(error); }
      })();
      bodies.add(task);
      task.finally(() => bodies.delete(task));
    }
  });
  state.finish = async () => {
    await Promise.allSettled([...bodies]);
    state.finishedAt = new Date().toISOString();
    state.performanceMetrics = (await cdp.send('Performance.getMetrics')).metrics;
    await write(out, 'capture.json', state);
    await write(out, 'cdp-network.json', [...requests.values()].map((entry) => sanitize(entry)));
    await write(out, 'responses.json', state.responses);
    await write(out, 'websockets.json', state.websockets);
  };
  return state;
}

async function addPerformanceProbe(context) {
  await context.addInitScript(() => {
    window.__probe = { longtasks: [], lcp: [], cls: [], events: [] };
    const observe = (type, callback, options = {}) => {
      try { new PerformanceObserver((list) => callback(list.getEntries())).observe({ type, buffered: true, ...options }); } catch {}
    };
    observe('longtask', (entries) => entries.forEach((entry) => window.__probe.longtasks.push({ startTime: entry.startTime, duration: entry.duration, attribution: entry.attribution?.map((item) => ({ name: item.name, containerType: item.containerType, containerSrc: item.containerSrc, containerName: item.containerName, containerId: item.containerId })) })));
    observe('largest-contentful-paint', (entries) => entries.forEach((entry) => window.__probe.lcp.push({ startTime: entry.startTime, renderTime: entry.renderTime, loadTime: entry.loadTime, size: entry.size, url: entry.url, tagName: entry.element?.tagName, text: entry.element?.textContent?.slice(0, 200) })));
    observe('layout-shift', (entries) => entries.forEach((entry) => { if (!entry.hadRecentInput) window.__probe.cls.push({ startTime: entry.startTime, value: entry.value }); }));
    observe('event', (entries) => entries.forEach((entry) => window.__probe.events.push({ name: entry.name, startTime: entry.startTime, duration: entry.duration, processingStart: entry.processingStart, processingEnd: entry.processingEnd, interactionId: entry.interactionId })), { durationThreshold: 16 });
  });
}

async function inspect(page, out, label) {
  await page.screenshot({ path: path.join(out, `${label}.png`), fullPage: true });
  const result = await page.evaluate(async () => {
    const storage = (store) => Object.fromEntries(Object.keys(store).map((key) => {
      const value = store.getItem(key) || '';
      const jwt = value.match(/^eyJ[A-Za-z0-9_-]+\.([A-Za-z0-9_-]+)\.[A-Za-z0-9_-]+$/);
      let jwtHeader = null;
      let jwtPayload = null;
      if (jwt) {
        try {
          const decode = (part) => JSON.parse(decodeURIComponent(escape(atob(part.replace(/-/g, '+').replace(/_/g, '/')))));
          jwtHeader = decode(value.split('.')[0]);
          jwtPayload = decode(jwt[1]);
        } catch {}
      }
      let parsed = null;
      try { parsed = JSON.parse(value); } catch {}
      return [key, { length: value.length, isJwt: Boolean(jwt), jwtHeader, jwtPayload, jsonKeys: parsed && typeof parsed === 'object' ? Object.keys(parsed) : null, preview: /token|secret|pass|session|auth|credential|email|cnpj|phone|name|user_id|tenant_id/i.test(key) ? '<redacted>' : value.slice(0, 700) }];
    }));
    const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    const cacheNames = window.caches ? await caches.keys() : [];
    return {
      url: location.href,
      title: document.title,
      text: document.body.innerText.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '<email>').slice(0, 40000),
      angularVersion: window.ng?.version?.full,
      webpackGlobals: Object.keys(window).filter((key) => /webpack/i.test(key)),
      localStorage: storage(localStorage),
      sessionStorage: storage(sessionStorage),
      serviceWorkers: regs.map((reg) => ({ scope: reg.scope, active: reg.active?.scriptURL })),
      cacheNames,
      navigation: performance.getEntriesByType('navigation').map((entry) => entry.toJSON()),
      resources: performance.getEntriesByType('resource').map((entry) => entry.toJSON()),
      paints: performance.getEntriesByType('paint').map((entry) => entry.toJSON()),
      probe: window.__probe,
      iframes: [...document.querySelectorAll('iframe')].map((frame) => ({ src: frame.src, title: frame.title, name: frame.name, id: frame.id, className: frame.className })),
      buttons: [...document.querySelectorAll('button')].map((button) => ({ text: button.innerText, title: button.title, ariaLabel: button.getAttribute('aria-label'), disabled: button.disabled, className: button.className })),
      links: [...document.querySelectorAll('a')].map((anchor) => ({ text: anchor.innerText, href: anchor.href, title: anchor.title })),
    };
  });
  result.frames = [];
  for (const frame of page.frames()) {
    let data = { url: cleanUrl(frame.url()) };
    try {
      data = { ...data, ...await frame.evaluate(() => ({ title: document.title, text: document.body?.innerText?.slice(0, 40000), buttons: [...document.querySelectorAll('button')].slice(0, 300).map((button) => ({ text: button.innerText, title: button.title, ariaLabel: button.getAttribute('aria-label'), disabled: button.disabled })), bodyChildren: document.body?.children.length })) };
    } catch (error) { data.error = String(error); }
    result.frames.push(sanitize(data));
  }
  result.cookies = (await page.context().cookies()).map((cookie) => ({ name: cookie.name, domain: cookie.domain, path: cookie.path, expires: cookie.expires, httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, valueLength: cookie.value.length, jwtLike: /^eyJ[^.]+\.[^.]+\.[^.]+$/.test(cookie.value) }));
  await write(out, `${label}.json`, sanitize(result));
  return result;
}

const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'pt-BR' });
await addPerformanceProbe(context);
const page = await context.newPage();
const interactive = await instrument(context, page, path.join(baseOut, 'interactive'));
await page.goto('https://app-v3.rabbot.co/indicators', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(5000);
await page.locator('input[type="email"], input[name*="email" i], input[name*="login" i], input[name*="user" i]').first().fill(login);
await page.locator('input[type="password"]').first().fill(password);
await page.locator('button[type="submit"], button:has-text("Entrar")').first().click();
await page.waitForURL(/app-v3\.rabbot\.co\/(?!auth\/login)/, { timeout: 60000 });
await page.waitForTimeout(5000);
const remind = page.getByRole('button', { name: /Lembrar mais tarde/i });
if (await remind.count()) await remind.click();
await page.waitForTimeout(45000);
const first = await inspect(page, path.join(baseOut, 'interactive'), '01-report');

const next = page.getByRole('button', { name: /próxima página|next page|próxim/i });
let nextClicked = false;
if (await next.count()) {
  for (let index = 0; index < await next.count(); index++) {
    if (await next.nth(index).isEnabled()) { await next.nth(index).click(); nextClicked = true; break; }
  }
}
await page.waitForTimeout(20000);
await inspect(page, path.join(baseOut, 'interactive'), '02-next-page');

const previous = page.getByRole('button', { name: /página anterior|previous page|anterior/i });
if (nextClicked && await previous.count()) {
  for (let index = 0; index < await previous.count(); index++) {
    if (await previous.nth(index).isEnabled()) { await previous.nth(index).click(); break; }
  }
}
await page.waitForTimeout(10000);
await inspect(page, path.join(baseOut, 'interactive'), '03-return');
await interactive.finish();
const storageState = await context.storageState();
await context.close();

const coldContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'pt-BR', storageState });
await addPerformanceProbe(coldContext);
const coldPage = await coldContext.newPage();
const cold = await instrument(coldContext, coldPage, path.join(baseOut, 'cold'), true);
const coldStarted = Date.now();
await coldPage.goto('https://app-v3.rabbot.co/indicators', { waitUntil: 'domcontentloaded', timeout: 60000 });
await coldPage.waitForTimeout(60000);
const coldResult = await inspect(coldPage, path.join(baseOut, 'cold'), '01-cold-report');
coldResult.wallMsFromGoto = Date.now() - coldStarted;
await write(path.join(baseOut, 'cold'), '01-cold-report.json', sanitize(coldResult));
await cold.finish();
await coldContext.close();
await browser.close();
console.log(JSON.stringify({ nextClicked, interactiveUrl: first.url, coldUrl: coldResult.url, out: baseOut }, null, 2));
