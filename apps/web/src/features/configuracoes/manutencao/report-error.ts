import { notify } from "../../shared/notify";
import { ruleErrorText } from "./setup-logic";

/** Mostra o aviso de erro: a frase de regra do servidor quando existe, senão a frase padrão do sistema. */
export function reportSetupError(error: unknown, fallback: string): void {
  const text = ruleErrorText(error);
  if (text) notify.errorText(text);
  else notify.error(error, fallback);
}
