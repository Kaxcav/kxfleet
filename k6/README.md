# k6 — testes de carga

`load.js` executa, por padrão durante 10 minutos, 200 devices em `POST /v1/sync/batches`, 50 clientes em `GET /v1/stream` e 20 usuários alternando `GET /v1/today` e `POST /v1/dashboards/vistorias/query`. Os thresholds falham em p95 acima de 300 ms no sync, 100 ms nos dashboards ou qualquer resposta HTTP considerada falha.

## Fixtures e autenticação

Não use o ambiente de produção sem autorização. O seed e os consumidores devem estar prontos e `/readyz` deve responder 200. Cada VU de sync precisa de uma fixture própria, com token JWT válido durante toda a execução, `device_id` correspondente ao claim `dev` e um batch válido (inclusive `payload_hash`). O mesmo batch é reenviado pelo seu VU para exercitar a idempotência; não há geração de IDs ou rehash no script.

Crie fora do Git um JSON com 200 entradas para a carga completa:

```json
[
  {
    "access_token": "jwt-do-device",
    "device_id": "01900000-0000-7000-8000-000000000001",
    "batch": {
      "client_batch_id": "01900000-0000-7000-8000-000000000101",
      "device_id": "01900000-0000-7000-8000-000000000001",
      "checklists": [
        {
          "client_id": "...",
          "template_version_id": "...",
          "vehicles": [{ "vehicle_id": "...", "role": "primary" }],
          "started_at": "2026-11-05T10:00:00Z",
          "completed_at": "2026-11-05T10:05:00Z",
          "items": [{ "section_code": "cabine", "item_code": "freios", "answer": "ok" }],
          "payload_hash": "..."
        }
      ]
    }
  }
]
```

O exemplo é apenas estrutural: use um batch real exportado de um device de teste, com veículo, itens e hash válidos. O device e o usuário precisam ter acesso ao mesmo tenant. Para smoke de um device, também é possível usar `K6_ACCESS_TOKEN`, `K6_DEVICE_ID` e `K6_SYNC_BATCH_FILE`.

A autenticação web usa `K6_WEB_COOKIE` + `K6_CSRF_TOKEN` ou faz um único login no `setup` com `K6_EMAIL` + `K6_PASSWORD`. `K6_TENANT_ID` é sempre obrigatório. Cookies e tokens são segredos: passe arquivos por um mecanismo de secrets e não os inclua em logs ou commits.

## Execução

A partir da raiz do repositório:

```bash
K6_BASE_URL=https://api.exemplo.com/v1 \
K6_TENANT_ID=uuid-do-tenant \
K6_DEVICES_FILE=./k6/devices.local.json \
K6_EMAIL=carga@example.com \
K6_PASSWORD='segredo' \
k6 run k6/load.js
```

Smoke explícito de 20 devices (sem alterar os thresholds):

```bash
K6_DEVICE_VUS=20 K6_SSE_VUS=2 K6_DASHBOARD_VUS=2 K6_DURATION=1m \
K6_BASE_URL=http://localhost:8080/v1 K6_TENANT_ID=uuid-do-tenant \
K6_DEVICES_FILE=./k6/devices.local.json \
K6_EMAIL=carga@example.com K6_PASSWORD='segredo' \
k6 run k6/load.js
```

Variáveis opcionais: `K6_DEVICE_SLEEP_S` e `K6_DASHBOARD_SLEEP_S` (1 s), `K6_SSE_TIMEOUT` (1 h), `K6_DASHBOARD_ID` (`vistorias`), `K6_DEVICES_JSON`, `K6_SYNC_BATCH_JSON` e `K6_SYNC_BATCH_FILE`. O setup falha se houver menos fixtures que VUs, batch vazio, `device_id` divergente ou autenticação ausente, evitando apresentar um teste vazio como sucesso. A conexão SSE permanece aberta durante o cenário; heartbeats devem impedir desconexões até o encerramento do k6.
