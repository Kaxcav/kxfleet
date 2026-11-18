import { getAccessProjection } from "../../db/database";
import { getActiveScope, type DataScope } from "../../db/scope";
import { useAppStore } from "../../store/app";
import { ALL_ON, appAccess } from "./appAccess";

/** Relê a projeção guardada da conta ativa e a expõe ao app. Sem conta ou sem projeção = tudo ligado. */
export async function refreshAccess(scope: DataScope | undefined = getActiveScope()): Promise<void> {
  let next = ALL_ON;
  if (scope) {
    try {
      next = appAccess(await getAccessProjection(scope));
    } catch {
      next = ALL_ON; // banco indisponível: nunca bloqueia o trabalho de campo
    }
  }
  useAppStore.getState().setAccess(next);
}
