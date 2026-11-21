# Ensaio de restauração do backup

Este roteiro testa a recuperação do backup automático do Cloud SQL em uma instância temporária, sem tocar na instância que atende o sistema (`kxfleet-pg`).

Para restaurar um arquivo `pg_dump_custom` do bucket (`backups/postgres/<data>/kxfleet.dump`), validar políticas de isolamento (`pg_policies`), comparar o resumo auth_digest e virar a chave em um incidente real, siga [Restaurar o Postgres](restaurar-banco.md).

## 1. Para que serve

Comprovar que o backup diário automático do Cloud SQL está íntegro, pode ser restaurado em uma instância separada e contém as tabelas principais populadas (`tenants`, `checklists` e `service_orders`), apagando a instância temporária ao final.

## 2. Quem pode rodar

Operador de infraestrutura ou desenvolvedor responsável pelo ambiente com:

- acesso ao projeto no Google Cloud (`kxfleet`, ou `gemini-enterprise-pre-venda` no ambiente atual de demonstração) com os papéis `roles/cloudsql.admin` (criar, restaurar e apagar instância Cloud SQL) e `roles/secretmanager.secretAccessor` (ler o segredo `kxfleet-database-url-migrate`);
- `gcloud` autenticado (`gcloud auth login`) e Docker Desktop aberto na máquina local.

## 3. Quanto custa

- O Cloud SQL cobra por hora de existência da instância temporária (`db-g1-small` em `southamerica-east1` com 20 GB de disco SSD): um ensaio completo dura de 10 a 20 minutos e custa **menos de US$ 0,10**.
- A cobrança começa no momento em que a instância temporária entra em criação e para assim que ela é apagada pelo script. Se o ensaio for interrompido à força e a instância temporária não for apagada, ela custará cerca de **US$ 35 por mês**.

## 4. Passo a passo

1. No Git Bash, na raiz do repositório, confira se o `gcloud` está autenticado e se há um backup concluído na instância principal:

   ```sh
   gcloud auth list
   gcloud sql backups list --instance=kxfleet-pg --project=gemini-enterprise-pre-venda --limit=5
   ```

2. Execute o script `deploy/gcp/ensaio-restauracao.sh`. Para o ambiente de demonstração publicado no projeto compartilhado, informe `PROJECT=gemini-enterprise-pre-venda` (sem a variável, o script usa o padrão `PROJECT=kxfleet` de `deploy/gcp/publicar.sh`):

   ```sh
   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/ensaio-restauracao.sh
   ```

   Por padrão (`MODE=backup`), o script cria uma instância vazia `kxfleet-pg-ensaio-<datahora>` sem backup automático e restaura nela o backup `SUCCESSFUL` mais recente de `kxfleet-pg`. Se quiser testar a clonagem direta da instância em vez da restauração do backup listado, rode com `MODE=clone`:

   ```sh
   MODE=clone PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/ensaio-restauracao.sh
   ```

3. Quando o script mostrar o código do backup mais recente e o nome da instância temporária, digite `s` e pressione Enter para confirmar a criação.
4. O script aguarda o Cloud SQL terminar a restauração, sobe um contêiner local do `cloud-sql-proxy` apontando para a instância temporária, lê a conexão administrativa do segredo `kxfleet-database-url-migrate` (sem exibi-la na tela), consulta as tabelas e apaga a instância temporária ao final.

## 5. Como saber que deu certo

O ensaio deu certo quando:

1. O script imprime as quatro linhas de contagem com números maiores que zero para `tenants`, `checklists`, `service_orders` e `goose_db_version`, e termina com a mensagem `Ensaio concluído com sucesso`.
2. Ao listar as instâncias do projeto, apenas a instância principal `kxfleet-pg` permanece ativa:

   ```sh
   gcloud sql instances list --project=gemini-enterprise-pre-venda
   ```

3. Se você precisar fazer a conferência completa de políticas e resumo de autenticação descrita na seção 3 de [Restaurar o Postgres](restaurar-banco.md) antes da remoção, anote o horário, o identificador do backup e as contagens retornadas no registro trimestral de operação.

## 6. Como desfazer

O próprio script apaga a instância temporária e o contêiner local ao terminar ou se ocorrer erro no meio da execução (`trap`). Caso a máquina desligue ou o terminal feche durante o ensaio, remova manualmente o contêiner local e a instância temporária para encerrar qualquer cobrança:

```sh
docker ps -a --filter "name=kxensaio-sql" --format "{{.Names}}" | xargs -r docker rm -f
gcloud sql instances list --project=gemini-enterprise-pre-venda --filter="name~kxfleet-pg-ensaio-" --format="value(name)"
gcloud sql instances delete <nome-da-instancia-de-ensaio> --project=gemini-enterprise-pre-venda
```
