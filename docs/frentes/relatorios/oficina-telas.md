# Relatório — telas da oficina externa e da O.S. (site)

Branch `onda2/oficina-telas`. Itens 1 a 4 do pedido feitos, no site. Nada foi aberto em navegador (ver "Não verificado").
Servidor não foi tocado. Os formatos usados são os de `docs/frentes/relatorios/oficina-servidor.md`.

## 1. Página pública da oficina (`apps/web/src/features/public/oficina/`)

`ext-portal-page.tsx` encaminha o escopo `os_external` para `WorkshopPublicPage` (carregada sob demanda); os outros escopos seguem iguais. Saiu a tela antiga "Esta página é só para consulta". A rota `/os-externa/$token` não mudou (`router.tsx` intocado). Casca, tela de mensagem, `SecureNote`, `ErrorNote`, `putFile`, `sha256Hex`, recompressão de foto e `NetworkError/PublicApiError` vêm de `form-fill/` (reaproveitados, não recriados).

| Fase do servidor | Tela |
|---|---|
| (sempre) | cabeçalho `Pedido de orçamento · O.S. #`, `Empresa:`, `CNPJ:`, `Placa:`, `Modelo:`, `Imprimir`, `Conversas` |
| `diagnostic` | "Esta é a sua Ordem de Serviço" / "Estes são os problemas que você precisa orçar" / `Começar orçamento`; por problema: fotos do cliente, "Registre fotos de evidência", `Conforme` / `Não conforme` / `Não realizo`, `+ Peça` / `+ Serviço` (`Peça`, `Marca`, `Qtd`, `Valor unit.`, `Total`, `Sem custo`), `Marcar vários como conforme`, "Encontrou outro problema?" (cria apontamento complementar), `Anexar orçamento`, `Condições do orçamento` (`Desconto (%)`, `Prazo de pagamento em dias`), "Pronto? Envie o diagnóstico", `Salvar e enviar diagnóstico` com janela de resumo (contagens e total) antes de confirmar; avisos de recotação ("O cliente pediu para refazer o orçamento" / "pediu ajustes em alguns itens", com a mensagem do gestor e os itens a ajustar) |
| `regulation` | "Aguardando regulação do cliente" (ou o aviso de complementar enviado), só consulta, com o que foi enviado e os valores do servidor; confere sozinha a cada 60 s |
| `execution` | "Marque cada item conforme executar", progresso, `Marcar todos como executados`, "Registre o serviço com foto" por item, `+ Apontamento complementar` → `Enviar complementar para aprovação`; depois `Finalizar serviços`: `NOTAS FISCAIS DA OFICINA` (`Anexar NF de Peças da oficina`, `Anexar NF de Serviços`, `Anexar boleto (opcional)`), `Assinatura do responsável` ("Assine aqui com o dedo ou o mouse", `Confirmar assinatura`, "✓ Assinatura registrada"; por teclado: `Anexar imagem da assinatura`), `Conciliar depois`, "Finalizar sem marcar tudo?" com `Voltar e marcar` |
| `completed` | "Serviços finalizados com sucesso" + "Recebemos a confirmação da execução. Aguardando conciliação do cliente." |
| qualquer | conversa com a empresa (`from:"team"` aparece como "Empresa", nunca nome de pessoa) |
| 404 | uma só mensagem: "Este link não está mais valendo — Peça um novo link a quem enviou." |

Arquivos: avisa formato e tamanho antes de escolher (evidência/execução: foto até 5 MB; orçamento, NF e boleto: PDF/foto/XML até 15 MB; assinatura: PNG até 2 MB), refaz foto grande menor no próprio aparelho, calcula sha256, pede `presign`, envia direto pela URL assinada com os cabeçalhos exatos, mostra progresso, "Tentar de novo" e remoção.

Rascunho: local (a cada mudança, 0,5 s) por link, com os campos, os arquivos já enviados e os `client_id` (reenviar não duplica); servidor (`PUT /diagnostic/draft`) depois de 4 s parado, só se mudou. Ao abrir, o local vale; sem local, usa o do servidor (que, depois de recotação, já vem com o orçamento anterior). Rascunho local de uma rodada antiga é descartado (guarda a versão do orçamento). Valores em reais com vírgula (`parseMoney` em centavos inteiros); o total na tela é rotulado "prévia".

Lógica pura com testes (46 testes): `money.ts`, `rules.ts`, `logic.ts` (fase→tela, totais, validação, corpos, NF obrigatória, finalizar sem marcar tudo), `local-draft.ts`.

## 2 a 4. Lado interno (O.S., categorias, Serviços)

Cliente novo `apps/web/src/lib/ops/workshop-api.ts`. Arquivos novos em `features/modulos/os/`: `os-workshop-section.tsx`, `-link.tsx`, `os-regulation.tsx`, `os-workshop-follow.tsx`, `-chat.tsx`, `-feedback.tsx`, `os-workshop-data.ts`, `os-workshop-logic.ts` (+ teste, 29 testes), `os-advance-button.tsx`, `os-ui.ts`.

