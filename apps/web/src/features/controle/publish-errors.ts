import { ApiError } from "../../lib/api";
import { friendlyError } from "../shared/errors";

export type PublishFailureKind = "conflict" | "validation" | "identity" | "rate_limit" | "other";

export interface PublishFailure {
  kind: PublishFailureKind;
  message: string;
  /** Problemas campo a campo devolvidos pelo servidor (422). */
  details: string[];
}

/** Traduz a resposta de erro de "publicar" em algo que a tela sabe mostrar. */
export function classifyPublishError(error: unknown): PublishFailure {
  if (!(error instanceof ApiError)) {
    return { kind: "other", message: "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.", details: [] };
  }
  if (error.status === 409) {
    return { kind: "conflict", message: "Outro administrador alterou este rascunho enquanto você revisava. Recarregue para ver o que mudou antes de publicar.", details: [] };
  }
  if (error.status === 422) {
    const details = (error.problem?.errors ?? []).map((item) => item.message).filter((text) => text.length > 0);
    return {
      kind: "validation",
      message: "Não foi possível publicar. Corrija o que está abaixo e tente de novo.",
      details: details.length > 0 ? details : error.problem?.detail ? [error.problem.detail] : [],
    };
  }
  if (error.status === 429) {
    return { kind: "rate_limit", message: "Muitas tentativas de senha. Tente de novo em alguns minutos.", details: [] };
  }
  if (error.status === 401 || error.status === 403) {
    return {
      kind: "identity",
      message: "Não conseguimos confirmar sua identidade. Confira a senha e tente de novo.",
      details: error.problem?.detail ? [error.problem.detail] : [],
    };
  }
  return { kind: "other", message: friendlyError(error), details: [] };
}
