# HyperFleet

Sistema de gestão de frota vendido como serviço: vistoria de veículos por checklist, não
conformidades, ordens de serviço, oficina externa, preventiva, peças, almoxarifado, compras e
automações. Uma instalação atende várias empresas, cada uma isolada das outras no banco de dados.

O repositório, as pastas e os identificadores internos usam o nome antigo, `kxfleet`.

## Comece pela documentação

Toda a documentação está em [`docs/`](docs/README.md). Os três pontos de entrada:

| Para | Leia |
|---|---|
| Entender o sistema e o repositório | [docs/tecnica/01-visao-geral.md](docs/tecnica/01-visao-geral.md) |
| Subir tudo na sua máquina | [docs/tecnica/02-ambiente-local.md](docs/tecnica/02-ambiente-local.md) |
| Saber o que falta e o que precisa trocar de dono | [docs/tecnica/10-pendencias-e-riscos.md](docs/tecnica/10-pendencias-e-riscos.md) e [docs/tecnica/11-passagem-de-bastao.md](docs/tecnica/11-passagem-de-bastao.md) |

## As peças

| Pasta | O que é |
|---|---|
| `apps/api` | Servidor, em Go |
| `apps/web` | Site, em React |
| `apps/mobile` | Aplicativo de celular, em Expo |
| `packages/contracts` | Contrato da API (OpenAPI), de onde se geram servidor e tipos |
| `packages/ui` | Componentes e cores do site |
| `deploy/gcp` | Receita de publicação no Google Cloud |
| `docs` | Documentação técnica e documentos do cliente |

O monorepo é gerenciado por pnpm 10.

## Subir em desenvolvimento, em resumo

```sh
docker compose up -d                      # banco, cache e armazenamento
set -a; . ./.env; set +a                  # variáveis (copie de .env.example e preencha)
(cd apps/api && go run ./cmd/migrate up)  # tabelas
(cd apps/api && go run ./cmd/api)         # servidor, na porta 8080
pnpm install && pnpm --filter web dev     # site, em http://localhost:5173
```

O passo a passo completo, com os erros mais comuns e as contas de demonstração, está em
[docs/tecnica/02-ambiente-local.md](docs/tecnica/02-ambiente-local.md).

## Regras do repositório

- Nunca grave o arquivo `.env` nem qualquer segredo.
- Nunca edite à mão o que está em pastas `gen`: é código gerado a partir do contrato e das consultas.
- As páginas de `docs/tecnica/referencia/` também são geradas; depois de mudar o código, rode
  `python scripts/docs/gerar_referencia.py` e `python scripts/docs/conferir.py`.
- O trabalho atual está no ramo `feat/central-de-controle`. Todo envio para ele que mexa no servidor
  ou no site publica o ambiente de demonstração; ver
  [docs/tecnica/08-publicacao-e-operacao.md](docs/tecnica/08-publicacao-e-operacao.md).
