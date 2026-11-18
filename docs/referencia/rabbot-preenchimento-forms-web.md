# Como a plataforma anterior preenche um formulário (referência para o clone)

Fonte: bundle público `https://forms.rabbot.co/main.dart.js` (Flutter Web, app `rabbot_app`,
variante "form-web", capturado em 2026-11-17 em `EngReversaRobota/evidence/forms-web/`).
É a única evidência do preenchimento; o app mobile nativo não está disponível. O bundle
compartilha código com o app mobile, mas a variante web é mais simples: NÃO implementa
apontamentos/categorias de O.S., mudar operação, selecionar placa, ler placa/chassi, hora,
cabeçalho, somente-online, restrição de horário, GPS, rascunho nem offline. Para esses,
o comportamento do kxfleet segue o que o construtor de formulários define.

O que está marcado **(evidência)** foi lido no código; **(decisão)** é escolha nossa.

## 1. Fluxo: uma questão por tela (evidência)

- Um cartão centralizado mostra UMA questão por vez; barra inferior com os botões.
- Voltar: `Anterior` (omitido na primeira questão; na tela final vira `Voltar`).
- Avançar: `Confirmar resposta` (tela larga) / `Confirmar` (celular); na tela final
  `Finalizar formulário` / `Finalizar`.
- Progresso: barra + texto `NN%` = round((índice da questão atual + 1) × 100 / total de
  questões, incluindo as puladas e a tela final). Não existe "3 de 12".
- `Anterior` volta para a questão anterior DO CAMINHO PERCORRIDO (pilha de histórico) e
  descarta a edição não confirmada da questão que estava na tela.
- Auto-avanço: em Sim–Não e em Lista, 100 ms depois do toque a resposta é confirmada e o
  fluxo avança sozinho. Múltipla escolha não auto-avança. Na Lista, tocar de novo desmarca.
- Só as questões do caminho percorrido vão no envio. A resposta antiga de uma questão que
  saiu do caminho fica guardada e reaparece se ela for revisitada.
- Tela final sintética, sempre a última: título `Formulário Finalizado`, texto
  `Para confirmar, finalize e envie o formulário abaixo.\nSe deseja alterar alguma resposta, clique em voltar.`
- Enviando: `O formulário está sendo enviado...`. Sucesso: `Formulário enviado com sucesso!`
  (sem botões de novo checklist/compartilhar/PDF).
- Não há confirmação ao sair nem timeout de sessão.
- Introdução (START) e Conclusão (FINISH) são telas de apresentação (imagem + título +
  descrição), não respondidas e não enviadas. Chegar na Conclusão NÃO envia: quem envia é
  a tela final sintética.
- Pré-visualização (PREVIEW): lista as questões do caminho percorrido numeradas `01.`,
  `02.`…, título (com `*` se obrigatória) e resumo da resposta; não respondida mostra
  `Questão não respondida`; itens mostram `Questão preenchida`; arquivos `N arquivo(s)`;
  fotos/vídeos em miniatura. Tocar numa linha reabre a questão para editar; ao confirmar,
  se o destino do salto não mudou volta para onde estava; se mudou, as respostas das
  questões entre a editada e o novo destino são apagadas.

## 2. Salto condicional (evidência)

- O salto da QUESTÃO, quando existe, VENCE o salto da opção escolhida (as opções só são
  consultadas se a questão não tem salto próprio).
- Só Sim–Não e Lista saltam por opção. Múltipla escolha e os demais usam só o da questão.
- Sem salto: vai para a próxima questão da lista.

## 3. Cada tipo na tela (evidência)

- Título 20 px com `*` se obrigatória; descrição abaixo; imagem de apoio acima.
- Texto curto: placeholder `Digite a resposta aqui`; mostra `Mínimo N caracteres` quando há mínimo.
- Texto longo: multilinha (até 6 linhas).
- Moeda: placeholder `R$ 0,00`, máscara `R$ 1.234,56`. Decimal: vírgula decimal.
- E-mail: placeholder `nome@email.com`; chips `@gmail.com`, `@hotmail.com`,
  `@outlook.com.br`, `@outlook.com` depois que há texto.
- Sim–Não: dois botões grandes lado a lado — `Não` à ESQUERDA (cor de aviso) e `Sim` à
  DIREITA, com ícone; selecionado ganha borda de realce.
- Lista: campo `Pesquisar` (filtro "contém", sem diferenciar maiúsculas) + lista de
  opções tipo rádio.
