import { describe, expect, it } from "vitest";
import { rulerEditable } from "./ruler-panel";

describe("quem edita a régua da preventiva", () => {
  it("só o administrador", () => {
    expect(rulerEditable({ canOperate: true, isAdmin: true })).toBe(true);
    expect(rulerEditable({ canOperate: true, isAdmin: false })).toBe(false);
    expect(rulerEditable({ canOperate: false, isAdmin: false })).toBe(false);
  });
  it("ninguém enquanto o perfil carrega", () => {
    expect(rulerEditable({ canOperate: true, isAdmin: true, loading: true })).toBe(false);
  });
});
