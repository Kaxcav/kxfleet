import type { AppSearch } from "../../app/router";

export function routeWithSearch(path: string, current: AppSearch, patch: Record<string, string | undefined> = {}): string {
  const params = new URLSearchParams();
  for (const key of ["tenant", "unit", "period", "from", "to"] as const) {
    const value = current[key];
    if (value) params.set(key, value);
  }
  for (const [key, value] of Object.entries(patch)) {
    if (value) params.set(key, value);
    else params.delete(key);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}
