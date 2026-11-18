# 02 — Ambiente local

Como subir o HyperFleet inteiro na sua máquina, entrar com dados de demonstração e rodar os testes.
Os comandos desta página foram os usados durante o desenvolvimento, em Windows com Git Bash; em
Linux e macOS são os mesmos.

## O que instalar

| Ferramenta | Versão | Para quê |
|---|---|---|
| Go | 1.27 ou mais nova | servidor e migrações |
| Node.js | 22 | site e aplicativo |
| pnpm | 10 | gerenciador de pacotes do monorepo (o `package.json` da raiz fixa a versão) |
| Docker | qualquer recente | banco, cache e armazenamento locais; também é exigido pelos testes do servidor |
| go-task | opcional | atalhos do `Taskfile.yml` |

Para gerar código a partir do contrato são necessários ainda `oapi-codegen`, `sqlc` e Python 3; a
lista exata do que a verificação automática instala está em `.github/workflows/ci.yml`.

O `Taskfile.yml` só encurta comandos. Esta página mostra o comando de verdade e, ao lado, o atalho;
na máquina em que o projeto foi finalizado o go-task não estava instalado, então **os atalhos não
foram exercitados** — o que foi exercitado são os comandos que eles chamam.

## 1. Subir banco, cache e armazenamento

```sh
docker compose up -d          # atalho: task db:up
```

Sobe três serviços, definidos em `docker-compose.yml`:

| Serviço | Porta | Observação |
|---|---|---|
| PostgreSQL 17 | 5432 | usuário, senha e banco `kxfleet` |
| Redis 7 | 6379 | |
| RustFS (compatível com S3) | 9000 | bucket `kxfleet-dev`, criado por um contêiner auxiliar que também grava a regra de acesso pelo navegador (CORS) para `http://localhost:5173` |

## 2. Definir as variáveis de ambiente

Copie `.env.example` para `.env` e preencha. **O servidor não lê o arquivo `.env` sozinho**: ele lê
as variáveis do processo (`apps/api/internal/platform/config/config.go`). Carregue o arquivo no
terminal antes de rodar qualquer programa:

```sh
set -a; . ./.env; set +a
```

Se faltar uma variável obrigatória, o servidor para na partida e diz qual falta. A lista completa,
com o que é obrigatório, está em [referência — variáveis de ambiente](referencia/variaveis-de-ambiente.md).
Pontos que costumam dar erro:

