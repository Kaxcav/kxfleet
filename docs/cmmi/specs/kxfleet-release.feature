# language: pt
# KxFleet — Fechamento de Release Enterprise (missão CMMI msn_82cc99b3ad5f)
# A base já verificada (75/75 operações, cofre AES-256-GCM, DLP em export, SSO,
# 2FA, BI, sqlc zero-drift, suites verdes) é protegida pelo cenário de regressão.

Funcionalidade: Zero-slop operacional no monorepo KxFleet

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-web @priority:high @zero-slop @arch @web
  Cenário: apps/web sem catch vazio e sem ciclo de dependência
    Então os 8 blocos catch vazios de apps/web tratam o erro via utilitário auditável ignore()
    E o ciclo features/shared/links.ts <-> app/router.tsx é eliminado por extração para módulo folha

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-mobile @priority:high @zero-slop @arch @mobile
  Cenário: apps/mobile sem catch vazio e sem ciclo de dependência
    Então os 2 blocos catch vazios de apps/mobile tratam o erro explicitamente
    E o ciclo api/client.ts <-> api/session.ts é eliminado por inversão de dependência do token

  @REQ-KXF-003 @node:wbs-kxf-dlp @priority:critical @dlp @security @lgpd
  Cenário: Scanner DLP sem vazamento real em código de produção
    Quando "fabrica gates --scope tudo" é executado
    Então nenhum segredo ou PII real é exposto em código de produção
    E os valores sintéticos benignos são escritos como placeholders reconhecidos pelo scanner sem allowlist
    E o gate "dlp_scanner" reporta 0 findings bloqueantes com o scanner 100% ativo

  @REQ-KXF-004 @node:wbs-kxf-api @priority:medium @clean-code @notifications
  Cenário: Sem comentário morto de canais inexistentes
    Então nenhum comentário referencia whatsapp/teams como entrega válida
    E apenas os canais reais push, email e inapp são descritos no código

  @REQ-KXF-005 @node:wbs-kxf-gate @priority:critical @regression @gate
  Cenário: Regressão completa permanece verde após o fechamento
    Então "go test ./..." passa em todos os pacotes
    E pnpm lint, typecheck, test e build passam em web, mobile, contracts e ui
    E a geração sqlc não produz drift em internal/gen/db
    E "fabrica gates --scope tudo" retorna passed=true
