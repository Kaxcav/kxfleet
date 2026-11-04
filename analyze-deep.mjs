import fs from 'node:fs/promises';

const read = async (file) => JSON.parse(await fs.readFile(file, 'utf8'));
const round = (value) => Math.round((value || 0) * 100) / 100;
const host = (url) => { try { return new URL(url).host; } catch { return 'invalid'; } };
const aggregate = (entries, keyFn) => {
  const output = {};
  for (const entry of entries) {
    const key = keyFn(entry);
    output[key] ||= { requests: 0, encodedBytes: 0, decodedBytesObserved: 0 };
    output[key].requests++;
    output[key].encodedBytes += entry.encodedBytes || 0;
    output[key].decodedBytesObserved += entry.dataBytes || 0;
  }
  return Object.fromEntries(Object.entries(output).sort((a, b) => b[1].encodedBytes - a[1].encodedBytes));
};

async function analyzeRun(directory, runtimeFile) {
  const network = await read(`${directory}/cdp-network.json`);
  const runtime = await read(`${directory}/${runtimeFile}`);
  const playwrightResponses = await read(`${directory}/responses.json`);
  const first = Math.min(...network.map((entry) => entry.timestamp || Infinity));
  const rows = network.map((entry) => {
    const timing = entry.timing;
    const startMs = entry.timestamp ? (entry.timestamp - first) * 1000 : null;
    const ttfbMs = timing && entry.timestamp ? (timing.requestTime - entry.timestamp) * 1000 + (timing.responseStart ?? timing.receiveHeadersStart ?? 0) : null;
    const endMs = entry.finishedTimestamp ? (entry.finishedTimestamp - first) * 1000 : entry.responseTimestamp ? (entry.responseTimestamp - first) * 1000 : null;
    return {
      method: entry.method,
      url: entry.url,
      type: entry.type,
      status: entry.status,
      protocol: entry.protocol,
      remoteIPAddress: entry.remoteIPAddress,
      startMs: round(startMs),
      ttfbMs: round(ttfbMs),
      endMs: round(endMs),
      durationMs: round(endMs - startMs),
      encodedBytes: entry.encodedDataLength || 0,
      dataBytes: entry.dataLength || 0,
      fromDiskCache: entry.fromDiskCache,
      fromServiceWorker: entry.fromServiceWorker,
      cacheControl: entry.responseHeaders?.['cache-control'] || entry.responseHeaders?.['Cache-Control'],
      contentEncoding: entry.responseHeaders?.['content-encoding'] || entry.responseHeaders?.['Content-Encoding'],
      server: entry.responseHeaders?.server || entry.responseHeaders?.Server,
      mimeType: entry.mimeType,
      postDataShape: entry.postDataShape,
    };
  });
  const probe = runtime.probe || {};
  const interactiveEvents = (probe.events || []).filter((entry) => entry.interactionId);
  const metrics = Object.fromEntries((await read(`${directory}/capture.json`)).performanceMetrics.map((entry) => [entry.name, entry.value]));
  const powerBiRows = rows.filter((entry) => /powerbi|powerapps|analysiswindows|wabi|microsoftonline/.test(entry.url));
  const playwrightByHost = {};
  for (const entry of playwrightResponses) {
    const key = host(entry.url);
    playwrightByHost[key] ||= { requests: 0, contentLengthBytes: 0, capturedJsonBytes: 0 };
    playwrightByHost[key].requests++;
    playwrightByHost[key].contentLengthBytes += Number(entry.headers?.['content-length'] || 0);
    playwrightByHost[key].capturedJsonBytes += entry.responseBytes || 0;
  }
  const powerBiDataCalls = playwrightResponses.filter((entry) => /analysis\.windows\.net|modelsAndExploration|querydata|conceptualschema/.test(entry.url)).map((entry) => ({ method: entry.method, url: entry.url, status: entry.status, responseBytes: entry.responseBytes, ttfbMs: round(entry.timing?.responseStart), durationMs: round(entry.timing?.responseEnd), postDataShape: entry.postDataShape, responseShape: entry.responseShape }));
  return {
    totals: {
      requests: rows.length,
      uniqueUrls: new Set(rows.map((entry) => entry.url)).size,
      encodedBytes: rows.reduce((sum, entry) => sum + entry.encodedBytes, 0),
      dataBytes: rows.reduce((sum, entry) => sum + entry.dataBytes, 0),
      lastNetworkEndMs: round(Math.max(...rows.map((entry) => entry.endMs || 0), 0)),
      lastPowerBiNetworkEndMs: round(Math.max(...powerBiRows.map((entry) => entry.endMs || 0), 0)),
      fcpMs: round(runtime.paints?.at(-1)?.startTime),
      lcpMs: round(probe.lcp?.at(-1)?.startTime),
      cls: round((probe.cls || []).reduce((sum, entry) => sum + entry.value, 0)),
      longTasks: probe.longtasks?.length || 0,
      longTaskTotalMs: round((probe.longtasks || []).reduce((sum, entry) => sum + entry.duration, 0)),
      tbtMs: round((probe.longtasks || []).reduce((sum, entry) => sum + Math.max(0, entry.duration - 50), 0)),
      maxInteractionDurationMs: Math.max(...interactiveEvents.map((entry) => entry.duration), 0),
      wallMsFromGoto: runtime.wallMsFromGoto,
    },
    byHost: aggregate(rows, (entry) => host(entry.url)),
    byType: aggregate(rows, (entry) => entry.type || 'unknown'),
    playwrightByHost,
    powerBiDataCalls,
    navigation: runtime.navigation,
    longtasks: probe.longtasks,
    lcp: probe.lcp,
    performanceMetrics: metrics,
    apiRows: rows.filter((entry) => host(entry.url) === 'api-v3.rabbot.co'),
    powerBiRows,
    slowest: [...rows].sort((a, b) => b.durationMs - a.durationMs).slice(0, 35),
    largest: [...rows].sort((a, b) => b.encodedBytes - a.encodedBytes).slice(0, 35),
    waterfall: [...rows].sort((a, b) => a.startMs - b.startMs),
    frames: runtime.frames?.map((frame) => ({ url: frame.url, title: frame.title, bodyChildren: frame.bodyChildren, textPreview: frame.text?.slice(0, 1000) })),
    buttons: runtime.buttons,
    links: runtime.links,
  };
}

const result = {
  interactive: await analyzeRun('evidence/deep/interactive', '03-return.json'),
  cold: await analyzeRun('evidence/deep/cold', '01-cold-report.json'),
};
await fs.writeFile('evidence/deep/analysis.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify({ interactive: { totals: result.interactive.totals, byHost: result.interactive.byHost, byType: result.interactive.byType, apiRows: result.interactive.apiRows, frames: result.interactive.frames, buttons: result.interactive.buttons, links: result.interactive.links }, cold: { totals: result.cold.totals, byHost: result.cold.byHost, byType: result.cold.byType, apiRows: result.cold.apiRows, longtasks: result.cold.longtasks, performanceMetrics: result.cold.performanceMetrics, slowest: result.cold.slowest.slice(0, 15), largest: result.cold.largest.slice(0, 15), frames: result.cold.frames } }, null, 2));
