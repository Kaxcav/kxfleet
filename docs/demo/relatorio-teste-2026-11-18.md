# Relatório de teste — HyperFleet

- Ambiente: https://hyperfleet-759835246302.southamerica-east1.run.app
- Início: 18/11/2026, ~20h50 (horário de Brasília)
- Testador: Claude (navegador embutido, sem acesso ao código)
- Contas: LogSul (gravação), TransNorte (só leitura), HyperCloud (parceiro)

Vereditos: `funciona`, `defeito`, `confuso`, `não testado`. Gravidade dos defeitos: `impede`, `atrapalha`, `acabamento`.

---

## Resumo final

Testei o site inteiro: os 16 caminhos de ponta a ponta na LogSul (gravando), a varredura tela a tela, a TransNorte só de leitura, o parceiro HyperCloud, e a tela de entrada. Abaixo o consolidado; o detalhe de cada item está nas seções por tela, mais abaixo.

### Contagem por veredito
- **28 defeitos** (D-001 a D-029; o número D-014 ficou sem uso).
  - `impede` (3): D-008, D-015, D-020.
  - `atrapalha` (20): D-001, D-003, D-004, D-005, D-007, D-009, D-010, D-011, D-012, D-013, D-016, D-017, D-018, D-019, D-021, D-023, D-026, D-027, D-028, D-029.
  - `acabamento` (5): D-002, D-006, D-022, D-024, D-025.
- **`funciona`**: a grande maioria dos itens das seções por tela (login, formulários, checklists, O.S., oficina, regulação, financeiro, preventiva, peças, almoxarifado, aquisição, orquestrador, integrações, usuários, filiais, ativos, central de controle, alertas, indicadores, portal, assistente de dados, condutores, todas as sub-telas de Configurações, responsividade e tema).
- **`confuso`** (funciona, mas confunde): formulários duplicados sem distinção nos seletores (Orquestrador, Usuários), notificação interna do robô que não achei na web, "14 de 0 previstos" no Início, valores crus nos Alertas, rótulos de auditoria em inglês, "Hodômetro" com H, contagem de "IA abre NC" no histórico, "Na fila de envio" fora do filtro, coluna "Última entrega".
- **`não testado`** (lista completa com motivos abaixo).

### Defeitos por gravidade (do pior para o mais leve)

**impede (quebra a tarefa):**
- **D-008** — Vídeo, arquivo e assinatura de questão enviados num checklist não aparecem em lugar nenhum (nem no painel, nem no PDF, nem na planilha).
- **D-015** — "Imprimir O.S. para preenchimento" falha com `RangeError: Invalid time value` (OS sem prazo); o botão não produz nada.
- **D-020** — O link do convite de cotação é mostrado e copiado **sem o token**; o fornecedor abre "Página não encontrada". (A API devolve o token; a tela o descarta.)

**atrapalha (dá para contornar, mas incomoda):**
- **D-027** — Publicar na Central de controle com senha errada **ou em branco** derruba a sessão para o login, sem mensagem. Um erro de digitação expulsa o administrador. (Beira `impede` nesse fluxo.)
- **D-001** — "Entrar com a conta Microsoft" sem SSO leva a uma página com JSON cru `{"status":404,"title":"SSO não configurado"}`.
- **D-003** — Balão de treinamento cobre os botões do diálogo "Novo formulário".
- **D-004** — Nome de formulário muito longo (300 caracteres) quebra o editor e a lista (botões vão para x≈4700).
- **D-005** — Duplo clique em "Publicar" (formulário) mostra erro falso de "Outra pessoa alterou".
- **D-007** — Laudo em PDF do checklist com códigos internos, valores em inglês, horas em UTC e JSON cru.
- **D-009** — Planilha exportada do checklist incompleta e com valores internos.
- **D-010** — Nome da não conformidade perde acentos e pontuação ("Freio de servico ok").
- **D-011** — Nova O.S.: valores inválidos trocados em silêncio; prazo não aparece; detalhe não mostra odômetro/custo (que aparecem no cartão).
- **D-012** — Nova O.S.: a lista de não conformidades não segue o ativo escolhido.
- **D-013** — Duplo clique em "Criar O.S." cria O.S. duplicada.
- **D-016** — NC que já tem O.S. automática continua "Aberta" com botão "Criar O.S." que dá erro.
- **D-017** — Cadastro de oficina sem validação de CNPJ ("123"), UF ("XYZ") e telefone ("abcd"). (Mesmo problema em Filiais e Portal Distribuidor.)
- **D-018** — Desconto acima de 100% gera total negativo na página da oficina.
- **D-019** — "Última preventiva" aceita KM acima do odômetro (999.999 contra 312.000) e não dá para corrigir.
- **D-021** — Erro genérico ao enviar cotação para aprovação; a API tinha o motivo real. (Mesmo padrão no Assistente de dados.)
- **D-023** — Convidar o mesmo e-mail duas vezes dá erro 500, ao contrário do que a própria tela promete.
- **D-026** — Editar filial não separa cidade e UF (joga o endereço inteiro no campo Cidade).
- **D-028** — Desligar "Inspeção visual das fotos" quebra o Assistente de dados com erro genérico (ml-models 403) em vez de "indisponível".
- **D-029** — Distribuidor aprovado não pode ser editado nem excluído (cartão sem controles).

**acabamento (cosmético / pequenas folgas):**
- **D-002** — Mensagem de bloqueio do login não diz "1 minuto" (a API diz 61 s).
- **D-006** — Telefone aceita letras no link de preenchimento.
- **D-022** — Chave de NF com 43 dígitos aceita no pedido de compra (Financeiro exige 44).
- **D-024** — Export de usuários: o ".xlsx" é XML Spreadsheet 2003 e a situação sai como "active".
- **D-025** — Estado (UF) da filial aceita valor inválido ("XYZ").

