# KxFleet — Status de módulos (produto completo)

> **Atualizado em 2026-11-15.** Este documento substitui a análise antiga (que
> descrevia a maioria dos módulos como "mock/stub/só-UI"). Aquela análise ficou
> **obsoleta**: o frontier plug-and-play (migrations `0011→0033` + os módulos
> `apps/api/internal/ops/*.go` com testes de aceitação) implementou de fato o
> núcleo operacional e os 8 pilares enterprise, e a missão de fechamento
> (`msn_82cc99b3ad5f`) + as duas features finais de IA encerraram os gaps.
>
> Evidência objetiva: `apps/api/internal/ops/*.go` sem stub/TODO/501; `go test
> ./...` 100% verde (incl. multi-tenant/RLS/DLP/cofre/SSO/2FA/ops/visão/NLQ);
> `fabrica gates --scope tudo` = passed=true; `apps/web` typecheck/lint/build
> verdes com todas as telas chamando a API real.

---

## 1. Núcleo operacional e pilares enterprise — IMPLEMENTADOS

| Área | Backend | Migrations / arquivos |
|---|---|---|
| SSO O365 (OIDC+PKCE/JIT, tenant SSO) | ✅ real | `0012–0014`, `identity/sso*.go`, `oidc.go`, `entraStart/entraCallback` |
| Cofre LGPD (AES-256-GCM+AAD, reveal break-glass auditado) | ✅ real | `0011`, `checklist/vault.go`, `reveal.go`, `platform/auth/field.go` |
| DLP server-side em XLSX/CSV/PDF | ✅ real | `checklist/export.go` (`dlpRedactRow`), `pdf.go` (`dlpItemValue`) |
| Hierarquia organizacional 4 níveis (Empresa/CNPJ→Depto→Setor→Unidade) + RLS | ✅ real | `0029_org_structure`, `ops/org.go` |
| 2FA TOTP (RFC 6238) na aprovação de orçamento | ✅ real | `0031`, `ops/budget2fa.go`, `ops/totp.go` |
| BI agregado server-side (taxa/contagem/média, z-score, anomalia) | ✅ real | `ops/bi.go` (`AggregateBi`) |
| Detecção de anomalia estatística (baseline/spike em alertas) | ✅ real | `metrics/alerts.go` (`nc_rate_above_baseline`, `category_spike`) |
| Orquestrador, Aquisições P2P, Almoxarifado, Financeiro 3-way, Portal distribuidor, Preventiva, Kanban, Manutenção, Cadastros, Robôs | ✅ reais + testes | `ops/{orquestrador,aquisicoes,stock,financeiro,distributors,portal,preventive,kanban,maintenance,cadastros,registries}.go` (`0015–0030`) |
| Importador CSV/XLSX de veículos/motoristas | ✅ real | `ops/import.go` (`0026`) |

## 2. Frente de IA avançada — AGORA IMPLEMENTADA

| Item | Estado | Detalhe |
|---|---|---|
| **NLQ** (consulta em linguagem natural sobre os checklists) | ✅ **implementado** | `ops/nlq.go` + `/ops/bi/nlq`. Tradução **determinística e segura**: a pergunta só seleciona métrica/dimensão/janela allowlistadas e reaproveita `AggregateBi` (RLS + z-score) — **nunca gera SQL livre** e só expõe agregados (nenhum valor sigiloso de resposta vaza). Interpretação auditável + resumo. UI em `ia-inspecao-page`. Teste: `nlq_acceptance_test.go`. |
| **IA Visual** (inspeção por imagem) | ✅ **implementado** | `ops/vision.go` + `/ops/vision/*` + `0033_vision_detections`. Pipeline real sobre as **fotos reais do S3** (`checklist_photos`): o provider embutido **decodifica os pixels** e computa sinais reais (resolução, luminância, nitidez) para barrar foto ilegível/escura/borrada como evidência inválida. Detecções persistidas (RLS), **revisão humana** (confirm/reject) e achado crítico confirmado **abre NC real** no veículo do checklist. Teste: `vision_acceptance_test.go`. |

**Ponto de extensão da IA Visual:** a interface `VisionProvider` permite plugar um
modelo externo de visão (classificação de avaria, OCR de placa/hodômetro) via
`ml_models.provider` sem mexer no pipeline — esse provider externo precisa apenas
da credencial/endpoint do modelo. O provider embutido (`builtin-quality`) já entrega
um controle de qualidade de evidência real e funcional sem dependência externa.

## 3. Conclusão

Não há módulo operacional pendente. O núcleo, os 8 pilares enterprise e as duas
frentes de IA (NLQ e IA Visual) estão implementados com backend real, persistência,
RLS/DLP, testes de aceitação verdes e UI ligada à API. O produto está completo; a
evolução natural é plugar um modelo externo de visão computacional para classificação
de avarias (arquitetura já pronta para isso).
