import { describe, expect, it } from "vitest";
import { ApiError } from "../lib/api";
import { formatSupportTime, routeErrorDescription } from "./error-pages";

describe("página de erro", () => {
  const now = new Date(2026, 10, 5, 9, 7);
  it("hora no formato dd/MM/aaaa HH:mm", () => {
    expect(formatSupportTime(now)).toBe("05/11/2026 09:07");
  });
  it("não mostra o texto técnico e pede a hora ao suporte", () => {
    const text = routeErrorDescription(new Error("TypeError: x is undefined at foo.tsx:10"), now);
    expect(text).not.toContain("TypeError");
    expect(text).toContain("avise o suporte informando a hora");
    expect(text).toContain("05/11/2026 09:07");
  });
  it("erro conhecido usa a frase própria", () => {
    expect(routeErrorDescription(new ApiError(403, { type: "urn:kxfleet:forbidden", title: "t", status: 403 }), now)).toContain("não tem permissão");
  });
});
