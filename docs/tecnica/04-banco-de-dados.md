# 04 — Banco de dados

Esta página explica como o HyperFleet organiza os dados no PostgreSQL 17, como isola várias empresas dentro das mesmas tabelas, como funcionam os papéis de conexão, as migrações e a geração de código de consultas, e quais cuidados tomar com dados cifrados e restaurações. Ela serve de guia para quem precisa criar tabelas novas, dar manutenção em consultas, trocar chaves de cifra ou copiar o banco entre servidores sem quebrar o isolamento nem perder acesso a dados sensíveis.

## Um único banco para todas as empresas

O HyperFleet armazena todas as empresas (`tenant`) e todos os parceiros (`partner`) em um único banco PostgreSQL 17 (`docker-compose.yml` e `deploy/gcp/publicar.sh`), compartilhando as mesmas tabelas do esquema `public`. A separação entre empresas é feita por isolamento em nível de linha (*Row Level Security*, ou RLS), um mecanismo nativo do PostgreSQL que aplica uma condição de filtro a toda leitura e escrita na tabela conforme políticas declaradas nas migrações em `apps/api/db/migrations`.

**Isso importa porque a barreira entre empresas fica no próprio PostgreSQL: mesmo que uma consulta SQL escrita no servidor esqueça o filtro `WHERE tenant_id = ...`, o banco esconde as linhas de outras empresas e recusa gravações fora da empresa ativa.**

A base do esquema nasce em `apps/api/db/migrations/0001_extensions.sql`, que habilita as extensões `pgcrypto` (geração de bytes aleatórios e resumos criptográficos) e `citext` (texto sem distinção entre maiúsculas e minúsculas, usado em e-mails), além de definir a função `uuidv7()` (padrão de chaves primárias ordenáveis no tempo) e a função de gatilho `set_updated_at()`.

## Os papéis do banco e quem usa cada conexão

O banco opera com quatro papéis distintos: o dono das tabelas (criado na inicialização da instância) e três papéis de aplicação criados pela migração `apps/api/db/migrations/0006_roles_rls.sql`. O servidor Go mantém dois pools de conexão em execução (`Pools.API` e `Pools.Worker`, em `apps/api/internal/platform/db/db.go`), enquanto ferramentas de linha de comando e a rotina de cópia de segurança abrem conexões avulsas com a URL de migração (`apps/api/internal/platform/config/config.go`).

| Papel no PostgreSQL | Atributos especiais | Permissões no esquema `public` | Variável de conexão | Quem usa no código |
|---|---|---|---|---|
| `kxfleet` (dono das tabelas) | Superusuário no contêiner local (`docker-compose.yml`); recebe `BYPASSRLS` no Cloud SQL (`deploy/gcp/publicar.sh`) | Proprietário das tabelas, sequências, visões e funções `SECURITY DEFINER` | `DATABASE_URL_MIGRATE` (no ambiente local e em `deploy/gcp/publicar.sh`) | Execução das funções `SECURITY DEFINER`, carga/restauração de dumps e, na prática, as conexões de `DATABASE_URL_MIGRATE` |
| `kxfleet_api` | Nenhum (sujeito a todas as políticas de RLS) | `USAGE` no esquema; `SELECT, INSERT, UPDATE, DELETE` nas tabelas; `USAGE` nas sequências; `EXECUTE` nas funções `SECURITY DEFINER` de autenticação | `DATABASE_URL` | Pool `Pools.API` (`apps/api/internal/platform/db/db.go`), usado em todas as requisições HTTP autenticadas |
| `kxfleet_worker` | `BYPASSRLS` (ignora políticas de RLS) | `USAGE` no esquema; `SELECT, INSERT, UPDATE, DELETE` nas tabelas; `USAGE` nas sequências; `EXECUTE` em `create_month_partitions` | `DATABASE_URL_WORKER` | Pool `Pools.Worker` (`apps/api/internal/platform/db/db.go`), usado por consumidores de eventos, rotinas periódicas, entregador de webhooks, semeadura (`apps/api/cmd/seed/main.go`) e resolução de portais públicos por token |
| `kxfleet_migrate` | `CREATEROLE` (sem `BYPASSRLS`) | `CREATE, USAGE` no esquema | `DATABASE_URL_MIGRATE` (quando apontada para este papel) | Concebido na migração `0006` para aplicar migrações (`apps/api/cmd/migrate/main.go`) |

A lista completa das variáveis lidas pelo servidor e pelos comandos está em [variáveis de ambiente](referencia/variaveis-de-ambiente.md). Na inicialização (`apps/api/internal/platform/db/db.go`, função `NewPools`), se `DATABASE_URL_WORKER` vier vazia em um teste ou ambiente mínimo, o código reutiliza a URL de `DATABASE_URL`, mas na subida normal da API (`apps/api/internal/platform/config/config.go`) as três variáveis `DATABASE_URL`, `DATABASE_URL_WORKER` e `DATABASE_URL_MIGRATE` são obrigatórias.

A escolha do pool em cada trecho do código Go tem uma consequência direta:

- Uma consulta executada no pool `Pools.API` (`kxfleet_api`) **fora** de uma transação que configure as variáveis de sessão enxerga todas as variáveis `app.*` vazias. Como resultado, qualquer `SELECT` em tabela protegida devolve vazio (zero linhas) sem acusar erro de sintaxe, e qualquer `INSERT` ou `UPDATE` falha por violação da política de linha.
- Uma consulta de rota autenticada executada por engano no pool `Pools.Worker` (`kxfleet_worker`, que tem `BYPASSRLS`) **ignora o isolamento do banco**: se o SQL não filtrar `WHERE tenant_id = ...` explicitamente, a consulta lê, altera ou apaga linhas de todas as empresas.

Por isso, o pool `Pools.Worker` só é usado em três situações controladas:

1. Processamento em segundo plano que varre várias empresas ou tabelas globais de fila: consumidores de eventos e rotinas de métricas/retenção/partições (`apps/api/internal/metrics/tickers.go`), motor de alertas, fila de e-mails e notificações, motor de robôs e entregador de webhooks (`apps/api/internal/ops/integration_deliver.go`).
2. Semeadura de demonstração (`apps/api/cmd/seed/main.go` e `apps/api/db/queries/demo.sql`).
3. Portais públicos abertos por link externo (`apps/api/internal/ops/portal.go`, `apps/api/internal/ops/workshop_links.go` e `apps/api/internal/checklist/formlink_public.go`): como quem abre o link não tem sessão, a empresa só é descoberta **depois** de procurar o hash do token no banco. A leitura usa `WithWorkerTx` e amarra cada consulta ao hash exato do token recebido.

## Como o isolamento em nível de linha funciona em execução

### Variáveis de sessão e abertura da transação no Go

Em toda requisição HTTP autenticada, o servidor abre uma transação no pool `Pools.API` por meio do método `(*Pools).WithRequestTx` em `apps/api/internal/platform/db/db.go`. Os módulos que usam `sqlc` encapsulam essa chamada no método `inTx` do próprio serviço (por exemplo, `apps/api/internal/checklist/service.go` e `apps/api/internal/metrics/service.go`), enquanto `apps/api/internal/ops` chama `s.pools.WithRequestTx(ctx, scope, ...)` diretamente.

