import { describe, expect, it } from "vitest";

import { toGlobalResponse } from "../src/api/response-compat";

describe("resposta do expo/fetch para o openapi-fetch", () => {
  it("converte uma resposta que não é Response global, mantendo status, cabeçalhos e corpo", async () => {
    const fake = {
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/json", "x-trace": "1" }),
      text: async () => '{"ok":true}',
    };
    const converted = await toGlobalResponse(fake);
    expect(converted).toBeInstanceOf(Response);
    expect(converted.status).toBe(200);
    expect(converted.headers.get("x-trace")).toBe("1");
    expect(await converted.json()).toEqual({ ok: true });
  });

  it("204 sai sem corpo e Response global passa direto", async () => {
    const empty = await toGlobalResponse({ status: 204, headers: new Headers(), text: async () => "" });
    expect(empty.status).toBe(204);
    const real = new Response("x", { status: 201 });
    expect(await toGlobalResponse(real)).toBe(real);
  });
});
