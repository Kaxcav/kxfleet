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

describe("bloqueio por tentativas (D-002)", () => {
  it("leva o cabeçalho Retry-After até ApiError e informa o tempo em minutos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            type: "urn:kxfleet:login_locked",
            title: "Conta temporariamente bloqueada",
            status: 429,
            detail: "Tente novamente em 60 segundos",
          }),
          {
            status: 429,
            headers: { "Content-Type": "application/problem+json", "Retry-After": "60" },
          },
        ),
      ),
    );
    const { authErrorMessage, login } = await import("./api");
    let captured: unknown;
    try {
      await login("admin@logsul.demo", "errada");
    } catch (err) {
      captured = err;
    }
    expect(authErrorMessage(captured)).toBe("Muitas tentativas. Tente de novo em 1 minuto.");
  });

  it("usa Retry-After quando o detail não informa os segundos e mantém o texto atual sem tempo", async () => {
    const { ApiError, authErrorMessage } = await import("./api");
    const withHeader = new ApiError(
      429,
      { type: "urn:kxfleet:rate_limited", title: "Muitas tentativas", status: 429, detail: "Limite de tentativas de login excedido" },
      "150",
    );
    expect(authErrorMessage(withHeader)).toBe("Muitas tentativas. Tente de novo em 3 minutos.");
    expect(authErrorMessage(new ApiError(429))).toBe(
      "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente.",
    );
  });
});

describe("entrada com conta Microsoft (D-001)", () => {
  it("mantém na tela com aviso claro quando a empresa não tem login Microsoft", async () => {
    const request = vi.fn(async (_url: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({ type: "urn:kxfleet:not_found", title: "SSO não configurado", status: 404 }),
        { status: 404, headers: { "Content-Type": "application/problem+json" } },
      ),
    );
    vi.stubGlobal("fetch", request);
    const { checkEntraStart } = await import("./api");
    const result = await checkEntraStart("logsul");
    expect(request.mock.calls[0]?.[1]?.redirect).toBe("manual");
    expect(result).toEqual({
      ok: false,
      message:
        "Esta empresa não tem login Microsoft configurado. Entre com e-mail e senha ou fale com quem administra o sistema.",
    });
  });

  it("libera a navegação quando o servidor responde com redirecionamento", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ type: "opaqueredirect", status: 0 }) as Response),
    );
    const { checkEntraStart } = await import("./api");
    const result = await checkEntraStart("tenant-sso");
    expect(result).toEqual({
      ok: true,
      redirectUrl: "http://localhost:8080/v1/auth/entra/start?tenant=tenant-sso",
    });
  });
});
