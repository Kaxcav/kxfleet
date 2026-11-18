# Referência — módulos e funções da Central de controle

> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. Não edite à mão: corrija o código e rode o script de novo.

O catálogo tem **28 módulos e funções** que o administrador liga e desliga em Configurações → Central de controle. A fonte é `apps/api/internal/access/catalog.go`; cada chave tem pelo menos um ponto no servidor onde é aplicada (há teste que falha se uma chave ficar sem efeito: `apps/api/internal/access/coverage_test.go`).

## Grupo: modulos

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `mod.indicadores` | BI & Indicadores | Painéis e indicadores de vistorias, não conformidades, veículos e operadores, e o BI Studio. | Os painéis de não conformidades, veículos e operadores e o BI Studio param de responder e o item some do menu. O painel de vistorias continua porque a Visão histórica o usa. | já existia na plataforma anterior | — |
| `mod.alertas` | Alertas | Regras de alerta e a lista de alertas disparados. | Ninguém consegue criar ou alterar regras de alerta, nenhum alerta novo é disparado e o item sai do menu. Os alertas já gerados ficam guardados. | novo no HyperFleet | — |
| `mod.gestao_diaria` | Gestão diária | Quadro kanban do dia a dia da manutenção. | Ninguém consegue mover cartões nem comentar, e o item sai do menu. O quadro continua visível na Visão histórica. | já existia na plataforma anterior | — |
| `mod.servicos` | Serviços e OS | Ordens de serviço e oficinas credenciadas. | Ninguém consegue criar O.S., cadastrar oficina nem mudar etapa, e o item sai do menu. A lista de O.S. continua visível enquanto Aquisições ou Financeiro estiverem ligados. A O.S. aberta sozinha pelo checklist tem um controle próprio, em Automações. | já existia na plataforma anterior | — |
| `mod.pecas` | Peças | Catálogo de peças e requisições. | Ninguém consegue cadastrar nem pedir peças, e o item sai do menu. A lista continua visível enquanto o Almoxarifado estiver ligado. | já existia na plataforma anterior | — |
| `mod.almoxarifado` | Almoxarifado | Estoque, etiquetas e reposição. | Estoque, itens, etiquetas e reposição ficam indisponíveis e o item sai do menu. | já existia na plataforma anterior | — |
| `mod.preventiva` | Preventiva | Planos e calculadoras de manutenção preventiva. | Planos e calculadores de preventiva ficam indisponíveis e o item sai do menu. | já existia na plataforma anterior | — |
| `mod.aquisicoes` | Aquisições | Cotações, convites a fornecedores e orçamentos. | Aquisições, convites a fornecedores e cotações ficam indisponíveis e o item sai do menu. Orçamentos continuam enquanto o Portal do distribuidor estiver ligado. | já existia na plataforma anterior | — |
| `mod.portal_distribuidor` | Portal do distribuidor | Cadastro de distribuidores. | O cadastro de distribuidores fica indisponível e o item sai do menu. Orçamentos continuam enquanto Aquisições estiver ligado. | já existia na plataforma anterior | — |
| `mod.financeiro` | Financeiro | Notas fiscais e conciliação. | Notas fiscais, conciliação e faturas ficam indisponíveis e o item sai do menu. | já existia na plataforma anterior | — |
| `mod.orquestrador` | Orquestrador | Cadastro e execução de robôs de automação. | Nenhum robô roda, a tela de robôs fica indisponível e o item sai do menu. | já existia na plataforma anterior | — |
| `mod.cadastros_avancados` | Condutores & Comunicação | Cadastro de condutores e modelos de comunicação. | Condutores e modelos de comunicação ficam indisponíveis e o item sai do menu. | já existia na plataforma anterior | — |

