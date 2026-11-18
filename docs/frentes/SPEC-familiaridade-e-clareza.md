# SPEC — Familiaridade e clareza (o colaborador reconhece o sistema e confia nele)

Objetivo do dono do produto: os colaboradores que vêm da plataforma anterior precisam
sentir FAMILIARIDADE (mesmos nomes, mesma ordem, mesmos lugares) e, ao mesmo tempo, que o
kxfleet é MELHOR e MAIS CONFIÁVEL (texto claro, confirmação antes de ação séria, nada de
dado de mentira, sempre saber se salvou/enviou).

Fontes (leia as partes que tocam os seus arquivos):
- `docs/referencia/paridade/01-navegacao-e-configuracoes.md` — menu, configurações, padrões e vocabulário da plataforma anterior.
- `docs/referencia/paridade/02-checklists-ativos-e-indicadores.md` — telas do dia a dia.
- `docs/referencia/paridade/03-manutencao-suprimentos-e-automacao.md` — manutenção e suprimentos.
- `docs/referencia/paridade/04-auditoria-de-usabilidade-kxfleet.md` — 344 problemas do kxfleet com arquivo:linha, texto atual e texto novo. É a LISTA DE TRABALHO: corrija todos os A e B dos seus arquivos; os C quando forem triviais.

## Regras que valem para todas as frentes

1. **URLs não mudam.** Só rótulos, ordem, textos e comportamento de tela. Rotas, nomes de
   campo da API, testIDs e chaves de consulta ficam como estão.
2. **Nome do concorrente e texto de especificação nunca aparecem na tela** ("Rabbot",
   "Paridade…", "Diferencial…", "v3+", "Requisito 2.3", "motor"). Em comentário de código
   pode; em string visível, não. A plataforma anterior é "a plataforma anterior" e só
   aparece nos pop-ups de treinamento, nunca em telas de trabalho.
3. **Dado de exemplo em tela de produção é defeito grave.** Selo fixo, evento de exemplo,
   lista fixa que se passa por dado real: remova e mostre o dado verdadeiro ou o estado vazio.
4. **Sem jargão nem sigla para usuário comum** (LGPD, IAM, O365, SSO, RLS, DLP, AES, SHA,
   OKLCH, 2FA, TOTP, NLQ, payload, tenant, sync, cache, hash…). Em tela de TI (login único,
   código de segurança) a sigla pode aparecer UMA vez entre parênteses depois do nome claro.
5. **Ação que não se desfaz fácil pede confirmação** no padrão do sistema (nunca
   `window.confirm`): diz o que vai acontecer, botão com o verbo da ação, "Cancelar".
   Exclusão pede digitar a palavra (EXCLUIR), como na plataforma anterior.
