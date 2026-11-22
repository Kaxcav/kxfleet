# 08 — Publicação e operação

Esta página diz onde o HyperFleet está publicado, como uma mudança chega lá, como operar o que está
no ar (ver registros, voltar uma versão, acessar o banco) e o que falta para chamar o ambiente de
produção. Tudo o que está aqui foi executado em 18/11/2026; o que não foi executado está marcado.

## O que está no ar hoje

Existe **um** ambiente publicado, e ele é de **demonstração**:

| Item | Valor |
|---|---|
| Endereço | `https://hyperfleet-759835246302.southamerica-east1.run.app` |
| Projeto no Google Cloud | `gemini-enterprise-pre-venda` (número 759835246302) |
| Região | `southamerica-east1` (São Paulo) |
| Versão no ar | gravação `21a4b9a` do ramo `feat/central-de-controle`, publicada pelo `deploy-gcp` em 22/11/2026 às 00:03 |
| Banco | migrações até a `0117` (as de `0110` a `0117` entraram nessa publicação) |
| Dados | cópia do banco de demonstração local, tirada em 18/11/2026 às 12:34, mais o que foi feito na demonstração desde então |
| Modo | `DEMO_MODE` ligado |

O projeto `gemini-enterprise-pre-venda` é um projeto compartilhado da empresa, que já hospedava
outras demonstrações. Foi escolhido porque era o único com cobrança ativa ao alcance da conta que
fez a publicação. Tudo o que pertence ao HyperFleet lá tem nome começando por `kxfleet-` ou é o
serviço `hyperfleet`, para ser fácil de achar e de remover.

Há um segundo endereço antigo, `https://kxfleet.web.app`, no projeto Firebase `kxfleet`. Ele serve
uma versão do site de 14/11/2026 que funciona sem servidor, com dados embutidos, e **não** é a
versão atual. O projeto `kxfleet` não tem cobrança ativa, por isso lá só o Firebase Hosting funciona.
Ver “Pendências desta publicação”, no fim.

## Como o ambiente é montado

```
navegador ──HTTPS──► Cloud Run: serviço "hyperfleet" (1 instância, sempre ligada)
                       ├─ web   Caddy: entrega o site e encaminha /v1/* para a API   porta 8080
                       ├─ api   servidor Go                                          porta 8081
                       ├─ redis cache em memória (sessões, limites, avisos ao vivo)  porta 6379
                       └─ sql   ponte do Cloud SQL (cloud-sql-proxy)                 porta 5432
                                   │
                                   ▼
                       Cloud SQL "kxfleet-pg" (PostgreSQL 17)

navegador ──link assinado──► Cloud Storage "kxfleet-arquivos-759835246302" (fotos, assinaturas, notas)
api       ──chave HMAC────►  (mesmo bucket, pelo protocolo compatível com S3)
```

Os quatro contêineres rodam dentro do mesmo serviço e se falam por `127.0.0.1`. A receita está em
`deploy/gcp/service.tpl.yaml`.

### Por que site e API ficam no mesmo endereço

Duas coisas do código obrigam a isso, e vale saber antes de tentar separar:

1. **O cookie de sessão.** O login do site grava o cookie `kx_session` com `SameSite=Lax` e sem
   domínio (vale só para o host que o criou); ver `apps/api/internal/identity/auth_service.go` e
   `apps/api/internal/platform/auth/session.go`. Se o site estiver num endereço e a API em outro de
   domínio diferente, o navegador não manda o cookie e ninguém fica logado.
2. **A conexão ao vivo.** O site mantém uma conexão de eventos (SSE) com `/v1/stream`
   (`apps/web/src/lib/sse.ts`). O encaminhamento do Firebase Hosting para o Cloud Run não sustenta
   esse tipo de conexão e, além disso, só repassa um cookie chamado `__session`.

Por isso o Caddy fica na frente: ele entrega os arquivos do site e repassa `/v1/*`, `/healthz` e
`/readyz` para a API, tudo no mesmo host (`deploy/gcp/Caddyfile`). Para separar site e API no
futuro, os dois precisam estar sob o mesmo domínio registrado (por exemplo `app.` e `api.` de um
domínio próprio); foi para esse desenho que o cookie foi pensado.

### O que cada peça guarda

