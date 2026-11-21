import { api, apiError } from "../api/client";
import { getSession } from "../api/session";
import { applyReferenceDelta, getMeta } from "../db/database";
import { refreshAccess } from "../features/access/refreshAccess";
import { sameScope, scopeFromSession } from "../db/scope";
import type { StoredSession } from "../types";
import { isCursorRejected } from "./syncPolicy";

export async function syncReference(force = false, session: StoredSession | undefined = getSession()): Promise<{ cursor: string; counts: string }> {
  const scope = scopeFromSession(session);
  const since = force ? undefined : await getMeta("reference_cursor", scope);
  const { response, ...first } = await api.GET("/sync/reference", {
    params: { query: since ? { since } : {} },
  });
  // Cursor guardado recusado pelo servidor: baixa a referência completa, uma única vez.
  let { data, error } = first;
  if (since && (error || !data) && isCursorRejected(response?.status)) {
    ({ data, error } = await api.GET("/sync/reference", { params: { query: {} } }));
  }
  if (error || !data) throw apiError(error, "Não foi possível atualizar os dados para usar sem internet.");
  if (!sameScope(scopeFromSession(getSession()), scope)) {
    throw new Error("A sessão mudou durante a referência. O delta foi descartado.");
  }
  await applyReferenceDelta(data, scope);
  // Projeção da Central de controle: atualiza o app só se a conta ainda é a mesma.
  if (sameScope(scopeFromSession(getSession()), scope)) await refreshAccess(scope);
  return {
    cursor: data.cursor,
    counts: `${data.vehicles.length} veículos · ${data.templates.length} templates`,
  };
}
