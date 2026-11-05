# Restaurar o Postgres

Use este procedimento para recuperar um dump `pg_dump_custom` em um banco **novo e vazio**. Nunca restaure diretamente sobre o banco de produção. O backup diário está em `backups/postgres/yyyy-mm-dd/kxfleet.dump`; o dia da chave é UTC.

O fallback `kxfleet_metadata_json_v1` contém somente catálogo e estimativas de linhas (`restorable=false`). Ele serve para diagnóstico, **não para restauração**. Se o `pg_dump` estiver ausente e somente esse JSON existir, use o snapshot do Railway ou um dump custom anterior e trate a instalação de `postgresql-client` como incidente de backup.

## 1. Preparar e escolher o backup

1. Declare uma janela de manutenção, interrompa o injetor e impeça novas escritas. Preserve o banco atual, mesmo que esteja degradado.
2. Instale o cliente PostgreSQL 17 e AWS CLI em uma estação segura. Carregue as credenciais R2 no ambiente sem imprimi-las:

   ```bash
   export S3_ENDPOINT='https://<accountid>.r2.cloudflarestorage.com'
   export S3_BUCKET='kxfleet-demo'
   export AWS_ACCESS_KEY_ID='<token-r2>'
   export AWS_SECRET_ACCESS_KEY='<segredo-r2>'
   export BACKUP_DATE='2026-11-05'
   export DUMP="$PWD/kxfleet-$BACKUP_DATE.dump"
   ```

3. Liste e escolha o artefato. Se o banco estiver acessível, confira também a auditoria de sucesso e o formato:

   ```bash
   aws --endpoint-url "$S3_ENDPOINT" s3 ls "s3://$S3_BUCKET/backups/postgres/" --recursive
   psql "$DATABASE_URL_MIGRATE" --set ON_ERROR_STOP=1 -c \
     "select created_at, diff from audit_log where action = 'metrics.pg_dump_r2' order by created_at desc limit 10;"
   ```

4. Baixe, restrinja permissões e valide integridade/formato:

   ```bash
   aws --endpoint-url "$S3_ENDPOINT" s3 cp \
     "s3://$S3_BUCKET/backups/postgres/$BACKUP_DATE/kxfleet.dump" "$DUMP"
   chmod 600 "$DUMP"
   sha256sum "$DUMP"
   pg_restore --list "$DUMP" >/dev/null
   ```

   Não prossiga se `pg_restore --list` falhar. Um JSON de metadados não deve ser passado ao `pg_restore`. Guarde o SHA-256 e o tamanho no registro do incidente.

## 2. Restaurar em banco vazio

1. Crie um Postgres 17 descartável ou um banco novo no serviço de recuperação. O exemplo local usa containers isolados e credenciais exclusivamente de teste:

   ```bash
   export MSYS_NO_PATHCONV=1  # necessário no Git Bash para preservar /tmp no container
   docker run --rm -d --name kxfleet-restore-check \
     -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD='<senha-local-de-teste>' \
     -e POSTGRES_DB=kxfleet_restore -p 127.0.0.1::5432 postgres:17
   docker port kxfleet-restore-check 5432/tcp
   export RESTORE_DATABASE_URL='postgres://postgres:<senha-local-de-teste>@localhost:<porta>/kxfleet_restore?sslmode=disable'
   ```

2. Confirme que o destino é realmente novo. Em um banco recém-criado, tabelas de domínio não devem existir:

   ```bash
   psql "$RESTORE_DATABASE_URL" --set ON_ERROR_STOP=1 -c \
     "select count(*) from pg_tables where schemaname = 'public' and tablename in ('tenants','users','checklists');"
   ```

   O resultado esperado é `0`. Se não for, pare e provisione outro banco; não use `--clean` para transformar este procedimento em uma restauração destrutiva.

3. Execute e meça a restauração. `--single-transaction` garante rollback completo em erro; por isso não combine com `--jobs`:

   ```bash
   docker cp "$DUMP" kxfleet-restore-check:/tmp/kxfleet.dump
   time docker exec kxfleet-restore-check pg_restore \
     --dbname "postgres://postgres:<senha-local-de-teste>@localhost:5432/kxfleet_restore" \
     --exit-on-error --single-transaction --no-owner --no-privileges /tmp/kxfleet.dump
   ```

   Em uma estação com o cliente instalado e sem Git Bash, a forma equivalente é:

   ```bash
   time pg_restore --dbname "$RESTORE_DATABASE_URL" \
     --exit-on-error --single-transaction --no-owner --no-privileges "$DUMP"
   ```

## 3. Verificar antes de liberar

1. Execute no banco de origem, se disponível, e no restaurado. Compare migrations, contagens e políticas:

   ```sql
   select max(version_id) as migration from goose_db_version where is_applied;
   select count(*) as tenants from tenants;
   select count(*) as users from users;
   select count(*) as memberships from memberships;
   select count(*) as checklists from checklists;
   select count(*) as audit_log from audit_log;
   select count(*) as rls_policies from pg_policies where schemaname = 'public';
   select md5(string_agg(id::text || ':' || auth::text, ',' order by id)) as auth_digest from users;
   ```

2. A maior migration deve ser a embutida na imagem que será executada (atualmente 10), as contagens devem coincidir com o manifesto da origem e `auth_digest` deve ser igual. Diferenças legítimas de escrita após o backup precisam ser explicadas pelo RPO diário.
3. Rode `cmd/migrate status` com `DATABASE_URL_MIGRATE` apontando para o restaurado. Não execute `down`.
4. Suba uma API de validação contra o banco restaurado e confirme `GET /readyz` 200, login de uma conta de teste, `/v1/today` e um checklist com fotos. As sessões web em Redis e refresh tokens anteriores podem exigir novo login conforme o ponto de recuperação.
5. Somente após essas verificações, altere as três URLs de banco da API para o restaurado e faça o cutover. Mantenha o banco anterior desligado e preservado por pelo menos 24 h. Não apague volumes automaticamente.
6. Para reverter um cutover antes de novas escritas, restaure as URLs anteriores e reinicie a API. Depois de novas escritas, não retorne ao banco antigo sem um plano de reconciliação.

## Registro de restauração verificada

Execução local real, em dois containers Postgres 17 separados, com dados sintéticos e migrations 0001–0010. O destino começou sem schema; não houve acesso a bancos do projeto, R2 ou produção.

| Campo | Resultado |
|---|---|
| Concluída em | 2026-11-05T22:56:40Z |
| Formato | `pg_dump_custom`, validado por `pg_restore --list` |
| SHA-256 | `3056c8e4aedc6046dd1854bfce2ea83683c8ff35fa1617489576a03dd92d7aab` |
| Tempo de `pg_dump` | 1.283 ms |
| Tempo de `pg_restore` | 2.169 ms, com `--single-transaction --exit-on-error` |
| Dados conferidos | 1 tenant, 1 usuário, 1 membership, 1 item de auditoria nos dois bancos |
| Schema/RLS | migration 10 e 32 políticas RLS nos dois bancos |
| Autenticação serializada | `auth_digest=0942cbbcc5b0db837a27c602a3a1310c` nos dois bancos |
| Resultado | **Aprovado**; containers e dump temporário removidos |

Este ensaio prova o caminho de restauração, não estabelece RTO para o volume full-scale. Repita o procedimento trimestralmente com um dump representativo e anexe data, chave R2, SHA-256, versões, contagens, tempos e executor ao registro do incidente.