| Peça | O que guarda | O que se perde se ela reiniciar |
|---|---|---|
| Cloud SQL | todos os dados do sistema | nada (disco persistente, backup diário do Google) |
| Bucket | fotos, assinaturas, notas fiscais, logos e o backup diário gerado pela API | nada |
| Redis (contêiner) | sessões de login, contadores de limite de pedidos e de tentativas de senha, cache de painéis, canal dos avisos ao vivo | **as sessões**: todo mundo precisa entrar de novo |

O Redis roda em memória dentro do próprio serviço. Como cada publicação cria uma instância nova,
**toda publicação desloga quem estiver usando**. A fila de eventos do sistema não fica no Redis: fica
no banco, por isso não se perde (confira em `apps/api/internal/metrics/readyz.go`, que vigia o
cursor do consumidor).

Por causa do Redis interno o serviço roda com exatamente uma instância (mínimo 1, máximo 1). Subir
para mais de uma instância exige antes um Redis fora do serviço (por exemplo o Memorystore) e a
variável `API_INSTANCES` ajustada.

### O que `DEMO_MODE` muda

Conferido no código, o modo de demonstração faz duas coisas:

- nenhum e-mail é enviado: o remetente vira um registro em log (`apps/api/internal/notifications/email.go`);
- as operações `/v1/demo/seed` e `/v1/demo/live` passam a responder para o administrador do parceiro
  (`apps/api/internal/demo/api.go`).

O campo também é repassado às configurações de identidade e de cadastros, mas nenhum código fora
dos testes o lê nesses dois pacotes.

## Como uma mudança é publicada

### Pelo GitHub (o caminho normal)

O arquivo `.github/workflows/deploy-gcp.yml` publica sozinho a cada envio (push) para os ramos
`main` ou `feat/central-de-controle` que altere `apps/api`, `apps/web`, `packages`, `deploy/gcp`,
os arquivos do pnpm ou o próprio arquivo de automação. Envio que só mexe em `docs/` ou `scripts/`
não publica.

O que a automação faz, em ordem:

1. entra no Google Cloud por identidade federada — não há chave guardada no GitHub;
2. constrói o site com o endereço público embutido (`VITE_API_URL` é lida na construção);
3. constrói e envia as duas imagens (API e site) para o Artifact Registry;
4. aplica as migrações do banco (`go run ./cmd/migrate up`, pela ponte do Cloud SQL);
5. publica a nova versão do serviço (`gcloud run services replace`);
6. espera `/readyz` responder 200.

Leva perto de 8 minutos. As variáveis que ela usa ficam no repositório do GitHub, em
Settings → Secrets and variables → Actions → Variables: `GCP_PROJECT`, `GCP_PROJECT_NUMBER`,
`GCP_REGION`, `GCP_SERVICE`, `GCP_WIF_PROVIDER` e `GCP_DEPLOY_SA`. Se alguma faltar, a automação
avisa e não publica.

A identidade federada só aceita o repositório `Kaxcav/kxfleet` e assume a conta de serviço
`kxfleet-deploy`, que tem o mínimo: publicar no Cloud Run, enviar imagens, conectar no Cloud SQL e
ler os quatro segredos que a migração usa. **Se o repositório mudar de dono ou de nome, a condição
da identidade federada precisa ser refeita** (fase `cicd` do roteiro, com `GITHUB_REPO` apontando
para o novo nome).

Os arquivos `.github/workflows/deploy-api.yml` e `.github/workflows/deploy-web.yml` são de um
desenho anterior de hospedagem (outro provedor para a API e outro para o site). Continuam no
repositório e não fazem nada enquanto os segredos deles não existirem. Não foram usados.

### À mão (para montar um ambiente novo ou consertar um)

O roteiro `deploy/gcp/publicar.sh` tem uma fase para cada parte, e pode ser repetido sem estragar o
que já existe:

```sh
PROJECT=<projeto> sh deploy/gcp/publicar.sh <fase>
```

