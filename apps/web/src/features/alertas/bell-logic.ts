/** Regras puras do sino de notificações: combina alertas abertos e mensagens internas dos robôs. */
import type { components } from "contracts/gen/ts/types";
import { plural } from "../shared/labels";

export type NotificationRecord = components["schemas"]["Notification"];

export interface RobotBellMessage {
  id: string;
  title: string;
  body: string;
  robotId: string;
  robotName: string;
  createdAt: string;
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Filtra apenas as mensagens internas de robô ainda não lidas pelo usuário. */
export function extractRobotBellMessages(
  items: readonly NotificationRecord[],
  robotNamesById?: ReadonlyMap<string, string>,
): RobotBellMessage[] {
  const out: RobotBellMessage[] = [];
  for (const item of items) {
    if (item.channel !== "inapp") continue;
    if (item.status === "read" || Boolean(item.read_at)) continue;
    const raw = item.payload as Record<string, unknown> | null | undefined;
    if (!raw || typeof raw !== "object" || raw.kind !== "robot") continue;
    const robotId = asText(raw.robot_id);
    const explicitName = asText(raw.robot_name);
    const fallbackName = (robotId ? robotNamesById?.get(robotId)?.trim() : undefined) || "Robô de automação";
    const title = asText(raw.title) || "Mensagem interna";
    const body = asText(raw.body) || asText(raw.reason);
    out.push({
      id: item.id,
      title,
      body,
      robotId,
      robotName: explicitName || fallbackName,
      createdAt: item.created_at,
    });
  }
  return out;
}

/** Selo numérico e texto acessível do sino para leitores de tela. */
export function bellCounter(input: {
  alertCount: number;
  alertsMore: boolean;
  messageCount: number;
  messagesMore: boolean;
}): { total: number; badge: string; ariaLabel: string } {
  const total = input.alertCount + input.messageCount;
  const more = input.alertsMore || input.messagesMore;
  const badge = total === 0 ? "" : more ? `${total}+` : String(total);
  if (total === 0) {
    return { total: 0, badge: "", ariaLabel: "Notificações" };
  }
  const parts: string[] = [];
  if (input.messageCount > 0) {
    parts.push(plural(input.messageCount, "mensagem não lida", "mensagens não lidas"));
  }
  if (input.alertCount > 0) {
    parts.push(plural(input.alertCount, "alerta aberto", "alertas abertos"));
  }
  return {
    total,
    badge,
    ariaLabel: `Notificações: ${parts.join(" e ")}`,
  };
}
