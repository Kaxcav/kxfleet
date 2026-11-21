import { describe, expect, it } from "vitest";
import {
  anonymizedPersonName,
  canAdminAnonymizePerson,
  canConfirmPersonAnonymize,
  DRIVER_ANONYMIZE_DESCRIPTION,
  isAnonymizedPersonName,
  isTenantAdmin,
  LINK_RESPONDER_ANONYMIZE_DESCRIPTION,
  USER_ANONYMIZE_DESCRIPTION,
} from "./lgpd-anonymize";

describe("anonimização a pedido (LGPD)", () => {
  it("gera o nome anonimizado com os 8 últimos caracteres hexadecimais e reconhece registros já anonimizados", () => {
    const label = anonymizedPersonName("0192f3aa-1b2c-7d4e-8f90-abcdef123456");
    expect(label).toBe("Pessoa anonimizada EF123456");
    expect(isAnonymizedPersonName(label)).toBe(true);
    expect(isAnonymizedPersonName("Pessoa anonimizada 0011aabb")).toBe(true);
    expect(isAnonymizedPersonName("Marcos Antunes")).toBe(false);
    expect(isAnonymizedPersonName("Pessoa anonimizada 123")).toBe(false);
    expect(isAnonymizedPersonName("")).toBe(false);
  });

  it("só libera a ação para administrador da empresa e para pessoa ainda não anonimizada", () => {
    expect(
      isTenantAdmin({
        permissions: ["*"],
        memberships: [],
        active_tenant: { id: "t1", name: "Empresa" } as never,
      }),
    ).toBe(true);
    expect(
      isTenantAdmin({
        permissions: [],
        memberships: [{ id: "m1", role: "tenant_admin", scope_type: "tenant", scope_id: "t1" }],
        active_tenant: { id: "t1", name: "Empresa" } as never,
      }),
    ).toBe(true);
    expect(
      isTenantAdmin({
        permissions: ["checklists:read"],
        memberships: [{ id: "m1", role: "manager", scope_type: "tenant", scope_id: "t1" }],
        active_tenant: { id: "t1", name: "Empresa" } as never,
      }),
    ).toBe(false);

    expect(canAdminAnonymizePerson({ isAdmin: true, name: "Marcos Antunes" })).toBe(true);
    expect(canAdminAnonymizePerson({ isAdmin: false, name: "Marcos Antunes" })).toBe(false);
    expect(canAdminAnonymizePerson({ isAdmin: true, name: "Pessoa anonimizada EF123456" })).toBe(false);
    expect(canAdminAnonymizePerson({ isAdmin: true, name: "--" })).toBe(false);
  });

  it("exige digitar o nome da pessoa para confirmar a anonimização", () => {
    expect(
      canConfirmPersonAnonymize({
        typedName: "Marcos Antunes",
        expectedName: "Marcos Antunes",
      }),
    ).toBe(true);
    expect(
      canConfirmPersonAnonymize({
        typedName: "  marcos antunes ",
        expectedName: "Marcos Antunes",
      }),
    ).toBe(true);
    expect(
      canConfirmPersonAnonymize({
        typedName: "Outro Nome",
        expectedName: "Marcos Antunes",
      }),
    ).toBe(false);
    expect(
      canConfirmPersonAnonymize({
        typedName: "Marcos Antunes",
        expectedName: "Marcos Antunes",
        pending: true,
      }),
    ).toBe(false);
    expect(
      canConfirmPersonAnonymize({
        typedName: "Pessoa anonimizada EF123456",
        expectedName: "Pessoa anonimizada EF123456",
      }),
    ).toBe(false);
  });

  it("explica nas três janelas o que some, o que fica e que fotos e assinaturas seguem o prazo de guarda", () => {
    for (const text of [
      DRIVER_ANONYMIZE_DESCRIPTION,
      USER_ANONYMIZE_DESCRIPTION,
      LINK_RESPONDER_ANONYMIZE_DESCRIPTION,
    ]) {
      expect(text).toContain("Pessoa anonimizada");
      expect(text).toContain("prazo de guarda");
    }
  });
});
