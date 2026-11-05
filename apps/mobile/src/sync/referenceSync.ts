import { api, apiError } from "../api/client";
import { applyReferenceDelta, getMeta } from "../db/database";

export async function syncReference(force = false): Promise<{ cursor: string; counts: string }> {
  const since = force ? undefined : await getMeta("reference_cursor");
  const { data, error } = await api.GET("/sync/reference", {
    params: { query: since ? { since } : {} },
  });
  if (error || !data) throw apiError(error, "Não foi possível atualizar os dados para uso offline.");
  await applyReferenceDelta(data);
  return {
    cursor: data.cursor,
    counts: `${data.vehicles.length} veículos · ${data.templates.length} templates`,
  };
}