```text
Requisição HTTP autenticada
  -> middleware extrai Principal e monta db.Scope (UserID, TenantID, PartnerID, UnitIDs)
  -> Pools.WithRequestTx abre BeginTx no pool API (papel kxfleet_api)
  -> tx.Exec: SELECT set_config('app.user_id', $1, true),
                     set_config('app.tenant_id', $2, true),
                     set_config('app.partner_id', $3, true),
                     set_config('app.unit_ids', $4, true)
  -> consultas da rota rodam filtradas pelas políticas de RLS
  -> tx.Commit (ou tx.Rollback) limpa as configurações locais antes de devolver a conexão ao pool
```

Na função `WithRequestTx` (`apps/api/internal/platform/db/db.go`), os quatro valores da estrutura `Scope` são gravados na transação com `SELECT set_config(..., $n, true)`:

- `app.user_id`: UUID do usuário autenticado (ou string vazia `""` quando `uuid.Nil`).
- `app.tenant_id`: UUID da empresa ativa na sessão (ou `""` quando `uuid.Nil`).
- `app.partner_id`: UUID do parceiro, preenchido quando o usuário atua como administrador do parceiro (`partner_admin`).
- `app.unit_ids`: lista de UUIDs de filiais (`unit`) separados por vírgula, preenchida para perfis restritos a filiais específicas.

O código usa a função SQL `set_config(nome, valor, true)` em vez do comando `SET LOCAL` porque `SET LOCAL` não aceita parâmetros preparados (`$1`, `$2`) no PostgreSQL. O terceiro argumento `true` (`is_local`) garante que o valor valha somente até o fim da transação corrente: assim que o `Commit` ou `Rollback` termina, a configuração desaparece e a conexão volta limpa ao `pgxpool`.

Há um caso especial em `apps/api/internal/catalog/tenants.go`, na função `CreateTenant`: o administrador do parceiro cria uma empresa nova em uma transação iniciada apenas com `UserID` e `PartnerID` (o que satisfaz a política de `tenants`); logo após o `INSERT INTO tenants`, a mesma transação executa `select set_config('app.tenant_id', $1, true)` com o ID da empresa recém-criada para poder inicializar `tenant_data_version` e gravar o registro em `audit_log` sob a política de isolamento da nova empresa.

### O padrão das políticas `tenant_isolation`

Toda tabela que pertence a uma empresa tem uma coluna `tenant_id uuid not null references tenants(id)` e uma política chamada `tenant_isolation`. A expressão usada em todo o esquema é:

```sql
tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
```

O segundo argumento `true` em `current_setting('app.tenant_id', true)` instrui o PostgreSQL a devolver `NULL` (em vez de abortar com erro) se a variável `app.tenant_id` nunca tiver sido definida naquela conexão. A função `nullif(..., '')` transforma a string vazia `""` (gravada por `uuidOrEmpty` quando `Scope.TenantID` é zero) em `NULL`, e a conversão `::uuid` produz um UUID válido ou `NULL`. Como em SQL a comparação `tenant_id = NULL` resulta em desconhecido (falso no filtro), nenhuma linha passa quando `app.tenant_id` está vazio.

Nas 23 tabelas iniciais configuradas no laço de `apps/api/db/migrations/0006_roles_rls.sql` (e em `apps/api/db/migrations/0008_agg_vehicle_daily.sql`, `apps/api/db/migrations/0012_tenant_sso.sql`, `apps/api/db/migrations/0035_user_template_access.sql` e `apps/api/db/migrations/0036_access_policy.sql`), a política foi criada apenas com a cláusula `USING (...)`: no PostgreSQL, quando `WITH CHECK` é omitida, a mesma expressão de `USING` é aplicada tanto para filtrar leituras (`SELECT`, `UPDATE`, `DELETE`) quanto para validar as linhas novas ou alteradas (`INSERT`, `UPDATE`). Nas migrações de módulos operacionais a partir de `apps/api/db/migrations/0015_ops_maintenance.sql` (como `apps/api/db/migrations/0024_ops_acquisitions.sql`, `apps/api/db/migrations/0041_service_order_appointments.sql` e `apps/api/db/migrations/0090_acquisition_flow.sql`), a política declara explicitamente `USING (...)` e `WITH CHECK (...)` com a mesma expressão.

### Políticas especiais, tabelas globais e funções `SECURITY DEFINER`

Nem todas as tabelas podem ser filtradas apenas por `tenant_id = app.tenant_id`:

- Em `apps/api/db/migrations/0006_roles_rls.sql`, as tabelas da camada de identidade têm políticas próprias:
  - `tenants` usa a política `tenant_or_partner`: libera a linha se `id = app.tenant_id` ou `partner_id = app.partner_id`.
  - `partners` usa `partner_self`: libera se `id = app.partner_id`.
  - `users` usa `users_scope`: libera o próprio usuário (`id = app.user_id`) ou usuários que tenham vínculo em `memberships` com a empresa ativa (`app.tenant_id`) ou com o parceiro ativo (`app.partner_id`).
  - `memberships` usa `memberships_scope`: libera vínculos do próprio usuário (`user_id = app.user_id`), da empresa ativa (`tenant_id = app.tenant_id`) ou do parceiro ativo (`scope_type = 'partner'` e `scope_id = app.partner_id`).
  - `devices`, `refresh_tokens` e `auth_tokens` usam as políticas `device_owner`, `refresh_token_owner` e `auth_token_owner`, todas restritas a `user_id = app.user_id`.
- A tabela `rum_samples` é a única do banco com **duas** políticas (ver [tabelas](referencia/tabelas.md)): além de `tenant_isolation` (`apps/api/db/migrations/0006_roles_rls.sql`), a migração `apps/api/db/migrations/0010_rum_insert_policy.sql` criou a política permissiva `rum_public_insert` (`FOR INSERT WITH CHECK (true)`), porque a rota `POST /v1/rum` recebe métricas de carregamento do navegador mesmo antes do login; a leitura (`SELECT`) continua restrita por `tenant_isolation`.
- Cinco tabelas de controle interno não possuem isolamento por empresa (`—` em [tabelas](referencia/tabelas.md)): `goose_db_version` (criada pelo goose), `event_cursors`, `consumer_applied` e `dead_letters` (`apps/api/db/migrations/0005_events_metrics.sql`, usadas pelo motor de eventos no pool `Worker`) e `robot_cursors` (`apps/api/db/migrations/0067_robot_state.sql`, na qual apenas `kxfleet_worker` tem `GRANT SELECT, INSERT, UPDATE, DELETE`).

Para fluxos de autenticação que rodam no pool `Pools.API` **antes** de existir sessão (quando `app.user_id` e `app.tenant_id` ainda são desconhecidos), o banco define funções `SECURITY DEFINER` com `SET search_path = public` fixo, revoga a execução de `PUBLIC` e concede `EXECUTE` apenas a `kxfleet_api`:

- `auth_lookup(citext)` e `auth_lookup_refresh(bytea)` em `apps/api/db/migrations/0006_roles_rls.sql`: buscam o hash de senha por e-mail no login e o estado do refresh token na renovação.
- `auth_lookup_token(bytea)` em `apps/api/db/migrations/0007_auth_lookup_token.sql`: resolve tokens opacos de convite e de redefinição de senha pelo hash SHA-256.
- `sso_config_lookup(text)` e `sso_user_lookup(text, text, uuid)` em `apps/api/db/migrations/0013_sso_lookup.sql`, e `sso_provision(...)` em `apps/api/db/migrations/0014_sso_provision.sql`: carregam a configuração OIDC pelo `slug` da empresa e provisionam o usuário e seus vínculos (`memberships`) no retorno do Microsoft Entra ID.

### Diferença entre `ENABLE` e `FORCE ROW LEVEL SECURITY` e por que a referência lê o banco

No PostgreSQL, `ALTER TABLE <tabela> ENABLE ROW LEVEL SECURITY` ativa as políticas da tabela para usuários comuns (como `kxfleet_api`), mas **isenta o dono da tabela** (a menos que o dono troque de papel). Já `ALTER TABLE <tabela> FORCE ROW LEVEL SECURITY` aplica a política também ao dono da tabela — só escapa quem tiver o atributo `BYPASSRLS` no papel.

Em [tabelas](referencia/tabelas.md), a coluna "Isolamento por empresa" distingue esses dois estados:

- **ligado** (34 tabelas): tem `ENABLE ROW LEVEL SECURITY`, sem `FORCE`. É o padrão das tabelas criadas entre `0002_identity.sql` e `0036_access_policy.sql` (como `tenants`, `users`, `units`, `vehicles`, `checklists`, `nonconformities`, `events` e `access_policy_versions`).
- **forçado** (84 tabelas): tem `ENABLE` e `FORCE ROW LEVEL SECURITY`. É o padrão de todas as tabelas de módulos operacionais criadas a partir de `apps/api/db/migrations/0015_ops_maintenance.sql`.

O uso de `FORCE ROW LEVEL SECURITY` tem um efeito importante em migrações que copiam ou alteram dados: durante `task db:migrate`, a conexão não tem `app.tenant_id` definido. Se o papel que executa a migração não tiver `BYPASSRLS` (como ocorreria com `kxfleet_migrate` puro ou com o dono da tabela sem superusuário), qualquer `INSERT`, `UPDATE` ou `DELETE` em tabela com isolamento forçado falha ou não encontra linhas. Por isso, migrações que movimentam dados em tabelas forçadas desligam o `FORCE` antes do comando e o religam em seguida, como em `apps/api/db/migrations/0043_work_orders_para_service_orders.sql`, `apps/api/db/migrations/0050_workshop_links.sql` e `apps/api/db/migrations/0060_board_stages.sql`:

```sql
alter table service_orders no force row level security;
-- INSERT / UPDATE de migração sem contexto de empresa
alter table service_orders force row level security;
```

Além disso, muitas migrações (por exemplo `apps/api/db/migrations/0006_roles_rls.sql`, `apps/api/db/migrations/0015_ops_maintenance.sql`, `apps/api/db/migrations/0024_ops_acquisitions.sql` e `apps/api/db/migrations/0090_acquisition_flow.sql`) ativam o RLS dentro de blocos `DO $$ ... $$` percorrendo um vetor de nomes ou executando SQL dinâmico (`execute format('alter table %I force row level security', t)`). Como o nome da tabela não aparece em um comando `ALTER TABLE` estático no arquivo `.sql`, varrer apenas o texto das migrações produzia um inventário incorreto. Por essa razão, `scripts/docs/gerar_referencia.py` (função `gen_tables`) consulta os catálogos `pg_class` (`relrowsecurity` e `relforcerowsecurity`) e `pg_policy` diretamente no banco PostgreSQL local após `task db:migrate` para gerar [tabelas](referencia/tabelas.md).

## Como as migrações funcionam e como criar uma tabela nova

As migrações SQL ficam em `apps/api/db/migrations` (todas as 77 estão listadas em [migrações](referencia/migracoes.md)) e são embutidas no binário Go pelo `embed.FS` declarado em `apps/api/db/migrations.go`.

- **Numeração**: cada arquivo segue o formato `NNNN_descricao.sql` (`0001_extensions.sql` até `0115_anexos_movimentacoes_estoque.sql`). O goose aplica os arquivos em ordem numérica crescente e registra cada versão na tabela `goose_db_version`. Há saltos na numeração entre blocos de funcionalidades (por exemplo, de `0043` para `0050`, de `0067` para `0070`, de `0082` para `0090` e de `0097` para `0100`). Ao criar uma migração nova, use sempre um número **maior que o maior prefixo existente** (`0115`), pois a sonda `/readyz` (`apps/api/internal/metrics/readyz.go`, funções `maxAppliedMigration` e `maxEmbeddedMigration`) compara apenas `max(version_id)` de `goose_db_version` com o maior número de arquivo embutido (`applied < embedded`).
- **Blocos `Up` e `Down`**: toda migração contém `-- +goose Up` e `-- +goose Down`. Qualquer comando que contenha ponto e vírgula interno (funções PL/pgSQL e blocos `DO $$ ... $$`) deve ficar entre `-- +goose StatementBegin` e `-- +goose StatementEnd`.
- **Programa `apps/api/cmd/migrate`**: `apps/api/cmd/migrate/main.go` aceita `up`, `down` ou `status`. Ele lê `DATABASE_URL_MIGRATE` e, quando chamado com `up`, exige que as variáveis `KXFLEET_API_DB_PASSWORD`, `KXFLEET_WORKER_DB_PASSWORD` e `KXFLEET_MIGRATE_DB_PASSWORD` estejam definidas no ambiente — mesmo quando a migração `0006_roles_rls.sql` já foi aplicada antes. Se qualquer uma faltar, o programa encerra imediatamente informando o nome da variável.
- **Tarefa do Taskfile**: na raiz do repositório, `task db:migrate` (`Taskfile.yml`) executa `cd apps/api && go run ./cmd/migrate up` (ver [comandos](referencia/comandos.md)).

### Passo a passo para criar uma migração com tabela isolada por empresa

