# Referência — migrações do banco

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

São **88 migrações** em `apps/api/db/migrations`, aplicadas em ordem pelo goose (`task db:migrate`, ou `go run ./cmd/migrate up` dentro de `apps/api`). A coluna do meio é o primeiro comentário do arquivo.

| Arquivo | Do que trata | Tabelas que cria |
|---|---|---|
| `0001_extensions.sql` | 0001_extensions.sql — Parte 8.3 da spec (transcrição integral). | — |
| `0002_identity.sql` | 0002_identity.sql — Parte 8.3 da spec (transcrição integral) + triggers | `partners`, `tenants`, `units`, `users`, `memberships`, `driver_profiles`, `devices`, `auth_tokens`, `refresh_tokens`, `audit_log` |
| `0003_catalog.sql` | 0003_catalog.sql — Parte 8.3 da spec (transcrição integral) + triggers | `nc_categories`, `vehicles`, `checklist_templates`, `checklist_template_versions` |
| `0004_checklists.sql` | 0004_checklists.sql — Parte 8.3 da spec (transcrição integral). | `checklists`, `checklist_vehicles`, `checklist_items`, `checklist_photos`, `nonconformities`, `work_orders`, `sync_batches`, `checklists_default`, `checklist_vehicles_default`, `checklist_items_default` |
| `0005_events_metrics.sql` | 0005_events_metrics.sql — Parte 8.3 da spec (transcrição integral) + triggers | `events`, `events_default`, `event_cursors`, `consumer_applied`, `dead_letters`, `agg_checklists_daily`, `agg_nc_daily`, `vehicle_state`, `tenant_data_version`, `alert_rules`, `alerts`, `notifications`, `rum_samples` |
| `0006_roles_rls.sql` | 0006_roles_rls.sql — Parte 6.2 e 8.3 da spec. | `checklists_`, `checklist_vehicles_`, `checklist_items_`, `events_` |
| `0007_auth_lookup_token.sql` | 0007_auth_lookup_token.sql — Parte 6.2: reset/invite são anônimos e a | — |
| `0008_agg_vehicle_daily.sql` | 0008_agg_vehicle_daily.sql — Etapa 6: agregado diário por veículo. | `agg_vehicle_daily` |
| `0009_alerts_rule_fk.sql` | 0009_alerts_rule_fk.sql — Etapa 6: alerts.rule_id passa a ON DELETE SET NULL. | — |
| `0010_rum_insert_policy.sql` | 0010_rum_insert_policy.sql — Etapa 6: INSERT público em rum_samples. | — |
| `0011_confidential_vault.sql` | 0011_confidential_vault.sql — Cofre LGPD (req. 6/7/8): campo sigiloso cifrado | — |
| `0012_tenant_sso.sql` | 0012_tenant_sso.sql — Configuração OIDC/SSO (Entra ID) por tenant (Fatia 1). | `tenant_sso_config` |
| `0013_sso_lookup.sql` | 0013_sso_lookup.sql — SSO O365 Fatia 2b: funções security definer para leitura pré-sessão. | — |
| `0014_sso_provision.sql` | 0014_sso_provision.sql — SSO O365 Fatia 3: provisionamento JIT + mapeamento grupo->papel | — |
| `0015_ops_maintenance.sql` | 0015_ops_maintenance.sql — Núcleo de manutenção relacional (Módulos: Serviços/OS | `service_centers`, `parts_catalog`, `service_orders`, `service_order_chat`, `part_requests` |
| `0016_ops_kanban.sql` | 0016_ops_kanban.sql — Quadro Kanban operacional relacional (Módulo Gestão | `kanban_boards`, `kanban_columns`, `kanban_cards`, `kanban_tasks`, `kanban_comments` |
| `0017_ops_custom_fields.sql` | 0017_ops_custom_fields.sql — Campos customizados dinâmicos (Módulo Dados da | `custom_field_defs` |
| `0018_ops_stock.sql` | 0018_ops_stock.sql — Almoxarifado relacional (Módulo não roteado → roteado). | `stock_items`, `stock_movements` |
| `0019_ops_kanban_derived.sql` | 0019_ops_kanban_derived.sql — O quadro Kanban de Gestão Diária passa a ser um | — |
| `0020_ops_preventive.sql` | 0020_ops_preventive.sql — Manutenção preventiva (módulo não roteado → roteado). | `preventive_plans` |
| `0021_ops_distributors.sql` | 0021_ops_distributors.sql — Rede de distribuidores homologados (Portal do | `distributors` |
| `0022_ops_fiscal_invoices.sql` | 0022_ops_fiscal_invoices.sql — Financeiro: notas fiscais lançadas pelo cliente | `fiscal_invoices` |
| `0023_ops_ml_models.sql` | 0023_ops_ml_models.sql — IA de inspeção: registro de modelos de visão/ML feito | `ml_models` |
| `0024_ops_acquisitions.sql` | 0024_ops_acquisitions.sql — Aquisições (P2P): cestas de compra cadastradas pelo | `acquisitions`, `acquisition_items`, `acquisition_quotes`, `acquisition_chats`, `budgets` |
| `0025_ops_automation_robots.sql` | 0025_ops_automation_robots.sql — Orquestrador: robôs de automação cadastrados | `automation_robots` |
| `0026_ops_cadastros.sql` | 0026_ops_cadastros.sql — Últimos cadastros que ainda viviam em memória com | `drivers`, `comm_templates`, `upload_jobs` |
| `0027_partition_ticker_grant.sql` | 0027_partition_ticker_grant.sql — O ticker do worker chamava | — |
| `0028_ops_review_fixes.sql` | 0028_ops_review_fixes.sql — Correções apontadas na revisão do módulo ops. | `acquisition_invites` |
| `0029_org_structure.sql` | 0029_org_structure.sql — Empresas, departamentos e setores passam a existir no | `companies`, `departments`, `sectors` |
| `0030_ops_portal_token_lifecycle.sql` | 0030_ops_portal_token_lifecycle.sql — Ciclo de vida (expiração e revogação) | — |
| `0031_ops_budget_2fa.sql` | 0031_ops_budget_2fa.sql — Segredo TOTP (RFC 6238) por tenant para | `tenant_budget_2fa` |
| `0032_drop_whatsapp_teams_channels.sql` | 0032_drop_whatsapp_teams_channels.sql — remove os canais WhatsApp e Teams. | — |
| `0033_vision_detections.sql` | 0033_vision_detections.sql — IA Visual: pipeline de inspeção por imagem sobre | `vision_detections` |
| `0034_checklist_item_values.sql` | 0034_checklist_item_values.sql — respostas estruturadas de item (paridade de | — |
| `0035_user_template_access.sql` | 0035_user_template_access.sql — quais formulários (templates) cada usuário | `user_template_access` |
| `0036_access_policy.sql` | 0036_access_policy.sql — Central de controle (MVP): política de chaves liga/desliga | `access_policy_versions` |
| `0037_checklist_items_by_checklist.sql` | 0037_checklist_items_by_checklist.sql — índice para ler/contar os itens de um | — |
| `0038_form_links.sql` | 0038_form_links.sql — Formulário por link: um TERCEIRO (oficina, fornecedor, | `form_links`, `form_link_uploads` |
| `0039_form_link_replay_receipt.sql` | 0039_form_link_replay_receipt.sql — formulário por link: o reenvio idempotente (mesmo client_id) | — |
| `0040_service_orders_campos.sql` | 0040_service_orders_campos.sql — O.S. de verdade, parte 1: a O.S. passa a ter os | — |
| `0041_service_order_appointments.sql` | 0041_service_order_appointments.sql — O.S. de verdade, parte 2: apontamentos da | `service_order_appointments`, `service_order_history` |
| `0042_service_order_step_settings.sql` | 0042_service_order_step_settings.sql — O.S. de verdade, parte 3: meta de prazo e | `service_order_step_settings` |
| `0043_work_orders_para_service_orders.sql` | 0043_work_orders_para_service_orders.sql — O.S. de verdade, parte 4: cada linha de | — |
| `0050_workshop_links.sql` | 0050_workshop_links.sql — Oficina externa, parte 1: o link da oficina passa a ser uma linha | `service_order_links` |
| `0051_workshop_flow.sql` | 0051_workshop_flow.sql — Oficina externa, parte 2: estado do fluxo da oficina por O.S. | `service_order_workshop`, `workshop_files`, `workshop_appointment_outcomes` |
| `0052_workshop_quotes.sql` | 0052_workshop_quotes.sql — Oficina externa, parte 3: versões do orçamento da oficina e os | `workshop_quote_versions`, `workshop_quote_items` |
| `0053_workshop_chat_feedback.sql` | 0053_workshop_chat_feedback.sql — Oficina externa, parte 4: conversa e avaliação. | `service_center_feedback` |
| `0060_board_stages.sql` | 0060_board_stages.sql — Quadro de manutenção (Kanban) da empresa: etapas por empresa. | `board_stages` |
| `0061_board_labels_tasks.sql` | 0061_board_labels_tasks.sql — Quadro: etiquetas coloridas, tarefas do cartão e data de entrega. | `board_labels`, `service_order_labels`, `service_order_tasks` |
| `0062_board_comment_mentions.sql` | 0062_board_comment_mentions.sql — Quadro: menções gravadas nos comentários do cartão | `service_order_chat_mentions` |
| `0065_robots_engine.sql` | 0065_robots_engine.sql — Robôs de verdade: o campo `nodes` passa a ser lido pelo motor | — |
| `0066_robot_runs.sql` | 0066_robot_runs.sql — Histórico de atividades dos robôs: uma execução por disparo | `robot_runs`, `robot_run_steps` |
| `0067_robot_state.sql` | 0067_robot_state.sql — Estado interno do motor de robôs. | `robot_edge_state`, `robot_cursors` |
| `0070_stock_items_inventory.sql` | 0070_stock_items_inventory.sql — Almoxarifado: colunas do inventário (código do cliente, | — |
| `0071_stock_movements_ledger.sql` | 0071_stock_movements_ledger.sql — Almoxarifado: a movimentação vira o razão do estoque. | — |
| `0072_stock_requests.sql` | 0072_stock_requests.sql — Almoxarifado: solicitações (peças para O.S. e transferência | `stock_requests` |
| `0073_stock_request_items.sql` | 0073_stock_request_items.sql — Almoxarifado: itens de cada solicitação, com a situação e as | `stock_request_items` |
| `0075_preventive_plans_v2.sql` | 0075_preventive_plans_v2.sql — Planos completos: descrição, intervalo em meses, recorrência, cor, | `preventive_plan_categories`, `preventive_plan_items`, `preventive_plan_item_parts` |
| `0076_preventive_calculators.sql` | 0076_preventive_calculators.sql — Calculadores de verdade (cadastro, filtros, horário, planos), | `preventive_calculators`, `preventive_calculator_plans`, `preventive_calculator_runs`, `preventive_calculator_logs` |
| `0077_preventive_records.sql` | 0077_preventive_records.sql — Última preventiva por ativo e plano (data e KM, com quem registrou) | `preventive_records`, `preventive_orders` |
| `0078_preventive_ruler_settings.sql` | 0078_preventive_ruler_settings.sql — Régua da empresa: limites "até" de Prevista e Perto de vencer, | `preventive_ruler_settings` |
| `0079_parts_lists_and_request_flow.sql` | 0079_parts_lists_and_request_flow.sql — Listas de peças (Cavalo/Carreta) e a passagem do pedido | `part_lists`, `part_list_items` |
| `0080_setup_os.sql` | 0080_setup_os.sql — Configuração de Ordem de Serviço por empresa: categorias com cor e regra | `os_setup`, `os_setup_categories`, `os_setup_levels`, `os_auction_candidates` |
| `0081_setup_catalogos.sql` | 0081_setup_catalogos.sql — Lista de Serviços (catálogo da empresa) e Condições de Pagamento. | `service_catalog`, `payment_terms` |
| `0082_setup_suprimentos.sql` | 0082_setup_suprimentos.sql — Níveis de aprovação (aquisição e manutenção externa), compradores | `setup_approval_levels`, `setup_approval_contacts`, `setup_buyers`, `setup_stock_asset_fields` |
| `0090_acquisition_flow.sql` | 0090_acquisition_flow.sql — Aquisição de peças: origem (O.S., reposição ou vincular depois), | `acquisition_counters` |
| `0091_acquisition_approvals_terms.sql` | 0091_acquisition_approvals_terms.sql — aprovação por alçada (quem aprovou, quando, em que valor) | `acquisition_approvals`, `acquisition_supplier_terms` |
| `0092_acquisition_orders.sql` | 0092_acquisition_orders.sql — pedido de compra por fornecedor ganhador e recebimento por item. | `acquisition_orders`, `acquisition_order_items` |
| `0095_webhook_integrations.sql` | 0095_webhook_integrations.sql — Integrações por webhook: o cadastro (nome, endereço, eventos, | `webhook_integrations` |
| `0096_webhook_deliveries.sql` | 0096_webhook_deliveries.sql — Uma linha por entrega (evento × integração). O id da linha é o | `webhook_deliveries` |
| `0097_webhook_delivery_attempts.sql` | 0097_webhook_delivery_attempts.sql — Cada tentativa de envio (histórico da entrega e base do | `webhook_delivery_attempts` |
| `0100_finance_bills.sql` | 0100_finance_bills.sql — Conciliação e faturas das O.S. feitas por oficina externa. | `finance_counters`, `finance_bills` |
| `0101_finance_bill_orders.sql` | 0101_finance_bill_orders.sql — As O.S. de cada fatura, com os valores no momento da conciliação. | `finance_bill_orders` |
| `0102_finance_bill_files.sql` | 0102_finance_bill_files.sql — Notas fiscais do lote (NF de Peças / NF de Serviços), enviadas por URL | `finance_bill_files` |
| `0103_finance_bill_events.sql` | 0103_finance_bill_events.sql — Histórico de cada fatura: criada, paga, cancelada (quem e quando). | `finance_bill_events` |
| `0105_history_stage.sql` | 0105_history_stage.sql — Histórico da O.S. guarda a etapa do quadro (a da empresa) em que a O.S. | — |
| `0106_portal_token_hashes.sql` | 0106_portal_token_hashes.sql — links de aprovação de orçamento (budgets) e convites de cotação | — |
| `0107_preventive_plan_vehicle_kinds.sql` | 0107_preventive_plan_vehicle_kinds.sql — o plano preventivo passa a usar os mesmos tipos de ativo do | — |
| `0108_pending_invites.sql` | 0108_pending_invites.sql — convites pendentes na lista de usuários (teste de 19/11/2026). | — |
| `0109_drivers_cpf_hash.sql` | 0109_drivers_cpf_hash.sql — CPF do condutor conferido e sem repetição (adendo do teste de 19/11/2026). | — |
| `0110_drivers_contato_cnh.sql` | 0110_drivers_contato_cnh.sql — condutor com os campos da plataforma anterior: e-mail, WhatsApp, RG, | `driver_cnh_files` |
| `0111_audit_log_append_only.sql` | 0111_audit_log_append_only.sql — Trilha de auditoria somente de inclusão e versão da chave de | — |
| `0112_permissao_ver_dados_protegidos.sql` | 0112_permissao_ver_dados_protegidos.sql — permissão "Ver dados protegidos" por pessoa na empresa. | `user_confidential_access` |
| `0113_lgpd_anonymize.sql` | 0113_lgpd_anonymize.sql — Pedido do titular (LGPD): anonimização de condutor, usuário e quem respondeu por link. | — |
| `0114_quadros_por_processo.sql` | 0114_quadros_por_processo.sql — Vários quadros Kanban por empresa (por tipo de processo) e quadro próprio da preventiva. | `boards` |
| `0115_anexos_movimentacoes_estoque.sql` | 0115_anexos_movimentacoes_estoque.sql — anexos das movimentações de estoque (nota fiscal, comprovante e romaneio). | `stock_movement_files` |
| `0116_cartao_de_ativo_no_processo.sql` | 0116_cartao_de_ativo_no_processo.sql — Cartão de ativo no quadro do processo (sem abrir O.S. na hora). | `board_asset_cards` |
| `0117_documentos_do_ativo.sql` | Documentos do ativo (CRLV, apólice de seguro, contrato, laudos, nota fiscal, fotos cadastrais). | `vehicle_documents` |
