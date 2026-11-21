/** Rótulos do Histórico de ações: transforma o código de cada ação e de cada alvo em frase em português. */

export const UNKNOWN_AUDIT_ACTION_LABEL = "Outra ação registrada no sistema";
export const UNKNOWN_AUDIT_TARGET_LABEL = "Registro do sistema";

export const AUDIT_ACTION_LABELS: Readonly<Record<string, string>> = {
  // Formulários e versões
  "catalog.template_create": "Formulário criado",
  "catalog.template_rename": "Formulário renomeado",
  "catalog.template_version_create": "Nova versão de formulário criada",
  "catalog.template_version_update": "Rascunho de formulário atualizado",
  "catalog.template_publish": "Formulário publicado",
  "catalog.template_archive": "Formulário arquivado",
  "template.published": "Formulário publicado",

  // Links de preenchimento
  "form_link.create": "Link de preenchimento gerado",
  "form_link.cancel": "Link de preenchimento cancelado",
  "form_link.first_open": "Link de preenchimento aberto pela primeira vez",
  "form_link.answer": "Checklist respondido por link",

  // Ativos
  "catalog.vehicle_create": "Ativo cadastrado",
  "catalog.vehicle_update": "Ativo atualizado",
  "catalog.vehicle_block": "Ativo bloqueado",
  "catalog.vehicle_unblock": "Ativo liberado",
  "catalog.vehicle_qr_rotate": "Código QR do ativo trocado",
  "vehicle.created": "Ativo cadastrado",
  "vehicle.blocked": "Ativo bloqueado",
  "vehicle.unblocked": "Ativo liberado",
  "vehicle.state": "Situação do ativo alterada",

  // Filiais e empresa
  "catalog.unit_create": "Filial cadastrada",
  "catalog.unit_update": "Filial atualizada",
  "catalog.tenant_create": "Empresa cadastrada",
  "catalog.tenant_update": "Configurações da empresa atualizadas",

  // Usuários, convites e autenticação
  "catalog.user_invite": "Usuário convidado",
  "catalog.user_memberships": "Perfis de acesso do usuário alterados",
  "catalog.user_suspend": "Usuário suspenso",
  "catalog.user_template_access": "Acesso do usuário a formulários atualizado",
  "catalog.driver_profile_set": "Dados de motorista atualizados",
  "auth.invite_accepted": "Convite de acesso aceito",
  "auth.password_reset": "Senha redefinida",
  "auth.sso_login": "Entrada com login único (SSO)",
  "auth.sso_config_updated": "Configuração de login único (SSO) atualizada",
  "auth.device_register": "Aparelho registrado",
  "auth.login": "Entrada no sistema",
  "auth.logout": "Saída do sistema",

  // Checklists, não conformidades e O.S.
  "checklist.submitted": "Checklist enviado",
  "checklist.accepted": "Checklist recebido",
  "checklist.nc_update": "Não conformidade atualizada",
  "checklist.work_order_create": "O.S. criada a partir de não conformidade",
  "checklist.service_order_auto": "O.S. aberta automaticamente por checklist",
  "checklist.vehicle_block_auto": "Ativo bloqueado automaticamente por checklist",
  "checklist.custom_field_update": "Campo do ativo atualizado por checklist",

  // Alertas, regras de alerta e cópia de segurança
  "metrics.alert_rule_create": "Regra de alerta criada",
  "metrics.alert_rule_update": "Regra de alerta atualizada",
  "metrics.alert_rule_delete": "Regra de alerta excluída",
  "metrics.pg_dump_r2": "Cópia de segurança gerada",
  "alert.triggered": "Alerta aberto",
  "alert.acknowledged": "Alerta marcado como visto",
  "alert.resolved": "Alerta resolvido",

  // Privacidade e proteção de dados
  "lgpd.reveal_confidential": "Dado protegido visualizado com justificativa",
  "lgpd.export_sanitized": "Planilha de checklists exportada",
  "lgpd.export_me": "Dados da própria conta exportados",
  "lgpd.anonymize": "Pessoa anonimizada a pedido (LGPD)",

  // Central de controle
  "access.policy_publish": "Funções da empresa publicadas",
  "access.policy_restore": "Funções da empresa restauradas",
  "access.policy_reset": "Funções da empresa voltaram ao padrão",

  // Ambiente de demonstração
  "demo.seed": "Dados de demonstração recarregados",
  "demo.live": "Simulação ao vivo iniciada",
};

/** Códigos antigos mantidos apenas para leitura de histórico antigo; no filtro entra o código atual gravado pelo servidor. */
const LEGACY_ACTION_ALIASES = new Set([
  "template.published",
  "vehicle.created",
  "vehicle.blocked",
  "vehicle.unblocked",
]);

export const AUDIT_TARGET_LABELS: Readonly<Record<string, string>> = {
  vehicle: "Ativo",
  template: "Formulário",
  form_link: "Link de preenchimento",
  alert: "Alerta",
  alert_rule: "Regra de alerta",
  checklist: "Checklist",
  checklist_item: "Questão do checklist",
  user: "Usuário",
  driver: "Condutor",
  link_responder: "Quem respondeu por link",
  device: "Aparelho",
  tenant: "Empresa",
  unit: "Filial",
  nonconformity: "Não conformidade",
  work_order: "Ordem de Serviço (O.S.)",
  service_order: "Ordem de Serviço (O.S.)",
  access_policy: "Funções da empresa",
  postgres: "Banco de dados",
  demo: "Ambiente de demonstração",
};

export function auditActionLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? UNKNOWN_AUDIT_ACTION_LABEL;
}

export function auditTargetLabel(targetType: string): string {
  return AUDIT_TARGET_LABELS[targetType] ?? UNKNOWN_AUDIT_TARGET_LABEL;
}

/** Ações oferecidas no filtro "Tipo de ação", em ordem alfabética e sem duplicatas de códigos antigos. */
export const AUDIT_ACTION_OPTIONS = Object.entries(AUDIT_ACTION_LABELS)
  .filter(([value]) => !LEGACY_ACTION_ALIASES.has(value))
  .map(([value, label]) => ({ value, label }))
  .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
