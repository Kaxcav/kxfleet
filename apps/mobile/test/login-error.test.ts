import { describe, expect, it } from "vitest";

import { LoginError, loginErrorMessage } from "../src/api/login-error";

describe("mensagem do login por etapa", () => {
  it("senha errada só fala de e-mail e senha", () => {
    expect(loginErrorMessage(new LoginError("credenciais", "unauthorized", 401))).toBe("E-mail ou senha incorretos. Confira e tente de novo.");
  });

  it("sem internet, excesso de tentativas e servidor fora têm frase própria", () => {
    expect(loginErrorMessage(new LoginError("conexao", "Network request failed"))).toMatch(/Sem conexão/);
    expect(loginErrorMessage(new LoginError("credenciais", "too many", 429))).toMatch(/Espere um minuto/);
    expect(loginErrorMessage(new LoginError("credenciais", "boom", 502))).toMatch(/servidor não respondeu/);
  });

  it("falha depois da senha diz a etapa e o motivo, sem culpar a senha", () => {
    const text = loginErrorMessage(new LoginError("empresa", "tenant required", 400));
    expect(text).toBe("A senha foi aceita, mas não foi possível identificar a sua empresa (código 400). Motivo: tenant required");
    expect(text).not.toMatch(/senha incorret/);
    expect(loginErrorMessage(new LoginError("gravar", "Invalid key"))).toBe("A senha foi aceita, mas não foi possível guardar a sessão neste aparelho. Motivo: Invalid key");
  });

  it("erro inesperado mostra o motivo", () => {
    expect(loginErrorMessage(new Error("x is undefined"))).toBe("Não foi possível entrar. Motivo: x is undefined");
    expect(loginErrorMessage(undefined)).toBe("Não foi possível entrar. Tente de novo.");
  });
});
