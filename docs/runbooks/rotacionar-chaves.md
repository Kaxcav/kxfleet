# Rotacionar chaves e segredos

Cubra `JWT_PRIVATE_KEY_B64`, `FIELD_KEY_K1_B64`/`FIELD_KEY_VERSION` e `SESSION_SECRET` em uma janela agendada. Faça backup e tenha o runbook de restauração disponível. Gere segredos em uma estação segura, nunca em logs, issues ou histórico do shell.

Os três segredos têm efeitos diferentes:

- JWT: access tokens mobile antigos deixam de valer; refresh tokens opacos continuam e emitem access tokens com a nova chave.
- Campo: trocar a chave sem reencriptar `driver_profiles` (CNH e documento), `checklist_items` (respostas sigilosas do cofre LGPD), `tenant_sso_config` (segredo do login único), `tenant_budget_2fa` (segredo do segundo fator de orçamentos) e `webhook_integrations` (segredo de assinatura e cabeçalhos das integrações) torna esses dados ilegíveis. A versão gravada na linha (`key_version`) precisa mudar junto.
- Sessão: cookies web assinados com o HMAC anterior deixam de valer; usuários farão login novamente. JWT mobile não é afetado.

## 1. Rotacionar a chave de campos com `key_version`

A variável `FIELD_KEY_K1_B64` mantém esse nome por compatibilidade, mas contém a chave **atual**. `FIELD_KEY_VERSION` informa a versão gravada nas novas escritas (`k1` é o default). O comando `cmd/rotate-field-key` usa `DATABASE_URL_MIGRATE`, valida AES-256-GCM e o AAD canônico de cada tabela sem escrever por padrão e só altera dados com `-apply`.

### Preparar

1. Congele escritas e escale a API para zero. O lock do comando coordena rotações concorrentes, mas não impede writes da API; a pausa é obrigatória.
2. Inventarie somente metadados nas cinco tabelas cifradas, nunca o conteúdo cifrado:

   ```bash
   psql "$DATABASE_URL_MIGRATE" --set ON_ERROR_STOP=1 <<'SQL'
   select 'driver_profiles' as tabela, key_version, count(*) from driver_profiles group by key_version
   union all
   select 'checklist_items', key_version, count(*) from checklist_items where confidential = true group by key_version
   union all
   select 'tenant_sso_config', key_version, count(*) from tenant_sso_config group by key_version
   union all
   select 'tenant_budget_2fa', key_version, count(*) from tenant_budget_2fa group by key_version
   union all
   select 'webhook_integrations', key_version, count(*) from webhook_integrations group by key_version
   order by 1, 2;
   SQL
   ```

3. Recupere a chave atual do cofre para `OLD_FIELD_KEY_B64`. Gere a nova sem exibi-la:

   ```bash
   export OLD_FIELD_KEY_B64='<chave-atual-do-cofre>'
   export NEW_FIELD_KEY_B64="$(openssl rand 32 | openssl base64 -A)"
   export OLD_KEY_VERSION='k1'
   export NEW_KEY_VERSION='k2'
   export DATABASE_URL_MIGRATE='<url-admin-do-banco>'
   ```

   Ajuste as versões em rotações seguintes. As duas chaves precisam decodificar para 32 bytes e ser diferentes.

### Validar e aplicar

1. Rode o dry-run no diretório `apps/api`:

   ```bash
   go run ./cmd/rotate-field-key
   ```

   O comando decifra e confere o AAD de todos os campos da versão antiga nas cinco tabelas (`driver_profiles`, `checklist_items` sigilosos, `tenant_sso_config`, `tenant_budget_2fa` e `webhook_integrations`) e termina sem commit. Sucesso deve terminar com `validação concluída sem escrita: profiles=... items=... sso=... budget_2fa=... integrations=... key_version=...`. Qualquer erro de chave, cifra ou AAD aborta a operação.

2. Confirme que nada mudou e execute a rotação:

   ```bash
   go run ./cmd/rotate-field-key -apply
   ```

   Todas as linhas das cinco tabelas são bloqueadas sob `pg_advisory_xact_lock` e atualizadas em uma única transação. Uma falha de decifragem, update, auditoria ou commit desfaz tudo, sem deixar linha pela metade. O comando grava `security.field_key_rotate` em `audit_log` com origem, destino e as contagens (`profiles`, `checklist_items`, `sso_configs`, `budget_2fa` e `webhook_integrations`), sem PII.

