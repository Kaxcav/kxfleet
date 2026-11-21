import { describe, expect, it } from "vitest";
import type { Schema } from "../../shared/api";
import {
  buildResendMemberships,
  canAnonymizeUser,
  canConfirmUserAnonymize,
  canGrantRevealConfidential,
  decideInviteOutcome,
  effectiveCanRevealConfidential,
  hasUnrestrictedTemplateAccess,
  isAdminRole,
  isUserInvitePending,
  pendingInviteActionBlock,
  PENDING_INVITE_ACTION_REASON,
  mergeAndOrderUsers,
  upsertRecentUser,
  userRolesLabel,
  userStatusBadgeVariant,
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

  it("mostra Convite pendente quando invite_pending é verdadeiro em usuário ativo, preservando Suspenso", () => {
    expect(userStatusLabel("active", true)).toBe("Convite pendente");
    expect(userStatusLabel("active", false)).toBe("Ativo");
    expect(userStatusLabel("active", null)).toBe("Ativo");
    expect(userStatusLabel("suspended", true)).toBe("Suspenso");

    expect(isUserInvitePending({ status: "active", invite_pending: true })).toBe(true);
    expect(isUserInvitePending({ status: "active", invite_pending: false })).toBe(false);
    expect(isUserInvitePending({ status: "suspended", invite_pending: true })).toBe(false);

    expect(userStatusBadgeVariant({ status: "active", invite_pending: true })).toBe("outline");
    expect(userStatusBadgeVariant({ status: "active", invite_pending: false })).toBe("secondary");
    expect(userStatusBadgeVariant({ status: "suspended", invite_pending: true })).toBe("destructive");
  });
});

describe("pendingInviteActionBlock", () => {
  it("bloqueia com o motivo as ações de conta enquanto o convite está pendente", () => {
    expect(pendingInviteActionBlock({ status: "active", invite_pending: true })).toBe(PENDING_INVITE_ACTION_REASON);
    expect(pendingInviteActionBlock({ status: "active", invite_pending: false })).toBeUndefined();
    expect(pendingInviteActionBlock({ status: "active" })).toBeUndefined();
    expect(pendingInviteActionBlock({ status: "suspended", invite_pending: true })).toBeUndefined();
  });
});

describe("decideInviteOutcome", () => {
  it("escolhe abrir o diálogo com o link quando invite_url vem preenchido (convite novo ou reenvio)", () => {
    expect(
      decideInviteOutcome(
        {
          email: "maria@logsul.demo",
          existing_user: false,
          invite_url: "https://hyperfleet.demo/convite/tok-abc",
        },
        { email: "maria@logsul.demo", name: "  Maria Silva  " },
      ),
    ).toStrictEqual({
      kind: "dialog",
      inviteUrl: "https://hyperfleet.demo/convite/tok-abc",
      email: "maria@logsul.demo",
      name: "Maria Silva",
      resend: false,
    });

    expect(
      decideInviteOutcome(
        {
          email: "maria@logsul.demo",
          existing_user: false,
          invite_url: "https://hyperfleet.demo/convite/tok-novo",
        },
        { email: "maria@logsul.demo", name: "Maria Silva", resend: true },
      ),
    ).toStrictEqual({
      kind: "dialog",
      inviteUrl: "https://hyperfleet.demo/convite/tok-novo",
      email: "maria@logsul.demo",
      name: "Maria Silva",
      resend: true,
    });
  });

  it("escolhe o aviso rápido quando invite_url não vem (envio de e-mail ligado ou usuário já existente)", () => {
    expect(
      decideInviteOutcome(
        { email: "maria@logsul.demo", existing_user: false },
        { email: "maria@logsul.demo", name: "Maria Silva" },
      ),
    ).toStrictEqual({
      kind: "notice",
      message: "Convite enviado para maria@logsul.demo.",
    });

    expect(
      decideInviteOutcome(
        { email: "maria@logsul.demo", existing_user: false, invite_url: "   " },
        { email: "maria@logsul.demo", name: "Maria Silva", resend: true },
      ),
    ).toStrictEqual({
      kind: "notice",
      message: "Convite reenviado por e-mail para maria@logsul.demo.",
    });

    expect(
      decideInviteOutcome(
        { email: "carlos@logsul.demo", existing_user: true },
        { email: "carlos@logsul.demo", name: "Carlos" },
      ),
    ).toStrictEqual({
      kind: "notice",
      message: "Carlos adicionado à empresa.",
    });
  });
});