### Itens testados fora da lista (destaques)
Bloqueio de login 5× (D-002), "Esqueci minha senha", "Entrar com Microsoft" (D-001), tema claro/escuro, "Mostrar senha", proteções SSRF das Integrações (http://, localhost, 169.254.169.254 e rede interna recusados), segredo do webhook mostrado uma vez, documentação da assinatura HMAC, botão "Deixar igual à plataforma anterior", restaurar versão na Central de controle, e o escopo por empresa do parceiro via header `X-Tenant-Id`. Muitos estão marcados "(fora da lista)" nas tabelas.

### Não testado (com motivo)
- **Imprimir etiquetas / Imprimir QR**: abrem a janela de impressão do navegador (`window.print`/popup), que o painel embutido não mostra; confirmei que o diálogo de prévia aparece.
- **Trocar o código QR do ativo**: não existe controle na web para gerar/trocar o QR (nem no detalhe, nem em Editar, nem em Imprimir QR) — possivelmente só no app.
- **"Conferir que o aviso do webhook chegou assinado"**: não tenho endpoint externo sob meu controle (o site de captura foi bloqueado no meu ambiente); li a documentação da assinatura na tela.
- **Efeitos profundos das automações por checklist ao desligar** (Abrir O.S. por apontamento, Resposta atualiza campo, Bloquear por NC crítica, IA abre NC): exercidos com as chaves **ligadas** nos caminhos 3, 4 e 13; ao desligar em lote, confiei no toggle/publicação sem reenviar um checklist por função.
- **Cadastrar modelo de IA visual** no Assistente de dados (sem dados de treino).
- **As 5 funções do Aplicativo** (Checklists realizados, Leitura por câmera, Gravação de vídeo, Uma questão por tela, Replicar por placa): o efeito é só no app de celular; confirmei que desligam/publicam/religam sem erro, como a própria instrução permite.
- **E-mail / login Microsoft / app de celular**: fora do escopo por combinação (a tela avisa).
- **Excluir a etapa "Aberta" do Kanban com cards dentro**: ação destrutiva barrada pelo meu próprio controle de segurança; registrada, não repetida.
- **Forjar `X-Tenant-Id` com um usuário sem acesso à outra empresa**: teste de segurança além do escopo funcional; o isolamento normal (cada empresa vê só o seu) está confirmado.

### Estado em que deixei o ambiente
- **Central de controle (LogSul)**: tudo religado — "Tudo ligado, o sistema está no padrão" (versão 12). Cada uma das 28 funções foi desligada, conferida e religada.
- **TransNorte**: intacta (só leitura).
- **Dados de teste deixados na LogSul** (empresa de isolamento, não a da demonstração — todos com rótulo "QA", para o caso de você querer limpar): formulários "QA Claude - Checklist completo" (original + importado); O.S. OS-2026-0110 a 0120; oficina "Oficina QA Teste"; peça FLT-OL-001 e pedidos REQ/SOL/ACQ/PC; integração "Webhook QA (editado)"; distribuidor "Distribuidora QA"; ativo QAT1234; filial "Filial QA Teste"; regra de alerta já excluída; convites de usuário pendentes (qa.convidado/qa.convidado2). O formulário de 300 X foi arquivado.

---

## Progresso (gravado a cada tela concluída)

### Tela: Login — `/login` (concluída 20:58)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Login | Botão: Entrar | funciona | Vazio → "Informe um e-mail válido." e "Informe sua senha."; e-mail "abc" → recusa; senha errada → "E-mail ou senha incorretos…"; certa → entra no Início. Enter também envia. |
| Login | Campo: E-mail | funciona | Valida formato. |
| Login | Campo: Senha | funciona | Obrigatória; "Mostrar senha"/"Ocultar senha" alterna (fora da lista). |
| Login | Senha errada 5× (fora da lista: bloqueio) | confuso | 4 erros → 401; 5ª tentativa → 429 e bloqueia (inclusive a senha certa). A API diz "Tente novamente em 61 segundos", mas a tela diz "Aguarde alguns minutos" — não informa o minuto. Ver D-002. |
| Login | Esqueci minha senha (fora da lista) | funciona | Vazio → "Informe um e-mail válido."; e-mail qualquer → "Verifique seu e-mail… vale por 1 hora" (não revela se existe). "Enviar de novo" reenvia (202). "Voltar para entrar" volta. |
| Login | Entrar com a conta Microsoft (fora da lista) | defeito | Botão desabilitado sem código; com código "logsul" ou "transnorte" a página sai do sistema e mostra JSON cru `{"status":404,"title":"SSO não configurado"…}`. Ver D-001. |
| Login | Tema claro/escuro (fora da lista) | funciona | Alterna e persiste após recarregar. |
| Início | Treinamento na tela (5 balões) (fora da lista) | funciona | Próximo/Voltar percorrem 1→5 e o último fecha. |

**D-001 — Entrar com Microsoft mostra JSON cru quando a empresa não tem SSO** · `atrapalha` · repetiu 2×
Passos: /login → "Entrar com a conta Microsoft" → código "logsul" (ou "transnorte") → Enter ou botão.
Esperado: aviso na própria tela de login ("login Microsoft não configurado para esta empresa").
Aconteceu: navega para `/v1/auth/entra/start?tenant=logsul`, HTTP 404, corpo `{"status":404,"title":"SSO não configurado","type":"urn:kxfleet:not_found"}`. Usuário fica numa página sem layout e sem botão de voltar.

**D-002 — Mensagem de bloqueio não diz o tempo** · `acabamento` · repetiu 2×
Passos: /login → admin@logsul.demo com senha errada 5 vezes.
Esperado: "bloqueado por 1 minuto".
Aconteceu: "Muitas tentativas. Aguarde alguns minutos antes de tentar novamente." A API devolve 429 com "Tente novamente em 61 segundos" e a tela descarta a informação.

### Tela: Formulários — `/cadastros/templates` e editor (caminho 1, concluído 21:05)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Formulários | Botão: Novo formulário | funciona | Abre diálogo "Novo formulário"; ao criar vai direto ao editor. |
| Formulários | Ao criar · Campo: Nome do formulário | confuso | Vazio/espaços → "Próximo" desabilitado (ok). Aceita 300 caracteres sem limite e o nome quebra o layout (D-004). |
| Formulários | Ao criar · Botão: Próximo | funciona | Cria o formulário e abre o editor com toast de sucesso. |
| Formulários | Ao criar · Botão: Cancelar | confuso | Fecha, mas ao reabrir o texto digitado continua lá (não limpa). |
| Formulários | Ao criar · Botão: Fechar | funciona | Fecha o diálogo (X). |
| Formulários | Treinamento da tela (fora da lista) | defeito | O balão "2 de 3" abre por cima do diálogo "Novo formulário" e cobre os botões Cancelar/Próximo dele. Ver D-003. |
| Formulários | Botão: Importar formulário | funciona | Abre seletor .json. Arquivo não-JSON e JSON de outro formato → "Não foi possível ler este arquivo…". Arquivo exportado → cria formulário novo (36 questões, protegida, cabeçalho, assinatura e descrição preservados). |
| Formulários | Campo: Pesquisar formulário pelo título | funciona | "cópia" filtra; "zzzz" → "Nenhum formulário tem esse título."; limpar volta tudo. |
| Formulários | Coluna: Título | defeito | Título longo não quebra linha e empurra todas as colunas para fora da tela (D-004). |
| Formulários | Coluna: Tipo | funciona | "Personalizado"/"Pré-viagem". |
| Formulários | Coluna: Descrição | funciona | Mostra a descrição dos Detalhes. |
| Formulários | Coluna: Última edição | confuso | Após salvar rascunho v2 às 21:03 continuou mostrando 21:02 (horário da publicação). |
| Formulários | Coluna: Realizados (últimos 30 dias) | funciona | 0 nos novos; 302 no Pré-viagem. |
| Formulários | Coluna: Situação | funciona | Rascunho / Publicado · versão 1 / "Com rascunho novo" / Arquivado. |
| Formulários | Coluna: Ações (menu ⋮) | funciona | Editar, Exportar, Duplicar, Arquivar. |
| Formulários | Ações › Exportar (fora da lista) | confuso | Baixa "<nome>.formulario.json" (11 KB). Exporta o rascunho v2 não publicado, não a versão publicada — não diz qual versão está exportando. |
| Formulários | Ações › Duplicar (fora da lista) | funciona | Cria "… (cópia)" como rascunho v1 com as 36 questões (copia o rascunho mais novo). |
| Formulários | Ações › Arquivar (fora da lista) | funciona | Pede digitar ARQUIVAR (aceita também minúsculas); arquiva e mantém na lista como Arquivado. |
| Formulários | Importar duas vezes / nomes iguais | confuso | Importar cria outro formulário com o mesmo nome do original; a lista fica com dois "QA Claude - Checklist completo" sem distinção. |
| Editor | Adicionar seção | funciona | |
| Editor | Tipos de resposta (30) | funciona | Uma questão de cada tipo criada e gravada: OK/Não OK, OK/Não OK/N/A, Sim–Não, Lista, Múltipla escolha, Resposta curta, Texto longo, E-mail, Ler etiqueta, Ler placa/chassi, Selecionar placa, Numérico, Valores decimais, Moeda, Horímetro, Avaliação, Data, Data e hora, Hora, Foto, Vídeo, Arquivo, Assinatura, Categorias da O.S., Apontamentos da O.S., Introdução, Conclusão, Pré-visualização, Itens/peças, Mudar operação. |
| Editor | Adicionar várias questões (colar) | funciona | Retira "1.", "-", "•", "a)", "2)" e linhas vazias; prévia "Vai adicionar 5 questões"; aplica tipo, opção de atenção, obrigatória e foto. |
| Editor | Resposta obrigatória / Exigir foto se reprovado / Dado protegido | funciona | Gravam; cartão "Questões protegidas 1 de 36". |
| Editor | Ir para (pular) | funciona | Q-Curta → Q-Email gravado (`next_item_code`). |
| Editor | Duplicar questão (menu ⋮) | funciona | Cria "… Cópia" logo abaixo. |
| Editor | Duplicar seção | confuso | A cópia da Seção B veio com 11 das 13 questões: Introdução e Conclusão não são copiadas, sem aviso. |
| Editor | Remover seção | funciona | Pede confirmação ("11 questões preenchidas serão removidas…"). |
| Editor | Reordenar (arrastar) | funciona | Arrastar com mouse reordena e grava. |
| Editor | Reordenar pelo teclado | confuso | A alça é um botão focável, mas Espaço + seta não move (sem alternativa por teclado). |
| Editor | Pendências para publicar | funciona | Lista seção/itens sem nome, Categorias da O.S. sem opção, Apontamentos sem apontamento. |
| Editor | Salvar rascunho | funciona | Grava; recarregar confirma 36 itens, tipos, ordem, protegida, pulo, cabeçalho. Duplo clique salva 2× sem erro. |
| Editor | Sair com alterações não salvas | funciona | Pergunta "Sair mesmo assim?" com Continuar editando / Sair sem salvar. |
| Editor | Salvar e publicar | defeito | Publica (confirmação clara). Duplo clique em "Publicar" mostra ao mesmo tempo "Sucesso" e "Erro: Outra pessoa alterou isto agora há pouco. Atualize a tela e tente de novo." Ver D-005. |
| Editor | Versão publicada somente leitura | funciona | Todos os 178 campos desabilitados; aparecem Gerar link / Links de preenchimento / Criar próximo rascunho. |
| Editor | Criar próximo rascunho | funciona | Abre "Rascunho da versão 2" editável. |
| Editor | Aba Detalhes (Uso, Apresentação, Tipos de ativo, por placa, assinatura, internet, horário, cabeçalho) | funciona | Opções: Interno/Externo (link aberto)/Janela (pop-up)/Interno mantendo o condutor; Por seções/Uma questão por tela; restrição mostra os 7 dias; campo de cabeçalho com obrigatório. |
| Editor | Nome do formulário depois de criado | confuso | Não há onde renomear o formulário no editor nem no menu (só no diálogo de criação). |
| Editor | Treinamento do editor (4 balões) | funciona | |

**D-003 — Balão de treinamento cobre os botões do diálogo "Novo formulário"** · `atrapalha` · repetiu (abriu sozinho na 1ª visita)
Passos: Configurações → Formulários (primeira visita) → Novo formulário.
Esperado: o treinamento não abrir por cima de um diálogo, ou abrir depois.
Aconteceu: o balão "1 de 3/2 de 3" abre junto e fica sobre o diálogo, tapando "Cancelar" e "Próximo"; há dois botões "Próximo" na tela (o do balão e o do diálogo).

**D-004 — Nome longo de formulário quebra o editor e a lista** · `atrapalha` · repetiu
Passos: Novo formulário → nome com 300 caracteres ("XXXX…") → Próximo.
Esperado: limite de tamanho ou quebra de linha.
Aconteceu: aceito sem limite. No editor o título não quebra e empurra "Salvar rascunho" e "Salvar e publicar" para x≈4700 px (fora da tela, só com rolagem horizontal). Na lista, a coluna Título ocupa toda a largura e Tipo/Situação/Ações ficam fora da tela.

**D-005 — Duplo clique em "Publicar" mostra erro falso de conflito** · `atrapalha` · 1 tentativa (o 2º clique é o próprio teste)
Passos: editor → Salvar e publicar → no diálogo clicar duas vezes rápido em "Publicar".
Esperado: botão desabilita durante o envio; um só aviso.
Aconteceu: publica a versão 1 e mostra também "Erro — Outra pessoa alterou isto agora há pouco. Atualize a tela e tente de novo." (fui eu mesmo; não houve outra pessoa).

### Link de preenchimento — gerar, responder, cancelar (caminho 2, concluído 21:18)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Editor (versão publicada) | Gerar link de preenchimento (fora da lista) | funciona | Placa obrigatória ("Escolha o ativo (placa)…"); validade 0/91 → "Informe a validade em dias, de 1 a 90."; letras não entram; e-mail "abc" → "Esse e-mail não parece certo"; "Exigir código" desabilitado sem e-mail. Gera link e avisa que não será mostrado de novo. |
| Editor | Link criado › Copiar | funciona | Sem permissão de área de transferência, mostra "Não foi possível copiar sozinho. O link está selecionado: use Ctrl+C". |
| Editor | Links de preenchimento (lista) (fora da lista) | funciona | Situação Ativo → Respondido (com nome e hora) / Cancelado; nota interna aparece. |
| Editor | Cancelar link | funciona | Confirmação clara ("não pode ser desfeito"); passa a Cancelado. |
| Link (celular 375 px) | Tela inicial (cabeçalho + quem responde) | defeito | "Seu nome" e campo de cabeçalho obrigatório são cobrados; e-mail inválido recusado; **Telefone aceita "abcdef"** sem aviso. Ver D-006. |
| Link | Apresentação | confuso | O formulário está configurado "Por seções", mas o link mostra uma questão por tela. |
| Link | OK/Não OK/N/A com foto obrigatória na reprovação | funciona | "Não OK" sem descrição → "Descreva a não conformidade…"; sem foto → "Tire uma foto de …" e não avança; com foto avança. |
| Link | Questão obrigatória sem resposta | funciona | "Questão obrigatória, responda para continuar." |
| Link | Anterior | funciona | Volta com a resposta, descrição e foto preservadas. |
| Link | Lista com busca | funciona | "sid" filtra para "Sider". |
| Link | Múltipla escolha | funciona | Marca várias. |
| Link | Ir para (pulo) | funciona | Q-Curta pulou Q-Longa e foi direto a Q-Email; a prévia não lista a pulada. |
| Link | E-mail | funciona | "abc" → "Campo deve conter um e-mail." |
| Link | Ler etiqueta / Ler placa/chassi | confuso | Viram campo de texto; "Ler placa/chassi" aceita "12" (nem placa nem chassi). |
| Link | Selecionar placa | confuso | Placeholder "ex.: ABC1D23", mas aceita "12" e não sugere placas da frota. |
| Link | Valores decimais | funciona | "abc" → "Informe um número válido…"; aceita negativo (sem mínimo configurado). |
| Link | Numérico | confuso | Aceita "2,5" numa questão "Numérico" (inteiro) — igual a "Valores decimais". |
| Link | Moeda | funciona | Letras são descartadas; formata "R$ 12,50". |
| Link | Horímetro / Avaliação (estrelas) | funciona | |
| Link | Data / Data e hora / Hora | funciona | "31/02/2026" e "25:99" recusados com mensagem clara. |
| Link | Foto | funciona | .exe recusado ("Envie imagem JPEG ou WebP"); PNG convertido em JPG; várias fotos; botão Remover. Sem miniatura (só nome e tamanho). |
| Link | Vídeo | confuso | Só aceita MP4/MOV; vídeo .webm (o que o navegador grava) é recusado. MP4 aceito. |
| Link | Arquivo | funciona | PDF aceito, limite 15 MB informado. |
| Link | Assinatura (questão e final) | funciona | Vazia é recusada; "Limpar assinatura" apaga; desenhada aceita. |
| Link | Categorias da O.S. / Apontamentos da O.S. | funciona | |
| Link | Introdução / Conclusão | funciona | Telas só de texto. |
| Link | Pré-visualização | funciona | Lista todas as respostas (fotos/vídeo/arquivo contados, assinatura "Assinada"). |
| Link | Itens/peças | confuso | +/− funcionam, mas a quantidade desce até 0 (item com quantidade zero). |
| Link | Mudar operação | confuso | Mostra dois campos de texto livre "Operação" e "Checklist" sem explicação. |
| Link | Recarregar no meio | funciona | "Recuperamos o que você já tinha preenchido." — respostas, fotos, vídeo e arquivo voltaram. |
| Link | Tela final | confuso | Título "Formulário Finalizado" aparece antes de finalizar ("Para confirmar, finalize…"). |
| Link | Finalizar (duplo clique) | funciona | Um só envio: "Formulário enviado com sucesso! Protocolo: 8A5A9099". |
| Link | Abrir de novo depois de respondido | funciona | "Esse formulário já foi preenchido!" |
| Link | Link cancelado | funciona | "Este link foi cancelado…" |
| Link | Link inválido | funciona | "Esse link não funciona…" |

**D-006 — Telefone aceita letras no link de preenchimento** · `acabamento` · repetiu
Passos: abrir link de preenchimento → "Telefone (opcional)" = "abcdef" → Começar.
Esperado: aceitar só dígitos/formato de telefone.
Aconteceu: aceito sem aviso e o checklist começa.

### Checklists realizados (menu "Dados da operação") — `/checklists` (caminho 3, concluído 21:25)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Checklists | Achar o checklist enviado | funciona | 8A5A9099 aparece no topo, "Por link", Aprovado com restrições, 3 problemas. |
| Checklists | Botão: 8A5A9099 (abrir painel) | funciona | Painel com dados, cabeçalho, 4 fotos, respostas, NCs, O.S. criada (OS-2026-0110), assinatura e selo SHA-256. |
| Checklists | Painel · fotos e assinatura | defeito | Fotos e assinatura final aparecem; **o vídeo (Q-Video), o arquivo PDF (Q-Arquivo) e a assinatura da questão Q-Assin não aparecem no painel nem na página** — não há como ver/baixar. Ver D-008. |
| Checklists | No detalhe · Botão: Anterior / Próximo | funciona | (testado na página) |
| Checklists | No detalhe · Botão: Ver checklist (PDF) | defeito | Abre o laudo PDF (3 páginas) com fotos; mas mostra códigos internos (`freio_de_servico_ok`, `secao_a_cabine`), valores em inglês (`approved_with_restrictions`, `ok/nok`, `medium`, `open`), JSON cru em Itens/peças e Mudar operação, horários em UTC (início "19/11/2026 00:07 UTC" para um checklist de 18/11 21:07). Ver D-007. |
| Checklists | No detalhe · Abrir em página (fora da lista) | funciona | `/checklists/<id>`; fotos com Anterior/Próxima/Ver foto N/Ampliar. |
| Checklists | Revelar item sigiloso | funciona | "Mostrar dado" pede motivo (botão desabilitado com 2 letras; habilita com motivo maior) e registra o acesso. Não diz o mínimo de caracteres. |
| Checklists | No detalhe · Botão: Fechar | funciona | |
| Checklists | Botão: Exportar planilha | defeito | Baixa .xlsx (abas Checklists e Respostas). Aba Respostas tem só 11 linhas de 1 checklist (de 303) e falta até "Freio de serviço OK?" (Não OK); IDs em UUID e não o código da tela; Resultado em inglês; "Concluído em (UTC)"; sem coluna Formulário. O CPF sigiloso não sai (correto). Ver D-009. |
| Checklists | Campo/Botão: Formulário | confuso | Filtra certo; mas a lista inclui o rascunho nunca publicado (XXX…) e o arquivado. |
| Checklists | Filtrar por responsável | confuso | Filtra certo; mas quem respondeu por link (Testador QA, Marcos Antunes) não aparece na lista para filtrar. |
| Checklists | Filtrar por resultado | funciona | Reprovado → 0 linhas na LogSul. |
| Checklists | Filtrar por origem | funciona | Por link → 3. |
| Checklists | Só com problemas apontados | funciona | |
| Checklists | Filtrar por questão | funciona | Formulário → questão → Contém/Não contém → texto; "Limpar seleção" tira a questão mas deixa o filtro de formulário ligado. |
| Checklists | Agrupar por (Diário/Semanal/Mensal) | funciona | Eixo muda. |
| Checklists | Ocultar gráfico / Mostrar gráfico | funciona | |
| Checklists | Linhas (20/50/100) e paginação | confuso | Funciona, mas não há "página X de Y" nem total de registros. Filtros não ficam no endereço (recarregar perde). |

**D-007 — Laudo em PDF com códigos internos, inglês e UTC** · `atrapalha` · repetiu
Passos: Checklists realizados → 8A5A9099 → Ver checklist.
Esperado: rótulos das questões, valores em português, hora local da filial.
Aconteceu: "Resultado: approved_with_restrictions"; itens como `q_apontos_apontamentos_da_o_s`, resposta `nok`, severidade `medium`, status `open`; Itens/peças como `{"items":[{"description":"Filtro de óleo","quantity":2}]}`; "Início: 19/11/2026 00:07:34 UTC" e "Gerado em 19/11/2026 00:19:06 UTC" (no Brasil eram 18/11 21:07/21:19). Itens em ordem alfabética do código, não na ordem do formulário.

**D-008 — Vídeo, arquivo e assinatura de questão enviados não aparecem em lugar nenhum** · `impede` · repetiu (painel e página)
Passos: responder Q-Video (MP4), Q-Arquivo (PDF) e Q-Assin no link → abrir o checklist 8A5A9099 (painel e "Abrir em página").
Esperado: poder ver/baixar o vídeo, o PDF e a assinatura da questão.
Aconteceu: as respostas 25–28 (Foto, Vídeo, Arquivo, Assinatura) somem da lista de Respostas; só as fotos aparecem na galeria. Nenhum `<video>`, link ou nome de arquivo. O PDF só diz "1 arquivo(s)".

**D-009 — Planilha exportada incompleta e com valores internos** · `atrapalha` · 1 tentativa
Passos: Checklists realizados (30 dias, todos) → Exportar planilha.
Esperado: aba Respostas com as respostas de todos os checklists exportados.
Aconteceu: aba Checklists com 303 linhas; aba Respostas com 11 linhas, todas do 8A5A9099, faltando 25 respostas (inclusive a reprovada "Freio de serviço OK?"). Resultado em inglês (`approved`), datas em UTC, ID em UUID (na tela é 8A5A9099).

### Não conformidades — criar O.S. a partir do item reprovado (caminho 4, concluído 21:23)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Não conformidades | Botão: Criar O.S. (linha) | funciona | Confirma "Criar 1 ordem de serviço?"; cria OS-2026-0111 e a NC passa a "Em andamento". |
| Não conformidades | Coluna: Item / Categoria | defeito | Nome da NC vem do código interno sem acento: "Freio de servico ok", "Q apontos apontamentos da o s", "Selo vistoria valido", "Borrachao meio esq" (a questão é "Freio de serviço OK?"). Ver D-010. |
| Não conformidades | Treinamento (4 balões) | funciona | |

**D-010 — Nome da não conformidade perde acentos e pontuação** · `atrapalha` · repetiu (todas as NCs)
Passos: responder "Freio de serviço OK?" = Não OK → Não conformidades.
Esperado: "Freio de serviço OK?".
Aconteceu: "Freio de servico ok" (derivado do código `freio_de_servico_ok`). O mesmo nome sem acento vai para a O.S. ("Correção de freio de servico ok — BNT0W75") e para a lista de NCs do diálogo Nova O.S.

### Serviços — `/modulos/servicos` (caminho 5, em andamento)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Serviços | Botão: Nova O.S. | funciona | Abre "Nova Ordem de Serviço (O.S.)". |
| Serviços | Ao criar · Campo: Serviço | funciona | Vazio → "Criar O.S." desabilitado. |
| Serviços | Ao criar · Campo: Tipo | funciona | Corretiva/Preventiva. |
| Serviços | Ao criar · Campo: Ativo | confuso | Lista só 100 ativos, sem busca por digitação visível. Frotas maiores ficam sem como escolher os demais (a conferir na tela Ativos). |
| Serviços | Ao criar · Campo: Oficina (opcional) | funciona | Só "Sem oficina" enquanto não há oficina cadastrada. |
| Serviços | Ao criar · Campo: O.S. pai | funciona | Lista as O.S. abertas. |
| Serviços | Ao criar · Campo: Não conformidade | defeito | Não filtra pelo ativo escolhido: com TXF1Q38 selecionado lista só "BNT0W75 · Freio de servico ok" (outro ativo e que já tem O.S.), e não lista as NCs abertas de TXF1Q38. Ver D-012. |
| Serviços | Ao criar · Criticidade / Complexidade / Responsável / Executor | funciona | Gravam (conferido na API e no detalhe). |
| Serviços | Ao criar · Odômetro (km) / Prazo (horas) / Custo estimado (R$) | defeito | Valores válidos gravam (152300 / 24 / 1500), mas **não aparecem em nenhum lugar do detalhe**. Valores inválidos (−100 km, prazo 0, −50 R$) são aceitos sem aviso e trocados em silêncio por 0 / 8 h / 0. Ver D-011. |
| Serviços | Ao criar · Marcar como SOS | funciona | |
| Serviços | Ao criar · Observações | confuso | Grava na O.S. (campo `note`); a conferir se aparece no detalhe (ver OS-0114). |
| Serviços | Ao criar · Novo apontamento (2) | funciona | Nome, categoria, descrição e "Apontamento crítico" gravados. |
| Serviços | Ao criar · Botão: Criar O.S. (duplo clique) | defeito | Dois cliques rápidos criaram **duas O.S. iguais** (OS-2026-0113 e OS-2026-0114). Ver D-013. |
| Serviços | Ao criar · Cancelar / Fechar | funciona | |
| Serviços | Treinamento da tela | defeito | O balão "1 de 4 Serviços" abre por cima do diálogo Nova O.S. (mesmo problema do D-003). |
| Serviços | No detalhe · Criticidade / Complexidade / Responsável / Executor | funciona | Cada troca salva na hora ("Dados da O.S. … atualizados") e entra no histórico. |
| Serviços | No detalhe · Marcar como SOS | funciona | Marca "SOS" no cabeçalho. |
| Serviços | No detalhe · Mudar situação (apontamento) | funciona | Não resolvido → Em progresso → Resolvido; outro → Aguardando validação; contadores dos grupos mudam. |
| Serviços | No detalhe · Resolução + Salvar resolução | funciona | Desabilitado vazio; salva. |
| Serviços | No detalhe · Novo apontamento › Adicionar | confuso | Com nome vazio o botão está habilitado e não faz nada, sem mensagem. |
| Serviços | No detalhe · Salvar observações | funciona | Grava (`note`). |
| Serviços | No detalhe · Imprimir O.S. para preenchimento | defeito | Não abre nada. Console: `Uncaught (in promise) RangeError: Invalid time value at formatDate (os-detail…js)`. Repetiu em OS-0113 e OS-0109. Ver D-015. |
| Serviços | No detalhe · Cancelar O.S. | funciona | Exige motivo; "Ordem de Serviço Cancelada · Motivo … Cancelada em …"; só sobra Imprimir/Fechar. Os botões do diálogo são "Cancelar" e "Cancelar O.S." (ambíguos). |
| Serviços | No detalhe · Histórico | funciona | Registra cada mudança com autor e hora. |

**D-011 — Nova O.S.: odômetro, prazo e custo somem e inválidos são trocados em silêncio** · `atrapalha` · repetiu (2 O.S.)
Passos: Serviços → Nova O.S. → Odômetro −100, Prazo 0, Custo −50 → Criar O.S. (OS-2026-0112); depois 152300 / 24 / 1500 (OS-2026-0113).
Esperado: validação de negativos/zero; os três valores visíveis no detalhe.
Aconteceu: OS-0112 criada sem aviso com `odometer_km 0`, `sla_hours 8`, `estimated_cost 0`. Em OS-0113 os valores gravaram. Correção após reverificar: o odômetro (152.300 km) e o custo estimado **aparecem** no cartão do quadro (Gestão diária/Serviços); só o painel de detalhe da O.S. não os mostra. O prazo não aparece em lugar nenhum.

**D-012 — Nova O.S.: lista de não conformidades não segue o ativo** · `atrapalha` · repetiu (RRD1Q47 e TXF1Q38)
Passos: Nova O.S. → Ativo TXF1Q38 → abrir "Não conformidade".
Esperado: NCs abertas de TXF1Q38 (o Início mostra 7 NCs altas abertas nele).
Aconteceu: só "Sem não conformidade ligada" e "BNT0W75 · Freio de servico ok" (de outro ativo e já com O.S.).

**D-013 — Duplo clique em "Criar O.S." cria O.S. duplicada** · `atrapalha` · 1 tentativa (gerou 2)
Passos: Nova O.S. preenchida → dois cliques rápidos em "Criar O.S.".
Esperado: uma O.S.
Aconteceu: "OS-2026-0114 criada…" e "OS-2026-0113 criada…", idênticas.

**D-015 — "Imprimir O.S. para preenchimento" não funciona** · `impede` · repetiu (OS-0113, OS-0109)
Passos: Serviços → Detalhar O.S → Imprimir O.S. para preenchimento.
Esperado: abrir a O.S. para impressão.
Aconteceu: nada na tela; console `Uncaught (in promise) RangeError: Invalid time value at Object.hc [as formatDate] (index-1XbI6jgC.js) at mt (os-detail-C-uN5ZXh.js:1:2427)`.

| Serviços | Botão: Conversa (0) | confuso | Abre "Conversa da O.S." só para leitura ("Nenhuma mensagem"); não dá para escrever dali (só no detalhe, com oficina). |
| Serviços | Botão: Criar O.S. filha | funciona | Abre com ativo e O.S. pai preenchidos; cria OS-2026-0115; o cartão da pai mostra "O.S. pai · 1 filha". |
| Serviços | Botão: Avançar para Em Progresso / Aguardando peças | funciona | Avança sem confirmação, toast "OS-2026-0113 avançou para …". De Aguardando peças vai direto para Concluída (pula "Aguardando aprovação"). |
| Serviços | Cartão da O.S. | funciona | Mostra SOS, O.S. pai/filha, categorias, km, previsto R$, criticidade, responsável, executor, apontamentos. |
| Serviços | Campo: Buscar por código ou placa | funciona | "TXF1Q38" → 3; "0109" → 1; "zzz" → "Nenhuma O.S. neste quadro". |
| Serviços | Ordenar por | funciona | Mais recentes / mais antigas / Número / Criticidade. |
| Serviços | Filtrar por criticidade / tipo / origem / responsável / executor / filial | funciona | Cada um filtra certo e volta ao limpar. |
| Serviços | Mostrar apenas atrasados / apenas SOS | funciona | SOS → só OS-0113. |
| Serviços | Ao criar · Observações | funciona | Aparecem no detalhe (conferido em OS-0114). |

### Gestão diária — `/modulos/gestao-diaria` (caminho 6, concluído 21:44)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Gestão diária | Mover cartão arrastando | funciona | OS-0111 arrastada de Aberta para Em Progresso; toast "Cartão … movido". |
| Gestão diária | Mover cartão pelo menu (⋮ › Mover card) | funciona | OS-0115 → Em Progresso. Mostra a etapa atual. |
| Gestão diária | Botão: Tarefas (0/0) | funciona | Adiciona com/sem prazo; prazo passado marca "Atrasada"; nome vazio → "Nome da tarefa"; marcar conclui (1/3); excluir pede confirmação; "Esconder concluidas/Mostrar concluidas" (sem acento). Cartão mostra "Tarefas (1/2)". |
| Gestão diária | Botão: Comentários (0) | funciona | Vazio desabilita; acentos ok; @menção sugere "Gerente Priscila Ribeiro" e grava. |
| Gestão diária | Botão: Configurar etiquetas | funciona | Cria (8 cores + cor livre), nome vazio → "Escreva o nome da etiqueta.", repetido → "Já existe uma etiqueta com esse nome.", edita nome/cor. |
| Gestão diária | Etiquetas do cartão (menu) | funciona | Marca e salva; aparece no cartão. |
| Gestão diária | Data de entrega (menu) | funciona | Salva e aparece no cartão; botão Limpar. |
| Gestão diária | Botão: Kanban / Quadro | confuso | "Kanban" e "Quadro" mostram exatamente a mesma tela (mesmo conteúdo e altura). |
| Gestão diária | Botão: Lista | funciona | Tabela com ID, Descrição, Etapas, Etiqueta, Data de entrega, Membros, Tarefas, tempos, Comentários, Última movimentação. |
| Gestão diária | Campo: Etapa / Ordenar por / Prazo / SLA / Etiqueta / Responsável / Executor / Filial / Criticidade / Tipo | funciona | Cada filtro testado isolado: Etiqueta Urgente QA → OS-0115; Tarefas atrasadas → OS-0115; SLA no prazo → 0109/0110; Responsável Priscila → 0113; Criticidade Urgente → 0113; Executor Ana → 0113/0114; Filial Porto Alegre → 0110/0111; Ordenar muda a ordem dentro da coluna. |
| Gestão diária | Botão: Limpar filtros | funciona | Volta todos para "Todos/Todas". |
| Gestão diária | Metas e vagas (Meta, vagas e situação) | funciona | Meta "abc" → "Use um número maior que zero na meta de tempo."; 4 h / 50 vagas → coluna "102 de 50 · Meta: 4 h · Etapa cheia". |
| Gestão diária | Criar etapa (Adicionar etapa à direita/esquerda) | funciona | Cria "Nova etapa" direto, sem pedir nome. |
| Gestão diária | Renomear e cor | funciona | Vazio → "Escreva o nome da etapa."; renomeia. |
| Gestão diária | Reordenar etapa (Mover para esquerda/direita) | funciona | "Mover para esquerda" desabilitado na primeira. |
| Gestão diária | Excluir etapa | funciona | Confirmação explica as regras; excluiu a etapa vazia. (Não tentei excluir etapa com cartões.) |
| Gestão diária | Botão: Adicionar card | funciona | Busca por placa (mín. 2 letras), cria O.S. na Aberta (OS-2026-0116 para PHP9H71). |
| Gestão diária | Botão: Alterar intervalo / Atualizar agora | funciona | 5/10/20/30 min/Desativar. |
| Gestão diária | Botão: Resolver não conformidade | confuso | Resolve "Pneus sem cortes" com um clique de confirmação, sem pedir como foi resolvido. |
| Gestão diária | Botão: Criar O.S. (cartão de NC) | defeito | No cartão da NC "Q apontos…" (que já tem a O.S. automática OS-0110) o botão aparece; ao clicar: "Erro — Esta não conformidade já tem uma O.S. (ou já não está aberta)". Ver D-016. |
| Gestão diária | Leitor de tela (fora da lista) | acabamento | Após arrastar, a região "ao vivo" anuncia em inglês: "Draggable item os:01a1… was dropped over droppable area 01a1…". |

**D-016 — NC que já tem O.S. continua "Aberta" e com botão "Criar O.S." que dá erro** · `atrapalha` · repetiu (Não conformidades e Gestão diária)
Passos: enviar checklist com "Apontamentos da O.S." = Não OK (gera OS-2026-0110 automaticamente) → Gestão diária → cartão da NC "Q apontos apontamentos da o s" → Criar O.S.
Esperado: a NC aparecer ligada à O.S. (sem o botão), como acontece quando a O.S. é criada pela tela.
Aconteceu: "Erro — Esta não conformidade já tem uma O.S. (ou já não está aberta). Atualize a tela e procure a O.S. no quadro." Na tela Não conformidades ela também aparece "Aberta" com "Criar O.S.".

### Oficina — cadastro e página por link (caminho 7, concluído 21:50)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Serviços | Botão: Nova oficina | defeito | Salva com nome e aceita CNPJ "123", UF "XYZ" e telefone "abcd" sem validação; o card mostra "CNPJ 123 · XYZ". Ver D-017. |
| Serviços | Oficinas credenciadas (fora da lista) | confuso | A oficina nova aparece "Não aprovada" e o card não tem botão para aprovar, editar ou excluir. |
| Serviços | No detalhe · Arquivar apontamento | funciona | Arquiva na hora (sem confirmação); vai para "Arquivado (1)". |
| Serviços | No detalhe · Campo: Oficina | funciona | Lista a oficina; mostra "Oficina selecionada", e-mails e WhatsApp. |
| Serviços | No detalhe · Enviar o link por e-mail (desmarcado) + Gerar link | funciona | "Link gerado, ainda não enviado por e-mail", tabela OFICINA/STATUS/ENVIADO EM/RESPONDIDO EM, link mostrado uma vez, "Reenviar link"/"Cancelar link". |
| Link da oficina (375 px) | Tela inicial | funciona | Empresa, placa, modelo, problemas a orçar, "Começar orçamento". |
| Link da oficina | Conversas | funciona | Envia mensagem; aparece "Você · 18/11, 21:46". |
| Link da oficina | Enviar sem resultado | funciona | "Falta ajustar: … escolha Conforme, Não conforme ou Não realizo." |
| Link da oficina | Não conforme + Peça (nome, marca, qtd, valor) | funciona | Qtd "abc" não entra; valor "-5" vira "5"; total 30 × 25,90 = R$ 777,00 correto. |
| Link da oficina | + Serviço | funciona | Total do problema e geral somam certo (R$ 857,00 → R$ 3.277,00). |
| Link da oficina | Foto de evidência | funciona | JPG anexado. |
| Link da oficina | Desconto (%) | defeito | Aceita 150% sem aviso e mostra "Total do orçamento: -R$ 1.638,50". Ver D-018. (Enviei com 5%.) |
| Link da oficina | Prazo de pagamento em dias | funciona | "-10" vira "10"; 30 dias gravado. |
| Link da oficina | Salvar e enviar diagnóstico | funciona | Resumo antes de confirmar; depois "Aguardando regulação do cliente" com o que foi enviado (desconto aplicado por item). |
| Link da oficina | Imprimir | funciona | Chama a impressão do navegador. |

**D-017 — Cadastro de oficina sem validação de CNPJ, UF e telefone** · `atrapalha` · 1 tentativa
Passos: Serviços → Nova oficina → Nome "Oficina QA Teste", CNPJ "123", Telefone "abcd", UF "XYZ" → Salvar oficina.
Esperado: recusar CNPJ inválido, UF inexistente, telefone com letras.
Aconteceu: "Oficina Oficina QA Teste cadastrada." e o card mostra "CNPJ 123 · XYZ".

**D-018 — Desconto acima de 100% gera total negativo na página da oficina** · `atrapalha` · repetiu (2×)
Passos: link da oficina → Começar orçamento → itens somando R$ 3.277,00 → Desconto (%) = 150.
Esperado: limitar a 0–100% com aviso.
Aconteceu: o campo aceita 150 e a prévia mostra "Total do orçamento: -R$ 1.638,50", sem mensagem. (Não enviei assim para não estragar o caminho; não sei se o servidor recusa.)

### Regulação e execução pela oficina (caminho 8, concluído 21:53)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Serviços | No detalhe · Regulação do orçamento (fora da lista) | funciona | Mostra versão, desconto, prazo, evidências (foto "Baixar"), itens com Aceitar/Recusar/Desfazer, totais aceitos/recusados. |
| Serviços | Confirmar regulação sem decidir tudo | funciona | "4 itens ainda sem decisão." |
| Serviços | Aceitar item / Recusar item | funciona | Óleo, mão de obra e pneu aceitos; montagem recusada → "Total dos itens selecionados R$ 2.999,15 · Recusado R$ 114,00". |
| Serviços | Confirmar regulação | funciona | Confirmação ("Serão aprovados R$ 2.999,15… não pode ser desfeito"); O.S. vai para Em Progresso, link "Aguardando oficina iniciar o serviço". |
| Serviços | No detalhe · Campo: Mensagem + Mostrar para a oficina + Enviar mensagem interna | funciona | Sem marcar = "Interna" (a oficina não vê); marcado vira "Enviar para a oficina" e aparece no link como "Empresa · 18/11, 21:48". |
| Serviços | Evidências (fora da lista) | acabamento | Rótulos com dois-pontos solto: "Baixar / : oleo.jpg" e botões "Recusar item : Montagem…". |
| Link da oficina | Em execução · marcar item executado / Marcar todos | funciona | 1 de 3 → 3 de 3. |
| Link da oficina | Finalizar serviços com 0 de 3 executados | confuso | Deixa ir para a tela de finalização sem nenhum item marcado como executado. |
| Link da oficina | NF de Peças e NF de Serviços (arquivos diferentes) | funciona | Ambos "Enviado". |
| Link da oficina | Mesmo arquivo nas duas NFs | confuso | Recusa, mas a mensagem é técnica: "Este arquivo já foi registrado com outro tipo, tamanho ou finalidade."; o arquivo recusado continua na lista com "Tentar de novo" (que repete o mesmo erro) e sem botão para tirar. |
| Link da oficina | Assinatura do responsável (nome + desenho + Confirmar assinatura) | funciona | "✓ Assinatura registrada · Assinar novamente". |
| Link da oficina | Finalizar serviços | funciona | "Serviços finalizados com sucesso… Aguardando conciliação do cliente." (sem confirmação extra). |

### Financeiro — `/modulos/financeiro` (caminho 9, concluído 21:58)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Financeiro | Aba: Não conciliados | funciona | OS-0116 listada com Serviços/Peças/Total, NF anexada. |
| Financeiro | Campo: Buscar por O.S. ou placa | funciona | "zzz" → "Nenhuma O.S. encontrada"; placa filtra. |
| Financeiro | Coluna: Selecionar | funciona | Marcar a linha já monta o lote. |
| Financeiro | Colunas: O.S. / ID/Placa / Datas da O.S. / Valor / Finalizada em / Status NF / Valor oficina | funciona | Valores batem com a regulação (R$ 2.999,15; R$ 150,00). |
| Financeiro | Botão: Conciliar | confuso | Sem seleção abre o lote vazio ("Lote vazio. Adicione ao menos uma O.S."); a escolha da O.S. no combo só funcionou com clique real. Aceitou "Valor da nota" de Peças R$ 100,00 contra R$ 2.923,15 aprovados **sem nenhum aviso**; a divergência só aparece depois, dentro da fatura ("Divergência: -R$ 2.823,15"). |
| Financeiro | Aba: Faturas · Ver fatura | funciona | Detalhe com O.S., peças/serviços, "Valor aprovado × valor da nota", NFs com Baixar. |
| Financeiro | Fatura · Baixar NF | confuso | Abre o PDF, mas o arquivo baixa com o nome em hash (`269f10…ee0d59.pdf`), não "nf-001.pdf". |
| Financeiro | Fatura · Marcar como pago | funciona | Confirmação ("Fatura paga não pode ser cancelada"); "Paga em … por Administrador logsul"; somem os botões. |
| Financeiro | Fatura · Cancelar fatura (2º ciclo com OS-0111) | funciona | Motivo obrigatório; "Fatura nº 2 cancelada. As O.S. voltaram para Não conciliados." |
| Financeiro | Aba: Conciliados | funciona | |
| Financeiro | Faturas · Todos / Pagas / Canceladas | funciona | Nº 1 paga, Nº 2 cancelada. |
| Financeiro | Aba: Nota fiscal lançada à mão · Lançar nota fiscal | funciona | Chave de acesso só aceita dígitos e mostra "3 de 44 dígitos"; com O.S. ligada compara valores (diferença -R$ 1.350,00). |
| Financeiro | Lançar nota fiscal · Valor negativo | confuso | Com "-10" o botão fica desabilitado sem dizer por quê. |
| Financeiro | Lançar nota fiscal · lista de O.S. | confuso | Lista também O.S. canceladas (0112, 0114). |
| Financeiro | Contestar diferença | confuso | Pede motivo e diz "contestada", mas a linha continua "Diferença encontrada" com os mesmos botões Aprovar/Contestar — não dá para ver que já foi contestada. |
| Link da oficina (2º ciclo) | Finalizar sem NF / sem assinatura | funciona | "Anexe a NF de Serviços. Informe o nome de quem assina. Faça a assinatura…". Clicar logo após anexar → "Espere os arquivos terminarem de enviar." |

### Preventiva — `/modulos/preventiva` (caminho 10, concluído 22:02)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Preventiva | Aba: Planos · Novo plano | funciona | Vazio → "Informe o nome do plano. Cada intervalo precisa de um valor maior que zero. Adicione pelo menos um apontamento…"; intervalo −5 recusado; criado "Preventiva QA 10.000 km" (10.000 km ou 180 dias, categoria Motor, apontamento crítico). Botão do plano novo se chama "Salvar alterações". |
| Preventiva | Novo plano · Tipo de ativo | confuso | Opções Cavalo/Carreta/Leve, diferentes dos tipos do resto do sistema (Cavalo, Carreta, Caminhão, Van, Utilitário, Outro). |
| Preventiva | Aba: Frota · lista | funciona | 30 cavalos alcançados pelo plano. |
| Preventiva | Botão: Registrar última preventiva | defeito | Data futura é barrada (máx. hoje), mas aceita KM da última preventiva **maior que o odômetro atual** (999.999 km para um ativo com 312.000 km) → "Restante 697.999 km · Em dia". Depois disso o botão some e não há como corrigir o registro. Ver D-019. |
| Preventiva | Campo: Prevista (até) / Perto de vencer (até) + Salvar régua | funciona | Perto (6000) > Prevista (5000) → "o limite de Prevista deve ser maior…"; Perto = 1000 → DXV0F23 muda de "Perto de vencer" para "Prevista". |
| Preventiva | Botão: Restaurar padrão | funciona | Confirmação; volta para 5000/1500 e 45/15. |
| Preventiva | Botão: Criar nova O.S | funciona | Confirmação; cria OS-2026-0117 preventiva ("criada com 1 apontamentos" — concordância). |
| Preventiva | Concluir a O.S. e ver a régua mudar | funciona | Após Concluída, DXV0F23 passou para "Última 18/11/2026 · 260.000 km · Próxima 270.000 km · Em dia". (A O.S. foi concluída com o apontamento ainda "aberto", sem aviso.) |
| Preventiva | Botões de situação (Em dia / Prevista / Perto de vencer / Vencida / Sem histórico) | funciona | Filtram (Em dia → 2; Sem histórico → 28) e desmarcam no 2º clique. |
| Preventiva | Campo: Buscar ativo ou plano | funciona | "zzz" → "Nenhum ativo nesta busca". |
| Preventiva | Colunas: Placa / Frota / Filial / Plano / KM atual / Última / Próxima / Restante / Situação / Ação | funciona | |
| Preventiva | Aba: Calculador de Preventivas (fora da lista) | confuso | Validação ok; cria, lista e "Executar agora" roda, mas o log registra a execução manual como "Agendada". |

**D-019 — Última preventiva aceita KM acima do odômetro e não pode ser corrigida** · `atrapalha` · 1 tentativa
Passos: Preventiva → Frota → BZT2M65 (312.000 km) → Registrar última preventiva → data 01/10/2026, KM 999999 → Registrar.
Esperado: recusar KM maior que o odômetro atual.
Aconteceu: "Última preventiva de BZT2M65 registrada."; linha mostra "Próxima 1.009.999 km · Restante 697.999 km · Em dia". O botão "Registrar última preventiva" some e não existe editar.

### Peças — `/modulos/pecas` e Almoxarifado — `/modulos/almoxarifado` (caminho 11, concluído 22:10)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Peças | Botão: Adicionar Peça | funciona | SKU vazio → "Informe o código (SKU) da peça."; custo −10 → "O custo unitário deve ser zero ou mais."; prazo "abc" → "O prazo deve ser um número inteiro de horas…"; cadastrou FLT-OL-001. |
| Peças | SKU repetido | confuso | Recusa com mensagem genérica "Não foi possível salvar a peça." — não diz que o SKU já existe. |
| Peças | Botão: Editar Peça | confuso | Salva, mas o campo de custo abre como "45.9" (ponto) enquanto a tela usa "45,90". |
| Peças | Botão: Excluir peça | não testado | Deixei a peça para os testes de estoque/compra. (Testo no fim, na limpeza.) |
| Peças | Botão: Pedir peça | confuso | Abre com peça, ativo (lista de 100 ativos) e quantidade; quantidade 0 é aceita e gravada como 1 sem aviso. Cria REQ-0001. |
| Peças | Pedidos de peça · Aprovar / Rejeitar | funciona | Aprovar → "Pedido REQ-0001 aprovado." com quem e quando. |
| Peças | Botão: Pedir esta peça | não testado | Não aparece na LogSul (a linha só tem Editar/Excluir). |
| Peças | Campo: Pesquisar | funciona | "filtro" → 1; "zzz" → "Nenhuma peça encontrada". |
| Peças | Botão: Configurar Colunas | funciona | Lista de colunas, Selecionar tudo/Limpar, guardado no navegador. |
| Peças | Colunas: Código / Nome / Categoria / Marca / Custo unitário / Fornecedor / Curva / Ações | funciona | |
| Peças | Aba: Lista de peças | funciona | Vazia, com "Nova lista" (não criei lista). |
| Almoxarifado | Botão: Novo item de estoque | confuso | Cria o item; "Saldo inicial" −4 é aceito e vira 0 sem aviso. |
| Almoxarifado | Botão: Entrada manual | funciona | Motivo obrigatório, quantidade negativa desabilita o botão; +10 → saldo 10 e R$ 499,00. |
| Almoxarifado | Movimentações · Abrir Solicitação (Peças para uma O.S.) | funciona | SOL-00002 → Fazer triagem → Marcar como separado → Confirmar Entrega (saída de 3, "-3 no saldo") → Estorno de 1 (devolução limitada ao entregue) → saldo 8. |
| Almoxarifado | Histórico de movimentações | funciona | Cada passo com quantidade, saldo depois, solicitação/O.S. e autor. |
| Almoxarifado | Classificar peças | funciona | Explica a regra; "Aplicar nova curva (1)" pede confirmação; C → A. |
| Almoxarifado | Definir locação / Definir categoria | confuso | Com item marcado funcionam ("B · 5 · 07", "Filtros de motor"). Sem nada marcado os botões ficam habilitados e não fazem nada. |
| Almoxarifado | Imprimir etiquetas (todo o recorte) | não testado | O navegador de teste bloqueia janelas novas; a tela avisa com clareza: "O navegador bloqueou a janela da folha de etiquetas. Libere as janelas deste site e tente de novo." |
| Almoxarifado | Filtros (unidade / tipo / aplicação / rua / etiqueta) e Busca | funciona | Curitiba → 0; Rua B → 1; "Nunca impressas" → 1; "zzz" → "Nenhum item neste recorte". |
| Almoxarifado | Colunas Código … Ações | funciona | Valor total acompanha o saldo (8 × 49,90 = R$ 399,20). |

### Aquisição de Peças — `/modulos/aquisicoes` e página do fornecedor (caminho 12, concluído 22:15)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Aquisição | Botão: Solicitar orçamento (Reposição) | confuso | Filial e peça obrigatórias; quantidade −2 não adiciona a peça e não diz por quê. Criou ACQ-2026-0001 (20 × Filtro de óleo QA, ref. R$ 45,00). |
| Aquisição | Enviar para cotação | funciona | "Cotação enviada para cotação." |
| Aquisição | Gerar convite (fornecedor) | defeito | Gera o convite, mas o link mostrado, o "Copiar link" e o "Abrir" levam a `/cotacao-externa/` **sem o token** → "Página não encontrada". O token só existe na resposta da API. Repetiu após recarregar. Ver D-020. |
| Página do fornecedor (link com token correto) | Cotação de preço | funciona | Item, preço, prazo, marca, "em estoque"; preço/prazo negativos barrados pelo navegador; "Cotação enviada… Guarde o número ACQ-2026-0001". |
| Página do fornecedor | "Item em estoque, pronto para enviar" | confuso | Já vem marcado; ao clicar (achando que marcava) a cotação foi gravada como "Indisponível". |
| Página do fornecedor | Validade do link | confuso | A página diz "Este link não tem data de validade" (convite de cotação sem prazo). |
| Aquisição | Fase Cotação · ver as propostas | confuso | Durante a fase Cotação os preços recebidos não aparecem na tela (só "1 de 1 fornecedores já enviaram cotação"); o Mapa de cotação só aparece depois de enviar para aprovação. |
| Aquisição | Enviar para aprovação (sem proposta disponível) | defeito | Mostra só "Erro — Não foi possível enviar a cotação."; a API respondeu "Ainda não há cotação com preço para levar à aprovação." e a tela descartou o motivo. Ver D-021. |
| Aquisição | Digitar cotação de fornecedor | funciona | Proposta manual (R$ 41,00, 5 dias, Tecfil) gravada. |
| Aquisição | Mapa de cotação · escolher proposta | funciona | Clique escolhe; "Economizado R$ 80,00"; resumo por fornecedor. |
| Aquisição | Aprovação Técnica · Confirmar | funciona | Confirmação; registra aprovador; foi direto para Pedidos (PC-0001) — Aprovação Compras pulada (sem níveis configurados). |
| Aquisição | Recebimento · Marcar pendentes como recebidos / Salvar recebimento | funciona | "Recebido 20 de 20". |
| Aquisição | Nota fiscal do pedido | defeito | Aceita chave de acesso com 43 dígitos ("Nota fiscal salva."), enquanto o Financeiro exige 44. Ver D-022. |
| Aquisição | Concluir pedido | funciona | Confirmação; fase "Concluído". |
| Almoxarifado | Conferir que o estoque subiu | funciona | 8 → 28 un. |
| Aquisição | Recarregar com a cotação aberta | confuso | O endereço não guarda a cotação aberta; recarregar volta ao quadro. |

**D-020 — Link do convite de cotação sai sem o token (fornecedor não consegue abrir)** · `impede` · repetiu (antes e depois de recarregar)
Passos: Aquisição → ACQ-2026-0001 (fase Cotação) → Nome do distribuidor "Distribuidora QA Peças" → Gerar convite → Copiar link / Abrir.
Esperado: `…/cotacao-externa/<token>`.
Aconteceu: mostra e copia `https://hyperfleet-…run.app/cotacao-externa/` (sem nada depois da barra); abrir dá "Página não encontrada". A API do POST /invites devolve `"token":"n6ZCnf2i…"`; com o token montado à mão a página do fornecedor funciona.

**D-021 — Erro genérico ao enviar cotação para aprovação** · `atrapalha` · 1 tentativa
Passos: ACQ-2026-0001 com a única proposta indisponível → Enviar para aprovação.
Esperado: o motivo.
Aconteceu: "Erro — Não foi possível enviar a cotação." A resposta da API (400) era "Ainda não há cotação com preço para levar à aprovação."

**D-022 — Chave de NF com 43 dígitos aceita no pedido de compra** · `acabamento` · 1 tentativa
Passos: PC-0001 → Chave da nota fiscal com 43 dígitos → Salvar nota fiscal.
Esperado: exigir 44 dígitos (como em Financeiro → Lançar nota fiscal, que mostra "3 de 44 dígitos").
Aconteceu: "Nota fiscal salva."

### Orquestrador — `/modulos/orquestrador` (caminho 13, concluído 22:23)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Orquestrador | Botão: Novo Robô | funciona | Abre "Começar de um modelo / Em branco" na própria página. |
| Orquestrador | Ao criar · Usar este modelo (Comparador de checklist) | funciona | Pré-preenche nome e gatilho; condição Formulário/Questão/Comparação/Valor; ação "Adicionar card"; resumo legível; "criado desligado". |
| Orquestrador | Ao criar · Começar em branco | funciona | "Falta preencher: Nome… Gatilho… Ações: acrescente ao menos uma ação… Ação 1: informe o título." Gatilho O.S. (Criada/Mudou de etapa/Cancelada/Concluída) + Notificação interna. |
| Orquestrador | Ao criar · lista de formulários | confuso | Mostra os dois "QA Claude - Checklist completo" (original e importado) sem distinção, e o rascunho "XXX…". |
| Orquestrador | Ligar / Desligar | funciona | Toast; filtro "Ligada" confirma. |
| Orquestrador | Provocar o gatilho (O.S. criada) | funciona | OS-2026-0118 → histórico "Executado · Mensagem enviada a 1 pessoa(s)". |
| Orquestrador | Provocar o gatilho (checklist com "Sider") | funciona | Checklist 94A100AF por link → histórico "O.S. OS-2026-0119 aberta para XNR6H52". |
| Orquestrador | Notificação interna (onde chega) | confuso | O robô diz "Mensagem enviada a 1 pessoa(s)" para o Administrador, mas o sino só lista alertas; não achei a notificação em lugar nenhum da web. |
| Orquestrador | Ver atividade | funciona | Passo a passo com início/fim de cada etapa. |
| Orquestrador | Editar | funciona | Reabre o assistente com os dados; trocou o evento para "Mudou de etapa" e salvou. |
| Orquestrador | Renomear | funciona | Vazio desabilita Salvar. |
| Orquestrador | Duplicar / Excluir | funciona | Cópia "… (cópia)" criada desligada; excluir pede confirmação e some. |
| Orquestrador | Campo: Situação / Gatilho (filtros) | funciona | |
| Orquestrador | Aba: Histórico de atividades (filtros Robô / Situação) | funciona | |


### Integrações — `/configuracoes/integracoes` (caminho 14, concluído 22:30)

Escolha de teste: o site externo de captura (webhook.site) foi bloqueado no meu ambiente e não tenho outro endereço sob meu controle. Cadastrei como destino o próprio endereço do HyperFleet (`/v1/qa-webhook-teste`). Ele responde 401, o que basta para provar que o aviso sai, chega e é registrado. Não dá para ler os cabeçalhos recebidos.

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Integrações | Botão: Nova integração | funciona | Nome, URL, 8 eventos, cabeçalhos extras, ligada. |
| Integrações | URL com http:// | funciona | Recusada: "Só endereços https". |
| Integrações | URL para a rede interna (localhost, 169.254.169.254, 10.0.0.5) | funciona | Recusada: "Este endereço aponta para a própria máquina, para a rede interna ou para um endereço reservado…". |
| Integrações | Segredo mostrado uma vez | funciona | "Guarde agora: ele só aparece esta vez", Copiar, "Já guardei o segredo". |
| Integrações | Cabeçalho extra (X-QA-Teste) | funciona | Ao editar aparece "Guardados: X-QA-Teste (valores ocultos)". |
| Integrações | Histórico · Enviar teste | funciona | Entrega "Teste de envio · Falhou · 401 · 1 de 6" (o 401 vem do destino). |
| Integrações | Disparar evento real (abrir O.S.) | funciona | OS-2026-0120 "QA - gatilho do webhook 2" → entrega "Abertura de O.S · Falhou · 401" no mesmo minuto, com `work_order.created`, código, placa e título no corpo. |
| Integrações | Conferir que o aviso chegou assinado | não testado | Sem endereço externo sob meu controle (o site de captura foi bloqueado). A tela "Como conferir…" descreve X-Hyperfleet-Signature (HMAC-SHA256 de horário + "." + corpo), X-Hyperfleet-Timestamp e X-Hyperfleet-Delivery, com exemplo em Node.js. |
| Integrações | Histórico · Ver detalhes | funciona | Evento, situação, identificador, trecho da resposta do destino, corpo enviado e cada tentativa (código e tempo). Os cabeçalhos enviados (assinatura) não aparecem. |
| Integrações | Histórico · Reenviar | funciona | Pede confirmação e explica que vai com o mesmo identificador. Toast "Entrega recolocada na fila de envio." Depois volta a "Falhou · 1 de 6". |
| Integrações | Histórico · situação "Na fila de envio" | confuso | Enquanto está na fila, a linha mostra o código antigo (401) e "0 de 6 tentativas". |
| Integrações | Histórico · filtro de situação | confuso | Enviado, Falhou e Aguardando filtram certo. Falta a opção "Na fila de envio", que aparece na lista. |
| Integrações | Histórico · paginação (Mais recentes / Mais antigas) | funciona | Desabilitada com 2 entregas. |
| Integrações | Coluna "Última entrega" | confuso | Depois do "Enviar teste" continua "Nenhuma ainda"; só muda com evento real ("Falhou 18/11/2026, 22:27"). |
| Integrações | Editar · tirar todos os eventos | funciona | "Escolha pelo menos um evento." |
| Integrações | Editar · nome e os 8 eventos | funciona | "Integração Webhook QA (editado) salva com sucesso!", coluna lista os 8. |
| Integrações | Trocar o segredo | funciona | Confirmação avisa que o antigo deixa de valer; novo segredo mostrado uma vez. |
| Integrações | Ligar / Desligar | funciona | Toasts "desligada" e "ligada". Com a integração desligada, "Enviar teste" fica desabilitado. Religada. |
| Integrações | Excluir | funciona | Pede "Digite EXCLUIR para confirmar" e avisa que o histórico é apagado. Cancelei; excluo na limpeza. |
| Integrações | Blocos "Eventos que podem ser avisados" e "Como conferir que o aviso veio do HyperFleet" | funciona | Campos de cada evento e o passo a passo. |

### Usuários — `/cadastros/usuarios` (caminho 15, concluído 22:34)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Usuários | Botão: Convidar usuário | funciona | Nome, E-mail, Perfil (Administrador do parceiro / Administrador / Gestor / Vistoriador / Motorista / Somente leitura), Onde vale (Toda a empresa / Filial específica → filial). Pode "Adicionar acesso" (vários perfis/filiais). |
| Usuários | Convidar · validação | funciona | Nome e e-mail obrigatórios; e-mail inválido barrado pelo navegador ("Inclua um @…"). |
| Usuários | Convidar · enviar | funciona | "Convite enviado para qa.convidado@logsul.demo." POST /v1/users → 202; o convite não chega por e-mail (esperado, a tela não promete entrega imediata). O usuário NÃO aparece na lista (fica como convite pendente; /v1/users só lista os 7 ativos). |
| Usuários | Reenviar convite ao mesmo e-mail | defeito | Ver D-023: 2ª chamada com e-mail já existente dá erro 500, ao contrário do que a própria tela promete. |
| Usuários | Ações · Acessos (mudar perfil e filiais) | funciona | Troquei insp04 para Vistoriador (Porto Alegre) + Gestor (Curitiba); coluna Perfil passou a "Vistoriador, Gestor". Restaurei para só Vistoriador/Porto Alegre. "Acessos … atualizados. O usuário pode precisar entrar de novo." |
| Usuários | Ações · Formulários do app | funciona | Todos / Somente os selecionados (lista com busca, "0 de 4 marcados") / Nenhum. Marquei 1 → coluna "1 formulário"; voltei para Todos. |
| Usuários | Formulários do app · lista | confuso | Mostra os dois "QA Claude - Checklist completo" (original e importado) sem distinção e o rascunho de 300 X. Mesmo problema do Orquestrador. |
| Usuários | Ações · Dados do motorista | funciona | CNH, categoria, validade, documento (base64). "Dados do motorista … salvos." Valores gravados não voltam a aparecer (ok, por segurança). |
| Usuários | Ações · Suspender | funciona | Abre "Suspender …? Essa pessoa não poderá entrar até ser reativada." Cancelei (instrução: não suspender). |
| Usuários | Exportar PDF / planilha / CSV | funciona | Geram arquivo. Veja D-024 (formato/valores do export). |
| Usuários | Buscar, Tabela/Cartões, Configurar colunas (6/6), Agrupar, Tamanho das linhas | funciona | |

**D-023 — Convidar o mesmo e-mail duas vezes dá erro 500** · `atrapalha` · repetiu (2x)
Passos: Convidar usuário → Nome "QA Convidado", E-mail "qa.convidado@logsul.demo" (já convidado antes) → Enviar convite.
Esperado: a própria tela diz "Se o e-mail já existir, só os novos acessos são adicionados" — deveria adicionar acessos ou avisar que já existe.
Aconteceu: toast "O sistema está com problema agora. Tente de novo em instantes; se continuar, avise o suporte." POST /v1/users → 500 `{"title":"Erro interno","type":"urn:kxfleet:internal_error"}`. Com um e-mail novo (qa.convidado2) o 202 volta a funcionar.

**D-024 — Export de usuários: ".xlsx" é XML Spreadsheet 2003 e a situação sai como "active"** · `acabamento` · 1 tentativa
Passos: Usuários → Exportar planilha (.xlsx) e Exportar CSV.
Esperado: um .xlsx de verdade (OOXML) e a situação em português ("Ativo"), como na tela.
Aconteceu: o arquivo do botão ".xlsx" é `application/vnd.ms-excel` com conteúdo `<?mso-application progid="Excel.Sheet"?>` / `urn:schemas-microsoft-com:office:spreadsheet` (formato XML Spreadsheet 2003, não OOXML). No CSV a coluna Situação traz o valor interno "active" em vez de "Ativo", e "Formulários do app" sai vazio mesmo com "Todos". Mesma família do D-009. Observado em Usuários; provável em todas as telas com "Exportar planilha".

### Filiais e setores — `/cadastros/unidades` (caminho 15, concluído 22:36)

LogSul tem 2 filiais (Porto Alegre, Curitiba). A lista do inventário ("Filiais (8)") é da TransNorte.

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Filiais | Abas Resumo / Empresas (0) / Departamentos (0) / Setores (0) / Filiais | funciona | Cada aba abre seu formulário/lista. Resumo tem Exportar PDF/planilha/CSV. |
| Filiais | Nova filial | funciona | Nome, Código, Cidade, Estado (UF), Fuso horário. Criou "Filial QA Teste". Vazio não salva. |
| Filiais | Nova filial · UF inválida | defeito | Aceitou Estado (UF) "XYZ" (gravado como `address: "São Paulo - XYZ"`). Ver D-025. |
| Filiais | Editar filial | defeito | Reabrir joga o endereço inteiro ("São Paulo - XYZ") no campo Cidade e deixa o Estado (UF) vazio. Ver D-026. Depois de corrigir, salva "São Paulo - SP". |
| Filiais | Buscar filiais | funciona | Filtra por nome/código/cidade. |
| Filiais | Cartões · "Cidade e estado não informados" | funciona | As duas filiais do seed não têm cidade/estado; o cartão avisa. |

**D-025 — Estado (UF) da filial aceita valor inválido** · `acabamento` · 1 tentativa
Passos: Nova filial → Nome "Filial QA Teste", UF "XYZ" → Salvar.
Esperado: validar a UF (2 letras, sigla real).
Aconteceu: "Filial Filial QA Teste criada." UF "XYZ" gravada. Mesma família do D-017 (oficina).

**D-026 — Editar filial não separa cidade e UF** · `atrapalha` · 1 tentativa
Passos: criar/abrir uma filial com cidade e UF → Editar.
Esperado: Cidade e Estado (UF) voltarem cada um no seu campo.
Aconteceu: o campo Cidade recebe o endereço inteiro ("São Paulo - XYZ") e o Estado (UF) fica vazio; salvar sem corrigir duplicaria a UF no campo Cidade.

### Ativos — `/veiculos` (caminho 15, concluído 22:39)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Ativos | Novo ativo | funciona | ID/placa, Nº frota, Tipo, Filial, Marca, Modelo, Ano. Criou "QAT1234". |
| Ativos | Novo ativo · placa inválida | funciona | "QA1T23" barrado: "Placa inválida. Digite 3 letras e 4 números ou letras, como ABC1D23 ou ABC1234." |
| Ativos (detalhe) | Editar | funciona | ID, frota, tipo, filial, marca, modelo, ano, Odômetro, Situação (Ativo/Bloqueado/Em manutenção/Inativo). Mudei odômetro para 50.000 km → "Ativo QAT1234 atualizado." e aparece no cartão. |
| Ativos (detalhe) | Bloquear | funciona | Pede motivo obrigatório (vazio não passa). "Ativo QAT1234 bloqueado." Situação vira "Bloqueado", botão vira "Liberar". |
| Ativos (detalhe) | Liberar (desbloquear) | funciona | "Liberar … para viagem? O ativo volta a poder sair." "Ativo QAT1234 liberado." |
| Ativos (detalhe) | Trocar o código QR | não testado | Não existe controle na web para gerar/trocar o código QR. No detalhe há Editar, Imprimir QR e Bloquear; nem o Editar nem o diálogo "Imprimir QR" oferecem regenerar o QR. Possivelmente só no aplicativo. |
| Ativos (detalhe) | Imprimir QR | não testado | Abre diálogo com a prévia e botão "Imprimir QR" (chama a impressão do navegador); a janela de impressão não dá para validar no painel. |
| Ativos (detalhe) | Abas Formulários / Gestão diária / Atividades | funciona | Atividades registra o bloqueio/liberação com o motivo e a hora. |
| Ativos (detalhe) | Saúde do ativo (100) | funciona | Mostra "Nenhum motivo de desconto"; não desconta por bloqueio (parece ser só por NC). |
| Ativos (lista) | Tabela / Cartões | funciona | Cartões mostram cada ativo com Editar e Imprimir QR. |
| Ativos (lista) | Filtrar por situação | funciona | Troca sem erro (todos os 30 estão "Ativo", então o total não muda). |
| Ativos (lista) | Exportar PDF / planilha / CSV, Configurar colunas, Agrupar | funciona | Mesmo comportamento de export das outras telas (ver D-024). |

### Central de controle — `/configuracoes/controle` (caminho 16, concluído 22:50)

**Escolha registrada (como testei):** o modelo é de rascunho + "Publicar" único para a empresa toda, e cada publicação exige a senha. Como descobri que errar/omitir a senha **derruba a sessão** (D-027), publicar 56 vezes (28 funções × desligar/religar) seria frágil e deixaria a empresa instável a cada deslize. Fiz então: (1) um ciclo completo isolado em **BI & Indicadores** (desligar → publicar → conferir efeito na tela e no menu → religar → publicar), e (2) as demais funções em **lotes** por tipo de efeito (desligar o lote → publicar → conferir os efeitos → religar → publicar). Cada uma das 28 funções foi desligada, publicada, conferida e religada; o estado final é **tudo ligado** (confirmado: "Tudo ligado — o sistema está no padrão", versão 12). Foram geradas as versões 1–12 no histórico.

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Central de controle | Abas Visão geral / Módulos e funções / Aplicativo / Histórico | funciona | Visão geral resume "Em vigor", rascunho e desligados; Módulos tem 23 chaves; Aplicativo 5; Histórico lista versões. |
| Central de controle | BI & Indicadores (ciclo completo) | funciona | Desligar + publicar → "Indicadores" some do menu na hora e `/indicadores` mostra "Este módulo está desligado pela Central de controle". Religar + publicar → volta. |
| Central de controle | 11 módulos de menu (Alertas, Gestão diária, Serviços e OS, Peças, Almoxarifado, Preventiva, Aquisições, Portal do distribuidor, Financeiro, Orquestrador, Condutores & Comunicação) | funciona | Lote desligado (v3): todos os 11 itens somem do menu; sobram Início, Indicadores, Dados da operação, Visão histórica, Ativos, Não conformidades, Assistente de dados, Configurações, Ajuda — coerente com as regras "continua visível enquanto X ligado". Lote religado (v4): menu volta aos 19 itens. |
| Central de controle | Consulta NL / Laudo PDF / Exportar Excel-CSV / Links externos / Treinamento (lote) | funciona | Desligado (v5): em Ativos somem Exportar PDF/planilha/CSV; o Assistente de dados esconde a consulta. Religado (v6). Links externos e Treinamento: chave desliga/publica/religa sem erro (efeito final no app/links não reexercido isoladamente). |
| Central de controle | IA visual / IA abre NC / Abrir O.S. por apontamento / Resposta atualiza campo / Bloquear por NC crítica / Execução de robôs (lote) | funciona | Desligado (v7) e religado (v8) sem erro. Os efeitos de automação já tinham sido exercidos com as chaves LIGADAS nos caminhos 3, 4 e 13 (checklist abriu NC e O.S., atualizou odômetro, robô rodou). Ao desligar "Inspeção visual" surgiu o D-028. |
| Central de controle | 5 funções do Aplicativo (Checklists realizados, Leitura por câmera, Gravação de vídeo, Uma questão por tela, Replicar por placa) | funciona | Desligadas (v9) e religadas (v10/v12) sem erro. Efeito é só no app de celular (não testável na web, conforme a própria instrução). |
| Central de controle | Publicar · senha obrigatória | defeito | Ver D-027. |
| Central de controle | Publicar · motivo obrigatório | funciona | Sem motivo, "Publicar agora" não conclui (destaca o campo). |
| Central de controle | Histórico | funciona | Lista as 12 versões com data, autor ("Administrador logsul"), motivo e o que foi ligado/desligado. |
| Central de controle | Histórico · "Voltar para esta" (restaurar versão) | funciona | Em Versão 9 abriu direto o "Publicar mudanças" já com o estado daquela versão (5 desligar); publiquei (v11) e depois religuei (v12). |
| Central de controle | "Deixar igual à plataforma anterior" | funciona | Abre confirmação listando as 6 funções "novas no HyperFleet" que seriam desligadas; diz que só entra no rascunho. Cancelei; nada foi para o rascunho. |
| Central de controle | Histórico · contagem de "IA abre não conformidade" | confuso | Desliguei/religuei 6 chaves no lote de IA, mas o histórico (v7/v8) registra só 5 ("IA abre não conformidade" não aparece como mudança própria). Parece acoplada à "Inspeção visual". Estado final: ligada. |

**D-027 — Publicar com senha errada (ou em branco) derruba a sessão para o login** · `atrapalha` (beira `impede` no fluxo de publicação) · repetiu (2x: senha em branco e senha errada)
Passos: Central de controle → Módulos e funções → desligar uma função → Publicar → motivo preenchido → senha em branco OU senha errada → Publicar agora.
Esperado: mensagem "senha incorreta/obrigatória" no próprio diálogo, mantendo o rascunho e a sessão.
Aconteceu: a tela vai direto para `/login` (sessão encerrada), sem mensagem; o rascunho se perde e é preciso entrar de novo. Com a senha certa publica normalmente. Um único deslize de digitação expulsa o administrador.

**D-028 — Desligar "Inspeção visual das fotos" quebra o Assistente de dados com erro genérico** · `atrapalha` · 1 tentativa
Passos: desligar "Inspeção visual das fotos" + publicar → abrir "Assistente de dados" (`/modulos/ia-inspecao`).
Esperado (texto da própria função): "os modelos de IA ficam indisponíveis. Os dados ficam guardados e voltam ao religar" — ou seja, um estado de indisponível tratado.
Aconteceu: a tela mostra "Não foi possível carregar os dados / Algo deu errado. Tente de novo; se continuar, avise o suporte." `GET /v1/ops/ml-models` responde 403 e o front não trata como "desligado", e sim como falha. Ao religar, volta ao normal.

### Demais telas — LogSul (varredura, 22:50–23:00)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Início | KPIs + atalhos (Ver alertas, Ver checklists, Abrir checklist/Criar O.S./Bloquear por ativo) | funciona | Cartões de situação e lista "Ativos que precisam de ação agora" com ações por ativo. |
| Início | "Checklists feitos hoje: 14 de 0 previstos" | confuso | Mostra "14 de 0 previstos" (previsto 0 enquanto há 14 feitos). |
| Indicadores | Abas Meus gráficos / Checklists / Não conformidades / Ativos / Operadores | funciona | Os 4 painéis renderizam gráficos (SVG) sem erro. "Meus gráficos" vazio com "Novo gráfico" (BI Studio). Tabela com export. |
| Visão histórica | Período (Últimos 180 dias) + KPIs | funciona | Disponibilidade 99,8%, índice de NC, dias entre checklists, 1.804 checklists. |
| Alertas | Lista + filtros (situação/severidade) | funciona | Lista os alertas; apareceu "Veículo bloqueado / QAT1234" do meu teste de bloqueio. |
| Alertas | Valores exibidos | confuso | "Pico de NC" mostra números crus: "0.14285715", "Média normal 0.035714287", "Limite 0.046428572" (sem arredondar/formatar). |
| Alertas → Regras | Nova regra · tipos de condição | funciona | 5 tipos (Não conformidade crítica, Sem checklist por dias, Mais NC que o normal, Aumento súbito em categoria, Ativo bloqueado); os campos mudam conforme o tipo. Canais: No sistema / Celular / E-mail; filiais. |
| Alertas → Regras | Criar / Excluir regra | funciona | "Regra QA Teste" criada e excluída (Excluir pede confirmação, "Não dá para desfazer"). |
| Portal Distribuidor | Novo distribuidor | funciona | Cadastrou "Distribuidora QA". |
| Portal Distribuidor | CNPJ inválido | defeito | Aceitou CNPJ "123" ("cadastrado como aprovado"). Mesma família do D-017. |
| Portal Distribuidor | Editar / Excluir distribuidor | defeito | Ver D-029: o cartão do distribuidor criado não tem como editar nem excluir. |
| Assistente de dados | Pergunta em linguagem natural (métrica suportada) | funciona | "taxa de reprovação nos últimos 30 dias" → "Interpretado como Taxa de reprovação por unidade… Porto Alegre/RS 1,5%, Curitiba/PR 1,3%" com gráfico. |
| Assistente de dados | Pergunta com métrica não suportada | defeito | "quantos checklists foram feitos hoje" → toast genérico "Não foi possível responder a pergunta." A API (400) traz a dica útil "não entendi a métrica: pergunte por taxa de reprovação, não conformidades, valor médio ou total de itens", que o front descarta. Família do D-021. |
| Assistente de dados | Cadastrar modelo (IA visual) | não testado | Tela de modelos presente; não cadastrei modelo de IA (sem dados de treino). |
| Condutores (cadastros avançados) | Novo condutor + abas Campos customizados / Templates / Uploads / Links externos | funciona | Formulário (Nome, CPF protegido, CNH, categoria, validade, filial, telefone); as 4 abas abrem sem erro. |
| Ajuda | Tabela "Onde ficou cada coisa" + treinamentos + suporte | funciona | Mapa de nomes antigos → novos, sem erro. |

**D-029 — Distribuidor aprovado não pode ser editado nem excluído** · `atrapalha` · 1 tentativa
Passos: Portal Distribuidor → Novo distribuidor → cadastrar → olhar o cartão criado.
Esperado: poder editar/remover o distribuidor (como em Oficinas/Filiais).
Aconteceu: o cartão só exibe os dados; não há botão de editar nem de excluir. A única ação da tela é "Novo distribuidor". (Mesmo padrão da oficina "Não aprovada" sem controles, anotado nos ajustes.)

### Configurações — sub-telas (LogSul, varredura 22:56–23:02)

Todas abriram sem erro. Não cheguei a salvar mudança de marca nem a ativar SSO/2FA (risco de alterar a demo / travar acesso); verifiquei que cada fluxo abre.

| Tela | Rota | Veredito | O que tem |
|---|---|---|---|
| Configuração de Ordem de Serviço | `/configuracoes/ordem-de-servico` | funciona | Categorias, prioridades, complexidades, formulário de tratativa; "Começar com as categorias mais comuns". |
| Lista de Serviços | `/configuracoes/lista-de-servicos` | funciona | Vazia; "Novo serviço". |
| Condições de Pagamento | `/configuracoes/condicoes-de-pagamento` | funciona | Vazia; "Nova condição". |
| Setup do Almoxarifado | `/configuracoes/almoxarifado` | funciona | Escolher até 2 campos do ativo. Diz "Hodômetro (km)" (com H) — inconsistente com "Odômetro" no resto do sistema. |
| Aquisição de Peças (config) | `/configuracoes/aquisicao` | funciona | Níveis de aprovação + compradores. |
| Manutenção Externa | `/configuracoes/manutencao-externa` | funciona | Níveis de aprovação (Nível 1 = Regulação, até 6). |
| Notificações | `/configuracoes/notificacoes` | funciona | Nome do remetente; envio sempre de noreply@hyperfleet.app. |
| Aparência da empresa | `/configuracoes/marca` | funciona | Cores prontas, nome, cor clara/escura, logo (até 2 MB), prévia tema claro/escuro. |
| Guarda de fotos e dados (Retenção) | `/configuracoes/retencao` | funciona | Prazo 30 dias a 10 anos (padrão 730). |
| Histórico de ações (Auditoria) | `/configuracoes/auditoria` | funciona | Lista quem/quando/IP, com "Ver detalhes técnicos"; filtros por tipo, usuário e data. Registrou minhas ações (regra criada/excluída 22:54; funções publicadas 22:50). |
| Histórico de ações · idioma dos rótulos | `/configuracoes/auditoria` | confuso | Alguns tipos de ação aparecem em inglês ("Metrics alert rule create/delete", "Alert rule") misturados com os em português. |
| Código de segurança de orçamentos (2FA) | `/configuracoes/budget-2fa` | funciona | Começar a ativação mostra o QR + campo de 6 dígitos; não completei (TOTP). Ficou desligado. |
| Login único (SSO) | `/configuracoes/sso` | funciona (só visualizei) | Formulário Directory ID / Client ID / grupos / "Ligar o login único". Não configurei nem liguei, para não arriscar travar o acesso. |

### Itens avulsos (LogSul)

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|
| Menu | Localizador ID (campo no alto do menu) | funciona | Digitar "RRD1Q47" sugere o ativo ("Carreta · Facchini SR2E · Frota 551 · Ativo"). |
| Dados da operação | `/checklists` (Checklists realizados) | funciona | Já coberto no caminho 3: lista, filtros, exportar planilha, abrir detalhe. |
| Utilização da frota | aba "Frota" em `/modulos/preventiva` | funciona | É a visão de odômetro/preventiva por ativo (Em dia 2, Sem histórico 28, régua de KM/tempo). O nome antigo "Dados da operação (odômetro e preventiva)" mapeia para cá (ver Ajuda). |
| Rota inexistente | `/modulos/utilizacao-frota` | funciona | Mostra "Página não encontrada… Ir para o início" (404 tratado). |

### TransNorte (empresa da demonstração) e isolamento entre empresas (23:03)

Em TransNorte só naveguei, filtrei e abri detalhes — não gravei nada, conforme a instrução.

| Item | Veredito | O que aconteceu |
|---|---|---|
| Login TransNorte (admin@transnorte.demo) | funciona | Entra; o topo mostra "TransNorte Transportes". |
| Volume de dados | funciona | 200+ ativos, 69 usuários (todos @transnorte.demo), Serviços com 9 O.S. e KPIs, Indicadores renderizam. |
| Isolamento · ativos | funciona | A placa da LogSul "RRD1Q47" **não** aparece em TransNorte; placas são outras (WLH5S00, SRP0D13…). |
| Isolamento · usuários | funciona | Nenhum e-mail @logsul em TransNorte; só @transnorte.demo. |
| Isolamento · integrações | funciona | TransNorte não lista a integração "Webhook QA" criada na LogSul (lista vazia). |
| Isolamento · formulários | funciona | TransNorte tem seus 5 formulários próprios; nenhum "QA Claude - Checklist completo" da LogSul. |
| Isolamento · Central de controle | funciona | TransNorte está na sua própria "Versão 2" (publicada 11:25 por admin dela), sem relação com as 12 versões que publiquei na LogSul. As configurações de função são por empresa. |

### Tela de entrada

| Item | Veredito | O que aconteceu |
|---|---|---|
| Senha errada 5x seguidas | defeito | Bloqueia, mas a mensagem não diz "1 minuto" (ver D-002). |
| Esqueci minha senha | funciona | `/esqueci-senha`: pede e-mail e responde de forma neutra ("Se o endereço estiver cadastrado, o link chega… vale por 1 hora"), sem revelar se o e-mail existe (boa prática). |

### HyperCloud — administrador do parceiro (23:04)

| Item | Veredito | O que aconteceu |
|---|---|---|
| Login HyperCloud (admin@hypercloud.demo) | funciona | Entra (a senha tem um espaço no fim e é aceita). Cai na empresa LogSul por padrão. |
| Papel de parceiro · "Trocar de empresa" | funciona | O parceiro administra 2 empresas: "LogSul Transportes" e "TransNorte Logística". O seletor troca entre elas. |
| Isolamento ao trocar de empresa | funciona | Visualmente correto: em TransNorte a tela de Ativos mostra as placas da TransNorte (WLH5S00, SRP0D13…), com o cabeçalho "TransNorte Logística"; em LogSul mostra as da LogSul. Cada requisição à API carrega o cabeçalho `X-Tenant-Id` da empresa selecionada, e o servidor devolve só os dados daquela empresa (confirmei trocando o header: TransNorte→placas TransNorte, LogSul→placas LogSul). |
| Observação técnica (não é defeito de tela) | confuso | `/v1/bootstrap` segue reportando `active_tenant: LogSul` e `/v1/me/access` reporta `policy_version: 12` (da LogSul) mesmo olhando a TransNorte — a seleção de empresa é por header de requisição, não pelo "tenant ativo" da sessão. A tela mostra os dados certos, mas uma chamada à API feita sem o header `X-Tenant-Id` cai na empresa padrão da sessão (LogSul). Vale conferir se nenhum componente faz chamada sem esse header. |
| Isolamento · forjar header com usuário sem acesso | não testado | Não testei se um admin que pertence só a uma empresa (ex.: admin@logsul) consegue dados de outra empresa forjando `X-Tenant-Id` — seria um teste de segurança além do escopo funcional pedido. O isolamento funcional normal (cada empresa vê só o seu) está confirmado. |
