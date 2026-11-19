/**
 * Avisos (toasts) no canto inferior esquerdo, com título Sucesso / Erro / Atenção (SPEC: padrões compartilhados).
 *
 * Como usar (no lugar de `toast.success(...)` / `toast.error(error.message)`):
 *   notify.success("Veículo ABC1D23 bloqueado.");        // regra 6: diga o nome do objeto
 *   notify.error(error, "Não foi possível bloquear.");    // traduz o erro em frase com "o que fazer"
 *   notify.warning("3 registros ficaram de fora.");
 * Nunca passe `error.message` cru: `notify.error` usa `friendlyError`.
 */
import { toast } from "sonner";
import { friendlyError } from "./errors";

export const NOTIFY_TITLES = { success: "Sucesso", error: "Erro", warning: "Atenção" } as const;
const DURATION_MS = 5000;

export const notify = {
  success(message: string): void {
    toast.success(NOTIFY_TITLES.success, { description: message, duration: DURATION_MS });
  },
  error(error: unknown, fallback?: string): void {
    toast.error(NOTIFY_TITLES.error, { description: friendlyError(error, { fallback, keepDetail: true }), duration: DURATION_MS * 2 });
  },
  /** Para mensagens de erro de regra já escritas em português (sem objeto de erro). */
  errorText(message: string): void {
    toast.error(NOTIFY_TITLES.error, { description: message, duration: DURATION_MS * 2 });
  },
  warning(message: string): void {
    toast.warning(NOTIFY_TITLES.warning, { description: message, duration: DURATION_MS * 2 });
  },
};