| Fase | O que faz |
|---|---|
| `base` | liga os serviços do Google, cria o repositório de imagens e a conta de serviço `kxfleet-run` |
| `banco` | cria a instância Cloud SQL, o banco `kxfleet` e o usuário dono |
| `papeis` | cria os três papéis da aplicação e dá ao dono a dispensa das regras de isolamento |
| `restaurar` | carrega um arquivo de banco (`.demo-local/nuvem/kxfleet-demo.dump`) na instância |
| `bucket` | cria o bucket, a regra de acesso pelo navegador (CORS) e a chave HMAC |
| `arquivos` | copia os arquivos do armazenamento local para o bucket |
| `segredos` | grava os segredos no Secret Manager |
| `imagens` | constrói e envia as imagens |
| `servico` | publica o serviço e o torna público |
| `conferir` | consulta os endereços de saúde |
| `cicd` | cria a identidade federada do GitHub e grava as variáveis do repositório |

Pré-requisitos: `gcloud auth login` feito, Docker aberto, e os segredos locais em
`.demo-local/env.sh`. As senhas novas do banco são geradas uma vez em `.demo-local/nuvem/senhas.sh`.
A pasta `.demo-local/` não vai para o Git: **quem montou o ambiente tem esses arquivos na máquina;
quem chegar depois lê os valores no Secret Manager.**

O roteiro foi escrito e usado no Git Bash do Windows. Três cuidados que custaram tempo:

- `MSYS_NO_PATHCONV=1` é necessário para o Docker e **quebra** o `gcloud`; o roteiro liga a variável
  só nas chamadas do Docker.
- Não edite o roteiro enquanto ele roda: o shell lê o arquivo aos poucos e passa a executar o trecho novo.
- No Windows o `gcloud` devolve linhas terminadas em `\r`; ao guardar uma saída em variável, limpe com `tr -d '\r'`.

## Onde ficam os segredos

Todos no Secret Manager do projeto, com nomes `kxfleet-*`. Nenhum está no repositório nem no GitHub.

| Segredo | Para que serve |
|---|---|
| `kxfleet-database-url`, `kxfleet-database-url-worker`, `kxfleet-database-url-migrate` | endereços do banco para os três usos (ver [04 — Banco de dados](04-banco-de-dados.md)) |
| `kxfleet-pg-password-api`, `kxfleet-pg-password-worker`, `kxfleet-pg-password-migrate` | senhas dos papéis; o comando de migração as exige |
| `kxfleet-s3-access-key`, `kxfleet-s3-secret-key` | chave HMAC do bucket |
| `kxfleet-session-secret` | assina o cookie de sessão |
| `kxfleet-jwt-private-key` | assina o token do aplicativo de celular |
| `kxfleet-field-key-k1` | cifra os campos sensíveis do banco |
| `kxfleet-resend-api-key`, `kxfleet-expo-access-token` | envio de e-mail e de aviso no celular; hoje com valor de preenchimento, porque nenhum dos dois está contratado |

**A chave `kxfleet-field-key-k1` não pode ser perdida nem trocada sem o procedimento de troca**: os
campos cifrados do banco só abrem com ela. O valor publicado é o mesmo da demonstração local, porque
o banco foi copiado de lá. O procedimento está em `docs/runbooks/rotacionar-chaves.md`.

A lista completa das variáveis que o servidor lê está em
[referência — variáveis de ambiente](referencia/variaveis-de-ambiente.md).

## Operar o que está no ar

Os comandos abaixo usam o `gcloud` já autenticado. Para encurtar:

```sh
P=gemini-enterprise-pre-venda
R=southamerica-east1
```

### Está no ar?

```sh
curl -s https://hyperfleet-759835246302.southamerica-east1.run.app/readyz
```

A resposta lista quatro verificações — banco, migrações, Redis e o consumidor de eventos — e
`"status":"ok"` quando todas passam. O caminho `/healthz` existe na API e responde na máquina
local, mas neste ambiente responde 404 quando chamado de fora (observado na publicação; o pedido
não chega ao contêiner). Use `/readyz`.

### Ver os registros

```sh
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="hyperfleet" AND labels.container_name="api"' \
  --project=$P --freshness=1h --limit=100 --format="value(textPayload)"
```

Troque `api` por `web`, `redis` ou `sql` para ver os outros contêineres. Cada pedido HTTP gera uma
linha com método, caminho, código de resposta e duração; erros internos saem com a palavra `ERROR`.

### Voltar para a versão anterior

