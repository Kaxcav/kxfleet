# Roteiro da demo — kxfleet (esqueleto)

> Etapa 7 entrega o esqueleto; a Etapa 12 completa o roteiro com a narrativa,
> telas e timings. Volume: ~131k checklists, ~5M itens, ~83k NCs em 180 dias.

## Dados

| Entidade | Demo |
|---|---|
| Parceiro | `hypercloud` (white-label) |
| Tenants | `transnorte` (SADA, 8 unidades, 1.200 veículos, 60 inspetores, 12 gerentes) e `logsul` (2 unidades, 150 veículos) |
| Template | `pre_trip` v1 — 6 seções / 38 itens (contra-golpe, borrachão, opacidade, EVA, selo, óleo, para-brisa, cabos de aço, pneus) |
| Histórico | 180 dias; os últimos 7 dias pelo caminho real (fotos no S3) |
| Bloqueios | 3 veículos bloqueados hoje (NC crítica) |
| Alertas | vehicle_blocked, nc_rate_above_baseline, category_spike, no_checklist_days |
| Injetor | `POST /v1/demo/live {rate_per_min, duration_min}` — ex. 30/min por 10 min |

## Logins (senhas iguais por tenant; só existem com DEMO_MODE=true)

| Papel | E-mail | Senha |
|---|---|---|
| partner_admin | `admin@hypercloud.demo` | `Hypercloud#Demo2026` |
| tenant_admin transnorte | `admin@transnorte.demo` | `Transnorte#Demo2026` |
| gerente transnorte | `mgr01..mgr12@transnorte.demo` | `Transnorte#Demo2026` |
| inspetor transnorte | `insp01..insp60@transnorte.demo` | `Transnorte#Demo2026` |
| tenant_admin logsul | `admin@logsul.demo` | `Logsul#Demo2026` |

## Como preparar (local)

1. `task db:up` (Postgres + Redis + RustFS) e `task db:migrate`
2. Suba a API com `DEMO_MODE=true` e o env da Parte 8.5 (deixe rodando —
   os consumidores acompanham o seed e a fila converge em minutos)
3. `task seed` (go run ./cmd/seed) — volume completo em < 10 min
4. Login como `admin@transnorte.demo` → Hoje já mostra bloqueados/atenção;
   `POST /v1/demo/live {"rate_per_min":30,"duration_min":10}` como
   `admin@hypercloud.demo` faz o dashboard mexer na hora

## Regras de ouro na frente do cliente

- Rode o seed **antes** da apresentação (ele apaga e recria só o conteúdo
  do parceiro `hypercloud` — logins e memberships sobrevivem).
- O injetor usa o caminho real de ingestão: o que aparece no dashboard é o
  que o app do motorista produziria.
- Nunca exponha as senhas acima fora do modo demo.

## Pendências para a Etapa 12

- [ ] Narrativa de abertura (problema do cliente → Hoje → drill-down)
- [ ] Roteiro minuto a minuto com telas (Etapa 9) e app do motorista (Etapa 10)
- [ ] Orçamentos de performance e trava de roteiro
