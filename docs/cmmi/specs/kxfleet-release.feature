# language: pt
# KxFleet — Fechamento de Release Enterprise (missão CMMI v4.0)
# Critérios de aceite verificáveis para os gaps remanescentes apurados na FASE 1.
# A base já verificada (75/75 operações, cofre AES-256-GCM, DLP em export, SSO,
# 2FA, BI, sqlc zero-drift, suites verdes) é protegida pelo cenário de regressão.

Funcionalidade: Zero-slop operacional no monorepo KxFleet
  Como engenheiro responsável pela integridade do KxFleet
  Quero que o pipeline determinístico da Fábrica passe 100% verde
  Para fechar a release sem slop, ciclos de dependência ou vazamento de DLP

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-web @zero-slop @arch @web
  Cenário: apps/web sem catch vazio e sem ciclo de dependência
    Dado o scanner Zero-Slop e o arch-check da Fábrica sobre apps/web
    Quando "fabrica slop-scan" e "fabrica arch-check" são executados
    Então os 8 blocos catch vazios de apps/web passam a tratar/registrar o erro
      explicitamente (utilitário auditável, não um catch mudo)
    E o ciclo Tarjan features/shared/links.ts <-> app/router.tsx é eliminado por
      extração das constantes de rota para um módulo folha sem import reverso

  @REQ-KXF-001 @REQ-KXF-002 @node:wbs-kxf-mobile @zero-slop @arch @mobile
  Cenário: apps/mobile sem catch vazio e sem ciclo de dependência
    Dado o scanner Zero-Slop e o arch-check da Fábrica sobre apps/mobile
    Quando "fabrica slop-scan" e "fabrica arch-check" são executados
    Então os 2 blocos catch vazios de apps/mobile tratam/registram o erro explicitamente
    E o ciclo api/client.ts <-> api/session.ts é eliminado por inversão de
      dependência do token de sessão (injeção por getter)

  @REQ-KXF-003 @node:wbs-kxf-dlp @dlp @security @lgpd
  Cenário: Scanner DLP sem vazamento real em código de produção
    Dado o scanner DLP determinístico da Fábrica
    Quando "fabrica gates --scope tudo" é executado
    Então nenhum segredo ou PII real é exposto em código de produção
    E os valores sintéticos benignos (templates .env.example, fixtures de teste,
      exemplos de documentação, máscaras de input CNPJ e linha-exemplo de CSV)
      são escritos como placeholders reconhecidos pelo scanner (dígitos idênticos,
      máscaras, CHANGEME/EXAMPLE, YOUR_) — sem allowlist nem supressão
    E o gate "dlp_scanner" reporta 0 findings bloqueantes com o scanner 100% ativo

  @REQ-KXF-004 @node:wbs-kxf-api @clean-code @notifications
  Cenário: Sem comentário/documentação morta de canais inexistentes
    Dado que a migration 0032 removeu os canais WhatsApp e Teams
    Quando o módulo de notificações é inspecionado
    Então nenhum comentário referencia canais whatsapp/teams como entrega válida
    E apenas os canais reais (push, email, inapp) são descritos no código

  @REQ-KXF-005 @node:wbs-kxf-gate @regression @gate
  Cenário: Regressão completa permanece verde após o fechamento
    Dado o repositório consolidado na branch main
    Quando as suites de verificação são executadas
    Então "go test ./..." passa em todos os pacotes
    E pnpm lint, typecheck, test e build passam em web/mobile/contracts/ui
    E a geração sqlc não produz drift (git diff vazio em internal/gen/db)
    E "fabrica gates --scope tudo" retorna passed=true
