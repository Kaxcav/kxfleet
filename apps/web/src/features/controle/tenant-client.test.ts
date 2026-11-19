import { afterEach, describe, expect, it, vi } from "vitest";
import { getActiveTenant, resolveRequestTenant, setActiveTenant, withActiveTenantHeaders } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";

afterEach(() => {
  setActiveTenant(undefined);
  vi.unstubAllGlobals();
});

describe("propagação da empresa escolhida nas chamadas ao servidor", () => {
  it("mantém a empresa escolhida em X-Tenant-Id para rotas autenticadas e na URL do modelo de importação", () => {
    setActiveTenant("transnorte-id");
    expect(getActiveTenant()).toBe("transnorte-id");

    const headers = withActiveTenantHeaders(undefined, "http://localhost:8080/v1/me/access");
    expect(headers.get("X-Tenant-Id")).toBe("transnorte-id");

    const pdfHeaders = withActiveTenantHeaders(undefined, "http://localhost:8080/v1/checklists/abc/pdf");
    expect(pdfHeaders.get("X-Tenant-Id")).toBe("transnorte-id");

    expect(opsApi.importTemplateUrl("vehicles")).toContain("tenant=transnorte-id");
  });

  it("sincroniza a empresa pela URL (?tenant=) e preserva em sessionStorage quando a rota seguinte não traz ?tenant=", () => {
    const store = new Map<string, string>();
    const fakeWindow = {
      location: { search: "?tenant=transnorte-id" },
      sessionStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    };
    vi.stubGlobal("window", fakeWindow);

    expect(getActiveTenant()).toBe("transnorte-id");
    expect(store.get("hyperfleet:active-tenant")).toBe("transnorte-id");

    // Simula navegação interna sem ?tenant= na URL: continua enviando a empresa escolhida.
    fakeWindow.location.search = "";
    setActiveTenant(undefined);
    store.set("hyperfleet:active-tenant", "transnorte-id");
    expect(getActiveTenant()).toBe("transnorte-id");
    expect(withActiveTenantHeaders(undefined, "http://localhost:8080/v1/me/access").get("X-Tenant-Id")).toBe("transnorte-id");
  });

  it("respeita ?tenant= explícito na URL quando está trocando de empresa e não envia X-Tenant-Id em rotas públicas", () => {
    setActiveTenant("logsul-id");
    expect(resolveRequestTenant("http://localhost:8080/v1/bootstrap?tenant=transnorte-id")).toBe("transnorte-id");
    expect(resolveRequestTenant("http://localhost:8080/v1/auth/login")).toBeUndefined();
    expect(resolveRequestTenant("http://localhost:8080/v1/public/ext/os_external/tok123")).toBeUndefined();
    expect(resolveRequestTenant("http://localhost:8080/v1/rum")).toBe("logsul-id");
  });
});