- Detalhe da O.S., bloco da oficina: fase com os rótulos e a marca "Ag. conciliação"; `DIRECIONAMENTO DA OFICINA` (escolher a oficina, `Emails de contato`, `+ Adicionar email`, `WhatsApp`, gerar link mostrado uma vez com copiar, `Reenviar link` e cancelar com confirmação, `Link enviado para a oficina` / `Aguardando primeira interação`, tabela `OFICINA | STATUS | ENVIADO EM | RESPONDIDO EM`); regulação por apontamento (proposto, evidências, complementar, `Aceitar todos`, `Recusar item`, total selecionado, `Confirmar regulação`, `Nova cotação` com `Recotar orçamento inteiro (peças e serviços)` / `Recotar itens específicos` e mensagem, versões anteriores); acompanhamento da execução e finalização (itens com foto, NF com `Baixar`, boleto, assinatura); conversa com a oficina (caixa "Mostrar para a oficina", **desmarcada por padrão**, cada mensagem marcada "Interna" ou "A oficina vê"); `COMO FOI O SERVIÇO?` com estrelas e `Enviar avaliação` depois de finalizada.
- Histórico: rótulos para `workshop_link`, `workshop_phase`, `workshop_diagnostic`, `workshop_complementary`, `workshop_finalized`, `workshop_feedback`, `regulation_item`, `responsible_assigned`, `executor_assigned`, `auction_opened`, `auction_accepted` (e `preventive_linked`, que o servidor já emitia sem rótulo).
- Categorias: `useOsCategories` usa a lista configurada (`setupApi.categories(true)`); sem configuração ou sem acesso, mantém as categorias de não conformidade. Nome e cor de prioridade e complexidade vêm de `setupApi.levels()`. A chave de cache mudou para `os-categories` (não colide com `nc-categories` do editor de modelos).
- Serviços: saíram "Link da oficina"/"Desativar link" antigos e todo uso de `external_token`; o botão novo abre o detalhe. "Nova oficina" tem e-mails de contato e WhatsApp (cria e faz o PATCH; se o PATCH falhar avisa que cadastrou sem contatos). Nota só aparece com `rating > 0` (média real). "Avançar para…" some quando a O.S. está no fluxo da oficina.

## Decisões minhas (a evidência não dizia)

- Janela de resumo antes de enviar o diagnóstico (contagens, total) — pedido no escopo; o texto é meu.
- Complementar na página pública: um apontamento por envio; categoria opcional (texto livre, o servidor usa a da O.S. se vier vazia); sem anexo de orçamento externo.
- Marcar item na execução grava na hora (o servidor grava); foto do serviço, depois de enviada, é ligada ao item e o marca como executado.
- Assinatura sem desenho: só imagem PNG (o servidor só aceita PNG).
- Lado interno: com link ativo o botão é "Reenviar link"; sem link ativo (nunca teve, venceu ou foi cancelado) é "Gerar link". A oficina fica travada enquanto há link ativo.
- Texto que a pessoa escreve na conversa pública não é guardado se recarregar a página (os dados do orçamento, sim).

## O que ficou de fora e por quê

- `GET /service-orders` não traz `has_flow` nem a fase. Por isso cada cartão com botão "Avançar" faz uma consulta `…/workshop` (cache de 60 s); enquanto carrega ou dá erro o botão não aparece. **Sugestão ao servidor:** devolver `has_flow` e `workshop_phase` na lista (e `rating_count` em `service_centers`).
- A fase da O.S. externa não aparece nos cartões de Serviços, só no detalhe (mesma razão).
- O diálogo "Conversa" em Serviços continua só de leitura (comentários do cartão); enviar com a escolha de visibilidade é no detalhe.
- `ServiceCenter` em `ops-api.ts` ainda declara `rating`, `lat`, `lng` (arquivo proibido); a tela não tem mais campo de nota digitada.
- Fora do servidor, e portanto da tela: comparar com distribuidores, `Melhor preço`, validação de código de ERP, peças de distribuidor/de outras oficinas, `Dados de faturamento e entrega`, `Ver tour`, `Conciliar`/`Faturas` no link, "Acessar link no lugar da oficina".
- Aviso sobre limite: todas as chamadas do link contam no mesmo limite de 60/min por token. A página não faz polling fora da fase de regulação (1/min) e o chat só consulta a cada 60 s com a conversa aberta.

## Arquivos compartilhados tocados

`apps/web/src/features/public/ext-portal-page.tsx` (encaminha o escopo; removida a tela antiga de consulta). `router.tsx`, `ops-api.ts` e `packages/*` não foram editados.

## Verificação (em `apps/web`, resultado real)

- `npm run typecheck`: limpo.
- `npm run lint` (eslint + `check-colors`): limpo, "check-colors OK".
- `npx vitest run`: 67 arquivos, **734 testes passando** (46 novos na página pública, 29 novos no lado interno).
- `npm run build`: ok (`built in 19.98s`).

## Não verificado

Nada foi aberto em navegador: layout no celular, foco por teclado, desenho da assinatura com o dedo, câmera, envio real ao armazenamento (depende de CORS e bucket configurados), progresso de envio e o fluxo completo contra o servidor real. Não há teste de componente das telas, só da lógica pura. O comportamento do 404 igual para todos os casos de link ruim foi lido do relatório do servidor, não testado de ponta a ponta.
