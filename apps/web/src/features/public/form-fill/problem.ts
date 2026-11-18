// Erros da API pública do formulário por link (RFC 9457) e da rede.

export interface ProblemField {
  field: string;
  message: string;
}

/** Resposta de erro da API (RFC 9457) já lida. */
export class PublicApiError extends Error {
  constructor(
    public readonly status: number,
    /** Código estável (`urn:kxfleet:<code>` sem o prefixo), vazio quando não veio. */
    public readonly code: string,
    public readonly detail: string,
    public readonly fields: readonly ProblemField[],
    /** Espera pedida pelo servidor, em segundos (`Retry-After`). */
    public readonly retryAfter?: number,
  ) {
    super(detail || code || `HTTP ${status}`);
    this.name = "PublicApiError";
  }
}

/** Sem rede ou resposta que nem chegou. */
export class NetworkError extends Error {
  constructor() {
    super("network");
    this.name = "NetworkError";
  }
}

export function problemCode(type: unknown): string {
  return typeof type === "string" ? type.replace(/^urn:kxfleet:/, "") : "";
}
