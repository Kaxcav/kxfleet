import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("API autenticada", () => {
  it("envia cookies, tenant e CSRF em mutações", async () => {
    const request = vi.fn(async (input: Request) => { void input; return new Response(null, { status: 202, headers: { "Content-Length": "0" } }); });
    vi.stubGlobal("fetch", request);
    const { postRum, setActiveTenant, setCsrfToken } = await import("./api");
    setActiveTenant("tenant-1");
    setCsrfToken("csrf-1");
    await postRum({ route: "/indicadores", lcp_ms: 1200 });
    const init = request.mock.calls[0]?.[0];
    expect(init?.url).toBe("http://localhost:8080/v1/rum");
    expect(init?.credentials).toBe("include");
    expect(init?.headers.get("X-Tenant-Id")).toBe("tenant-1");
    expect(init?.headers.get("X-CSRF-Token")).toBe("csrf-1");
    expect(init?.method).toBe("POST");
  });
});

describe("401 e sessão", () => {
  // mesmo formato que o servidor devolve (apps/api/internal/platform/httpx/problem.go): o código vai no fim de `type`
  const problem = (code: string) => new Response(JSON.stringify({ type: `urn:kxfleet:${code}`, title: "Não autenticado", status: 401, detail: "senha incorreta" }), { status: 401, headers: { "Content-Type": "application/problem+json" } });

  it("sessão inválida derruba a sessão na tela", async () => {
    const { sessionEnded } = await import("./api");
    expect(await sessionEnded(problem("unauthorized"))).toBe(true);
    expect(await sessionEnded(new Response(null, { status: 401 }))).toBe(true);
  });
  it("senha de confirmação errada ou em branco não derruba a sessão", async () => {
    const { sessionEnded } = await import("./api");
    expect(await sessionEnded(problem("invalid_credentials"))).toBe(false);
    expect(await sessionEnded(problem("reauth_required"))).toBe(false);
  });
  it("outras respostas não mexem na sessão", async () => {
    const { sessionEnded } = await import("./api");
    expect(await sessionEnded(new Response(null, { status: 403 }))).toBe(false);
  });
  it("publicar com senha errada devolve o erro para a tela sem chamar o aviso de sessão encerrada", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => problem("invalid_credentials")));
    const { api, setUnauthorizedListener } = await import("./api");
    const listener = vi.fn();
    setUnauthorizedListener(listener);
    const { response } = await api.POST("/auth/logout");
    expect(response.status).toBe(401);
    expect(listener).not.toHaveBeenCalled();
  });
});
