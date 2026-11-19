import { describe, expect, it } from "vitest";
import {
  hasUnrestrictedTemplateAccess,
  userRolesLabel,
  userStatusLabel,
  userTemplateAccessLabel,
  validateInviteForm,
  validateMembershipsList,
} from "./user-row-format";

describe("userStatusLabel", () => {
  it("traduz active e suspended para português e usa traço para desconhecido", () => {
    expect(userStatusLabel("active")).toBe("Ativo");
    expect(userStatusLabel("suspended")).toBe("Suspenso");
    expect(userStatusLabel("")).toBe("--");
    expect(userStatusLabel(undefined)).toBe("--");
  });
});

describe("userRolesLabel", () => {
  it("formata perfis em português sem repetir o mesmo papel em mais de uma filial", () => {
    expect(userRolesLabel([{ role: "inspector" }, { role: "manager" }])).toBe("Vistoriador, Gestor");
    expect(userRolesLabel([{ role: "inspector" }, { role: "inspector" }])).toBe("Vistoriador");
    expect(userRolesLabel([])).toBe("--");
  });
});

describe("userTemplateAccessLabel", () => {
  it("usa o resumo carregado da API quando presente", () => {
    expect(userTemplateAccessLabel([{ role: "inspector" }], { mode: "all_templates", template_ids: [] })).toBe("Todos");
    expect(userTemplateAccessLabel([{ role: "inspector" }], { mode: "selected_templates", template_ids: ["t1"] })).toBe(
      "1 formulário",
    );
    expect(userTemplateAccessLabel([{ role: "driver" }], { mode: "no_templates", template_ids: [] })).toBe("Nenhum");
  });

  it("mostra Todos para administradores e gestores mesmo antes de carregar o acesso individual", () => {
    expect(hasUnrestrictedTemplateAccess([{ role: "tenant_admin" }])).toBe(true);
    expect(hasUnrestrictedTemplateAccess([{ role: "manager" }])).toBe(true);
    expect(hasUnrestrictedTemplateAccess([{ role: "inspector" }])).toBe(false);
    expect(userTemplateAccessLabel([{ role: "tenant_admin" }], undefined)).toBe("Todos");
    expect(userTemplateAccessLabel([{ role: "inspector" }], undefined)).toBe("--");
  });
});

describe("validateInviteForm e validateMembershipsList", () => {
  it("valida nome, e-mail, escopo de filial e bloqueia atribuição de partner_admin", () => {
    expect(
      validateInviteForm({
        name: "  ",
        email: "qa@logsul.demo",
        memberships: [{ role: "inspector", scope_type: "tenant", scope_id: "t1" }],
      }),
    ).toBe("Informe o nome da pessoa.");

    expect(
      validateInviteForm({
        name: "QA",
        email: "invalido",
        memberships: [{ role: "inspector", scope_type: "tenant", scope_id: "t1" }],
      }),
    ).toBe("Informe um e-mail válido.");

    expect(
      validateInviteForm({
        name: "QA",
        email: "qa@logsul.demo",
        memberships: [{ role: "partner_admin", scope_type: "tenant", scope_id: "t1" }],
      }),
    ).toBe("O perfil Administrador do parceiro não pode ser atribuído por esta tela.");

    expect(validateMembershipsList([])).toBe("Adicione pelo menos um perfil de acesso.");
    expect(validateMembershipsList([{ role: "inspector", scope_type: "unit", scope_id: "" }])).toBe(
      "Selecione a filial para cada acesso por filial.",
    );
    expect(
      validateInviteForm({
        name: "QA Convidado",
        email: "qa.convidado@logsul.demo",
        memberships: [{ role: "inspector", scope_type: "tenant", scope_id: "t1" }],
      }),
    ).toBeNull();
  });
});
