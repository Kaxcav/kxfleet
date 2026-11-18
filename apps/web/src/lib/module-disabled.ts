/** Reconhecimento do erro `module_disabled` (módulo ou função desligada pela Central de controle). */
export const MODULE_DISABLED_MESSAGE =
  "Esta função foi desligada pela administração da sua empresa na Central de controle. Fale com o administrador se precisar dela.";

/** Verdadeiro quando o problema da API (RFC 7807) tem o código `module_disabled`. */
export function isModuleDisabledProblem(problem: unknown): boolean {
  if (typeof problem !== "object" || problem === null) return false;
  const record = problem as Record<string, unknown>;
  if (record.code === "module_disabled") return true;
  return typeof record.type === "string" && record.type.endsWith("module_disabled");
}