```sh
gcloud run revisions list --service=hyperfleet --project=$P --region=$R
gcloud run services update-traffic hyperfleet --project=$P --region=$R --to-revisions=<revisão>=100
```

Isto volta o **código**. Se a versão nova aplicou uma migração, o banco continua no formato novo;
voltar o banco é restaurar um backup. Este procedimento não foi exercitado.

### Acessar o banco

A instância não aceita conexão direta de fora. Abra a ponte na sua máquina e conecte por ela:

```sh
docker run --rm -p 5433:5432 gcr.io/cloud-sql-connectors/cloud-sql-proxy:latest \
  --address=0.0.0.0 --port=5432 --token="$(gcloud auth print-access-token)" $P:$R:kxfleet-pg
# em outro terminal: psql com host localhost, porta 5433, usuário kxfleet, banco kxfleet
```

A senha do usuário `kxfleet` é a que está dentro do segredo `kxfleet-database-url-migrate`. Esse
usuário é o dono das tabelas e tem dispensa das regras de isolamento: enxerga os dados de todas as
empresas. Use com o cuidado que isso pede.

### Conferir o armazenamento de arquivos

```sh
cd apps/api
S3_ENDPOINT=https://storage.googleapis.com S3_BUCKET=kxfleet-arquivos-759835246302 \
S3_ACCESS_KEY=<do segredo> S3_SECRET_KEY=<do segredo> go run ./cmd/s3check
```

O programa grava, confere, lê, gera link de leitura e de envio e apaga um arquivo de teste. Existe
porque o Cloud Storage, falando o protocolo do S3, recusa assinaturas que a biblioteca da Amazon
gera por padrão; o ajuste está em `apps/api/internal/platform/s3/compat.go`. Se um dia a biblioteca
for atualizada e o envio de arquivos parar, comece por aqui.

### Backups

Há dois, independentes:

- o backup automático do Cloud SQL, diário (janela às 06:00 UTC, configurada na criação da instância);
- um arquivo diário gerado pela própria API e gravado no bucket em `backups/postgres/<data>/kxfleet.dump`
  (`apps/api/internal/metrics/tickers.go`). Roda uma vez ao iniciar e depois a cada 24 horas.

Restaurar um backup está descrito em `docs/runbooks/restaurar-banco.md`. Para ensaiar a volta do
backup automático do Cloud SQL em uma instância temporária sem tocar no banco principal, use o
roteiro [ensaio de restauração do backup](../runbooks/ensaio-restauracao.md) e o script
`deploy/gcp/ensaio-restauracao.sh`. **Nenhuma restauração a partir de backup foi testada neste
ambiente**; o que foi testado foi carregar o banco a partir de um arquivo local (fase `restaurar`).

### Roteiros de incidente e de ativação

A pasta `docs/runbooks/` tem os cinco roteiros de incidente originais (consumidor travado, reenviar
notificações, recriar a demonstração, restaurar o banco, trocar chaves) — escritos para o desenho de
hospedagem anterior, cuja lógica vale traduzindo os comandos de plataforma para o Google Cloud — e
cinco roteiros prontos para o que depende de conta externa ou gera custo no Google Cloud:

- [Ensaio de restauração do backup](../runbooks/ensaio-restauracao.md) (`deploy/gcp/ensaio-restauracao.sh`): cria instância temporária do Cloud SQL a partir do backup mais recente, confere contagens de `tenants`, `checklists` e `service_orders` e apaga a instância de teste.
- [Alerta de queda e monitoramento](../runbooks/alerta-queda.md) (`deploy/gcp/alerta-queda.sh`): cria verificação de disponibilidade em `/readyz` e política de alerta por e-mail no Google Cloud Monitoring, e explica como ligar `SENTRY_DSN` e `VITE_SENTRY_DSN`.
- [Login único com a Microsoft](../runbooks/login-microsoft.md): passo a passo para o administrador de TI registrar o aplicativo no Microsoft Entra ID, configurar endereço de retorno, segredo e grupos, e ativar em `/configuracoes/sso`.
- [Avisos no celular](../runbooks/avisos-no-celular.md): configuração do projeto EAS, credenciais nativas de push, `EXPO_ACCESS_TOKEN` e teste do registro em `POST /v1/devices`.
- [Envio de e-mail](../runbooks/envio-de-email.md): contratação do Resend, verificação do domínio, `RESEND_API_KEY`, desligamento de `DEMO_MODE` e teste de convite e redefinição de senha.

