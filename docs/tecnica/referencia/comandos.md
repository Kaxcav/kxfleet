# Referência — comandos

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

## Programas do servidor (`apps/api/cmd`)

Rodam de dentro de `apps/api`. A descrição é o primeiro parágrafo do comentário do pacote.

| Comando | O que faz |
|---|---|
| `go run ./cmd/access-reset` | cmd/access-reset destrava uma empresa trancada por defeito na Central de controle: publica a política VAZIA (tudo ligado) como versão nova, auditada (`access.policy_reset`). Conecta com DATABASE_URL_MIGRATE (role dona, fora do RLS), igual ao cmd/bootstrap. |
| `go run ./cmd/api` | (sem comentário de pacote) |
| `go run ./cmd/bootstrap` | cmd/bootstrap provisiona o PRIMEIRO parceiro e o primeiro usuário partner_admin de uma instância de produção — o caminho que antes só existia no seed de demo (docs/PLUG-AND-PLAY.md §8). Idempotente: reusa o parceiro se o slug já existir e nunca sobrescreve a senha de um usuário existente sem -reset-password. Conecta com DATABASE_URL_MIGRATE (role dono, fora do RLS), igual ao cmd/rotate-field-key. |
| `go run ./cmd/docgen` | Comando docgen imprime, em JSON, os fatos que a documentação de referência lista: as operações do contrato OpenAPI, as rotas /ops (com a função da Central de controle que as liga e o perfil mínimo que pode chamá-las) e o catálogo de módulos e funções. |
| `go run ./cmd/import-rabbot` | cmd/import-rabbot converte formulários da plataforma anterior (JSON) em templates do kxfleet, gravando <slug>.template.json e <slug>.report.md. Sem -apply não grava em banco nem chama a API. |
| `go run ./cmd/migrate` | cmd/migrate aplica/reverte as migrations goose embutidas usando DATABASE_URL_MIGRATE (role kxfleet_migrate — Parte 6.2/8.5). |
| `go run ./cmd/rotate-field-key` | (sem comentário de pacote) |
| `go run ./cmd/s3check` | Comando s3check confere, contra o armazenamento configurado, todas as operações que a API usa: gravar, conferir, ler, link de leitura, link de envio e apagar. Serve para validar um armazenamento novo (por exemplo o Google Cloud Storage em modo S3) antes de publicar. |
| `go run ./cmd/seed` | cmd/seed executa o seed demo de forma síncrona (ETAPA 7, Parte 9 — aceite "task seed termina em < 10 min local"). Deixe a API rodando durante o seed: os consumidores da Etapa 6 drenam o outbox em paralelo e, ao final, a fila converge em minutos. Env: mesmas variáveis do cmd/api (Parte 8.5) — pelo menos DATABASE_URL, DATABASE_URL_WORKER e S3_*. |

## Tarefas (`Taskfile.yml`, comando `task <nome>` na raiz)

| Tarefa | O que faz |
|---|---|
| `task dev` | Sobe dependências locais e roda api + web em dev |
| `task check` | Lint + typecheck + testes + build (Go e TS) |
| `task gen` | Gera código a partir de packages/contracts/openapi.yaml |
| `task db:up` | Sobe postgres, redis e o armazenamento de arquivos (RustFS) locais |
| `task db:down` | Derruba dependências locais |
| `task db:migrate` | Aplica migrations goose (DATABASE_URL_MIGRATE) |
| `task seed` | Semeia o banco local com a demo (Etapa 7). Env: mesmo do api (DATABASE_URL, DATABASE_URL_WORKER, S3_*). Deixe a API rodando para os consumidores acompanharem. |
| `task bootstrap` | Provisiona o 1º parceiro + partner_admin em produção (sem demo). Env: DATABASE_URL_MIGRATE. Flags: -partner-slug, -partner-name, -admin-email, -admin-name [, -admin-password, -reset-password]. Ex.: task bootstrap -- -partner-slug acme -partner-name 'ACME' -admin-email admin@acme.com -admin-name Admin |