6. **Sempre dizer o que aconteceu**: mensagem de sucesso com o nome do objeto ("Veículo
   ABC1D23 bloqueado."); erro em português dizendo o que fazer; estado vazio com o próximo passo.
7. Singular/plural corretos; datas `dd/MM/aaaa HH:mm`; moeda `R$ 0,00`; nada em inglês na tela.
8. Nenhum teste existente pode ser apagado ou enfraquecido. Teste que confere um TEXTO que
   mudou é atualizado para o texto novo (inclusive `apps/web/e2e`, que não roda aqui: ajuste
   as strings e diga no relatório quais arquivos de e2e mudaram).

## Glossário (vale para site e app)

| Não usar | Usar | Observação |
|---|---|---|
| Vistoria, Inspeção | **Checklist** | o preenchimento; "Checklists realizados", "Novo checklist" |
| Template, Modelo (de checklist) | **Formulário** | o modelo; "Novo formulário" |
| Template de comunicação | **Template** (de e-mail/documento) | era "Templates" na plataforma anterior |
| Veículo (como entidade/lista) | **Ativo** | "Tipo de ativo", "ID (Ex. Placa)"; em frases sobre o objeto físico pode usar "veículo" e "placa" |
| Unidade, Polo, Base | **Filial** | |
| Motorista (cadastro) | **Condutor** | "Operador" = quem usa o aplicativo |
| NC | **Não conformidade** | por extenso |
| OS, Ordem de serviço | **O.S.** | primeira ocorrência na tela: "Ordem de Serviço (O.S.)" |
| NOK, N.A. | **Não OK**, **N/A** | |
| Inspetor | **Vistoriador** | nome de perfil |
| Gerente | **Gestor** | nome de perfil |
| tenant, organização, slug | **Empresa**, "Código da empresa" | |
| Status | **Situação** | |
| Timeline | **Histórico** | |
| Health score | **Saúde do ativo** | |
| SLA / MTTR / WIP / baseline / Z-score | **Prazo** / **Tempo médio de reparo** / **Limite da etapa** / **Média normal** / **Valor fora do normal** | |
| Fila, sincronizar, cache (app) | **Esperando para enviar**, **Enviar agora**, "salvo neste aparelho" | |
| Hodômetro | **Odômetro** | |
| Cards, Grid, Planilha Excel | **Cartões**, **Tabela** | |
| SSO / Entra ID / IAM O365 | **Login único (SSO)** | cartão de configuração |
| 2FA / TOTP | **Código de segurança** | |
| Marca white-label | **Aparência da empresa** | |
| Retenção & LGPD | **Guarda de fotos e dados** | |
| Auditoria & Segurança | **Histórico de ações** | |
| IA de inspeção / NLQ | **Assistente de dados** | |

Mantêm o nome da plataforma anterior: Indicadores, Gestão diária, Aquisição de Peças,
Almoxarifado, Dados da operação, Visão histórica, Orquestrador, Portal Distribuidor,
Serviços, Configurações, Ajuda, Apontamento, Etapa, Oficina, Distribuidor, Preventiva.

## Site — estrutura (frente Web-A)

### Menu lateral (ordem e nomes da plataforma anterior primeiro)

Sem título de grupo, nesta ordem:
1. Início → `/` 2. Indicadores → `/indicadores` 3. Gestão diária → `/modulos/gestao-diaria`
4. Aquisição de Peças → `/modulos/aquisicoes` 5. Almoxarifado → `/modulos/almoxarifado`
6. Dados da operação → `/checklists` (é a lista dos checklists realizados)
7. Visão histórica → `/modulos/visao-historica` 8. Orquestrador → `/modulos/orquestrador`
9. Portal Distribuidor → `/modulos/portal-distribuidor` 10. Serviços → `/modulos/servicos`

Grupo "Frota" (o que o kxfleet tem além do menu anterior):
11. Ativos → `/veiculos` 12. Não conformidades → `/nao-conformidades` 13. Alertas → `/alertas`
14. Preventiva → `/modulos/preventiva` 15. Peças → `/modulos/pecas`
16. Financeiro → `/modulos/financeiro` 17. Assistente de dados → `/modulos/ia-inspecao`

Rodapé do menu: **Configurações** → `/configuracoes` (hub novo) e **Ajuda** → `/ajuda` (página nova).

- No topo do menu, campo **"Localizador ID"**: busca ativo por placa/ID com sugestões e
  abre a ficha do ativo. Use a busca de veículos que a API já tem.
- O filtro da Central de controle (`use-visible-navigation`, `menu-map.ts` e o teste que
  exige todo item de módulo mapeado) continua valendo: mantenha-os em dia.
- Telas que saem do menu continuam acessíveis pelo hub de Configurações.

### Configurações como grade de cartões (`/configuracoes`)

Quatro seções com título em caixa alta, cada cartão com ícone, título e UMA linha de
descrição (use as descrições da plataforma anterior do relatório 01 §4.1 quando o cartão
for o mesmo). Cartão só aparece para quem pode abrir a tela.

- **PESSOAS E ACESSO**: Usuários (`/cadastros/usuarios`), Condutores (tela de condutores),
  Login único (SSO) (`/configuracoes/sso`), Código de segurança de orçamentos
  (`/configuracoes/budget-2fa`), Central de controle (`/configuracoes/controle`).
- **DADOS E CAMPOS**: Filiais (`/cadastros/unidades`), Campos customizados, Formulários
  (`/cadastros/templates`), Uploads (importação em massa).
- **MANUTENÇÃO**: Preventiva, Lista de Peças, Distribuidores, e as demais telas de
  manutenção que existirem no kxfleet.
- **PLATAFORMA**: Aplicativo (aba Aplicativo da Central de controle), Templates (e-mail e
  documentos), Aparência da empresa (`/configuracoes/marca`), Notificações, Guarda de fotos
  e dados (`/configuracoes/retencao`), Histórico de ações (`/configuracoes/auditoria`).

O operador confere o conteúdo real de `/modulos/dados-operacao` e
`/modulos/cadastros-avancados` e liga cada cartão à tela (ou aba) que de fato faz aquilo;
cartão sem tela real NÃO é criado (relate o que faltou).

### Padrões compartilhados (criar uma vez, em `features/shared`, para as outras frentes usarem)

- `ConfirmDialog` (título, o que vai acontecer, botão com o verbo, Cancelar; variante que
  exige digitar uma palavra; variante com campo de motivo obrigatório).
- Mapa único de rótulos para estados e códigos crus (tipo de ativo, canal, situação de
  portal, tipo de evento, perfil) + função de plural.
- Mensagens de erro: mapa dos erros comuns (sem internet, sem permissão, não encontrado,
  conflito, módulo desligado, validação) para frases com "o que fazer"; `ErrorState` e os
  avisos param de mostrar `error.message` cru.
- Tabela: "Exibindo X - Y de Z", 20/50/100 por página, vazio "Nenhum registro.", `--` para
  valor ausente; "Tabela"/"Cartões" no lugar de "Planilha Excel"/"Cards".
- Avisos (toasts) no canto inferior esquerdo, com títulos Sucesso / Erro / Atenção.
- Topo: Empresa, Filial e Período só nas telas que usam; sem selos decorativos.

### Página Ajuda (`/ajuda`)

Guia "Onde ficou cada coisa" (tabela: o que você usava → onde está agora), lista dos
treinamentos de tela com "Ver de novo", e contato de suporte da empresa (texto
configurável; sem link para o suporte da plataforma anterior).

## Site — telas (frentes Web-B e Web-C, depois da Web-A)

Aplicar glossário, regras 2 a 7 e todos os itens A e B da auditoria nas telas de cada
frente, usando os padrões compartilhados.

## Treinamento na tela (frente Web-D, depois da Web-A)

- Motor de passos em `features/treinamento`: passo ancorado em elemento marcado
  (`data-tour="..."`), balão com título, texto curto, "Voltar", "Próximo", "Pular" e
  "2 de 5"; destaca o elemento; fecha com Esc; não rouba o foco de um diálogo aberto.
- Começa sozinho na PRIMEIRA visita de cada usuário a cada tela (guardado por usuário e
  versão do treinamento); nunca reaparece depois de concluído ou pulado; "Ver de novo" na
  página Ajuda.
- Treinamento de boas-vindas no primeiro acesso: o que mudou, onde ficou o menu conhecido,
  o Localizador ID, Configurações, Ajuda.
- Um treinamento por tela principal (no máximo 5 passos), escrito para quem vinha da
  plataforma anterior: "Aqui ficam os checklists realizados, como antes em Dados da
  operação. O que mudou: …".
- Pode ser desligado por empresa na Central de controle (chave `ajuda.treinamento`).

## Aplicativo (frente Mobile-F)

- Abas: **Início**, **Checklists realizados**, **Conta**.
- Início: botão grande **Novo checklist**; estado do envio em palavras ("Tudo enviado",
  "2 checklists esperando para enviar", "Enviando…", "1 checklist recusado — toque para
  corrigir"); checklists em andamento.
- Glossário e regras 2 a 7 em todas as telas; itens A e B da auditoria (telas M1 a M17).
- **Checklist recusado**: mostra o motivo em português e oferece "Corrigir e enviar de
  novo" (reabre o rascunho na questão com problema; reenviar gera um NOVO envio, sem
  perder o original recusado).
- **PIN esquecido**: "Esqueci meu PIN" leva a entrar de novo com e-mail e senha e criar um
  PIN novo; os checklists salvos no aparelho não são apagados.
- Sair da conta com checklist esperando para enviar pede confirmação dizendo quantos são e
  que eles continuam no aparelho.
- Confirmação positiva de salvamento ("Salvo neste aparelho") e contraste do botão
  principal ≥ 4,5:1.
- Primeiro uso: três cartões "Como funciona" (novo checklist, funciona sem internet, onde
  ver os enviados), dispensáveis e reabertos em Conta > "Ver como funciona".

## Padrões compartilhados já prontos (frente Web-A) — USE, não recrie

Todos em `apps/web/src/features/shared/` (cada arquivo documenta o uso no topo):

- `confirm-dialog.tsx` — `ConfirmDialog` com `variant` `simple` | `typed` (`confirmWord="EXCLUIR"`) | `reason` (`reasonLabel`, `onConfirm={(reason) => …}`); props `title`, `description`, `confirmLabel`, `tone`, `pending`.
- `labels.ts` — mapas (`VEHICLE_KIND_LABELS`, `VEHICLE_STATUS_LABELS`, `CHANNEL_LABELS`, `PORTAL_STATUS_LABELS`, `EVENT_TYPE_LABELS`, `ROLE_LABELS`, `SEVERITY_LABELS`, `ALERT_STATUS_LABELS`, `CHECKLIST_RESULT_LABELS`), `labelOf(MAPA, codigo)`, `humanizeCode`, `MISSING_VALUE` (`--`), `plural(n, "ativo", "ativos")`, `countLabel`.
- `errors.ts` — `friendlyError(error, { fallback })`, `UserError`; nunca mostrar `error.message` cru.
- `notify.ts` — `notify.success("Ativo ABC1D23 bloqueado.")`, `notify.error(error, "frase")`, `notify.warning(msg)`.
- `states.tsx` — `ErrorState` (aceita `unknown`), `formatDateTime`.
- `table-format.ts` — `PAGE_SIZES`, `EMPTY_TABLE_TEXT`, `VIEW_MODE_LABELS` (`Tabela`/`Cartões`), `rangeLabel(page, size, total)`.
- `password-input.tsx` — `PasswordInput`.
- Topo: `apps/web/src/app/shell/topbar-filters.ts` (`filtersForPath`) — tela que lê Filial/Período entra nessa lista; título por `pageTitleFor` em `app/shell/navigation.ts`.
- Hub de Configurações abre telas com `?tab=`: `cadastros-avancados` (`drivers`, `fields`, `uploads`, `templates`) e `controle` (`aplicativo`) precisam LER `search.tab` para abrir na aba certa.
- Ajuda: ponto de extensão dos treinamentos em `apps/web/src/features/ajuda/training-slot.tsx` (`useTrainingItems()`, `replayTraining()`).