1. Crie o arquivo `apps/api/db/migrations/NNNN_nome_do_modulo.sql` com um número superior ao último de [migrações](referencia/migracoes.md). Na primeira linha, escreva um comentário `-- NNNN_nome_do_modulo.sql — resumo em uma frase.`: o script `scripts/docs/gerar_referencia.py` extrai esse primeiro comentário para montar a tabela de [migrações](referencia/migracoes.md).
2. No bloco `-- +goose Up`, declare a tabela com chave primária `uuid default uuidv7()`, a coluna `tenant_id uuid not null references tenants(id) on delete cascade` e pelo menos um índice iniciado por `tenant_id`. Se a tabela tiver `updated_at`, crie o gatilho `set_updated_at()`.
3. Ative e force o isolamento em nível de linha (`ENABLE ROW LEVEL SECURITY` e `FORCE ROW LEVEL SECURITY`) e crie a política `tenant_isolation` com as cláusulas `USING` e `WITH CHECK`.
4. Conceda `SELECT, INSERT, UPDATE, DELETE` na tabela (e `USAGE` nas sequências criadas, se houver) aos papéis `kxfleet_api` e `kxfleet_worker`. Embora `apps/api/db/migrations/0006_roles_rls.sql` tenha configurado `ALTER DEFAULT PRIVILEGES`, esse privilégio padrão só vale para tabelas criadas pelo mesmo papel que executou a `0006`; o `GRANT` explícito evita falha de permissão caso a migração rode com outro usuário dono.
5. No bloco `-- +goose Down`, remova a tabela (`DROP TABLE IF EXISTS ...`) e eventuais sequências ou funções na ordem inversa das dependências.
6. Aplique a migração no banco local com `task db:migrate` e regenere as páginas de referência com `python scripts/docs/gerar_referencia.py`.

Modelo completo do que não pode faltar no arquivo `.sql`:

```sql
-- 0107_exemplo.sql — Exemplo de tabela isolada por empresa.

-- +goose Up
create table example_items (
  id         uuid primary key default uuidv7(),
  tenant_id  uuid not null references tenants(id) on delete cascade,
  name       text not null check (btrim(name) <> ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, name));
create index example_items_tenant_idx on example_items (tenant_id, created_at desc);
create trigger trg_updated_at before update on example_items for each row execute function set_updated_at();

alter table example_items enable row level security;
alter table example_items force row level security;
create policy tenant_isolation on example_items
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on example_items to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists example_items;
```

### Exemplo real: a ficha do condutor (migração 0110)

A migração `apps/api/db/migrations/0110_drivers_contato_cnh.sql` acrescenta à tabela `drivers` as colunas `email`, `whatsapp`, `rg_masked`, `address` e `address_complement` (todas `text not null default ''`, então as linhas antigas continuam válidas) e cria a tabela `driver_cnh_files` com os arquivos da CNH (frente e verso).

- **E-mail obrigatório só no servidor**: o banco aceita `''` para não quebrar condutores antigos; `apps/api/internal/ops/drivers_cpf.go` (`ValidateDriverEmail`) exige o e-mail ao criar e ao editar e a importação por planilha (`apps/api/internal/ops/import.go`) recusa a linha sem ele.
- **RG como o CPF**: o número completo nunca é gravado. `NormalizeDriverRG` guarda só a máscara em `rg_masked` (últimos 2 caracteres à mostra); `drivers.rg_masked` em branco na edição mantém o valor atual.
- **`driver_cnh_files`**: guarda a chave do objeto (`object_key`, no formato `t/<empresa>/drv/<condutor>/<sha256>.<extensão>`), o `sha256`, o tamanho, o tipo e o nome original; `unique (driver_id, sha256)` impede o mesmo arquivo duas vezes no condutor e `on delete cascade` leva os arquivos junto com o condutor (o servidor também apaga os objetos do armazenamento). A linha nasce pendente (`confirmed_at` nulo) quando a URL assinada de envio é emitida e só vira arquivo do condutor depois que a rota `confirm` confere o objeto no armazenamento; pendentes com mais de 1 hora são descartados no próximo envio. Tem as políticas `tenant_isolation` e `FORCE ROW LEVEL SECURITY` como as demais, e o `GRANT` explícito aos papéis `kxfleet_api` e `kxfleet_worker`.
- **Rotas** (`apps/api/internal/ops/handlers.go`, código em `apps/api/internal/ops/drivers_cnh_files.go`): `GET /ops/drivers/{id}/cnh-files`, `POST .../presign`, `POST .../confirm` e `DELETE .../{fileId}`. O papel mínimo segue `apps/api/internal/ops/roleguard.go`: leitura (consulta, gestor, administrador) para listar e escrita (gestor, administrador) para enviar e remover. Imagem (JPEG, PNG, WebP) ou PDF, até 10 MB, no máximo 4 arquivos por condutor; a leitura usa sempre URL assinada de curta duração, nunca endereço público.

### Exemplo real: anexos nas movimentações de estoque (migração 0115)

A migração `apps/api/db/migrations/0115_anexos_movimentacoes_estoque.sql` cria a tabela `stock_movement_files` para guardar os documentos (nota fiscal, comprovante de transferência, romaneio) ligados a cada linha de `stock_movements`, sem alterar as linhas existentes.

- **`stock_movement_files`**: referencia `tenants(id) on delete cascade` e `stock_movements(id) on delete cascade`, guardando `object_key` (no formato `t/<empresa>/stk/<movimentacao>/<sha256>.<extensao>`), `sha256`, `bytes`, `content_type`, `original_name`, `uploaded_by`, `confirmed_at` e `created_at`, com `unique (movement_id, sha256)` e índice `stock_movement_files_movement_idx (tenant_id, movement_id)`. Segue o mesmo ciclo de confirmação em duas etapas de `driver_cnh_files` (linha pendente com `confirmed_at` nulo ao assinar o envio, confirmada após `Head` conferir o tamanho no armazenamento, e limpeza de pendentes com mais de 1 hora), com `ENABLE` + `FORCE ROW LEVEL SECURITY`, política `tenant_isolation` (`USING` e `WITH CHECK`) e `GRANT` a `kxfleet_api` e `kxfleet_worker`.
- **Rotas** (`apps/api/internal/ops/routes_stock.go`, código em `apps/api/internal/ops/stock_files.go`): `GET /ops/stock/movements/{id}/files`, `POST .../presign`, `POST .../confirm` e `DELETE .../{fileId}`, além da inclusão dos anexos confirmados (com `download_url` assinada) em `GET /ops/stock/movements` (`ListStockMovements`). Aceita até 4 arquivos (JPEG, PNG, WebP ou PDF, até 10 MB cada) por movimentação; quem consulta (`viewer`) lista e abre, e quem opera (`manager` e `tenant_admin`) anexa e remove.

## Consultas geradas com sqlc e consultas escritas direto com pgx

O servidor Go combina dois estilos de acesso ao banco sobre o driver `pgx/v5`:

1. **Código gerado pelo `sqlc`**: a configuração em `apps/api/db/sqlc.yaml` lê o esquema das migrações em `apps/api/db/migrations`, compila as consultas anotadas de `apps/api/db/queries` e gera o pacote `dbgen` em `apps/api/internal/gen/db` (como `apps/api/internal/gen/db/db.go` e `apps/api/internal/gen/db/models.go`). Os arquivos de consulta são sete:
   - `apps/api/db/queries/identity.sql` (usuários, vínculos, perfis de motorista, aparelhos, tokens, auditoria e chamadas às funções `auth_lookup*`);
   - `apps/api/db/queries/catalog.sql` (parceiros, empresas, filiais, ativos, modelos de formulário, categorias de não conformidade e sincronização de referência);
   - `apps/api/db/queries/checklist.sql` (ingestão de lotes, vistorias, ativos inspecionados, itens, cofre LGPD, fotos, não conformidades e abertura automática de O.S.);
   - `apps/api/db/queries/metrics.sql` (eventos do outbox, cursores, agregados diários, saúde do ativo, regras e ocorrências de alerta, retenção);
   - `apps/api/db/queries/notifications.sql` (fila de notificações e resolução de destinatários);
   - `apps/api/db/queries/access.sql` (versões da política da Central de controle);
   - `apps/api/db/queries/demo.sql` (limpeza e inserção em lote via `COPY` para a demonstração).