## Quanto custa

Estimativa feita de cabeça com a tabela de preços, **não conferida na fatura**: perto de 230 dólares
por mês se nada for mexido. A maior parte vem do Cloud Run: quatro contêineres com 1 CPU cada,
sempre ligados e com a CPU sempre alocada (necessário porque as tarefas de fundo rodam dentro da
API). O banco no menor tamanho responde por algumas dezenas de dólares.

O caminho para reduzir sem mudar o desenho é baixar a CPU dos contêineres `web`, `redis` e `sql`
em `deploy/gcp/service.tpl.yaml`. Não foi testado com menos de 1, e os mínimos que a plataforma
aceita com a CPU sempre alocada não foram conferidos.

## Desmontar o ambiente

Se a demonstração não for mais necessária, isto remove tudo o que o HyperFleet criou no projeto:

```sh
gcloud run services delete hyperfleet --project=$P --region=$R
gcloud sql instances delete kxfleet-pg --project=$P
gcloud storage rm -r gs://kxfleet-arquivos-759835246302
gcloud artifacts repositories delete kxfleet --project=$P --location=$R
for s in $(gcloud secrets list --project=$P --filter="name~kxfleet-" --format="value(name)"); do gcloud secrets delete $s --project=$P --quiet; done
gcloud iam workload-identity-pools delete kxfleet-github --project=$P --location=global
gcloud iam service-accounts delete kxfleet-run@$P.iam.gserviceaccount.com --project=$P
gcloud iam service-accounts delete kxfleet-deploy@$P.iam.gserviceaccount.com --project=$P
```

Apagar a instância do banco e o bucket **apaga os dados sem volta**. Estes comandos não foram
executados. A publicação também ligou no projeto três serviços que estavam desligados (Cloud SQL
Admin, IAM e Security Token Service); desligá-los é opcional e pode afetar outros usos do projeto.

## Pendências desta publicação

O ambiente serve para demonstrar. Para atender um cliente de verdade falta o que segue; cada item
foi verificado como ausente, não é suposição.

| Falta | Por que importa |
|---|---|
| Projeto próprio no Google Cloud, com cobrança | hoje o sistema divide um projeto de demonstrações da empresa |
| Domínio próprio | o endereço atual é o padrão do Cloud Run; com domínio próprio dá para separar site e API |
| Desligar `DEMO_MODE` e criar a primeira empresa com `go run ./cmd/bootstrap` | o banco atual é de demonstração, com senhas conhecidas |
| Domínio de e-mail verificado e chave de envio | nenhum e-mail sai: convites, redefinição de senha e avisos só aparecem em log. O remetente `noreply@hyperfleet.app` é só um texto no código (`apps/api/internal/notifications/settings.go`); o domínio não foi registrado. Roteiro: [envio de e-mail](../runbooks/envio-de-email.md) |
| Redis fora do serviço | hoje toda publicação desloga os usuários e o serviço não pode ter mais de uma instância |
| Cabeçalho de política de conteúdo (CSP) | o Caddy envia só os cabeçalhos básicos de segurança; a política completa que existia para o desenho anterior (`apps/web/public/_headers`) não é aplicada |
| Monitoramento e alerta | `SENTRY_DSN` está vazio; não há alerta se o serviço cair. Roteiro: [alerta de queda e monitoramento](../runbooks/alerta-queda.md) |
| Teste de restauração de backup | os backups existem, a volta nunca foi ensaiada. Roteiro: [ensaio de restauração do backup](../runbooks/ensaio-restauracao.md) |
| Decidir o destino de `https://kxfleet.web.app` | serve uma versão antiga e deixa baixar, por endereço direto, os documentos de proposta que estão em `apps/web/public/` |
| Aplicativo de celular apontando para este endereço | o aplicativo não foi construído nem testado contra este ambiente; para ativar os avisos push, veja [avisos no celular](../runbooks/avisos-no-celular.md) |
| Login único com a Microsoft (Entra ID) | o código existe, mas ainda não foi ligado ao diretório de um cliente. Roteiro: [login único com a Microsoft](../runbooks/login-microsoft.md) |