- `JWT_PRIVATE_KEY_B64` é uma chave Ed25519 em base64. O formato mais simples é a semente de 32
  bytes: `openssl rand -base64 32`. Um arquivo PEM convertido para base64 **não** é aceito
  (`apps/api/internal/platform/auth/jwt.go` aceita semente de 32 bytes, chave de 64 bytes ou PKCS#8 DER).
- `FIELD_KEY_K1_B64` tem de decodificar para exatamente 32 bytes (`apps/api/internal/platform/auth/field.go`):
  `openssl rand -base64 32`. Guarde-a: os campos sensíveis do banco só abrem com ela.
- `WEB_ORIGIN` é o endereço do site **exatamente** como aparece no navegador. Com
  `http://localhost:5173` configurado, abrir o site por `http://127.0.0.1:5173` falha: o servidor
  recusa a origem diferente.
- `S3_ENDPOINT=http://localhost:9000`, `S3_BUCKET=kxfleet-dev` e as credenciais do RustFS que estão
  no `docker-compose.yml`.
- `DEMO_MODE=true` em desenvolvimento: nenhum e-mail é enviado (vira registro em log) e as rotas de
  demonstração ficam disponíveis.
- `RESEND_API_KEY` e `EXPO_ACCESS_TOKEN` são obrigatórias mesmo sem uso; em desenvolvimento ponha um
  texto qualquer que contenha `dummy`.
- As três `KXFLEET_*_DB_PASSWORD` são as senhas dos papéis do banco, criados pela migração
  `0006_roles_rls.sql`. As três `DATABASE_URL*` usam esses papéis; ver
  [04 — Banco de dados](04-banco-de-dados.md).

## 3. Criar as tabelas

```sh
cd apps/api
go run ./cmd/migrate up       # atalho, na raiz: task db:migrate
```

Aplica todas as migrações de `apps/api/db/migrations`. Lista em
[referência — migrações](referencia/migracoes.md).

## 4. Subir o servidor

```sh
cd apps/api
go run ./cmd/api
```

Escuta na porta 8080 (variável `PORT`). Confira com:

```sh
curl http://localhost:8080/readyz
```

A resposta lista banco, migrações, Redis e o consumidor de eventos; `"status":"ok"` quando tudo passa.

## 5. Carregar os dados de demonstração

Com o servidor **rodando** (ele precisa processar os eventos que a carga gera), em outro terminal:

```sh
cd apps/api
go run ./cmd/seed             # atalho, na raiz: task seed
```

Leva alguns minutos. Cria o parceiro de demonstração, duas empresas com frota, filiais, usuários e
um histórico de checklists. As contas, definidas em `apps/api/internal/demo/generator.go`:

| Conta | Senha | O que é |
|---|---|---|
| `admin@transnorte.demo` | `Transnorte#Demo2026` | administrador da empresa TransNorte |
| `admin@logsul.demo` | `Logsul#Demo2026` | administrador da empresa LogSul |
| `admin@hypercloud.demo` | `Hypercloud#Demo2026` | administrador do parceiro |

A carga não cria ordens de serviço, estoque, plano de preventiva nem oficinas. No ambiente de
demonstração publicado esses dados foram criados depois, pelas telas e pela API.

Para começar sem demonstração, com uma empresa de verdade, o programa é `go run ./cmd/bootstrap`
(atalho `task bootstrap`), que cria o primeiro parceiro e seu administrador. Não foi exercitado na
fase final.

## 6. Subir o site

```sh
pnpm install
pnpm --filter web dev
```

Abra `http://localhost:5173` — com `localhost`, não `127.0.0.1`. O site procura o servidor em
`http://localhost:8080` se `VITE_API_URL` não estiver definida (`apps/web/src/lib/api.ts`).

## Rodar os testes

### Servidor

```sh
cd apps/api
go vet ./...
go test ./... -count=1 -p 1 -timeout 90m
```

Os testes de aceitação sobem um PostgreSQL de verdade num contêiner (testcontainers), por isso
**precisam do Docker aberto**. Três cuidados:

- O pacote `internal/ops` sozinho leva de 9 a 15 minutos. O limite padrão do Go é 10 minutos; sem
  `-timeout` maior o teste é interrompido e parece travado.
- `-p 1` roda um pacote por vez. Em paralelo, os contêineres disputam a máquina e aparecem falhas falsas.
- Não edite arquivos Go enquanto a suíte roda na mesma pasta: o pacote seguinte compila o arquivo
  pela metade e acusa erro de compilação que não existe.

Para rodar só um teste: `go test ./internal/ops/ -count=1 -timeout 20m -run 'NomeDoTeste'`.

Dois testes do fluxo de oficina (`TestWorkshopFlowAcceptance` e `TestWorkshopLinkMigration`) falham
de vez em quando na execução completa do pacote e passam quando rodados sozinhos. A causa não foi
encontrada; ver [10 — Pendências e riscos](10-pendencias-e-riscos.md).

### Site, aplicativo e pacotes

Na raiz, os comandos valem para todos os pacotes (`package.json` da raiz):

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm check:colors     # acusa cor escrita fora dos tokens de packages/ui
```

Para um pacote só, `pnpm --filter web test`. Para um arquivo só, dentro de `apps/web`:
`npx vitest run src/caminho/do/arquivo.test.ts`.

O site tem ainda testes de navegador (Playwright) em `apps/web/e2e` e o aplicativo tem roteiros
Maestro em `apps/mobile/maestro`. **Nenhuma das duas suítes foi executada na fase final.**

### Tudo de uma vez

`task check` roda, em sequência, a verificação estática, os testes e a construção do servidor e
depois `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build`.

## Depois de mudar o contrato ou as consultas

```sh
sh packages/contracts/scripts/gen.sh     # atalho: task gen (que também roda o sqlc)
```

Regenera o servidor Go e os tipos TypeScript a partir de `packages/contracts/openapi.yaml`. Arquivos
em pastas `gen` nunca são editados à mão. Detalhes em [07 — Contrato da API](07-contrato-da-api.md).

Depois de mudar rotas, variáveis, migrações ou telas, regenere as páginas de referência desta
documentação:

```sh
python scripts/docs/gerar_referencia.py
python scripts/docs/conferir.py
```

## Particularidades do Windows

- **Fim de linha.** Com `core.autocrlf=true` o Git mostra arquivos como alterados quando só o fim
  de linha mudou. `git checkout -- <arquivo>` limpa. Os roteiros de shell têm fim de linha fixado em
  LF pelo `.gitattributes`.
- **Caminhos no Git Bash.** Argumentos que começam com `/` são convertidos para caminho do Windows.
  Para o Docker isso quebra (`/dados` vira `C:/Program Files/Git/dados`); prefixe o comando com
  `MSYS_NO_PATHCONV=1`. Não ligue essa variável para o `gcloud`, que deixa de funcionar com ela.
- **`python3`.** O script de geração chama `python3`; se a máquina só tiver `python`, crie um atalho
  com esse nome no PATH.