2. **SQL escrito diretamente em Go com `pgx`**: todo o pacote `apps/api/internal/ops` executa SQL literal direto em `tx.Query`, `tx.QueryRow` e `tx.Exec` dentro de `s.pools.WithRequestTx` (ou `WithWorkerTx`), sem passar pelo `sqlc`. É assim que funcionam ordens de serviço e peças (`apps/api/internal/ops/maintenance.go`), fluxo da oficina externa (`apps/api/internal/ops/workshop_core.go`), régua e calculadores de preventiva (`apps/api/internal/ops/preventive.go`), almoxarifado (`apps/api/internal/ops/stock.go`), aquisições e orçamentos (`apps/api/internal/ops/aquisicoes.go`), segundo fator TOTP de orçamento (`apps/api/internal/ops/budget2fa.go`), notas fiscais e faturas (`apps/api/internal/ops/financeiro.go`), robôs (`apps/api/internal/ops/orquestrador.go`), integrações por webhook (`apps/api/internal/ops/integration_store.go` e `apps/api/internal/ops/integration_deliver.go`), cadastros (`apps/api/internal/ops/cadastros.go`), IA visual (`apps/api/internal/ops/vision.go`) e portais externos (`apps/api/internal/ops/portal.go`). Consultas SQL diretas com `pgx` também são usadas em `apps/api/internal/checklist/formlink_public.go`, em `apps/api/internal/identity/sso_admin.go` e nas leituras de `pg_inherits` e `goose_db_version` em `apps/api/internal/metrics/tickers.go` e `apps/api/internal/metrics/readyz.go`.

Para regenerar o código após alterar `packages/contracts/openapi.yaml` ou qualquer arquivo em `apps/api/db/migrations` e `apps/api/db/queries`, execute `task gen` na raiz (`Taskfile.yml`). Essa tarefa roda primeiro `packages/contracts/scripts/gen.sh` (que gera `apps/api/internal/gen/api/gen.go` e os clientes TypeScript) e em seguida executa `sqlc generate -f db/sqlc.yaml` dentro de `apps/api`. Nenhum arquivo dentro de `apps/api/internal/gen/db` deve ser editado manualmente.

## Tabelas particionadas por mês e manutenção das partições

Quatro tabelas de alto volume têm "Particionada: sim" em [tabelas](referencia/tabelas.md), todas particionadas por intervalo mensal (`PARTITION BY RANGE`):

| Tabela mãe | Coluna de partição | Chave primária | Partição padrão (rede de segurança) | Criada em |
|---|---|---|---|---|
| `checklists` | `completed_at` | `(id, completed_at)` | `checklists_default` | `apps/api/db/migrations/0004_checklists.sql` |
| `checklist_vehicles` | `completed_at` | `(checklist_id, completed_at, vehicle_id)` | `checklist_vehicles_default` | `apps/api/db/migrations/0004_checklists.sql` |
| `checklist_items` | `completed_at` | `(id, completed_at)` | `checklist_items_default` | `apps/api/db/migrations/0004_checklists.sql` |
| `events` | `created_at` | `(seq, created_at)` | `events_default` | `apps/api/db/migrations/0005_events_metrics.sql` |

Como o PostgreSQL exige que toda chave primária ou única em tabela particionada inclua a coluna de particionamento, `checklists` não possui uma restrição `UNIQUE (id)` isolada. Por isso, tabelas que também carregam `completed_at` (`checklist_vehicles` e `checklist_items`) têm chave estrangeira composta `FOREIGN KEY (checklist_id, completed_at) REFERENCES checklists(id, completed_at) ON DELETE CASCADE`, enquanto tabelas não particionadas que apontam para um checklist (`checklist_photos`, `nonconformities`, `service_orders`, `service_order_appointments`, `form_links` e `vision_detections`) guardam `checklist_id uuid` como vínculo lógico, sem `REFERENCES checklists(id)`.

### Como as partições são criadas e recicladas

1. A função `create_month_partitions(p_from date, p_to date)` (`apps/api/db/migrations/0006_roles_rls.sql`) percorre mês a mês de `date_trunc('month', p_from)` até `date_trunc('month', p_to)` e executa `CREATE TABLE IF NOT EXISTS <tabela>_YYYY_MM PARTITION OF <tabela> FOR VALUES FROM (m) TO (nxt)` para as quatro tabelas. Na aplicação da migração `0006`, ela já cria as partições de 12 meses passados, do mês corrente e de 12 meses futuros.
2. Como o papel `kxfleet_worker` não tem permissão `CREATE` no esquema `public`, a migração `apps/api/db/migrations/0027_partition_ticker_grant.sql` transformou `create_month_partitions` em `SECURITY DEFINER` com `SET search_path = public, pg_temp` e concedeu `EXECUTE` a `kxfleet_worker`. Assim, o worker consegue criar partições mensais sem ganhar poder de executar DDL arbitrário.
3. Em tempo de execução, `(*Service).RunTickers` em `apps/api/internal/metrics/tickers.go` chama `RunPartitionsAndPurge` imediatamente na subida do processo da API e depois a cada 24 horas. `RunPartitionsAndPurge` chama `select create_month_partitions($1::date, $2::date)` do primeiro dia do mês corrente até 12 meses no futuro e, na mesma execução, remove (`DROP TABLE IF EXISTS events_YYYY_MM`) apenas as partições mensais de `events` estritamente mais antigas que o maior `retention_days` configurado entre as empresas (com mínimo de 730 dias). As partições de `checklists`, `checklist_vehicles` e `checklist_items` nunca são descartadas: ao vencer `retention_days`, a função `RunRetention` (`apps/api/internal/metrics/tickers.go`) apaga os objetos de foto e assinatura no armazenamento S3, remove as linhas de `checklist_photos` e anula as colunas de coordenadas e `signature_key` em `checklists`.

### O que acontece se a partição do mês não existir

Se entrar uma linha com `completed_at` (ou `created_at` em `events`) em um mês para o qual a partição `<tabela>_YYYY_MM` ainda não exista — por exemplo, um checklist com data fora da janela ou se o ticker diário ficar parado por mais de um ano —, **o `INSERT` não falha**: a linha é absorvida pela partição padrão (`checklists_default`, `checklist_vehicles_default`, `checklist_items_default` ou `events_default`).

