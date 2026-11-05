import type { StoredSession } from "../types";

export interface DataScope {
  userId: string;
  tenantId: string;
  deviceId: string;
}

let activeScope: DataScope | undefined;

export function scopeFromSession(session: StoredSession | undefined): DataScope {
  if (!session?.user.id || !session.tenantId || !session.deviceId) {
    throw new Error("Sessão sem usuário, tenant ou dispositivo. Entre novamente.");
  }
  return { userId: session.user.id, tenantId: session.tenantId, deviceId: session.deviceId };
}

export function setActiveScope(session: StoredSession): DataScope {
  activeScope = scopeFromSession(session);
  return activeScope;
}

export function clearActiveScope(): void {
  activeScope = undefined;
}

export function getActiveScope(): DataScope | undefined {
  return activeScope;
}

export function requireScope(): DataScope {
  if (!activeScope) throw new Error("Nenhuma conta ativa para acessar os dados locais.");
  return activeScope;
}

export function sameScope(left: DataScope, right: DataScope): boolean {
  return left.userId === right.userId && left.tenantId === right.tenantId && left.deviceId === right.deviceId;
}
