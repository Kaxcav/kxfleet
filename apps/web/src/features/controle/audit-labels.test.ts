import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ACTION_OPTIONS,
  AUDIT_TARGET_LABELS,
  UNKNOWN_AUDIT_ACTION_LABEL,
  UNKNOWN_AUDIT_TARGET_LABEL,
  auditActionLabel,
  auditTargetLabel,
} from "../configuracoes/audit-labels";

describe("rótulos do Histórico de ações", () => {
  it("traduz todas as ações gravadas pelo servidor, incluindo regras de alerta e renomeação de formulário", () => {
    expect(auditActionLabel("catalog.template_rename")).toBe("Formulário renomeado");
    expect(auditActionLabel("metrics.alert_rule_create")).toBe("Regra de alerta criada");
    expect(auditActionLabel("metrics.alert_rule_update")).toBe("Regra de alerta atualizada");
    expect(auditActionLabel("metrics.alert_rule_delete")).toBe("Regra de alerta excluída");
    expect(auditActionLabel("form_link.answer")).toBe("Checklist respondido por link");
    expect(auditActionLabel("lgpd.reveal_confidential")).toBe("Dado protegido visualizado com justificativa");
    expect(auditActionLabel("catalog.vehicle_qr_rotate")).toBe("Código QR do ativo trocado");
    expect(AUDIT_ACTION_OPTIONS).toContainEqual({
      value: "catalog.vehicle_qr_rotate",
      label: "Código QR do ativo trocado",
    });
    expect(auditTargetLabel("alert_rule")).toBe("Regra de alerta");
    expect(auditTargetLabel("checklist_item")).toBe("Questão do checklist");
    expect(auditTargetLabel("form_link")).toBe("Link de preenchimento");
  });

  it("nunca devolve o código cru ou palavras em inglês para ações ou alvos desconhecidos", () => {
    expect(auditActionLabel("unknown.future_event")).toBe(UNKNOWN_AUDIT_ACTION_LABEL);
    expect(auditTargetLabel("unknown_entity")).toBe(UNKNOWN_AUDIT_TARGET_LABEL);
    for (const label of [...Object.values(AUDIT_ACTION_LABELS), ...Object.values(AUDIT_TARGET_LABELS)]) {
      expect(label).not.toMatch(/\b(create|delete|update|rule|template|vehicle|alert_rule)\b/i);
    }
  });

  it("lista as opções do filtro sem duplicar rótulos de códigos antigos", () => {
    const labels = AUDIT_ACTION_OPTIONS.map((o) => o.label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