O problema surge na rodada seguinte de `create_month_partitions`: no PostgreSQL, o comando `CREATE TABLE ... PARTITION OF ... FOR VALUES FROM (m) TO (nxt)` falha se já existir na partição `DEFAULT` qualquer linha cujo valor caia dentro do intervalo `[m, nxt)`. Quando isso acontece, `RunPartitionsAndPurge` passa a registrar erro no log até que um administrador mova ou apague das tabelas `*_default` as linhas daquele mês antes de criar a partição. Embora o comentário de `apps/api/db/migrations/0004_checklists.sql` mencione alerta caso as partições `default` recebam linhas, não foi confirmada no código nenhuma rotina de alerta nem verificação em `/readyz` (`apps/api/internal/metrics/readyz.go`) que monitore `*_default` em produção; apenas a consulta `CountDemoDefaultPartitionRows` (`apps/api/db/queries/demo.sql`) confere esse total ao terminar `apps/api/cmd/seed/main.go`.

## Mapa das tabelas principais por assunto

O inventário completo das 123 tabelas (com contagem de colunas, estado do RLS e migração de origem) está em [tabelas](referencia/tabelas.md). Abaixo está como as tabelas centrais de cada domínio se ligam:

- **Identidade e empresas** (`apps/api/db/migrations/0002_identity.sql`, `apps/api/db/migrations/0012_tenant_sso.sql`, `apps/api/db/migrations/0029_org_structure.sql`): `partners` é o nível de parceiro white-label ao qual pertencem as empresas (`tenants`, via `partner_id`). Cada empresa divide-se em filiais (`units`, via `tenant_id`) e em estrutura organizacional (`companies`, `departments` ligada a `companies`, e `sectors` ligada a `departments` e `units`). Os usuários (`users`) são globais por e-mail e ganham perfil em cada escopo através de `memberships` (`user_id`, `scope_type` em `partner`/`tenant`/`unit`, `scope_id`, `tenant_id` e `role` entre condutor `driver`, vistoriador `inspector`, consulta `viewer`, gestor `manager`, administrador da empresa `tenant_admin` e administrador do parceiro `partner_admin`). Aparelhos móveis ficam em `devices`, sessões mobile em `refresh_tokens`, tokens de convite e redefinição de senha em `auth_tokens`, dados de CNH do condutor em `driver_profiles` e a configuração OIDC do Microsoft Entra ID em `tenant_sso_config`.
- **Formulários e checklists** (`apps/api/db/migrations/0003_catalog.sql`, `apps/api/db/migrations/0004_checklists.sql`, `apps/api/db/migrations/0035_user_template_access.sql`, `apps/api/db/migrations/0038_form_links.sql`): `checklist_templates` representa o formulário e `checklist_template_versions` guarda o esquema JSON das questões por versão (`draft`, `published`, `superseded`); `user_template_access` controla quais formulários cada usuário pode acessar. As vistorias entram em lotes do aplicativo (`sync_batches`, deduplicados por `device_id` e `client_batch_id`) ou por links públicos de resposta única (`form_links` e `form_link_uploads`) e gravam o cabeçalho em `checklists`, os ativos vistoriados (primário e carreta, ligados a `vehicles`) em `checklist_vehicles`, as respostas das questões em `checklist_items` e os metadados das mídias em `checklist_photos`.
- **Não conformidades** (`apps/api/db/migrations/0003_catalog.sql`, `apps/api/db/migrations/0004_checklists.sql`, `apps/api/db/migrations/0023_ops_ml_models.sql`, `apps/api/db/migrations/0033_vision_detections.sql`): questões reprovadas (`nok`) na ingestão geram linhas em `nonconformities`, ligadas a `vehicles`, `units`, `nc_categories` e ao `checklist_id` de origem. Modelos de visão cadastrados em `ml_models` avaliam fotos de `checklist_photos` e gravam achados em `vision_detections`, que também abrem uma linha em `nonconformities` (`nc_id`) quando confirmados como críticos (`apps/api/internal/ops/vision.go`).
- **Ordens de serviço, apontamentos e quadros** (`apps/api/db/migrations/0015_ops_maintenance.sql`, `apps/api/db/migrations/0040_service_orders_campos.sql`, `apps/api/db/migrations/0041_service_order_appointments.sql`, `apps/api/db/migrations/0043_work_orders_para_service_orders.sql`, `apps/api/db/migrations/0060_board_stages.sql`, `apps/api/db/migrations/0061_board_labels_tasks.sql`, `apps/api/db/migrations/0062_board_comment_mentions.sql`, `apps/api/db/migrations/0080_setup_os.sql`, `apps/api/db/migrations/0114_quadros_por_processo.sql`): `service_orders` é a tabela única de O.S. ativa (a tabela legada `work_orders`, de `0004_checklists.sql`, teve suas linhas copiadas para `service_orders` na migração `0043` e permanece no banco apenas como histórico, sem leitura nem escrita no código). Cada O.S. aponta para `vehicles`, `units` e `service_centers` e decompõe-se em apontamentos (`service_order_appointments`), histórico de transições (`service_order_history`) e mensagens (`service_order_chat` e `service_order_chat_mentions`). Os quadros Kanban por processo da empresa ficam na tabela `boards` (`kind` em `'maintenance'` ou `'preventive'`, ordenados por `position`; as tabelas `kanban_*` da `0016` foram descartadas em `apps/api/db/migrations/0019_ops_kanban_derived.sql`): cada quadro tem as suas etapas em `board_stages` (`board_stages.board_id` com `ON DELETE CASCADE`, vinculadas a `service_orders.stage_id` pelo gatilho `service_orders_sync_stage` e pelas funções `board_default_stage_in` e `board_default_stage`, que mantêm a O.S. no quadro atual quando `step` avança). O quadro inicial chama-se `Manutenção`, e o quadro `Preventiva` (`kind = 'preventive'`, único por empresa via `boards_tenant_preventive_idx`) recebe as O.S. abertas por plano de preventiva (`preventive_orders`). As etiquetas vêm de `board_labels` e `service_order_labels` e as tarefas de `service_order_tasks`. As regras de abertura, categorias, níveis e leilão de aceite ficam em `os_setup`, `os_setup_categories`, `os_setup_levels` e `os_auction_candidates`.
- **Oficina externa e portais** (`apps/api/db/migrations/0050_workshop_links.sql`, `apps/api/db/migrations/0051_workshop_flow.sql`, `apps/api/db/migrations/0052_workshop_quotes.sql`, `apps/api/db/migrations/0053_workshop_chat_feedback.sql`, `apps/api/db/migrations/0106_portal_token_hashes.sql`): `service_order_links` emite links por O.S. para oficinas (`service_centers`) guardando apenas o SHA-256 do token (`token_hash`). O estado do atendimento externo fica em `service_order_workshop` (1:1 com `service_orders`), os anexos em `workshop_files`, o resultado por apontamento em `workshop_appointment_outcomes`, as versões e itens de orçamento em `workshop_quote_versions` e `workshop_quote_items` e a nota da oficina em `service_center_feedback`. Os portais externos de cotação e de aprovação de orçamento seguem o mesmo padrão de hash de token em `acquisition_invites` e `budgets` (`0106_portal_token_hashes.sql`).
- **Preventiva e peças** (`apps/api/db/migrations/0015_ops_maintenance.sql`, `apps/api/db/migrations/0020_ops_preventive.sql`, `apps/api/db/migrations/0075_preventive_plans_v2.sql`, `apps/api/db/migrations/0076_preventive_calculators.sql`, `apps/api/db/migrations/0077_preventive_records.sql`, `apps/api/db/migrations/0078_preventive_ruler_settings.sql`, `apps/api/db/migrations/0079_parts_lists_and_request_flow.sql`, `apps/api/db/migrations/0081_setup_catalogos.sql`): `parts_catalog` e `service_catalog` alimentam listas de peças por tipo de ativo (`part_lists` e `part_list_items`) e requisições de peça (`part_requests`, ligadas a `vehicles` e `service_orders`). Os planos de preventiva (`preventive_plans`) organizam categorias (`preventive_plan_categories`), apontamentos (`preventive_plan_items`) e peças (`preventive_plan_item_parts`). Os calculadores (`preventive_calculators` e `preventive_calculator_plans`) comparam o histórico de `preventive_records` (por ativo e plano) com a régua de `preventive_ruler_settings`, registram execuções em `preventive_calculator_runs` e `preventive_calculator_logs` e ligam as O.S. geradas em `preventive_orders`.
- **Estoque** (`apps/api/db/migrations/0018_ops_stock.sql`, `apps/api/db/migrations/0070_stock_items_inventory.sql`, `apps/api/db/migrations/0071_stock_movements_ledger.sql`, `apps/api/db/migrations/0072_stock_requests.sql`, `apps/api/db/migrations/0073_stock_request_items.sql`, `apps/api/db/migrations/0082_setup_suprimentos.sql`, `apps/api/db/migrations/0115_anexos_movimentacoes_estoque.sql`): `stock_items` cruza `parts_catalog` e `units` com localização física e saldos; toda entrada, saída, reserva ou ajuste é gravada no razão `stock_movements`, cujos documentos anexados (notas fiscais e comprovantes) ficam em `stock_movement_files`. Solicitações de peças para O.S. ou transferências entre filiais ficam em `stock_requests` e `stock_request_items`, com campos visíveis do ativo configurados em `setup_stock_asset_fields`.
- **Aquisição** (`apps/api/db/migrations/0021_ops_distributors.sql`, `apps/api/db/migrations/0024_ops_acquisitions.sql`, `apps/api/db/migrations/0028_ops_review_fixes.sql`, `apps/api/db/migrations/0031_ops_budget_2fa.sql`, `apps/api/db/migrations/0081_setup_catalogos.sql`, `apps/api/db/migrations/0082_setup_suprimentos.sql`, `apps/api/db/migrations/0090_acquisition_flow.sql`, `apps/api/db/migrations/0091_acquisition_approvals_terms.sql`, `apps/api/db/migrations/0092_acquisition_orders.sql`): `acquisitions` e `acquisition_items` formam a cesta de compra; distribuidores (`distributors`) e convidados (`acquisition_invites`) respondem em `acquisition_quotes`, `acquisition_supplier_terms` (usando prazos de `payment_terms`) e `acquisition_chats`. As alçadas de `setup_approval_levels` e `setup_approval_contacts` (e compradores de `setup_buyers`) governam as decisões em `acquisition_approvals`, que geram pedidos de compra em `acquisition_orders` e `acquisition_order_items` (numerados por `acquisition_counters`). Orçamentos vinculados a `service_orders` ficam em `budgets`, com segundo fator TOTP em `tenant_budget_2fa`.
- **Financeiro** (`apps/api/db/migrations/0022_ops_fiscal_invoices.sql`, `apps/api/db/migrations/0100_finance_bills.sql`, `apps/api/db/migrations/0101_finance_bill_orders.sql`, `apps/api/db/migrations/0102_finance_bill_files.sql`, `apps/api/db/migrations/0103_finance_bill_events.sql`): `fiscal_invoices` guarda notas fiscais avulsas conciliadas contra `service_orders` e `budgets`. Na conciliação em lote de oficinas (`service_centers`), `finance_bills` (numerada por `finance_counters`) agrupa O.S. por meio de `finance_bill_orders`, anexa os PDFs/XMLs das notas em `finance_bill_files` e registra os eventos da fatura em `finance_bill_events`.
- **Robôs** (`apps/api/db/migrations/0025_ops_automation_robots.sql`, `apps/api/db/migrations/0065_robots_engine.sql`, `apps/api/db/migrations/0066_robot_runs.sql`, `apps/api/db/migrations/0067_robot_state.sql`): `automation_robots` define o fluxo de nós; cada disparo cria uma linha em `robot_runs` e grava passo a passo em `robot_run_steps`, enquanto `robot_edge_state` e `robot_cursors` guardam o estado do motor.
- **Integrações** (`apps/api/db/migrations/0095_webhook_integrations.sql`, `apps/api/db/migrations/0096_webhook_deliveries.sql`, `apps/api/db/migrations/0097_webhook_delivery_attempts.sql`): `webhook_integrations` cadastra os destinos HTTP; o consumidor de eventos cria entregas em `webhook_deliveries` e o entregador registra cada chamada HTTP em `webhook_delivery_attempts`.
- **Central de controle** (`apps/api/db/migrations/0036_access_policy.sql`): `access_policy_versions` guarda as versões (`draft`, `published`, `superseded`) da política de módulos e funções por empresa (`tenants`).
- **Auditoria e LGPD** (`apps/api/db/migrations/0002_identity.sql`, `apps/api/db/migrations/0011_confidential_vault.sql`): `audit_log` guarda a trilha de ações do sistema. Respostas sigilosas ficam cifradas nas partições de `checklist_items`, e a visão `confidential_reveals` projeta de `audit_log` todas as revelações justificadas (`action = 'lgpd.reveal_confidential'`).
- **Indicadores agregados** (`apps/api/db/migrations/0005_events_metrics.sql`, `apps/api/db/migrations/0008_agg_vehicle_daily.sql`): os eventos gravados na tabela particionada `events` são drenados com apoio de `event_cursors`, `consumer_applied` e `dead_letters`, atualizando os agregados diários `agg_checklists_daily`, `agg_nc_daily` e `agg_vehicle_daily`, o estado e a nota de saúde do ativo em `vehicle_state` e a versão de dados em `tenant_data_version`. Regras de `alert_rules` disparam `alerts`, que alimentam a fila `notifications`; métricas de tela entram em `rum_samples`.