describe("buildResendMemberships", () => {
  it("mantém os acessos atuais da empresa sem repetição e descarta escopo de outra empresa ou partner_admin", () => {
    const result = buildResendMemberships(
      [
        { role: "inspector", scope_type: "tenant", scope_id: "t1", tenant_id: "t1" },
        { role: "inspector", scope_type: "tenant", scope_id: "t1", tenant_id: "t1" },
        { role: "manager", scope_type: "unit", scope_id: "u1", tenant_id: "t1" },
        { role: "viewer", scope_type: "tenant", scope_id: "t2", tenant_id: "t2" },
        { role: "partner_admin", scope_type: "partner", scope_id: "p1", tenant_id: null },
      ],
      "t1",
    );

    expect(result).toStrictEqual([
      { role: "inspector", scope_type: "tenant", scope_id: "t1" },
      { role: "manager", scope_type: "unit", scope_id: "u1" },
    ]);
  });
});

describe("upsertRecentUser e mergeAndOrderUsers", () => {
  const makeUser = (
    id: string,
    name: string,
    email: string,
    createdAt: string,
    invitePending = false,
  ): Schema["UserWithMemberships"] => ({
    user: {
      id,
      name,
      email,
      status: "active",
      created_at: createdAt,
      invite_pending: invitePending,
    },
    memberships: [{ id: `${id}-m1`, role: "inspector", scope_type: "tenant", scope_id: "t1", tenant_id: "t1" }],
  });

  it("coloca convidados pendentes e recém-convidados no topo da lista e respeita filtro de busca", () => {
    const activeOld = makeUser("01-active", "Ana Ativa", "ana@logsul.demo", "2026-11-01T10:00:00Z", false);
    const pendingOlder = makeUser("02-pending", "Bruno Pendente", "bruno@logsul.demo", "2026-11-10T10:00:00Z", true);

    const recent = upsertRecentUser(
      [],
      {
        invited: true,
        existing_user: false,
        user: {
          id: "03-new",
          name: "Carla Convidada",
          email: "carla@logsul.demo",
          status: "active",
          created_at: "2026-11-19T12:00:00Z",
          invite_pending: true,
        },
      },
      [{ role: "manager", scope_type: "tenant", scope_id: "t1" }],
      "t1",
    );

    const ordered = mergeAndOrderUsers([activeOld, pendingOlder], recent, {
      highlightedUserId: "03-new",
    });
    expect(ordered.map((u) => u.user.id)).toStrictEqual(["03-new", "02-pending", "01-active"]);
    expect(ordered[0]?.memberships[0]?.role).toBe("manager");

    const filteredOut = mergeAndOrderUsers([], recent, { searchQuery: "inexistente" });
    expect(filteredOut).toStrictEqual([]);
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

describe("permissão Ver dados protegidos por pessoa", () => {
  it("habilita a escolha individual apenas para Gestor e Somente leitura sem perfil Administrador", () => {
    expect(isAdminRole([{ role: "tenant_admin" }])).toBe(true);
    expect(isAdminRole([{ role: "partner_admin" }])).toBe(true);
    expect(isAdminRole([{ role: "manager" }])).toBe(false);

    expect(canGrantRevealConfidential([{ role: "manager" }])).toBe(true);
    expect(canGrantRevealConfidential([{ role: "viewer" }])).toBe(true);
    expect(canGrantRevealConfidential([{ role: "inspector" }, { role: "manager" }])).toBe(true);
    expect(canGrantRevealConfidential([{ role: "tenant_admin" }, { role: "manager" }])).toBe(false);
    expect(canGrantRevealConfidential([{ role: "inspector" }])).toBe(false);
    expect(canGrantRevealConfidential([{ role: "driver" }])).toBe(false);

    expect(effectiveCanRevealConfidential([{ role: "manager" }], true)).toBe(true);
    expect(effectiveCanRevealConfidential([{ role: "viewer" }], false)).toBe(false);
    expect(effectiveCanRevealConfidential([{ role: "inspector" }], true)).toBe(false);
    expect(effectiveCanRevealConfidential([{ role: "tenant_admin" }], true)).toBe(false);
  });
});

describe("anonimizar usuário", () => {
  it("só permite anonimizar usuário para administrador e exige digitar o nome do usuário", () => {
    expect(canAnonymizeUser({ name: "Marina Costa" }, true)).toBe(true);
    expect(canAnonymizeUser({ name: "Marina Costa" }, false)).toBe(false);
    expect(canAnonymizeUser({ name: "Pessoa anonimizada EF123456" }, true)).toBe(false);

    expect(canConfirmUserAnonymize("Marina Costa", "Marina Costa")).toBe(true);
    expect(canConfirmUserAnonymize("  marina costa ", "Marina Costa")).toBe(true);
    expect(canConfirmUserAnonymize("Outro", "Marina Costa")).toBe(false);
    expect(canConfirmUserAnonymize("Marina Costa", "Marina Costa", true)).toBe(false);
  });
});
