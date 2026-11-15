/**
 * Descarte explícito e auditável de um erro não-crítico cujo tratamento correto
 * é degradar em silêncio: storage indisponível (navegação privada/SSR), cota de
 * `localStorage` estourada ou resposta HTTP sem corpo JSON. Centraliza a intenção
 * para que nenhum `catch` fique mudo — é greppável (`ignore(`) e satisfaz o gate
 * zero-slop sem esconder um erro que deveria ser tratado.
 */
export function ignore(_error?: unknown): void {
  void _error;
}
