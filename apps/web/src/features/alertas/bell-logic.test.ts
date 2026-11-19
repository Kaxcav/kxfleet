import { describe, expect, it } from "vitest";
import { bellCounter, extractRobotBellMessages, type NotificationRecord } from "./bell-logic";

function makeNotification(overrides: Omit<Partial<NotificationRecord>, "payload"> & { payload?: Record<string, unknown> }): NotificationRecord {
  const { payload, ...rest } = overrides;
  return {
    id: "notif-1",
    channel: "inapp",
    status: "sent",
    created_at: "2026-11-18T22:20:00Z",
    read_at: null,
    sent_at: "2026-11-18T22:20:01Z",
    payload: (payload ?? {}) as NotificationRecord["payload"],
    ...rest,
  };
}

describe("extractRobotBellMessages", () => {
  it("extrai mensagens internas de robô não lidas em queued ou sent, com nome do robô", () => {
    const items: NotificationRecord[] = [
      makeNotification({
        id: "n1",
        status: "queued",
        payload: { kind: "robot", title: "Aviso QA", body: "Revisar ativo QAT1234", robot_id: "r1", robot_name: "Robô QA" },
      }),
      makeNotification({
        id: "n2",
        status: "sent",
        payload: { kind: "robot", title: "", reason: "Mensagem antiga sem robot_name", robot_id: "r2" },
      }),
      makeNotification({
        id: "n3",
        status: "read",
        read_at: "2026-11-18T22:25:00Z",
        payload: { kind: "robot", title: "Lida", body: "Já lida", robot_name: "Robô QA" },
      }),
      makeNotification({
        id: "n4",
        channel: "email",
        payload: { kind: "robot", title: "Email", body: "Não é interna" },
      }),
      makeNotification({
        id: "n5",
        payload: { kind: "alert", title: "Alerta", reason: "Já aparece na lista de alertas" },
      }),
    ];

    const names = new Map([["r2", "Robô Preventiva"]]);
    const messages = extractRobotBellMessages(items, names);

    expect(messages).toEqual([
      {
        id: "n1",
        title: "Aviso QA",
        body: "Revisar ativo QAT1234",
        robotId: "r1",
        robotName: "Robô QA",
        createdAt: "2026-11-18T22:20:00Z",
      },
      {
        id: "n2",
        title: "Mensagem interna",
        body: "Mensagem antiga sem robot_name",
        robotId: "r2",
        robotName: "Robô Preventiva",
        createdAt: "2026-11-18T22:20:00Z",
      },
    ]);
  });

  it("usa nome genérico em português quando uma mensagem antiga não traz nome do robô", () => {
    const messages = extractRobotBellMessages([
      makeNotification({ payload: { kind: "robot", title: "Aviso", body: "Texto", robot_id: "desconhecido" } }),
    ]);
    expect(messages[0]?.robotName).toBe("Robô de automação");
  });
});

describe("bellCounter", () => {
  it("soma alertas abertos e mensagens não lidas no selo e no rótulo acessível", () => {
    expect(bellCounter({ alertCount: 0, alertsMore: false, messageCount: 0, messagesMore: false })).toEqual({
      total: 0,
      badge: "",
      ariaLabel: "Notificações",
    });
    expect(bellCounter({ alertCount: 2, alertsMore: false, messageCount: 1, messagesMore: false })).toEqual({
      total: 3,
      badge: "3",
      ariaLabel: "Notificações: 1 mensagem não lida e 2 alertas abertos",
    });
    expect(bellCounter({ alertCount: 0, alertsMore: false, messageCount: 2, messagesMore: true })).toEqual({
      total: 2,
      badge: "2+",
      ariaLabel: "Notificações: 2 mensagens não lidas",
    });
  });
});
