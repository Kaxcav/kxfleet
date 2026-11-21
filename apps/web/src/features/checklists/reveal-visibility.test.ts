import { describe, expect, it } from "vitest";
import { canRevealConfidential, revealButtonsVisibility } from "./reveal-visibility";

describe("canRevealConfidential", () => {
  it("libera para administrador da empresa e administrador do parceiro", () => {
    expect(
      canRevealConfidential({
        permissions: ["*"],
        memberships: [{ role: "tenant_admin" }],
      }),
    ).toBe(true);

    expect(
      canRevealConfidential({
        permissions: ["*"],
        memberships: [{ role: "partner_admin" }],
      }),
    ).toBe(true);
  });

  it("libera para gestor ou consulta com a permissão Ver dados protegidos na empresa ativa", () => {
    expect(
      canRevealConfidential({
        permissions: ["read:*", "lgpd:reveal_confidential"],
        memberships: [{ role: "manager" }],
      }),
    ).toBe(true);

    expect(
      canRevealConfidential({
        permissions: ["read:*"],
        memberships: [{ role: "viewer" }],
        can_reveal_confidential: true,
      }),
    ).toBe(true);
  });

  it("nega para gestor, consulta ou vistoriador sem a permissão e quando o bootstrap ainda não carregou", () => {
    expect(canRevealConfidential(undefined)).toBe(false);

    expect(
      canRevealConfidential({
        permissions: ["read:*", "nc:manage"],
        memberships: [{ role: "manager" }],
        can_reveal_confidential: false,
      }),
    ).toBe(false);

    expect(
      canRevealConfidential({
        permissions: ["read:*"],
        memberships: [{ role: "viewer" }],
      }),
    ).toBe(false);

    expect(
      canRevealConfidential({
        permissions: ["checklists:create"],
        memberships: [{ role: "inspector" }],
      }),
    ).toBe(false);
  });
});

describe("revealButtonsVisibility (quando os botões Mostrar dado e Mostrar arquivos aparecem)", () => {
  it("esconde ambos os botões quando a pessoa não pode revelar dados protegidos", () => {
    expect(
      revealButtonsVisibility({
        canReveal: false,
        confidential: true,
        valueRevealed: false,
        hiddenFilesCount: 2,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });

    expect(
      revealButtonsVisibility({
        canReveal: false,
        confidential: false,
        valueRevealed: false,
        hiddenFilesCount: 3,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });
  });

  it("mostra Mostrar dado em questão sigilosa para quem tem permissão até que o valor e os arquivos sejam revelados", () => {
    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: true,
        valueRevealed: false,
        hiddenFilesCount: 0,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: true, showRevealFiles: false });

    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: true,
        valueRevealed: true,
        hiddenFilesCount: 0,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });

    // Se o valor foi mostrado mas os arquivos expiraram (filesRevealed = false), o botão volta a aparecer.
    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: true,
        valueRevealed: true,
        hiddenFilesCount: 2,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: true, showRevealFiles: false });

    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: true,
        valueRevealed: true,
        hiddenFilesCount: 2,
        filesRevealed: true,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });
  });

  it("mostra Mostrar arquivos em questão só de arquivos sigilosos apenas para quem pode revelar e enquanto não revelados", () => {
    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: false,
        valueRevealed: false,
        hiddenFilesCount: 1,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: true });

    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: false,
        valueRevealed: false,
        hiddenFilesCount: 1,
        filesRevealed: true,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });

    expect(
      revealButtonsVisibility({
        canReveal: true,
        confidential: false,
        valueRevealed: false,
        hiddenFilesCount: 0,
        filesRevealed: false,
      }),
    ).toStrictEqual({ showRevealData: false, showRevealFiles: false });
  });
});
