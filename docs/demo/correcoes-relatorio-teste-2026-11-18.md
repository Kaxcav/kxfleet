# Correções do teste completo de 18/11/2026

O relatório do testador está em [relatorio-teste-2026-11-18.md](relatorio-teste-2026-11-18.md): 28 defeitos (D-001 a D-029, sem D-014). Esta página diz o que foi feito em cada um e como foi conferido. "Navegador" quer dizer: refeito no site local, num Chrome de verdade, com os mesmos passos do relatório, depois da correção. Os roteiros usados ficam fora do repositório; os passos estão no próprio relatório.

## Impedem o uso

| Defeito | Causa | Correção | Conferido |
|---|---|---|---|
| D-008 vídeo, arquivo e assinatura não aparecem | Questões só de mídia não têm linha em "Respostas" | Bloco "Vídeos, arquivos e assinaturas" no detalhe do checklist; o laudo em PDF diz o que foi enviado | Navegador (local e nuvem) |
| D-015 "Imprimir O.S." quebra | `formatDate` só aceitava dia sem hora | Aceita data com hora e nunca lança erro | Navegador (local e nuvem) |
| D-020 link de cotação sem código | O código do link só existe na resposta de quem o gera; a tela lia da listagem | A tela guarda o link gerado e oferece "Gerar novo link" | Navegador |

## Atrapalham

| Defeito | Correção | Conferido |
|---|---|---|
| D-001 login Microsoft mostra JSON | A tela consulta antes de sair e mostra o aviso na própria tela de entrada | Navegador |
| D-003 balão do treinamento cobre o diálogo | O balão some enquanto houver diálogo aberto (vale para todas as telas) | Navegador |
| D-004 nome de 300 caracteres quebra a tela | Limite de 120 caracteres na tela, no servidor, na cópia e na importação; nome longo quebra linha | Navegador + teste |
| D-005 duplo clique em "Publicar" dá erro falso | Envio único por trava | Navegador |
| D-007 laudo com códigos, inglês, UTC e JSON | Enunciado das questões, ordem do formulário, textos em português, fuso da filial; traduções em `apps/api/internal/checklist/laudo_format.go` | PDF baixado e lido + teste |
| D-009 planilha incompleta | Aba "Respostas" com todas as respostas dos checklists exportados, código curto da tela, coluna Formulário, português | Planilha baixada e lida + teste |
| D-010 nome da não conformidade sem acento | Campo novo `item_label` no contrato, preenchido no servidor com o enunciado da versão respondida; também nos cartões do quadro (`ops/kanban.go`) e no título da O.S. | Navegador + teste |
| D-011 Nova O.S. troca valores em silêncio | Tela e servidor recusam odômetro e custo negativos e prazo menor que 1 hora; o detalhe mostra odômetro, prazo e custo | Navegador + chamada direta ao servidor |
| D-012 lista de não conformidades não segue o ativo | Busca as abertas do ativo escolhido, sem as que já têm O.S. | Navegador |
| D-013 duplo clique cria duas O.S. | Trava de envio | Navegador |
| D-016 não conformidade com O.S. automática continua "Aberta" | A O.S. aberta pelo checklist liga a não conformidade e a deixa "Em andamento", na mesma transação; o botão "Criar O.S." atualiza a lista se a não conformidade já tiver O.S. | Navegador, na nuvem (19/11): checklist enviado pelo link com um apontamento reprovado; a não conformidade sai "Em andamento", sem o botão "Criar O.S.", e o detalhe mostra a O.S. automática + testes de aceitação |
| D-017 / D-025 CNPJ, UF e telefone sem validação | Conferência dos dígitos do CNPJ, UF em lista das 27 siglas, telefone com DDD; na tela e no servidor (oficina, filial, distribuidor) | Navegador + chamada direta ao servidor |
| D-018 desconto acima de 100% | Tela limita a 0–100% e o total nunca fica negativo; servidor recusa | Navegador, na nuvem (19/11): com 150 o campo avisa "Informe um desconto de 0 a 100%", o total fica em R$ 0,00 e o envio fica desligado + testes de unidade |
| D-019 última preventiva acima do odômetro | Tela e servidor recusam KM acima do odômetro e data futura; botão "Corrigir última preventiva" | Navegador |
| D-021 erro genérico com o motivo escondido | Erros de regra de negócio mostram o motivo enviado pelo servidor; `requestOpsStrict` lê os dois formatos de erro | Navegador |
| D-023 convite repetido dá erro 500 | O segundo convite acrescenta os acessos; a mesma causa (senha nula de convite pendente) também derrubava o login com esse e-mail, corrigida na consulta `AuthLookup` | Navegador + chamada direta |
| D-026 editar filial mistura cidade e UF | Cidade e UF voltam cada uma no seu campo | Navegador |
| D-027 senha errada na Central de controle derruba a sessão | O 401 de confirmação de senha não encerra a sessão; o aviso fica no diálogo | Navegador (local) |
| D-028 desligar inspeção visual quebra o Assistente de dados | A parte de modelos de IA mostra "desligados na Central de controle"; o resto da tela continua | Navegador |
| D-029 distribuidor sem editar e excluir | Editar e Excluir (rotas `PUT` e `DELETE /v1/ops/distributors/{id}`) | Navegador |

