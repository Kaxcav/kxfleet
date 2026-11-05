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
