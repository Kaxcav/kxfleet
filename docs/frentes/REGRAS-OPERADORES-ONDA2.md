# Regras comuns para quem constrói a onda 2 (manutenção, suprimentos, robôs, configurações)

Vale para toda frente desta onda. A frente recebe à parte o escopo, a pasta de trabalho e os
arquivos que são dela.

## Produto

- O kxfleet substitui a plataforma que os colaboradores usavam. Regra: **mesmo funcionamento
  primeiro**. Onde a referência traz um rótulo **literal**, use-o como está.
- A plataforma anterior **não está mais acessível**. Tudo o que se sabe está em
  `docs/referencia/` (leia `FONTES-E-LIMITES.md`) e nos levantamentos em `docs/referencia/lacunas/`.
  Não tente abrir nenhum site. O que não está na evidência é decisão do kxfleet: escolha o mais
  simples que funcione de verdade, e registre no relatório como decisão sua.
- **Nada falso.** Sem dado de exemplo que pareça real, sem botão sem efeito, sem número calculado
  com constante, sem controle que salva e ninguém lê. Função que não deu para fazer inteira não
  aparece na tela.
- Textos de tela em português do Brasil, simples, sem jargão técnico, sem citar o nome de outra
  plataforma. O item de formulário chama-se "questão". Ação difícil de desfazer pede confirmação
  (`apps/web/src/features/shared/confirm-dialog.tsx`).
- Toda consulta de tela tem estado de carregando, vazio e erro. Acessível por teclado.

## Servidor (`apps/api`)

- As rotas desta onda ficam em `/v1/ops`, fora do `openapi.yaml`, no padrão das vizinhas
  (`internal/ops/handlers.go`). **Não edite `handlers.go`, `ops.go` de outra área, nem
  `packages/contracts`.** Registre as suas rotas no arquivo `internal/ops/routes_<área>.go` que
  já existe para a sua frente, e ponha o seu código em arquivos novos `internal/ops/<área>_*.go`.
- Erro: `{"error":"mensagem em português simples"}`. 404 para id de outra empresa.
- Quem pode: `internal/ops/roleguard.go` (consulta só lê; gestor opera; `/setup/**` e
  `/integrations/**` só administrador grava). Módulo ligado/desligado: `internal/access/routes.go`
  — mantenha as suas rotas sob um prefixo que já tem regra lá; se precisar de regra nova, diga no
  relatório em vez de editar o arquivo.
- Tabela nova: isolamento por empresa (RLS) igual ao das tabelas vizinhas
  (`db/migrations/0015_ops_maintenance.sql`, `0041_service_order_appointments.sql`), índices para
  as consultas, migration com `up` e `down` de verdade, **só na faixa de números da sua frente**.
- Teste de aceitação (testcontainers) para cada regra: caminho feliz, recusa, e **outra empresa
  não lê nem altera**. Rode só os seus testes (`go test ./internal/ops/ -run '<SeuPrefixo>'`) e,
  uma vez no fim, `go build ./... && go vet ./...`.
- Go não está no PATH: `export PATH="/c/Users/MagnaTi/sdk/go1.27.4/go/bin:/c/Users/MagnaTi/go/bin:$PATH"`.
  Docker precisa estar de pé (`docker info`); se não estiver, diga no relatório.

## Site (`apps/web`)

- Cliente da sua área em arquivo novo `src/lib/ops/<área>-api.ts`, usando `requestOpsStrict` e
  `OpsHttpError` de `src/lib/ops-api.ts`. Não edite `ops-api.ts`.
- Telas em pasta própria dentro de `src/features/`. Rota nova: acrescente em `src/app/router.tsx`
  só as suas linhas. Lógica em funções puras com testes (vitest).
- Papel do usuário: veja `src/features/modulos/os/os-data.ts` (`useOsAccess`) e siga igual: quem
  só consulta não vê botões de ação.
- Verifique em `apps/web`: `npm run typecheck`, `npm run lint`, `npx vitest run`.
- Não edite `packages/ui` nem `packages/contracts`.

## Git

- Você trabalha numa pasta e numa branch só suas. Commits pequenos, mensagem em português
  terminando com a linha `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.
- Sem push, sem merge, sem mexer em outras pastas. Não leia arquivos `.env`.
- Edite só os arquivos da sua frente. Arquivo compartilhado que você precisou tocar (ex.:
  `router.tsx`): mude o mínimo e liste no relatório.

## Relatório

Escreva o relatório completo em `docs/frentes/relatorios/<frente>.md` (commitado na sua branch):
rotas com formato JSON exato; tabelas; decisões que você tomou onde a evidência não dizia; o que
ficou de fora e por quê; comandos de verificação e resultado real, com números; o que não foi
verificado (nada é aberto no navegador aqui). Sua resposta final é um resumo de até 200 palavras
com o que está pronto, o que não está, e o resultado das verificações.
