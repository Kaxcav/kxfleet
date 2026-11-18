# Fontes sobre a plataforma anterior e seus limites

Estado em 2026-11-18. Leia antes de usar qualquer documento desta pasta como referência.

## A fonte é fixa

A plataforma anterior deixou de estar acessível em 2026-11-18: sem conta, e o site responde
403 até para os arquivos estáticos públicos. Tudo o que se sabe dela está guardado no
repositório de engenharia reversa (`C:\kaxcav\EngReversaRobota\evidence\`) e resumido nos
relatórios desta pasta. Nada disso pode ser refeito, ampliado ou conferido em tela viva.

| O que está guardado | Onde | Serve para |
|---|---|---|
| Código do site (um arquivo principal por módulo, mais 26 de Configurações e 26 do Orquestrador) | `evidence/mfe/` | rótulos, campos, estados, regras e caminhos de API de cada tela |
| Aplicativo público de preenchimento por link | `evidence/forms-web/` | o passo a passo de responder um formulário |
| Textos da interface | `evidence/deep/**/response-*.json` (`pt.json`) | vocabulário |
| Login, usuário, empresa e permissões de um perfil de teste | `evidence/session/` | menus e permissões |
| Painéis de indicadores | `evidence/deep/`, `evidence/powerbi-metadata.json` | campos dos painéis |

## O que não existe e não vai existir

- **Formulários reais de cliente.** Nenhuma definição de formulário foi guardada. Cada
  empresa recria os seus formulários no editor do kxfleet.
- **Histórico de checklists respondidos.** Nenhuma resposta foi guardada. Só entra histórico
  que a própria empresa tenha exportado (planilha ou PDF) antes do corte.
- **Rotas do site carregadas sob demanda** que não estavam entre os arquivos baixados, e o
  catálogo de gatilhos, condições e ações do orquestrador (vinha da API).
- **Cores de tema** e nomes de etapas configurados por empresa.

## Como trabalhar com isso

1. O que os relatórios marcam como **literal** foi lido no código e vale como especificação.
2. O que marcam como **inferido** é a melhor leitura possível; registre a decisão na spec.
3. O que **não está na evidência** é decisão de produto do kxfleet. Não escreva "a plataforma
   anterior fazia assim" sem a evidência.
4. Os dados de exemplo que aparecem no código guardado (placas, nomes de oficina) são
   fictícios do fornecedor. Não copie.

## O conversor de formulários (`internal/rabbotimport`, `cmd/import-rabbot`)

Foi escrito a partir do formato de dados lido no código da plataforma anterior e testado
só com exemplos montados à mão. Nunca recebeu um formulário real e, sem acesso, não vai
receber da origem. Fica no repositório porque converte o formato caso alguma empresa tenha
guardado o JSON dos seus formulários; não faz parte do caminho de implantação.
