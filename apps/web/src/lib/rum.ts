import { onCLS, onINP, onLCP } from "web-vitals";
import { postRum } from "./api";

interface Metrics { lcp?: number; inp?: number; cls?: number }
let currentRoute = "/";
let metrics: Metrics = {};
let started = false;

function flush(keepalive = false): void {
  if (metrics.lcp === undefined && metrics.inp === undefined && metrics.cls === undefined) return;
  const sample = {
    route: currentRoute,
    ...(metrics.lcp === undefined ? {} : { lcp_ms: Math.round(metrics.lcp) }),
    ...(metrics.inp === undefined ? {} : { inp_ms: Math.round(metrics.inp) }),
    ...(metrics.cls === undefined ? {} : { cls: metrics.cls }),
    ua: navigator.userAgent,
  };
  metrics = {};
  void postRum(sample, keepalive).catch(() => {
    // Telemetria nunca interrompe navegação nem exibe erro operacional.
  });
}

export function trackRoute(route: string): void {
  if (route === currentRoute) return;
  flush();
  currentRoute = route;
}

export function startRum(): () => void {
  if (started) return () => undefined;
  started = true;
  currentRoute = window.location.pathname;
  onLCP((metric) => { metrics.lcp = metric.value; });
  onINP((metric) => { metrics.inp = metric.value; });
  onCLS((metric) => { metrics.cls = metric.value; });
  const visibility = () => { if (document.visibilityState === "hidden") flush(true); };
  const pageHide = () => flush(true);
  document.addEventListener("visibilitychange", visibility);
  window.addEventListener("pagehide", pageHide);
  return () => {
    flush(true);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("pagehide", pageHide);
    started = false;
  };
}