3. Confira o resultado antes de liberar a API:

   ```bash
   psql "$DATABASE_URL_MIGRATE" --set ON_ERROR_STOP=1 <<'SQL'
   select 'driver_profiles' as tabela, key_version, count(*) from driver_profiles group by key_version
   union all
   select 'checklist_items', key_version, count(*) from checklist_items where confidential = true group by key_version
   union all
   select 'tenant_sso_config', key_version, count(*) from tenant_sso_config group by key_version
   union all
   select 'tenant_budget_2fa', key_version, count(*) from tenant_budget_2fa group by key_version
   union all
   select 'webhook_integrations', key_version, count(*) from webhook_integrations group by key_version
   order by 1, 2;
   select action, target_type, diff from audit_log
   where action = 'security.field_key_rotate' order by created_at desc limit 1;
   SQL
   ```

   Não deve restar linha na versão antiga em nenhuma das cinco tabelas. Se houver outras versões preexistentes, pare e planeje uma rotação para cada uma; não tente decifrá-las com a mesma chave.

4. Atualize o segredo da chave de campo (`FIELD_KEY_K1_B64`) para o valor de `NEW_FIELD_KEY_B64` e `FIELD_KEY_VERSION` para `k2`. Suba todas as instâncias com esses dois valores **no mesmo deploy** e confira `/readyz`. Não faça rolling deploy com versões/chaves divergentes.
5. Crie/atualize um perfil de motorista de teste (ou valide a revelação de um item sigiloso e o envio de teste de uma integração) e confirme que a nova escrita usa `k2`. Faça logout do usuário de teste e remova qualquer dado sintético pelo fluxo autorizado.
6. Guarde a chave antiga no cofre durante a janela de rollback. Depois da validação e de um backup novo comprovadamente restaurável, destrua cópias temporárias e retire a antiga conforme a política de retenção do cofre.

### Rollback da rotação de campo

- Antes do commit: nada precisa ser feito; a transação reverte.
- Depois do commit e antes de novas escritas: se for indispensável voltar à API antiga, execute a rotação inversa (`OLD_KEY_VERSION=k2`, `NEW_KEY_VERSION=k1`, com as chaves correspondentes), valide e só então restaure a configuração antiga.
- Se a chave antiga vazou, não faça rollback para ela. Corrija a configuração nova e trate a revogação de sessões/tokens separadamente.

## 2. Rotacionar `JWT_PRIVATE_KEY_B64`

1. Gere uma seed Ed25519 de 32 bytes (formato aceito pelo `auth.NewJWTSigner`):

   ```bash
   NEW_JWT_PRIVATE_KEY_B64="$(openssl rand 32 | openssl base64 -A)"
   ```

2. Armazene o valor no cofre de segredos e faça deploy de **todas** as instâncias com a nova chave. Não existe keyring/`kid`: após o deploy, access tokens antigos são rejeitados imediatamente.
3. Verifique login mobile e `POST /v1/auth/refresh` com um refresh token válido. O app deve renovar o access token automaticamente e sincronizar. Teste também login web; ele deve continuar funcionando se `SESSION_SECRET` não mudou.
4. Em incidente com comprometimento da chave, revogue também as famílias de refresh para impedir emissão de novos tokens. Isso obriga login mobile novamente e não deve ser feito em rotação rotineira:

   ```sql
   begin;
   update refresh_tokens set revoked_at = now() where revoked_at is null;
   insert into audit_log (action, target_type, diff)
   values ('security.refresh_revoke_all', 'auth', '{"reason":"jwt_key_compromise"}');
   commit;
   ```

5. Se a chave antiga não estiver comprometida e houver falha operacional, restaure-a temporariamente em todas as instâncias enquanto corrige o deploy. Não alterne chaves entre instâncias.

## 3. Rotacionar `SESSION_SECRET`

1. Avise que todos os usuários web serão desconectados. Gere um segredo aleatório:

   ```bash
   NEW_SESSION_SECRET="$(openssl rand 32 | openssl base64 -A)"
   ```

2. Atualize o segredo em todas as instâncias no mesmo deploy. Cookies antigos falham na verificação HMAC-SHA256; as entradas antigas no Redis não são reutilizadas.
3. Confirme `/readyz`, login web, `GET /v1/bootstrap` e uma mutação com `X-CSRF-Token`. O CSRF vem da sessão nova; não reutilize tokens de sessões anteriores.
4. Não execute os comandos FLUSHDB e FLUSHALL do Redis: isso também apagaria cache, rate limits e dados operacionais. As sessões antigas expiram pelo TTL do Redis.
5. Em comprometimento, não restaure o segredo antigo. Em falha operacional sem incidente, reverta todas as instâncias ao mesmo tempo e repita a validação.

## Evidência mínima

Registre no incidente: data/executor, versões de chave (nunca os valores), quantidade de registros rotacionados por tabela, IDs do deploy, testes de login/refresh/CSRF, auditorias e horário em que a chave antiga foi descartada do cofre.