## Grupo: ia

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `ia.consulta` | Consulta em linguagem natural | Pergunte em português e receba a resposta calculada sobre os dados da empresa. | A consulta por pergunta em texto fica indisponível e sai da tela. | novo no HyperFleet | — |
| `ia.inspecao_visual` | Inspeção visual das fotos | Análise automática das fotos das vistorias e modelos de IA visual. | Nenhuma foto é analisada, as detecções antigas deixam de ser listadas e os modelos de IA ficam indisponíveis. Os dados ficam guardados e voltam ao religar. | novo no HyperFleet | — |
| `ia.abrir_nc` | IA abre não conformidade | Ao confirmar uma detecção crítica, a não conformidade é aberta sozinha. | Confirmar uma detecção não abre não conformidade. As já abertas continuam valendo. | novo no HyperFleet | Inspeção visual das fotos |

## Grupo: automacoes

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `auto.os_por_apontamento` | Abrir O.S. por apontamento | Itens de apontamento reprovados no checklist abrem ordem de serviço automática. | O checklist recebido não abre O.S. sozinho. A não conformidade é aberta normalmente. | já existia na plataforma anterior | — |
| `auto.campo_customizado` | Resposta atualiza campo do veículo | Respostas do checklist atualizam o odômetro e campos personalizados do veículo. | O checklist recebido não atualiza o odômetro nem os campos do ativo. O checklist é aceito normalmente. | já existia na plataforma anterior | — |
| `auto.bloqueio_veiculo` | Bloquear veículo por NC crítica | Item reprovado que bloqueia o veículo muda o status dele para bloqueado. | O checklist recebido não bloqueia o ativo. A não conformidade é aberta normalmente. | novo no HyperFleet | — |
| `auto.robos` | Execução de robôs | Execução dos robôs cadastrados no Orquestrador. | Nenhum robô roda. O cadastro de robôs continua visível. | já existia na plataforma anterior | Orquestrador |

## Grupo: saidas

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `saida.laudo_pdf` | Laudo em PDF | Download do laudo da vistoria em PDF. | O PDF do checklist fica indisponível e o botão some. | já existia na plataforma anterior | — |
| `saida.exportar_planilha` | Exportar Excel/CSV | Exportação de vistorias em planilha. | As exportações ficam indisponíveis e o botão some. | já existia na plataforma anterior | — |
| `saida.portais_externos` | Links e portais externos | Links públicos por token (oficina, orçamento, cotação, vistoria externa, linha do tempo). | Os links enviados a pessoas de fora deixam de abrir e não é possível criar convites de cotação. Cancelar um link continua permitido. | já existia na plataforma anterior | — |

## Grupo: aplicativo

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `app.checklists_realizados` | Checklists realizados | Aba de histórico de checklists no aplicativo. | O aplicativo esconde a aba de histórico. | já existia na plataforma anterior | — |
| `app.leitura_codigo` | Leitura por câmera (QR, etiqueta) | Leitores de QR e etiqueta pela câmera. | O aplicativo esconde os leitores; a digitação continua. | já existia na plataforma anterior | — |
| `app.video` | Gravação de vídeo | Gravar vídeo como evidência no checklist. | O aplicativo não oferece gravar vídeo. | já existia na plataforma anterior | — |
| `app.uma_questao_por_tela` | Preenchimento uma questão por tela | Modo de preenchimento com uma questão por tela. | O aplicativo usa o fluxo por seções mesmo em formulário configurado para uma questão por tela. | já existia na plataforma anterior | — |
| `app.replicar_por_placa` | Replicar checklist por placa | Gerar o mesmo checklist para várias placas. | O aplicativo gera um único checklist. | já existia na plataforma anterior | — |

## Grupo: ajuda

| Chave | Nome na tela | O que é | O que acontece ao desligar | Origem | Depende de |
|---|---|---|---|---|---|
| `ajuda.treinamento` | Treinamento na tela | Balões de treinamento que ensinam o uso de cada tela do site. | Os balões de treinamento deixam de aparecer para todos da empresa. A página Ajuda continua disponível. | novo no HyperFleet | — |
