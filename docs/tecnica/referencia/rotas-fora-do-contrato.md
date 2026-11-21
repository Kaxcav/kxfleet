# Referência — rotas fora do contrato (/ops e públicas)

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

Estas rotas **não estão no contrato OpenAPI**: são escritas à mão em `apps/api/internal/ops` (e, para o formulário por link, em `apps/api/internal/checklist`). São **269 rotas com sessão** e **23 rotas públicas por token**. Os clientes do site ficam em `apps/web/src/lib/ops-api.ts` e `apps/web/src/lib/ops/`.

- **Depende de**: função da Central de controle que precisa estar ligada (regras em `apps/api/internal/access/routes.go`).
- **Quem pode**: perfil mínimo no cadastro da empresa (regra em `apps/api/internal/ops/roleguard.go`). Condutor e vistoriador não acessam nenhuma rota `/ops`.

## Rotas com sessão

### acquisition-invites

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/acquisition-invites/{id}/link` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisition-invites/{id}/reissue-link` | Aquisições (`mod.aquisicoes`), Links e portais externos (`saida.portais_externos`) | gestor ou administrador |
| POST | `/v1/ops/acquisition-invites/{id}/revoke` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |

### acquisitions

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/acquisitions` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisitions` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| GET | `/v1/ops/acquisitions/board` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/acquisitions/open-service-orders` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisitions/requests` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| GET | `/v1/ops/acquisitions/responsibles` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/acquisitions/{id}` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/approve` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/assume` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| GET | `/v1/ops/acquisitions/{id}/best-mix` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/cancel` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/chats` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| GET | `/v1/ops/acquisitions/{id}/invites` | Aquisições (`mod.aquisicoes`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/invites` | Aquisições (`mod.aquisicoes`), Links e portais externos (`saida.portais_externos`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/items` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/link-service-order` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/orders/{orderId}/complete` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| PUT | `/v1/ops/acquisitions/{id}/orders/{orderId}/invoice` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/orders/{orderId}/receive` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/orders/{orderId}/receive-pending` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| PUT | `/v1/ops/acquisitions/{id}/owner` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/phase` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/quotes` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/refuse` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| PUT | `/v1/ops/acquisitions/{id}/selection` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/acquisitions/{id}/selection/clear` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| PUT | `/v1/ops/acquisitions/{id}/supplier-terms` | Aquisições (`mod.aquisicoes`) | gestor ou administrador |

### bi

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/bi/aggregate` | BI & Indicadores (`mod.indicadores`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/bi/nlq` | Consulta em linguagem natural (`ia.consulta`) | consulta (viewer), gestor ou administrador |

### boards

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/boards` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/boards` | Gestão diária (`mod.gestao_diaria`) | administrador |
| POST | `/v1/ops/boards/assets/add` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/assets/search` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/cards/move-batch` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/cards/remove-batch` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/labels` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| DELETE | `/v1/ops/boards/labels/{id}` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| PATCH | `/v1/ops/boards/labels/{id}` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| GET | `/v1/ops/boards/settings` | Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/boards/settings` | Gestão diária (`mod.gestao_diaria`) | administrador |
| POST | `/v1/ops/boards/stages` | Gestão diária (`mod.gestao_diaria`) | administrador |
| DELETE | `/v1/ops/boards/stages/{id}` | Gestão diária (`mod.gestao_diaria`) | administrador |
| PATCH | `/v1/ops/boards/stages/{id}` | Gestão diária (`mod.gestao_diaria`) | administrador |
| POST | `/v1/ops/boards/stages/{id}/move` | Gestão diária (`mod.gestao_diaria`) | administrador |
| DELETE | `/v1/ops/boards/{boardId}` | Gestão diária (`mod.gestao_diaria`) | administrador |
| PATCH | `/v1/ops/boards/{boardId}` | Gestão diária (`mod.gestao_diaria`) | administrador |
| POST | `/v1/ops/boards/{boardId}/cards` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| DELETE | `/v1/ops/boards/{boardId}/cards/{cardId}` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| PATCH | `/v1/ops/boards/{boardId}/cards/{cardId}` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/cards/{cardId}/comments` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/cards/{cardId}/detail-os` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/cards/{cardId}/move` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/cards/{cardId}/tasks` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| DELETE | `/v1/ops/boards/{boardId}/cards/{cardId}/tasks/{taskId}` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/cards/{cardId}/tasks/{taskId}/toggle` | Gestão diária (`mod.gestao_diaria`) | gestor ou administrador |
| POST | `/v1/ops/boards/{boardId}/move` | Gestão diária (`mod.gestao_diaria`) | administrador |

### budget-2fa

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/budget-2fa` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/budget-2fa/activate` | — (sempre disponível) | administrador |
| POST | `/v1/ops/budget-2fa/disable` | — (sempre disponível) | administrador |
| POST | `/v1/ops/budget-2fa/enroll` | — (sempre disponível) | administrador |

### budgets

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/budgets` | Aquisições (`mod.aquisicoes`), Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |
| GET | `/v1/ops/budgets/{id}/link` | Aquisições (`mod.aquisicoes`), Portal do distribuidor (`mod.portal_distribuidor`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/budgets/{id}/reissue-link` | Aquisições (`mod.aquisicoes`), Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |
| POST | `/v1/ops/budgets/{id}/status` | Aquisições (`mod.aquisicoes`), Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |

### comm-templates

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/comm-templates` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| POST | `/v1/ops/comm-templates/{id}/send` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |

### custom-fields

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/custom-fields` | — (sempre disponível) | administrador |

### distributors

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/distributors` | Portal do distribuidor (`mod.portal_distribuidor`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/distributors` | Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |
| DELETE | `/v1/ops/distributors/{id}` | Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |
| PUT | `/v1/ops/distributors/{id}` | Portal do distribuidor (`mod.portal_distribuidor`) | gestor ou administrador |

### drivers

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/drivers` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| DELETE | `/v1/ops/drivers/{id}` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| PUT | `/v1/ops/drivers/{id}` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| GET | `/v1/ops/drivers/{id}/cnh-files` | Condutores & Comunicação (`mod.cadastros_avancados`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/drivers/{id}/cnh-files/confirm` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| POST | `/v1/ops/drivers/{id}/cnh-files/presign` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |
| DELETE | `/v1/ops/drivers/{id}/cnh-files/{fileId}` | Condutores & Comunicação (`mod.cadastros_avancados`) | gestor ou administrador |

### financial

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/financial/bills` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/financial/bills/{id}` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/financial/bills/{id}/cancel` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| GET | `/v1/ops/financial/bills/{id}/files/{fileId}/download` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/financial/bills/{id}/pay` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| POST | `/v1/ops/financial/conciliation` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| GET | `/v1/ops/financial/conciliation/conciliated` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/financial/conciliation/pending` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/financial/conciliation/uploads/presign` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| GET | `/v1/ops/financial/invoices` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/financial/invoices` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| POST | `/v1/ops/financial/invoices/{id}/reconcile` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| POST | `/v1/ops/financial/invoices/{id}/review` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| GET | `/v1/ops/financial/manual-invoices` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/financial/manual-invoices` | Financeiro (`mod.financeiro`) | gestor ou administrador |
| GET | `/v1/ops/financial/service-orders` | Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |

### form-links

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/form-links/{id}/cancel` | — (sempre disponível) | gestor ou administrador (conferido no serviço) |

### forms

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/forms/{templateId}/links` | — (sempre disponível) | gestor ou administrador (conferido no serviço) |
| POST | `/v1/ops/forms/{templateId}/links` | — (sempre disponível) | gestor ou administrador (conferido no serviço) |

### integrations

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/integrations` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/integrations` | — (sempre disponível) | administrador |
| GET | `/v1/ops/integrations/options` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| DELETE | `/v1/ops/integrations/{id}` | — (sempre disponível) | administrador |
| GET | `/v1/ops/integrations/{id}` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/integrations/{id}` | — (sempre disponível) | administrador |
| GET | `/v1/ops/integrations/{id}/deliveries` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/integrations/{id}/deliveries/{deliveryId}` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/integrations/{id}/deliveries/{deliveryId}/resend` | — (sempre disponível) | administrador |
| POST | `/v1/ops/integrations/{id}/rotate-secret` | — (sempre disponível) | administrador |
| POST | `/v1/ops/integrations/{id}/test` | — (sempre disponível) | administrador |

### lgpd

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/lgpd/checklists/{id}/anonymize` | — (sempre disponível) | administrador |
| POST | `/v1/ops/lgpd/drivers/{id}/anonymize` | — (sempre disponível) | administrador |
| POST | `/v1/ops/lgpd/users/{id}/anonymize` | — (sempre disponível) | administrador |

### ml-models

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/ml-models` | Inspeção visual das fotos (`ia.inspecao_visual`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/ml-models` | Inspeção visual das fotos (`ia.inspecao_visual`) | gestor ou administrador |
| POST | `/v1/ops/ml-models/{id}/analyze` | Inspeção visual das fotos (`ia.inspecao_visual`) | gestor ou administrador |

### org

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/org` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/org/companies` | — (sempre disponível) | administrador |
| POST | `/v1/ops/org/departments` | — (sempre disponível) | administrador |
| POST | `/v1/ops/org/sectors` | — (sempre disponível) | administrador |

### part-lists

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/part-lists` | Peças (`mod.pecas`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/part-lists` | Peças (`mod.pecas`) | gestor ou administrador |
| DELETE | `/v1/ops/part-lists/{id}` | Peças (`mod.pecas`) | gestor ou administrador |
| GET | `/v1/ops/part-lists/{id}` | Peças (`mod.pecas`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/part-lists/{id}` | Peças (`mod.pecas`) | gestor ou administrador |

### parts

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/parts` | Peças (`mod.pecas`), Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/parts/requests` | Peças (`mod.pecas`) | gestor ou administrador |
| POST | `/v1/ops/parts/requests/{id}/approve` | Peças (`mod.pecas`) | gestor ou administrador |
| POST | `/v1/ops/parts/requests/{id}/receive` | Peças (`mod.pecas`) | gestor ou administrador |
| POST | `/v1/ops/parts/requests/{id}/reject` | Peças (`mod.pecas`) | gestor ou administrador |

### parts-catalog

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/parts-catalog` | Peças (`mod.pecas`) | gestor ou administrador |
| GET | `/v1/ops/parts-catalog/requests` | Peças (`mod.pecas`) | consulta (viewer), gestor ou administrador |
| DELETE | `/v1/ops/parts-catalog/{id}` | Peças (`mod.pecas`) | gestor ou administrador |
| PATCH | `/v1/ops/parts-catalog/{id}` | Peças (`mod.pecas`) | gestor ou administrador |
| GET | `/v1/ops/parts-catalog/{id}/usage` | Peças (`mod.pecas`) | consulta (viewer), gestor ou administrador |

### portals

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/portals/revoke` | — (sempre disponível) | gestor ou administrador |

### preventive

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/preventive` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/preventive/calculators` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/preventive/calculators` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| DELETE | `/v1/ops/preventive/calculators/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/calculators/{id}` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/preventive/calculators/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| PUT | `/v1/ops/preventive/calculators/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| POST | `/v1/ops/preventive/calculators/{id}/duplicate` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| POST | `/v1/ops/preventive/calculators/{id}/execute` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/calculators/{id}/logs` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/preventive/calculators/{id}/runs` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/preventive/orders` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/overview` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/preventive/plans` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/preventive/plans` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| DELETE | `/v1/ops/preventive/plans/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/plans/{id}` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/preventive/plans/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| PUT | `/v1/ops/preventive/plans/{id}` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| POST | `/v1/ops/preventive/plans/{id}/duplicate` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/records` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/preventive/records` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| PUT | `/v1/ops/preventive/records` | Preventiva (`mod.preventiva`) | gestor ou administrador |
| GET | `/v1/ops/preventive/ruler-settings` | Preventiva (`mod.preventiva`) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/preventive/ruler-settings` | Preventiva (`mod.preventiva`) | administrador |
| POST | `/v1/ops/preventive/ruler-settings/reset` | Preventiva (`mod.preventiva`) | administrador |

### registries

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/registries` | — (sempre disponível) | consulta (viewer), gestor ou administrador |

### robots

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/robots` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/robots` | Orquestrador (`mod.orquestrador`) | gestor ou administrador |
| GET | `/v1/ops/robots/activities` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/robots/activities/{id}` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/robots/catalog` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/robots/templates` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| DELETE | `/v1/ops/robots/{id}` | Orquestrador (`mod.orquestrador`) | administrador |
| GET | `/v1/ops/robots/{id}` | Orquestrador (`mod.orquestrador`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/robots/{id}` | Orquestrador (`mod.orquestrador`) | gestor ou administrador |
| POST | `/v1/ops/robots/{id}/duplicate` | Orquestrador (`mod.orquestrador`) | gestor ou administrador |
| POST | `/v1/ops/robots/{id}/execute` | Orquestrador (`mod.orquestrador`), Execução de robôs (`auto.robos`) | gestor ou administrador |
| POST | `/v1/ops/robots/{id}/toggle` | Orquestrador (`mod.orquestrador`) | gestor ou administrador |

### service-centers

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/service-centers` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| DELETE | `/v1/ops/service-centers/{id}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-centers/{id}` | Serviços e OS (`mod.servicos`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/service-centers/{id}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| PUT | `/v1/ops/service-centers/{id}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-centers/{id}/approve` | Serviços e OS (`mod.servicos`) | gestor ou administrador |

### service-order-appointments

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| PATCH | `/v1/ops/service-order-appointments/{id}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |

### service-orders

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/service-orders` | Serviços e OS (`mod.servicos`), Aquisições (`mod.aquisicoes`), Financeiro (`mod.financeiro`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/service-orders` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-orders/{id}` | Serviços e OS (`mod.servicos`), Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| PATCH | `/v1/ops/service-orders/{id}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/appointments` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-orders/{id}/auction` | Serviços e OS (`mod.servicos`), Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/auction/accept` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/cancel` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-orders/{id}/chat` | Serviços e OS (`mod.servicos`), Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/chat` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/link-decision` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/regulation/accept-all` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/regulation/confirm` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| PUT | `/v1/ops/service-orders/{id}/regulation/items/{itemId}` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/regulation/requote` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/step` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-orders/{id}/workshop` | Serviços e OS (`mod.servicos`), Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/workshop-feedback` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| GET | `/v1/ops/service-orders/{id}/workshop-link` | Serviços e OS (`mod.servicos`), Gestão diária (`mod.gestao_diaria`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/workshop-link` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/workshop-link/cancel` | Serviços e OS (`mod.servicos`) | gestor ou administrador |
| POST | `/v1/ops/service-orders/{id}/workshop-link/resend` | Serviços e OS (`mod.servicos`) | gestor ou administrador |

### setup

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/setup/acquisition/buyers` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/setup/acquisition/buyers` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/approval/{flow}` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/setup/approval/{flow}` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/payment-terms` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/setup/payment-terms` | — (sempre disponível) | administrador |
| DELETE | `/v1/ops/setup/payment-terms/{id}` | — (sempre disponível) | administrador |
| PUT | `/v1/ops/setup/payment-terms/{id}` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/service-orders` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/setup/service-orders` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/service-orders/categories` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/setup/service-orders/categories` | — (sempre disponível) | administrador |
| POST | `/v1/ops/setup/service-orders/categories/defaults` | — (sempre disponível) | administrador |
| DELETE | `/v1/ops/setup/service-orders/categories/{id}` | — (sempre disponível) | administrador |
| PATCH | `/v1/ops/setup/service-orders/categories/{id}` | — (sempre disponível) | administrador |
| PUT | `/v1/ops/setup/service-orders/categories/{id}/rule` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/service-orders/forms` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/setup/service-orders/levels` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/setup/services` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/setup/services` | — (sempre disponível) | administrador |
| DELETE | `/v1/ops/setup/services/{id}` | — (sempre disponível) | administrador |
| PUT | `/v1/ops/setup/services/{id}` | — (sempre disponível) | administrador |
| GET | `/v1/ops/setup/stock/asset-fields` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| PUT | `/v1/ops/setup/stock/asset-fields` | — (sempre disponível) | administrador |

### stock

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/stock` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/stock/classify` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/entries` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| GET | `/v1/ops/stock/inventory` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/stock/items` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/items/bulk-category` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/items/bulk-location` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| DELETE | `/v1/ops/stock/items/{id}` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| PATCH | `/v1/ops/stock/items/{id}` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| GET | `/v1/ops/stock/kanban` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/stock/lookups` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/stock/movements` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| GET | `/v1/ops/stock/movements/{id}/files` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/stock/movements/{id}/files/confirm` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/movements/{id}/files/presign` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| DELETE | `/v1/ops/stock/movements/{id}/files/{fileId}` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/print-labels` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/replenishment` | Almoxarifado (`mod.almoxarifado`), Aquisições (`mod.aquisicoes`) | gestor ou administrador |
| POST | `/v1/ops/stock/replenishment/confirm` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| GET | `/v1/ops/stock/replenishment/suggestions` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/stock/requests` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| GET | `/v1/ops/stock/requests/{id}` | Almoxarifado (`mod.almoxarifado`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/cancel` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/deliver` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/receive` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/reconcile` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/send` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/separate` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |
| POST | `/v1/ops/stock/requests/{id}/triage` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |

### stock-items

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/stock-items` | Almoxarifado (`mod.almoxarifado`) | gestor ou administrador |

### upload-jobs

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| POST | `/v1/ops/upload-jobs/import` | — (sempre disponível) | gestor ou administrador |
| GET | `/v1/ops/upload-jobs/template` | — (sempre disponível) | consulta (viewer), gestor ou administrador |

### vehicles

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/vehicles/{id}/documents` | — (sempre disponível) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/vehicles/{id}/documents/confirm` | — (sempre disponível) | gestor ou administrador |
| POST | `/v1/ops/vehicles/{id}/documents/presign` | — (sempre disponível) | gestor ou administrador |
| DELETE | `/v1/ops/vehicles/{id}/documents/{fileId}` | — (sempre disponível) | gestor ou administrador |
| POST | `/v1/ops/vehicles/{id}/qr/rotate` | — (sempre disponível) | gestor ou administrador |

### vision

| Método | Caminho | Depende de | Quem pode |
|---|---|---|---|
| GET | `/v1/ops/vision/checklists/{checklistId}` | Inspeção visual das fotos (`ia.inspecao_visual`) | consulta (viewer), gestor ou administrador |
| POST | `/v1/ops/vision/checklists/{checklistId}/analyze` | Inspeção visual das fotos (`ia.inspecao_visual`) | gestor ou administrador |
| POST | `/v1/ops/vision/detections/{id}/review` | Inspeção visual das fotos (`ia.inspecao_visual`) | gestor ou administrador |

## Rotas públicas (por token, sem sessão)

Usadas pelas páginas que terceiros abrem por link: oficina, fornecedor, aprovador de orçamento e quem responde um formulário. O token vai no caminho; há limite de pedidos por endereço e por token.

| Método | Caminho |
|---|---|
| GET | `/v1/public/ext/{scope}/{token}/` |
| POST | `/v1/public/ext/{scope}/{token}/` |
| POST | `/v1/public/ext/{scope}/{token}/appointments` |
| GET | `/v1/public/ext/{scope}/{token}/chat` |
| POST | `/v1/public/ext/{scope}/{token}/chat` |
| POST | `/v1/public/ext/{scope}/{token}/complementary/submit` |
| POST | `/v1/public/ext/{scope}/{token}/conciliation` |
| GET | `/v1/public/ext/{scope}/{token}/conciliation/pending` |
| POST | `/v1/public/ext/{scope}/{token}/conciliation/uploads/presign` |
| PUT | `/v1/public/ext/{scope}/{token}/diagnostic/draft` |
| POST | `/v1/public/ext/{scope}/{token}/diagnostic/submit` |
| POST | `/v1/public/ext/{scope}/{token}/execution/items/{itemId}/executed` |
| POST | `/v1/public/ext/{scope}/{token}/execution/mark-all` |
| POST | `/v1/public/ext/{scope}/{token}/finalize` |
| GET | `/v1/public/ext/{scope}/{token}/invoices` |
| GET | `/v1/public/ext/{scope}/{token}/invoices/{id}` |
| GET | `/v1/public/ext/{scope}/{token}/state` |
| POST | `/v1/public/ext/{scope}/{token}/uploads/presign` |
| GET | `/v1/public/forms/{token}/` |
| POST | `/v1/public/forms/{token}/code/request` |
| POST | `/v1/public/forms/{token}/code/verify` |
| POST | `/v1/public/forms/{token}/media/presign` |
| POST | `/v1/public/forms/{token}/submit` |