## Acabamento

| Defeito | Correção | Conferido |
|---|---|---|
| D-002 bloqueio não diz o tempo | "Tente de novo em N minutos", lido do servidor | Navegador |
| D-006 telefone aceita letras no link | Telefone com DDD, na tela e no servidor | Navegador + teste |
| D-022 chave de NF com 43 dígitos | Exige 44 números; aceita a chave colada em grupos de 4, como sai impressa | Navegador, na nuvem (19/11): com 43 números "Salvar nota fiscal" fica desligado e a tela diz "43 de 44 dígitos."; colada em grupos de 4, a chave é limpa e salva + teste de unidade |
| D-024 ".xlsx" que não é xlsx | Gerador de xlsx de verdade, sem dependência (`apps/web/src/lib/xlsx-writer.ts`); colunas com o texto da tela | Arquivo baixado e aberto como ZIP |

## Achado na revisão

- **Link de aprovação de orçamento de oficina** (mesma causa do D-020): todo orçamento aparecia como "Link cancelado". A tela passa a guardar o link da criação, consulta a situação e oferece "Gerar novo link". Conferido no navegador.

## Regressão pelos cliques de 19/11/2026

Depois da publicação, um Chrome automatizado refez o que mais tinha mudado, na nuvem, entrando como LogSul:

- **Todas as telas** (42 endereços): nenhuma mostra erro, nem no console. A única chamada recusada é a do login único (SSO), que a LogSul não configurou; a tela trata isso.
- **Tabela comum** (Ativos, Não conformidades, Usuários, Filiais, Indicadores, Orquestrador): pesquisar, filtrar por valor e por texto, agrupar, linhas por página e próxima página funcionam nas seis. CSV e planilha trazem exatamente as linhas filtradas, com o texto da tela.
- **D-016, D-018 e D-022** refeitos pelos cliques (resultados na tabela acima). Para o D-022 a compra foi percorrida inteira: pedido de reposição, duas cotações digitadas, escolha do fornecedor, aprovação, nota fiscal, recebimento e conclusão do pedido. Na máquina local, com uma peça do catálogo, o recebimento deu entrada no almoxarifado da filial da compra.

Defeitos achados e corrigidos nessa rodada:

