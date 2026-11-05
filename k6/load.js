import http from "k6/http";
import { check, sleep } from "k6";

const duration = __ENV.K6_DURATION || "10m";
const deviceVUs = Number(__ENV.K6_DEVICE_VUS || 200);
const sseVUs = Number(__ENV.K6_SSE_VUS || 50);
const dashboardVUs = Number(__ENV.K6_DASHBOARD_VUS || 20);
const baseURL = (__ENV.K6_BASE_URL || "http://localhost:8080/v1").replace(/\/$/, "");

export const options = {
  scenarios: {
    devices_sync: {
      executor: "constant-vus",
      exec: "devicesSync",
      vus: deviceVUs,
      duration,
    },
    sse_streams: {
      executor: "constant-vus",
      exec: "sseStreams",
      vus: sseVUs,
      duration,
      gracefulStop: "5s",
    },
    dashboard_users: {
      executor: "constant-vus",
      exec: "dashboardUsers",
      vus: dashboardVUs,
      duration,
    },
  },
  thresholds: {
    "http_req_duration{scenario:devices_sync}": ["p(95)<300"],
    "http_req_duration{scenario:dashboard_users}": ["p(95)<100"],
    http_req_failed: ["rate==0"],
  },
};

function readJSON(fileEnv, inlineEnv) {
  if (fileEnv) return JSON.parse(open(fileEnv));
  if (inlineEnv) return JSON.parse(inlineEnv);
  return null;
}

const configuredDevices = readJSON(__ENV.K6_DEVICES_FILE, __ENV.K6_DEVICES_JSON);
const sharedBatch = readJSON(__ENV.K6_SYNC_BATCH_FILE, __ENV.K6_SYNC_BATCH_JSON);
const devices = configuredDevices || (__ENV.K6_ACCESS_TOKEN && __ENV.K6_DEVICE_ID && sharedBatch
  ? [{ access_token: __ENV.K6_ACCESS_TOKEN, device_id: __ENV.K6_DEVICE_ID, batch: sharedBatch }]
  : []);

export function setup() {
  if (devices.length < deviceVUs) {
    throw new Error(`Carga exige ${deviceVUs} fixtures de devices, mas ${devices.length} foram fornecidas; veja k6/README.md`);
  }
  devices.slice(0, deviceVUs).forEach((device, index) => {
    if ((!device.access_token && !device.token) || !device.device_id || !device.batch) {
      throw new Error(`Fixture de device ${index + 1} incompleta`);
    }
    if (device.batch.device_id !== device.device_id || !device.batch.client_batch_id
      || !Array.isArray(device.batch.checklists) || device.batch.checklists.length === 0) {
      throw new Error(`Batch de device ${index + 1} inválido ou vazio`);
    }
  });

  const tenant = __ENV.K6_TENANT_ID;
  if (!tenant) throw new Error("K6_TENANT_ID é obrigatório");
  let cookie = __ENV.K6_WEB_COOKIE || "";
  let csrf = __ENV.K6_CSRF_TOKEN || "";
  if (!cookie || !csrf) {
    if (!__ENV.K6_EMAIL || !__ENV.K6_PASSWORD) {
      throw new Error("Configure K6_WEB_COOKIE + K6_CSRF_TOKEN ou K6_EMAIL + K6_PASSWORD");
    }
    const login = http.post(`${baseURL}/auth/login?client=web`, JSON.stringify({
      email: __ENV.K6_EMAIL,
      password: __ENV.K6_PASSWORD,
    }), { headers: { "Content-Type": "application/json" } });
    if (login.status !== 200) throw new Error(`Login web do k6 falhou com status ${login.status}`);
    const session = login.cookies.kx_session;
    if (!session || !session[0]) throw new Error("Login web não devolveu kx_session");
    cookie = `kx_session=${session[0].value}`;
    csrf = login.json("csrf_token");
  }
  if (!cookie.startsWith("kx_session=")) cookie = `kx_session=${cookie}`;
  if (!csrf) throw new Error("Login web não devolveu csrf_token");
  return { tenant, cookie, csrf };
}

function webHeaders(data, withCSRF = false) {
  const headers = {
    Cookie: data.cookie,
    "X-Tenant-Id": data.tenant,
  };
  if (withCSRF) {
    headers["Content-Type"] = "application/json";
    headers["X-CSRF-Token"] = data.csrf;
  }
  return headers;
}

export function devicesSync() {
  const device = devices[(__VU - 1) % devices.length];
  const token = device.access_token || device.token;
  const response = http.post(`${baseURL}/sync/batches`, JSON.stringify(device.batch), {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    responseCallback: http.expectedStatuses(200),
    tags: { endpoint: "sync_batches" },
  });
  check(response, { "batch idempotente aceito": (r) => r.status === 200 });
  sleep(Number(__ENV.K6_DEVICE_SLEEP_S || 1));
}

export function sseStreams(data) {
  const response = http.get(`${baseURL}/stream?tenant=${encodeURIComponent(data.tenant)}`, {
    headers: { ...webHeaders(data), Accept: "text/event-stream" },
    responseCallback: http.expectedStatuses(200),
    timeout: __ENV.K6_SSE_TIMEOUT || "1h",
    tags: { endpoint: "stream" },
  });
  check(response, { "SSE conectado sem resposta de erro": (r) => r.status === 200 });
}

export function dashboardUsers(data) {
  const today = http.get(`${baseURL}/today?tenant=${encodeURIComponent(data.tenant)}`, {
    headers: webHeaders(data),
    responseCallback: http.expectedStatuses(200),
    tags: { endpoint: "today" },
  });
  check(today, { "today 200": (r) => r.status === 200 });

  const to = new Date();
  const from = new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  const body = {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    widgets: ["kpi_total", "kpi_approved", "kpi_rejected", "kpi_nc"],
  };
  const dashboardID = __ENV.K6_DASHBOARD_ID || "vistorias";
  const dashboard = http.post(`${baseURL}/dashboards/${encodeURIComponent(dashboardID)}/query`, JSON.stringify(body), {
    headers: webHeaders(data, true),
    responseCallback: http.expectedStatuses(200),
    tags: { endpoint: "dashboard_query" },
  });
  check(dashboard, { "dashboard 200": (r) => r.status === 200 });
  sleep(Number(__ENV.K6_DASHBOARD_SLEEP_S || 1));
}
