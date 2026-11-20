/**
 * Erro do login com a etapa em que parou. O login tem várias etapas (senha, registro do aparelho,
 * empresa, gravação da sessão) e a tela precisa dizer qual falhou: antes, qualquer falha virava
 * "Confira e-mail e senha", mesmo com a senha certa.
 */
export type LoginStep = "conexao" | "credenciais" | "aparelho" | "empresa" | "gravar" | "abrir";

export class LoginError extends Error {
  readonly step: LoginStep;
  readonly status?: number;

  constructor(step: LoginStep, message: string, status?: number) {
    super(message);
    this.name = "LoginError";
    this.step = step;
    this.status = status;
  }
}

const STEP_LABELS: Record<Exclude<LoginStep, "conexao" | "credenciais">, string> = {
  aparelho: "registrar este aparelho",
  empresa: "identificar a sua empresa",
  gravar: "guardar a sessão neste aparelho",
  abrir: "abrir a tela do PIN",
};

function reasonOf(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return text.trim().slice(0, 160);
}

/** Frase da tela de login para a falha, com o que fazer. */
export function loginErrorMessage(error: unknown): string {
  if (error instanceof LoginError) {
    if (error.step === "conexao") return "Sem conexão com o servidor. Confira a internet e tente de novo.";
    if (error.status === 429) return "Muitas tentativas seguidas. Espere um minuto e tente de novo.";
    if (error.step === "credenciais") {
      if (error.status === 403) return "Esta conta não pode entrar no aplicativo. Fale com quem administra o HyperFleet na sua empresa.";
      if (error.status !== undefined && error.status >= 500) return "O servidor não respondeu. Tente de novo em instantes.";
      return "E-mail ou senha incorretos. Confira e tente de novo.";
    }
    const reason = reasonOf(error);
    const status = error.status ? ` (código ${error.status})` : "";
    return `A senha foi aceita, mas não foi possível ${STEP_LABELS[error.step]}${status}.${reason ? ` Motivo: ${reason}` : ""}`;
  }
  const reason = reasonOf(error);
  return `Não foi possível entrar.${reason ? ` Motivo: ${reason}` : " Tente de novo."}`;
}
