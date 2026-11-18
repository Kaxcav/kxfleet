# Referência — telas do site

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

Rotas do site em `apps/web/src/app/router.tsx`. **43 telas com login** e **8 rotas sem login** (entrada, convite e páginas abertas por link).

## Telas com login

| Endereço | Nome no menu | Arquivo da tela |
|---|---|---|
| `/` | Início | `apps/web/src/features/hoje/hoje-page.tsx` |
| `/indicadores` | Indicadores | `apps/web/src/features/indicadores/indicadores-page.tsx` |
| `/checklists` | Dados da operação | `apps/web/src/features/checklists/checklists-page.tsx` |
| `/checklists/$id` | — | `apps/web/src/features/checklists/checklist-detail-page.tsx` |
| `/veiculos` | Ativos | `apps/web/src/features/veiculos/veiculos-page.tsx` |
| `/veiculos/$id` | — | `apps/web/src/features/veiculos/veiculo-detail-page.tsx` |
| `/nao-conformidades` | Não conformidades | `apps/web/src/features/nc/nc-page.tsx` |
| `/alertas` | Alertas | `apps/web/src/features/alertas/alertas-page.tsx` |
| `/alertas/regras` | — | `apps/web/src/features/alertas/alert-rules-page.tsx` |
| `/cadastros/unidades` | — | `apps/web/src/features/cadastros/unidades-page.tsx` |
| `/cadastros/usuarios` | — | `apps/web/src/features/cadastros/usuarios-page.tsx` |
| `/cadastros/templates` | — | `apps/web/src/features/cadastros/templates-page.tsx` |
| `/cadastros/templates/$id` | — | `apps/web/src/features/cadastros/template-editor-page.tsx` |
| `/configuracoes` | Configurações | `apps/web/src/features/configuracoes/configuracoes-page.tsx` |
| `/ajuda` | Ajuda | `apps/web/src/features/ajuda/ajuda-page.tsx` |
| `/configuracoes/marca` | — | `apps/web/src/features/configuracoes/marca-page.tsx` |
| `/configuracoes/sso` | — | `apps/web/src/features/configuracoes/sso-page.tsx` |
| `/configuracoes/budget-2fa` | — | `apps/web/src/features/configuracoes/budget-2fa-page.tsx` |
| `/configuracoes/notificacoes` | — | `apps/web/src/features/configuracoes/notificacoes-page.tsx` |
| `/configuracoes/retencao` | — | `apps/web/src/features/configuracoes/retencao-page.tsx` |
| `/configuracoes/auditoria` | — | `apps/web/src/features/configuracoes/auditoria-page.tsx` |
| `/configuracoes/controle` | — | `apps/web/src/features/controle/controle-page.tsx` |
| `/brainstorming` | — | `apps/web/src/features/controle/controle-page.tsx` |
| `/configuracoes/integracoes` | — | `apps/web/src/features/configuracoes/integracoes/integracoes-page.tsx` |
| `/configuracoes/ordem-de-servico` | — | `apps/web/src/features/configuracoes/manutencao/os-setup-page.tsx` |
| `/configuracoes/lista-de-servicos` | — | `apps/web/src/features/configuracoes/manutencao/service-list-page.tsx` |
| `/configuracoes/condicoes-de-pagamento` | — | `apps/web/src/features/configuracoes/manutencao/payment-terms-page.tsx` |
| `/configuracoes/aquisicao` | — | `apps/web/src/features/configuracoes/manutencao/acquisition-setup-page.tsx` |
| `/configuracoes/manutencao-externa` | — | `apps/web/src/features/configuracoes/manutencao/external-maintenance-page.tsx` |
| `/configuracoes/almoxarifado` | — | `apps/web/src/features/configuracoes/manutencao/stock-setup-page.tsx` |
| `/modulos/gestao-diaria` | Gestão diária | `apps/web/src/features/modulos/gestao-diaria-page.tsx` |
| `/modulos/pecas` | Peças | `apps/web/src/features/modulos/pecas-page.tsx` |
| `/modulos/almoxarifado` | Almoxarifado | `apps/web/src/features/modulos/almoxarifado-page.tsx` |
| `/modulos/preventiva` | Preventiva | `apps/web/src/features/modulos/preventiva-page.tsx` |
| `/modulos/portal-distribuidor` | Portal Distribuidor | `apps/web/src/features/modulos/portal-distribuidor-page.tsx` |
| `/modulos/financeiro` | Financeiro | `apps/web/src/features/modulos/financeiro-page.tsx` |
| `/modulos/ia-inspecao` | Assistente de dados | `apps/web/src/features/modulos/ia-inspecao-page.tsx` |
| `/modulos/aquisicoes` | Aquisição de Peças | `apps/web/src/features/modulos/aquisicoes-page.tsx` |
| `/modulos/orquestrador` | Orquestrador | `apps/web/src/features/modulos/orquestrador-page.tsx` |
| `/modulos/cadastros-avancados` | — | `apps/web/src/features/modulos/cadastros-avancados-page.tsx` |
| `/modulos/dados-operacao` | — | `apps/web/src/features/modulos/dados-operacao-page.tsx` |
| `/modulos/visao-historica` | Visão histórica | `apps/web/src/features/modulos/visao-historica-page.tsx` |
| `/modulos/servicos` | Serviços | `apps/web/src/features/modulos/servicos-page.tsx` |

“—” no nome do menu: a tela é aberta de dentro de outra (detalhe, ou cartão de Configurações).

## Rotas sem login

| Endereço | Componente |
|---|---|
| `/login` | `LoginPage` |
| `/esqueci-senha` | `ForgotPage` |
| `/convite/$token` | `InviteRoute` |
| `/checklist/aberto/$token` | `ChecklistOpenExtRoute` |
| `/os-externa/$token` | `OsExtRoute` |
| `/cotacao-externa/$token` | `QuoteExtRoute` |
| `/orcamento-aprovacao/$token` | `BudgetExtRoute` |
| `/timeline-publica/$token` | `TimelineExtRoute` |