- Múltipla escolha: lista de caixas de seleção.
- Avaliação: 5 botões; formato emoji, coração, estrela, "gostei" ou números 1–5; textos
  das pontas abaixo.
- Data: máscara `dd/MM/aaaa` + calendário; Data e hora: `dd/MM/aaaa HH:mm`.
- Foto: rótulo `Envie a foto` e, com limite, `N fotos` / `1 foto`; grade de miniaturas com
  lixeira; tocar abre em tela cheia.
- Vídeo: `Envie o vídeo`; `1 vídeo` / `N vídeos`.
- Arquivo: `selecione um arquivo`; dica `Tamanho máximo: 15MB`.
- Assinatura: quadro com traço preto; `Limpar assinatura`; depois de assinada, `Assinar novamente`.
- Itens (peças): linhas com autocomplete `Digitar...`, quantidade com `+`/`-`, e, quando
  habilitado, `Previsão de início`, `Tempo de reparo` (`Número` + `Unidade`: `Minutos`,
  `Horas`, `Dias`) e `Valor da mão de obra`.

## 4. Validação e mensagens exatas (evidência)

- Obrigatória vazia: `Questão obrigatória, responda para continuar.`
- Mínimo de caracteres: `Preenchimento inválido. Mínimo {x} caracteres.`
- E-mail: `Campo deve conter um e-mail.`
- Data: `A data informada não é permitida.` — Data/hora: `A data/hora informada não é permitida.`
  Bloqueio de passado: hoje passa, ontem não. Limite: até hoje + N dias.
- Foto: o limite é QUANTIDADE EXATA, não máximo: `Para prosseguir, você precisa anexar N fotos.`
  (`1 foto` no singular). Acima do limite: `Você atingiu o número máximo de fotos. Exclua uma ou mais fotos para anexar novamente.`
  Enquanto sobe: `Enviando foto...`
- Arquivo: `Para prosseguir, você precisa enviar N arquivos.`; `Tamanho máximo de 15MB por arquivo excedido!`;
  `Formato de arquivo .xxx não permitido!`. Extensões aceitas: txt xls xlsx csv pdf doc docx
  png jpg jpeg xml json zip rar bmp heic heif. Enquanto sobe: `Enviando arquivo...`
- Vídeo: máximo 15 MB (mesma mensagem de tamanho); `Você atingiu o número máximo de vídeos. Exclua um ou mais vídeos para anexar novamente.`
- Itens: `Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.`
- Erro de validação aparece como aviso no topo por 3 s; mensagens de limite, como diálogo com botão `Ok`.
- Erro genérico de rede: `Houve um erro, tente novamente.`; sem internet:
  `Sem conexão com a internet, tente novamente mais tarde!`

## 5. Visual (evidência)

- Fonte Albert Sans. Verde primário `#67CF6A`. Tema claro: fundo `#F4F6F9`, cartão
  `#FFFFFF`, título `#3D4249`, corpo `#6B7481`, borda/placeholder `#C0C6CF`, aviso
  `#DA4C4C`, link `#005EB8`. Tema escuro: fundo `#282A2E`, cartão `#1F2225`.
- Não é para copiar marca/identidade visual da plataforma anterior no kxfleet: o que se
  clona é o FUNCIONAMENTO (fluxo, textos de ação, regras). A marca do tenant continua sendo
  a configurada no kxfleet. **(decisão)**

## 6. Formato das respostas na plataforma anterior (evidência — útil para migrar histórico)

`POST /v1/saas/formsanswer`: cada questão vira `{key, title, answer, items, ...}` com
`answer` SEMPRE string: Sim–Não = `"SIM"`/`"NÃO"`; Lista = título da opção; Múltipla
escolha = títulos separados por vírgula; fotos/arquivos/vídeos/assinatura = URLs separadas
por `|`; data `dd/MM/yyyy`, data-hora `dd/MM/yyyy HH:mm`; moeda `R$ 1.234,56`; avaliação
`"1"`..`"5"`. Datas do cabeçalho em hora local com sufixo `Z`.

## 7. O que NÃO será clonado (decisão)

Defeitos da plataforma anterior não são reproduzidos: hodômetro obrigatório sem como
responder, extensão `web` no lugar de `webp`, arquivo opcional exigindo quantidade exata
mesmo vazio, e `Anterior` descartando o que foi digitado (o kxfleet mantém o autosave).