| Defeito | Correção | Conferido |
|---|---|---|
| PDF da tabela comum perdia colunas: a partir da 7ª ou 8ª coluna o texto saía do papel (Orquestrador perdia "Exige dado protegido") | Página A4 deitada, largura de cada coluna pelo conteúdo, fonte de 9 a 6 pt e texto quebrado dentro da célula quando não cabe; títulos das colunas repetidos e "Página X de Y" em cada página (`buildSanitizedPdf` em `apps/web/src/lib/enterprise-lgpd.ts`) | PDF baixado das seis telas e aberto; amostra de 9 colunas e 60 linhas olhada página a página + testes |
| PDF cortava cada valor em 22 letras e tirava os acentos ("Situacao", "N  da frota") | Nada é cortado; acentos mantidos (fonte com codificação WinAnsi) | Idem |
| PDF dizia "Por: --" | Quem exportou vem do usuário logado, no PDF e na primeira linha do CSV | Idem |
| Não conformidades exportava a coluna das caixinhas de marcar ("Selecionar": Sim/Não) | Coluna fora das exportações | CSV, planilha e PDF baixados |
| Indicadores mostrava "4.39" e "754044" na tabela de Meus gráficos | Vírgula decimal e ponto de milhar, na tela e nos arquivos; a ordenação continua pelo número | Navegador |

Observado e mantido: sem alçadas de aprovação cadastradas, uma aprovação basta e a compra passa direto para "Pedidos"; a fase "Aprovação Compras" aparece como passada, e o histórico registra só a aprovação técnica.

## Itens "confuso" (19/11/2026)

O relatório marca 58 pontos como `confuso` (funciona, mas confunde). Quatro já tinham caído junto com defeitos (D-002, D-004, limpar "Novo formulário" ao cancelar, título da tela final do link). Os outros 54 foram corrigidos em oito frentes de operadores (commit `7df1855`, mais a rota de renomear formulário no commit `611883c`) e conferidos um a um num Chrome automatizado, no site local, seguindo os passos de cada item. Os roteiros de conferência ficam fora do repositório.

| Itens | O que mudou | Conferido pelos cliques |
|---|---|---|
| Formulários: "Última edição", exportar, importar, duplicar seção, teclado, renomear | Rascunho atualiza "Última edição"; exportar escolhe publicada ou rascunho e diz a versão no arquivo; importar dá "(importado)", "(importado 2)"; aviso ao duplicar seção com Introdução/Conclusão; mover pelo teclado e por "Mover para cima/baixo"; "Renomear" na lista e no editor (`PATCH /templates/{id}`) | Todos |
| Link de preenchimento: "Por seções", placa/chassi, placa, Numérico, WebM, quantidade, "Mudar operação" | Seção inteira numa tela; placa (antiga ou Mercosul) e chassi validados na tela e no servidor; Numérico só inteiro; vídeo WebM aceito (também no laudo e no PDF); quantidade mínima 1 com "Remover"; campos explicados | Todos, com envio completo |
| Checklists e listas de formulários | Rascunho nunca publicado fora das listas, arquivado com "(arquivado)", nomes repetidos com distinção (Checklists, Orquestrador, Usuários); quem respondeu pelo link no filtro; total, "Página X de Y" e filtros no endereço | Todos |
| O.S. e Gestão diária | Ativo com busca no servidor (Nova O.S. e Pedir peça); observações no detalhe; "Adicionar" apontamento desligado com motivo; conversa interna; oficina com Aprovar, Editar e Excluir; sem o botão "Kanban" sem função; resolver não conformidade pede "Como foi resolvida?" (o servidor exige; vale também no lote da tela de Não conformidades) | Todos |
| Link da oficina e Financeiro | Finalizar exige decidir cada serviço (executado ou não, com motivo); a mesma nota serve para peças e serviços; "Conciliar" desligado sem O.S. e aviso de diferença contra o aprovado; NF baixa como `nf-001-pecas.pdf`; valor negativo explicado; O.S. cancelada fora de "Lançar nota fiscal"; contestação mostra quem, quando e o motivo, com "Reabrir" | Todos |
| Preventiva, Peças, Almoxarifado | Tipos de ativo do cadastro no plano (migração `0107`); "Executar agora" registrado como Manual; SKU repetido com o motivo; custo "45,90"; quantidade e saldo negativos recusados com aviso; ações em lote desligadas sem seleção; "Odômetro" | Todos |
| Aquisição e página do fornecedor | Quantidade mínima com aviso; disponibilidade escolhida entre duas opções, sem nenhuma marcada; o link diz até quando aceita proposta e encerra com a cotação (a fase interna não é enviada ao fornecedor); propostas visíveis na fase Cotação; cotação aberta no endereço | Todos |
| Sino, Integrações, Central de controle, Início, Alertas, Auditoria, empresa nas chamadas | Mensagens internas dos robôs no sino, com "Marcar como lida"; fila e tentativas reais nas integrações e opção "Na fila de envio"; envio de teste na "Última entrega"; dependência de chaves na Central e no histórico; "N feitos hoje" sem previsão; números dos alertas em português; rótulos da auditoria em português; empresa escolhida em toda chamada, inclusive downloads e PDF (34 chamadas conferidas depois de trocar de empresa com o usuário parceiro) | Todos; o caso "sem previsão" do Início só por teste automático, porque as contas locais têm previsão |

