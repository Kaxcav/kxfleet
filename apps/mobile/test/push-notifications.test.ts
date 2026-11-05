import * as Notifications from "expo-notifications";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  extractAlertDeepLink,
  parseAlertPushPayload,
  registerPushNotificationListeners,
  resolveAlertDeepLink,
} from "../src/features/notificacoes/push";
import { useAppStore } from "../src/store/app";

const removals = vi.hoisted(() => ({ received: vi.fn(), responded: vi.fn() }));
vi.mock("expo-notifications", () => ({
  addNotificationReceivedListener: vi.fn(() => ({ remove: removals.received })),
  addNotificationResponseReceivedListener: vi.fn(() => ({ remove: removals.responded })),
}));

const alert = {
  alert_id: "alert-123",
  severity: "critical",
  subject_type: "vehicle",
  subject_id: "vehicle-456",
};

beforeEach(() => {
  useAppStore.setState({ notificationCount: 0, lastAlert: undefined });
});

describe("parser de payload de alerta", () => {
  it("normaliza todos os campos e resolve a vistoria enviada", () => {
    expect(parseAlertPushPayload({
      alert_id: "alert-123",
      severity: "high",
      subject_type: "checklist",
      subject_id: "checklist-789",
      checklist_id: "checklist-789",
    })).toEqual({
      alertId: "alert-123",
      severity: "high",
      subjectType: "checklist",
      subjectId: "checklist-789",
      checklistId: "checklist-789",
      route: "/vistoria/checklist-789/enviado",
    });
  });

  it("usa o histórico para alertas de veículo, unidade e categoria", () => {
    expect(parseAlertPushPayload(alert)?.route).toBe("/(tabs)/historico");
    expect(extractAlertDeepLink(alert)).toBe("/(tabs)/historico");
  });

  it("aceita somente deep links internos conhecidos", () => {
    expect(parseAlertPushPayload({ ...alert, route: "/(tabs)/historico" })?.route)
      .toBe("/(tabs)/historico");
    expect(parseAlertPushPayload({ ...alert, route: "/vistoria/checklist-123/enviado" })?.route)
      .toBe("/vistoria/checklist-123/enviado");
    expect(resolveAlertDeepLink({ subjectType: "checklist", subjectId: "checklist-123" }))
      .toBe("/vistoria/checklist-123/enviado");
  });

  it.each([
    null,
    [],
    "alert",
    {},
    { ...alert, alert_id: "" },
    { ...alert, alert_id: 42 },
    { ...alert, severity: "fatal" },
    { ...alert, subject_type: "tenant" },
    { ...alert, subject_id: "../outro" },
    { ...alert, checklist_id: "checklist/123" },
    { ...alert, route: "https://example.com/roubo" },
    { ...alert, route: "kxfleet://vistoria/123/enviado" },
    { ...alert, route: "/vistoria/../enviado" },
    { ...alert, route: "/(tabs)/perfil" },
    { ...alert, route: 123 },
  ])("rejeita payload malformado ou rota não autorizada: %j", (payload) => {
    expect(parseAlertPushPayload(payload)).toBeNull();
    expect(extractAlertDeepLink(payload)).toBeNull();
  });
});

describe("listeners de push", () => {
  it("atualiza contador e último alerta ao receber e navega ao responder", () => {
    const navigate = vi.fn();
    const unregister = registerPushNotificationListeners(navigate);
    const received = vi.mocked(Notifications.addNotificationReceivedListener).mock.calls[0]?.[0];
    const responded = vi.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls[0]?.[0];
    expect(received).toBeDefined();
    expect(responded).toBeDefined();

    received?.({ request: { content: { data: alert } } } as unknown as Notifications.Notification);
    expect(useAppStore.getState().notificationCount).toBe(1);
    expect(useAppStore.getState().lastAlert).toMatchObject({ alertId: "alert-123", route: "/(tabs)/historico" });
    expect(navigate).not.toHaveBeenCalled();

    responded?.({ notification: { request: { content: { data: alert } } } } as unknown as Notifications.NotificationResponse);
    expect(navigate).toHaveBeenCalledWith("/(tabs)/historico");
    unregister();
    expect(removals.received).toHaveBeenCalledOnce();
    expect(removals.responded).toHaveBeenCalledOnce();
  });

  it("ignora notificações malformadas sem alterar estado nem navegar", () => {
    const navigate = vi.fn();
    registerPushNotificationListeners(navigate);
    const received = vi.mocked(Notifications.addNotificationReceivedListener).mock.calls[0]?.[0];
    const responded = vi.mocked(Notifications.addNotificationResponseReceivedListener).mock.calls[0]?.[0];
    const malformed = { request: { content: { data: { route: "https://example.com" } } } };

    received?.(malformed as unknown as Notifications.Notification);
    responded?.({ notification: malformed } as unknown as Notifications.NotificationResponse);
    expect(useAppStore.getState().notificationCount).toBe(0);
    expect(useAppStore.getState().lastAlert).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
  });
});