## Dados sensíveis cifrados na aplicação e rotação de chave

O pacote `apps/api/internal/platform/auth/field.go` implementa cifra autenticada AES-256-GCM em nível de aplicação. Ao iniciar (`apps/api/cmd/api/main.go`), o servidor decodifica a chave de 32 bytes em base64 da variável `FIELD_KEY_K1_B64` e lê o rótulo de versão em `FIELD_KEY_VERSION` (padrão `k1`). Cada campo cifrado armazena `nonce (12 bytes) || ciphertext || tag GCM` em uma coluna `bytea`. Quando a função `EncryptFieldAAD` é usada, dados autenticados adicionais (AAD) vinculam o conteúdo cifrado aos identificadores da linha — mover os bytes cifrados para outra empresa ou outro registro faz a decifragem falhar na verificação GCM.

Cinco tabelas possuem colunas cifradas com `FIELD_KEY_K1_B64`:

| Tabela | Colunas cifradas (`bytea`) | Coluna `key_version` | AAD vinculado ao GCM | Onde cifra e decifra | Rotacionada por `cmd/rotate-field-key`? |
|---|---|---|---|---|---|
| `driver_profiles` | `cnh_number_enc`, `document_enc` | Sim (`default 'k1'`) | Nenhum (`auth.EncryptField`) | `apps/api/internal/catalog/users.go` (`SetDriverProfile`) e `apps/api/cmd/rotate-field-key/main.go` | Sim |
| `checklist_items` | `value_enc` (quando `confidential = true`) | Sim | `tenant_id`, `checklist_id`, `item_code` e `classification` unidos por `0x1f` (`auth.FieldAAD`) | `apps/api/internal/checklist/vault.go`, `apps/api/internal/checklist/ingest.go` e `apps/api/internal/checklist/reveal.go` | Sim |
| `tenant_sso_config` | `client_secret_enc` | Sim (`default 'k1'`) | `"sso"`, `tenant_id` e `client_id` unidos por `0x1f` (`auth.SSOSecretAAD`) | `apps/api/internal/identity/sso_config.go` e `apps/api/internal/identity/sso_admin.go` | Não |
| `tenant_budget_2fa` | `secret_enc` (segredo TOTP) | Sim (`default 'k1'`) | `"budget_2fa\|" + tenant_id` (`budget2FAAAD`) | `apps/api/internal/ops/budget2fa.go` e `apps/api/internal/ops/portal.go` | Não |
| `webhook_integrations` | `secret_enc`, `headers_enc` | Não possui | `"webhook-secret\|" + tenant_id + "\|" + id` e `"webhook-headers\|" + tenant_id + "\|" + id` (`integrationAAD`) | `apps/api/internal/ops/integration_store.go` e `apps/api/internal/ops/integration_deliver.go` | Não |

