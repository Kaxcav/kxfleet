# language: pt
Funcionalidade: Zero-slop operacional no monorepo KxFleet

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-web @priority:high
  Cenário: apps/web sem catch vazio e sem ciclo de dependência
    Então os 8 blocos catch vazios de apps/web tratam/registram o erro explicitamente
    E o ciclo features/shared/links.ts <-> app/router.tsx é eliminado

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-mobile @priority:high
  Cenário: apps/mobile sem catch vazio e sem ciclo de dependência
    Então os 2 blocos catch vazios de apps/mobile tratam/registram o erro explicitamente
    E o ciclo api/client.ts <-> api/session.ts é eliminado por inversão de dependência

  @REQ-KXF-003 @node:wbs-kxf-dlp @priority:critical
  Cenário: Scanner DLP sem vazamento real em código de produção
    Quando "fabrica gates --scope tudo" é executado
    Então o gate "dlp_scanner" reporta 0 findings bloqueantes via allowlist auditável

  @REQ-KXF-004 @node:wbs-kxf-api @priority:medium
  Cenário: Sem comentário morto de canais inexistentes
    Então nenhum comentário referencia whatsapp/teams como entrega válida

  @REQ-KXF-005 @node:wbs-kxf-gate @priority:critical
  Cenário: Regressão completa permanece verde
    Então go test, pnpm lint/typecheck/test/build e sqlc passam sem drift
    E "fabrica gates --scope tudo" retorna passed=true