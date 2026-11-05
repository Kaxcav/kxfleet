# Builder notes

As seções serão consolidadas pelo orquestrador a partir das worktrees.

## Кузнец — F7 correções do review R1

**Commit funcional:** `f54b244` (`fix(api): proteger reseed e calibrar demo`). O trabalho não commitado da execução interrompida foi preservado, revisado e concluído; não houve merge nem push.

### Decisões e implementação

- **F7-R1-01:** o purge limita devices, refresh tokens e auth tokens aos tenants demo. Devices e tokens sem tenant pertencem à conta global e sobrevivem. Memberships externas e a membership do `partner_admin` são preservadas; `users` só é excluído quando nenhuma referência remanescente impede isso. Inserts de contas/memberships/devices determinísticos usam `ON CONFLICT` para recriar o escopo demo sem substituir a conta global.
- **F7-R1-02:** após a ingestão real, NCs críticas sintéticas não pertencentes aos três checklists forçados de hoje são resolvidas com os mesmos comandos e eventos de domínio. O veículo só é desbloqueado quando não resta outra NC crítica aberta. O aceite passou a exigir exatamente três bloqueados em `vehicles` e `vehicle_state`; teste determinístico exercita os 4.900 planos full-scale.
- **F7-R1-03:** `DemoSeedAdvisoryLock` coordena processos no Postgres. O seed detém o lock exclusivo de sessão; ticks live e cada `Runner.ProcessOnce` detêm o lock compartilhado cobrindo leitura, aplicação e cursor. O seed cancela e espera o injetor local; live concorrente retorna `ErrSeedRunning` (HTTP 409). Regressões cobrem runner ativo, agregados por recontagem e exclusão entre services.
- **F7-R1-04:** `GenerateOptions.CriticalRate` separa seed (`0,3%`) e live (`2%`). O teste estatístico usa a mesma montagem de opções do injetor, com 12.000 amostras e tolerância explícita.
- **F7-R1-05:** as chaves S3 são lidas antes do purge e excluídas após seu commit, com três tentativas e logs por objeto. Falha de S3 não reverte nem reprova o seed. O cliente foi injetado em `cmd/api`, `cmd/seed` e harnesses; regressões comparam bucket × banco e cobrem retry.
- `internal/gen/db/demo.sql.go` foi regenerado com `sqlc generate -f db/sqlc.yaml`, não editado manualmente.
- Em `internal/metrics`, as únicas mudanças funcionais retidas são o lock do runner e seu teste. Alterações apenas cosméticas em outros arquivos foram retiradas do diff.

### Validação

- `gofmt` nos arquivos Go alterados — concluído.
- `go test ./internal/demo ./internal/metrics -count=1` — passou (`demo` 4,575 s; `metrics` 0,324 s na execução final).
- `go vet ./...` — passou.
- `go build ./...` — passou.
- `git diff --cached --check` antes do commit — passou.

### Limitações

O daemon Docker não estava disponível (`npipe:////./pipe/dockerDesktopLinuxEngine` inexistente). Por isso, os testes de integração baseados em testcontainers foram **ignorados**, embora o comando agregado tenha saída `ok`. Isso foi confirmado com `go test ./internal/demo -count=1 -v`; não se deve interpretar o resultado como validação real de Postgres/S3, reseed com runner ou lock multi-processo. A R2 precisa repetir as suítes com Docker ativo antes de autorizar merge. A decisão #37 (purge full-scale lento) permanece para a Etapa 12, sem ampliação deste escopo.
