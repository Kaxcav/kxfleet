import * as Notifications from "expo-notifications";

import { useAppStore } from "../../store/app";

export const alertHistoryRoute = "/(tabs)/historico" as const;

export type AlertRoute = typeof alertHistoryRoute | `/vistoria/${string}/enviado`;
export type AlertSeverity = "low" | "medium" | "high" | "critical";
export type AlertSubjectType = "vehicle" | "unit" | "category" | "checklist";

export interface AlertPushPayload {
  alertId: string;
  severity: AlertSeverity;
  subjectType?: AlertSubjectType;
  subjectId?: string;
  checklistId?: string;
  route: AlertRoute;
}

const severities: readonly AlertSeverity[] = ["low", "medium", "high", "critical"];
const subjectTypes: readonly AlertSubjectType[] = ["vehicle", "unit", "category", "checklist"];
const sentRoutePrefix = "/vistoria/";
const sentRouteSuffix = "/enviado";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseIdentifier(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9-]{0,127}$/.test(value)) return undefined;
  return value;
}

function parseSentRoute(value: string): AlertRoute | undefined {
  if (!value.startsWith(sentRoutePrefix) || !value.endsWith(sentRouteSuffix)) return undefined;
  const checklistId = value.slice(sentRoutePrefix.length, -sentRouteSuffix.length);
  if (!parseIdentifier(checklistId)) return undefined;
  return `${sentRoutePrefix}${checklistId}${sentRouteSuffix}`;
}

export function resolveAlertDeepLink(payload: Pick<AlertPushPayload, "checklistId" | "subjectType" | "subjectId">): AlertRoute {
  const checklistId = payload.checklistId
    ?? (payload.subjectType === "checklist" ? payload.subjectId : undefined);
  return checklistId ? `${sentRoutePrefix}${checklistId}${sentRouteSuffix}` : alertHistoryRoute;
}

export function parseAlertPushPayload(input: unknown): AlertPushPayload | null {
  if (!isRecord(input)) return null;

  const alertId = parseIdentifier(input.alert_id);
  const severity = typeof input.severity === "string"
    ? severities.find((candidate) => candidate === input.severity)
    : undefined;
  if (!alertId || !severity) return null;

  const subjectType = typeof input.subject_type === "string"
    ? subjectTypes.find((candidate) => candidate === input.subject_type)
    : undefined;
  if ((input.subject_type !== undefined && input.subject_type !== null && !subjectType)
    || (subjectType === "checklist" && !parseIdentifier(input.subject_id))) return null;

  const subjectId = input.subject_id === undefined || input.subject_id === null
    ? undefined
    : parseIdentifier(input.subject_id);
  if (input.subject_id !== undefined && input.subject_id !== null && !subjectId) return null;
  if ((subjectType && !subjectId) || (!subjectType && subjectId)) return null;

  const checklistId = input.checklist_id === undefined || input.checklist_id === null
    ? undefined
    : parseIdentifier(input.checklist_id);
  if (input.checklist_id !== undefined && input.checklist_id !== null && !checklistId) return null;

  let route = resolveAlertDeepLink({ checklistId, subjectType, subjectId });
  if (input.route !== undefined && input.route !== null) {
    if (typeof input.route !== "string") return null;
    const parsedRoute = input.route === alertHistoryRoute ? alertHistoryRoute : parseSentRoute(input.route);
    if (!parsedRoute) return null;
    route = parsedRoute;
  }

  return {
    alertId,
    severity,
    ...(subjectType && subjectId ? { subjectType, subjectId } : {}),
    ...(checklistId ? { checklistId } : {}),
    route,
  };
}

export function extractAlertDeepLink(input: unknown): AlertRoute | null {
  return parseAlertPushPayload(input)?.route ?? null;
}

export function registerPushNotificationListeners(navigate: (route: AlertRoute) => void): () => void {
  const received = Notifications.addNotificationReceivedListener((notification) => {
    const alert = parseAlertPushPayload(notification.request.content.data);
    if (!alert) return;
    useAppStore.getState().recordAlert({ ...alert, receivedAt: new Date().toISOString() });
  });

  const responded = Notifications.addNotificationResponseReceivedListener((response) => {
    const alert = parseAlertPushPayload(response.notification.request.content.data);
    if (alert) navigate(alert.route);
  });

  return () => {
    received.remove();
    responded.remove();
  };
}
