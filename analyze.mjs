import fs from 'node:fs/promises';

const runtime = JSON.parse(await fs.readFile('evidence/session/runtime.json', 'utf8'));
const network = JSON.parse(await fs.readFile('evidence/session/network.json', 'utf8'));
const resources = runtime.resources || [];
const responses = network.filter((entry) => entry.phase === 'response');
const host = (url) => { try { return new URL(url).host; } catch { return 'invalid'; } };
const group = (items, keyFn, valueFn = () => ({})) => {
  const result = {};
  for (const item of items) {
    const key = keyFn(item);
    result[key] ||= { count: 0 };
    result[key].count++;
    const value = valueFn(item);
    for (const [name, number] of Object.entries(value)) result[key][name] = (result[key][name] || 0) + number;
  }
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1].count - a[1].count));
};
const round = (value) => Math.round(value * 100) / 100;
const analysis = {
  networkByHost: group(responses, (entry) => host(entry.url), (entry) => ({ responseBytesCaptured: entry.responseBytes || 0 })),
  networkByType: group(responses, (entry) => entry.resourceType),
  networkByStatus: group(responses, (entry) => String(entry.status)),
  resourcesByHost: group(resources, (entry) => host(entry.name), (entry) => ({ transferSize: entry.transferSize || 0, encodedBodySize: entry.encodedBodySize || 0, decodedBodySize: entry.decodedBodySize || 0, durationMs: round(entry.duration || 0) })),
  resourcesByType: group(resources, (entry) => entry.initiatorType, (entry) => ({ transferSize: entry.transferSize || 0, encodedBodySize: entry.encodedBodySize || 0, decodedBodySize: entry.decodedBodySize || 0, durationMs: round(entry.duration || 0) })),
  totals: {
    resources: resources.length,
    transferSize: resources.reduce((sum, entry) => sum + (entry.transferSize || 0), 0),
    encodedBodySize: resources.reduce((sum, entry) => sum + (entry.encodedBodySize || 0), 0),
    decodedBodySize: resources.reduce((sum, entry) => sum + (entry.decodedBodySize || 0), 0),
    lastResourceEndMs: round(Math.max(...resources.map((entry) => entry.responseEnd || 0), 0)),
    longTasks: runtime.probe?.longtasks?.length || 0,
    longTaskTotalMs: round((runtime.probe?.longtasks || []).reduce((sum, entry) => sum + entry.duration, 0)),
    tbtMs: round((runtime.probe?.longtasks || []).reduce((sum, entry) => sum + Math.max(0, entry.duration - 50), 0)),
    lcpMs: round(runtime.probe?.lcp?.at(-1)?.startTime || 0),
    cls: round((runtime.probe?.cls || []).reduce((sum, entry) => sum + entry.value, 0)),
    maxEventDurationMs: Math.max(...(runtime.probe?.events || []).map((entry) => entry.duration), 0),
  },
  largestResources: resources.map((entry) => ({ name: entry.name, type: entry.initiatorType, startTime: round(entry.startTime), duration: round(entry.duration), responseEnd: round(entry.responseEnd), transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize, protocol: entry.nextHopProtocol, renderBlockingStatus: entry.renderBlockingStatus })).sort((a, b) => b.decodedBodySize - a.decodedBodySize).slice(0, 40),
  slowestResources: resources.map((entry) => ({ name: entry.name, type: entry.initiatorType, startTime: round(entry.startTime), duration: round(entry.duration), responseEnd: round(entry.responseEnd), transferSize: entry.transferSize, encodedBodySize: entry.encodedBodySize, decodedBodySize: entry.decodedBodySize, protocol: entry.nextHopProtocol })).sort((a, b) => b.duration - a.duration).slice(0, 40),
  apiAndDataCalls: responses.filter((entry) => entry.resourceType === 'xhr' || entry.resourceType === 'fetch' || /api-v3|powerbi|analysiswindows|wabi/.test(entry.url)).map((entry) => ({ method: entry.method, url: entry.url, status: entry.status, type: entry.resourceType, responseBytes: entry.responseBytes, requestHeaders: entry.requestHeaders, responseHeaders: entry.headers, postDataShape: entry.postDataShape, responseShape: entry.responseShape, timing: entry.timing })),
  appCacheHeaders: responses.filter((entry) => host(entry.url) === 'app-v3.rabbot.co').map((entry) => ({ url: entry.url, status: entry.status, type: entry.resourceType, cacheControl: entry.headers['cache-control'], etag: entry.headers.etag, lastModified: entry.headers['last-modified'], contentLength: entry.headers['content-length'], contentEncoding: entry.headers['content-encoding'], server: entry.headers.server })),
  navigation: runtime.navigation,
  paints: runtime.paints,
  probe: runtime.probe,
};
await fs.writeFile('evidence/analysis-session.json', JSON.stringify(analysis, null, 2));
console.log(JSON.stringify({ networkByHost: analysis.networkByHost, networkByType: analysis.networkByType, resourcesByHost: analysis.resourcesByHost, resourcesByType: analysis.resourcesByType, totals: analysis.totals, largestResources: analysis.largestResources.slice(0, 15), slowestResources: analysis.slowestResources.slice(0, 15), apiAndDataCalls: analysis.apiAndDataCalls.map((entry) => ({ method: entry.method, url: entry.url, status: entry.status, responseBytes: entry.responseBytes })) }, null, 2));
