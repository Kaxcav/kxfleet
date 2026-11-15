import type { StoredSession } from "../types";

/**
 * Inversão de dependência do token de sessão.
 *
 * O cliente HTTP (`client.ts`) precisa do token para injetar o `Authorization`,
 * mas `session.ts` precisa do próprio `client.ts` (`api`, `requireApiUrl`) para
 * autenticar. Importar um ao outro cria o ciclo client <-> session. Este módulo
 * folha quebra o ciclo (Tarjan SCC = 0, ADR-001): `client.ts` lê o token por
 * aqui e `session.ts` se registra como provedor ao carregar.
 */
export interface SessionTokenProvider {
  getSession(): StoredSession | undefined;
  validSession(): Promise<StoredSession | undefined>;
  refreshSession(): Promise<StoredSession | undefined>;
}

let provider: SessionTokenProvider | undefined;

export function setSessionTokenProvider(next: SessionTokenProvider): void {
  provider = next;
}

/**
 * Acessores usados pelo middleware do cliente. Degradam para "sem sessão" se o
 * provedor ainda não foi registrado (nunca derruba uma request por ordem de
 * carga de módulos): o `session.ts` registra na importação, antes do primeiro uso.
 */
export const sessionTokens: SessionTokenProvider = {
  getSession: () => provider?.getSession(),
  validSession: () => provider?.validSession() ?? Promise.resolve(undefined),
  refreshSession: () => provider?.refreshSession() ?? Promise.resolve(undefined),
};