Ficou de fora por decisão de segurança: o link de preenchimento não sugere as placas da frota. A rota pública só conhece o ativo do link, e expor a frota a quem tem o link exigiria uma opção explícita por empresa.

Mudanças de comportamento a conhecer:

- Formulário sem a opção de apresentação definida passa a ser preenchido por seções, que é o padrão documentado no contrato e o que o editor já mostrava. Para uma questão por tela, escolha "Uma questão por tela" no formulário.
- Proposta de fornecedor "sob encomenda", com preço, pode ser escolhida no mapa de cotação. Antes ela virava "Indisponível".
- Na integração, as tentativas mostradas são as reais e o teto cresce a cada reenvio ("7 de 12").

## Segunda rodada do testador (19/11/2026)

O testador rodou de novo sobre a versão com os 54 itens "confuso" corrigidos. Nenhum defeito da primeira rodada voltou. Os pontos novos foram corrigidos e conferidos pelos cliques no site local (LogSul e TransNorte locais):

| Itens | O que mudou | Conferido pelos cliques |
|---|---|---|
| DEF-PAG-001, 002, 003 (Não conformidades, Ativos, Usuários) | Uma paginação só: o rodapé diz "de mais de N" enquanto há mais no servidor e "Próxima página" busca e mostra as linhas seguintes. Sai o botão separado "Carregar mais" da visão de tabela. Aviso de que pesquisa, filtro e agrupamento valem só para o que já foi carregado | As três telas, seis páginas adiante |
| DEF-TBL-001 | Colunas de caixinha e de botões sem ordenar, filtrar nem agrupar | Não conformidades e Usuários |
| DEF-PRV-001 | A O.S. preventiva fica na linha do plano que a abriu; os outros planos do mesmo ativo seguem com "Criar nova O.S" e ganham "Vincular a O.S existente" | Ativo com dois planos, O.S. aberta em um |
| DEF-NC-OS-001 | A O.S. mostra o relato do motorista (ou "O motorista não descreveu o problema.") e "Como foi resolvida" só quando resolvida; "Criar O.S." leva o relato ao apontamento | O.S. criada de não conformidade |
| DEF-SRV-001 | Boxes menor que 1 recusado na tela e no servidor ("Informe ao menos 1 box de atendimento."). Sem o campo, a criação usa 1 e a edição mantém o número atual | Tela e servidor, com -3 e 0 |
| DEF-ORQ-001 | Prazo da etapa menor que 1 minuto recusado com o motivo | -15 e 0 |
| DEF-FIN-001 | Abas quebram linha no celular, sem cortar texto (componente comum de abas) | Financeiro a 375 px |
| QR do ativo (decisão: criar agora) | Botão "Trocar código QR" na ficha do ativo, para gestor e administrador: o código antigo para de abrir o ativo na hora, a janela de impressão abre com a etiqueta nova e a troca entra na auditoria (`POST /vehicles/{id}/qr/rotate`) | Troca, código antigo recusado |
| DEF-USR-001 convite (decisão: listar e mostrar link) | Sem e-mail ligado, o convite devolve o link e a tela mostra "Link do convite" com "Copiar link". Convidados pendentes aparecem no topo da lista com "Convite pendente" e "Gerar novo link do convite", inclusive depois de recarregar (migração `0108`); os outros botões da linha ficam desligados até a pessoa criar a conta. Com e-mail ligado, o link segue só por e-mail | Convite, recarga, novo link |