Consequências para cópia de segurança, restauração e troca de chave:

- **Backup e restauração**: um dump do banco (`pg_dump`) carrega somente os blobs `bytea`. Se o banco for restaurado em outro ambiente sem o mesmo par `FIELD_KEY_K1_B64` e `FIELD_KEY_VERSION`, a aplicação sobe, mas a revelação de itens sigilosos (`RevealConfidentialItem` em `apps/api/internal/checklist/reveal.go` verifica `row.KeyVersion.String != h.svc.fieldKeyVersion` antes mesmo de decifrar), o login SSO, a aprovação 2FA de orçamento e o envio de webhooks falham ao abrir os segredos.
- **Rotação de chave**: o servidor mantém apenas uma chave em memória por vez (`FIELD_KEY_K1_B64`). O procedimento operacional está em [rotacionar-chaves.md](../runbooks/rotacionar-chaves.md) e usa o programa `apps/api/cmd/rotate-field-key/main.go` (conectado via `DATABASE_URL_MIGRATE` com as variáveis `OLD_FIELD_KEY_B64`, `NEW_FIELD_KEY_B64`, `OLD_KEY_VERSION` e `NEW_KEY_VERSION`). Sem `-apply`, o comando apenas valida a decifragem de todas as linhas; com `-apply`, bloqueia os registros sob `pg_advisory_xact_lock`, reencripta `driver_profiles` e os itens sigilosos de `checklist_items` em uma única transação e audita `security.field_key_rotate` em `audit_log`.
- **Limitação atual da rotação**: `apps/api/cmd/rotate-field-key/main.go` **não reencripta** `tenant_sso_config`, `tenant_budget_2fa` nem `webhook_integrations`. Se `FIELD_KEY_K1_B64` for trocada, o administrador precisa reenviar o `client_secret` do SSO (`PUT /v1/tenant/sso`), desativar e recadastrar o 2FA de orçamento (`POST /v1/ops/budget-2fa/disable` e `POST /v1/ops/budget-2fa/enroll`) e, em cada integração de webhook, girar o segredo (`POST /v1/ops/integrations/{id}/rotate-secret`) e reenviar os cabeçalhos (`PUT /v1/ops/integrations/{id}`).

## Cuidados ao restaurar ou copiar o banco para outro servidor

No ambiente local (`docker-compose.yml`), o usuário `kxfleet` é superusuário do PostgreSQL e, por isso, ignora automaticamente todas as políticas de RLS durante um `pg_restore`. Já em serviços gerenciados de PostgreSQL na nuvem (como o Cloud SQL no Google Cloud), o usuário dono do banco criado pela plataforma (`kxfleet`) **não é superusuário**.

Na publicação no Cloud SQL, a primeira restauração foi feita com o dono das tabelas sem `BYPASSRLS` e terminou com 234 erros. O que se observou:

1. A carga das linhas passou: o `pg_restore` carrega os dados antes de recriar as políticas e de ligar o isolamento.
2. A criação das chaves estrangeiras falhou. Para validar cada chave o PostgreSQL consulta as duas tabelas, e nas tabelas com `FORCE ROW LEVEL SECURITY` ele recusa a consulta com o erro `query would be affected by row-level security policy for table ...`, sugerindo `ALTER TABLE NO FORCE ROW LEVEL SECURITY`. As chaves ficaram por criar.
3. Depois da restauração, o próprio dono não enxergava as linhas das tabelas com isolamento forçado: uma contagem de `service_orders` devolveu zero com as linhas lá dentro.

Com `BYPASSRLS` no dono, a segunda restauração criou todas as chaves e o banco bateu com o de origem em restrições, índices, políticas, gatilhos e contagens de linhas.

A solução está implementada em `deploy/gcp/publicar.sh`, nas fases `papeis` e `restaurar`:

1. Antes de restaurar o dump, conecte no servidor de destino e crie (ou atualize) os três papéis de aplicação (`kxfleet_api`, `kxfleet_worker` com `BYPASSRLS` e `kxfleet_migrate` com `CREATEROLE`), pois um dump de banco (`pg_dump -Fc`) não inclui papéis globais do cluster.
2. Conceda `BYPASSRLS` ao papel dono das tabelas que executará a restauração (`ALTER ROLE kxfleet BYPASSRLS;`, em `deploy/gcp/publicar.sh`, função `fase_papeis`). Isso dispensa o dono das regras de RLS para carregar dados e validar chaves estrangeiras, sem alterar o comportamento da aplicação (que continua conectando como `kxfleet_api` via `DATABASE_URL`).
3. Execute o `pg_restore` transferindo a posse dos objetos para esse papel (`pg_restore --no-owner --role=kxfleet --clean --if-exists`, em `deploy/gcp/publicar.sh`, função `fase_restaurar`) e, ao final, confira a contagem de tabelas em `pg_tables`, de restrições de chave estrangeira em `pg_constraint` (`contype = 'f'`) e a última versão aplicada em `goose_db_version`.
