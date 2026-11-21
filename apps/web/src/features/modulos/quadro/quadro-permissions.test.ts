import { describe, expect, it } from "vitest";
import { quadroPermissions } from "./quadro-logic";

describe("quem mexe nas etapas do quadro", () => {
  it("o administrador gerencia etapas e opera cartões", () => {
    expect(quadroPermissions({ canOperate: true, isAdmin: true })).toEqual({ canOperate: true, canManageStages: true, canManageBoards: true });
  });
  it("o gestor continua operando cartões, mas não vê o menu das etapas", () => {
    expect(quadroPermissions({ canOperate: true, isAdmin: false })).toEqual({ canOperate: true, canManageStages: false, canManageBoards: false });
  });
  it("a consulta não faz nada", () => {
    expect(quadroPermissions({ canOperate: false, isAdmin: false })).toEqual({ canOperate: false, canManageStages: false, canManageBoards: false });
  });
});