O manual do cliente (capítulos 4, 5, 6, 7, 9 e 11) e o Word foram atualizados com essas mudanças.

## Adendo do testador (19/11/2026)

O testador mandou mais 8 achados, conferidos antes de corrigir (código, demo local e, só lendo, a nuvem). Os pontos de decisão seguiram a plataforma anterior quando ela tinha a resposta (nomes e fluxo aprovados pelo cliente): o "Localizador ID" lá também só procurava ativo, e a tela de condutores tinha "Editar" e "Excluir". Corrigidos em três frentes e conferidos pelos cliques no site local:

| Item | O que mudou | Conferido pelos cliques |
|---|---|---|
| DEF-HOM-001 | "Abrir checklist" do Início abre o checklist mais recente do ativo com não conformidade aberta (sem ela, a ficha do ativo); não força mais "Hoje" | Abriu o checklist do PQM6G66 |
| DEF-CHK-001 | O gráfico de checklists segue os filtros da tabela (ativo, vistoriador, resultado, origem, questão, problemas); aviso quando o filtro de quem respondeu pelo link está ativo | Gráfico do ativo = 4, igual à lista |
| DEF-VEI-003 | Placa repetida diz "Já existe um ativo com a placa X nesta empresa."; as outras recusas de situação do ativo também dizem o motivo | Placa RRD1Q47 |
| DEF-CND-001 | Condutores: CPF conferido (recusa 111.111.111-11) e sem repetição na empresa (marca protegida do CPF, migração `0109`), também na importação por planilha; "Editar" e "Excluir" pela linha e "Excluir condutor" para vários; selo "Vencida"/"Vence em N dias"; sem a "Nota de segurança" (nunca era calculada); um botão "Novo condutor" | Inválido, repetido, vencida, editar e excluir |
| DEF-TPL-001 | Coluna de ações fixa à direita e rolagem lateral em Formulários; larguras corrigidas em mais 4 tabelas | ⋮ visível em 1440, 1280 e 1024 px |
| DEF-NC-CB-001 | Barra de ações em lote fixa no rodapé da tela, com "Limpar seleção" | Marcando a 13ª linha com a página rolada |
| DEF-NAV-002 | Busca rápida (Ctrl+K) acha as telas de Configurações e Cadastros, com ou sem acento, respeitando o perfil | "usuarios", "formularios", "central de controle", "integracoes" |
| DEF-NAV-001 | Sem mudança: o "Localizador ID" busca ativo, como na plataforma anterior | — |

Diferença registrada para depois: na plataforma anterior o condutor tinha E-mail obrigatório, RG, endereço e anexo da CNH; aqui o cadastro segue com nome, CPF, CNH, categoria, validade, filial e telefone.

## O que ficou como estava

- A exportação de checklists continua limitada a 1.000 por arquivo. Com 1.000 checklists, a planilha leva cerca de 8 segundos na base de demonstração, o mesmo tempo de antes.
- Os dados de teste deixados pelo testador na LogSul, na nuvem (rótulo "QA"), continuam lá. A regressão de 19/11 acrescentou, também na LogSul: o formulário "Regressão D-016 …" com um checklist, a não conformidade e a O.S. automática dele (com um link de oficina gerado, sem orçamento enviado) e a compra "Regressão D-022 …", concluída.
