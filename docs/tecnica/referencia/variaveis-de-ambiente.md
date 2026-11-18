# Referência — variáveis de ambiente

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

Variáveis lidas pelo servidor ao iniciar (`apps/api/internal/platform/config/config.go`). Se uma obrigatória faltar, o servidor não sobe e diz qual falta. O significado de cada uma está em [08 — Publicação e operação](../08-publicacao-e-operacao.md).

| Variável | Obrigatória? | Observação no código |
|---|---|---|
| `DATABASE_URL` | **obrigatória** |  |
| `DATABASE_URL_WORKER` | **obrigatória** |  |
| `DATABASE_URL_MIGRATE` | **obrigatória** |  |
| `REDIS_URL` | **obrigatória** |  |
| `S3_ENDPOINT` | **obrigatória** |  |
| `S3_BUCKET` | **obrigatória** |  |
| `S3_ACCESS_KEY` | **obrigatória** |  |
| `S3_SECRET_KEY` | **obrigatória** |  |
| `SESSION_SECRET` | **obrigatória** |  |
| `JWT_PRIVATE_KEY_B64` | **obrigatória** |  |
| `FIELD_KEY_K1_B64` | **obrigatória** |  |
| `FIELD_KEY_VERSION` | opcional (padrão `k1`) |  |
| `RESEND_API_KEY` | **obrigatória** |  |
| `SENTRY_DSN` | opcional |  |
| `EXPO_ACCESS_TOKEN` | **obrigatória** |  |
| `WEB_ORIGIN` | **obrigatória** |  |
| `PUBLIC_API_URL` | **obrigatória** |  |
| `DEMO_MODE` | opcional (padrão `false`) |  |
| `API_INSTANCES` | opcional (padrão `1`) |  |
| `PORT` | opcional (padrão `8080`) |  |
| `TRUSTED_PROXY_CIDRS` | opcional | redes dos proxies confiáveis (CIDR ou IP, separados por vírgula). Vazio = o IP do cliente vem do cabeçalho de qualquer origem (comportamento histórico, forjável). |

## Site (lidas na construção, não em execução)

| Variável |
|---|
| `VITE_API_URL` |

## Aplicativo de celular (lidas na construção)

| Variável |
|---|
| `EXPO_PUBLIC_API_URL` |
| `EXPO_PUBLIC_SENTRY_DSN` |

## Comando de migração (`apps/api/cmd/migrate`)

| Variável |
|---|
| `DATABASE_URL_MIGRATE` |
| `KXFLEET_API_DB_PASSWORD` |
| `KXFLEET_MIGRATE_DB_PASSWORD` |
| `KXFLEET_WORKER_DB_PASSWORD` |
