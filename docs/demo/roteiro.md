# Roteiro da demonstração do HyperFleet — 18/11/2026, 16:30

Tudo o que está marcado **validado** foi percorrido num navegador de verdade, com cliques, nesta
máquina, na manhã do dia 18. O que não foi validado está dito com todas as letras: não improvise
nesses pontos ao vivo.

## Antes de começar

| O quê | Como |
|---|---|
| Endereço nesta máquina | `http://localhost:5173` — use **localhost**, não `127.0.0.1` |
| Endereço na nuvem (Cloud Run) | `https://hyperfleet-759835246302.southamerica-east1.run.app` — mesma versão e cópia dos mesmos dados, tirada às 12:34 do dia 18; o que for feito num endereço não aparece no outro |
| Conta do gestor | `admin@transnorte.demo` · senha `Transnorte#Demo2026` |
| Outra empresa (para mostrar isolamento) | `admin@logsul.demo` · senha `Logsul#Demo2026` |
| Se algo cair ou a máquina reiniciar | abra o Docker Desktop e rode no Git Bash: `sh /c/kaxcav/kxfleet-central-de-controle/.demo-local/iniciar.sh` |
| Celular na demonstração | redimensione uma janela do navegador para a largura de um celular (ou F12 → modo dispositivo) e cole o link |

Cinco minutos antes: entre com a conta do gestor, passe pelas telas do roteiro uma vez (deixa tudo
carregado) e feche o balão de treinamento se aparecer.

Os dados são de uma empresa de demonstração (TransNorte Logística): 127 mil checklists, 8 filiais.
As ordens de serviço, o estoque e o plano de preventiva foram criados hoje pelo próprio sistema.

## O roteiro (20 a 25 minutos)

### 1. Início e checklists — "o que vocês já conhecem" (3 min) · validado
1. **Início**: situação da frota, ativos que pedem ação, checklists recentes.
2. **Dados da operação**: a lista de checklists com as colunas de sempre, o gráfico e os filtros.
   Clique numa linha: o painel lateral abre com as respostas.
3. Diga: o menu, os nomes e a ordem das telas são os que a equipe já usa.

### 2. Criar um formulário em dois minutos (4 min) · validado
1. **Configurações → Formulários → Novo formulário**. Dê um nome. O editor já abre no rascunho.
2. **Adicionar seção**, dê um nome à seção (ex.: Segurança).
3. **Adicionar várias questões**: cole uma lista (uma por linha), tipo "Sim – Não". Confirme.
4. **Salvar e publicar**.
5. Mostre de passagem: duplicar questão, "Adicionar questão acima/abaixo", exportar e importar
   o formulário em arquivo (para levar de uma empresa a outra).

> Se o botão de publicar estiver apagado, a tela diz o que falta (em geral o nome da seção).

> **Vistoria completa com foto (validado às 12:26):** o formulário "Pré-viagem SADA" tem 39 questões
> em seções (documentação, engate, iluminação, pneus…). Pelo link, ao marcar **Não OK** a tela pede
> a descrição e a foto do problema e não deixa avançar sem a foto; a foto aparece depois no painel
> do checklist, em "Fotos", e o checklist fica "Aprovado com restrições".

### 3. Responder pelo link, sem aplicativo (3 min) · validado
1. Na lista de formulários, menu **⋮** do formulário publicado → **Gerar link de preenchimento**.
2. Digite a placa (ex.: `HNQ1F66`), **Gerar link**, copie.
3. Abra o link na janela "celular": nome de quem responde → uma questão por tela → assinatura
   com o dedo/mouse → **Finalizar**. Aparece "Formulário enviado com sucesso!" com o protocolo.
4. Volte a **Dados da operação**: o checklist está no topo, marcado "Por link".

### 4. Do problema à ordem de serviço (5 min) · validado
1. **Não conformidades**: clique **Criar O.S.** numa linha. O aviso traz "Abrir a O.S.".
2. **Gestão diária**: o Kanban com as etapas da empresa. Mostre um cartão: placa, O.S., criticidade,
   responsável, apontamentos, tarefas, data de entrega, etiqueta. Mostre a visão **Lista**.
3. **Detalhar O.S**: apontamentos com situação (Não resolvido, Em progresso…), responsável e
   executor, "Marcar como SOS", histórico, "Imprimir O.S. para preenchimento".
4. **Serviços**: as mesmas O.S. nas mesmas etapas, com filtros e busca por código ou placa.

> Mostre os cartões das O.S. `OS-2026-0100` a `0108`: têm responsável e apontamentos; as de freio,
> vazamento, pneu e direção têm também tarefas, etiqueta e data de entrega.
> **Não validado:** arrastar o cartão com o mouse ao vivo. Use o menu "Mover card" se quiser mover.

### 5. A oficina orça pelo link, executa, e vocês conciliam (5 min) · validado de ponta a ponta
Três O.S. foram deixadas em pontos diferentes do caminho, para mostrar sem esperar:

| O.S. | Onde está | O que mostrar |
|---|---|---|
| `OS-2026-0107` Folga na direção | **Ag. Regulação** (a oficina já orçou) | Serviços → buscar o código → **Detalhar O.S** → **REGULAÇÃO DO ORÇAMENTO** → **Aceitar todos** → **Confirmar regulação** |
| `OS-2026-0105` Ar-condicionado | **Finalizada pela oficina**, com notas e assinatura | **Financeiro → Não conciliados** → marcar a linha → **Conciliar (1)** → confirmar → aba **Faturas** |
| `OS-2026-0102` Lanterna | **Conciliada**, Fatura nº 1 | **Financeiro → Faturas**: "Aguardando pagamento", **Ver fatura** |

Para mostrar o lado da oficina do zero (2 min a mais): abra `OS-2026-0100` → **Detalhar O.S** → bloco
**DIRECIONAMENTO DA OFICINA** → escolha a oficina → desmarque "Enviar o link por e-mail" →
**Gerar link** → abra na janela "celular": "Começar orçamento", `Não conforme`, preencha a peça e o
serviço, marque os outros problemas como `Conforme`, "Salvar e enviar diagnóstico".

> O que foi percorrido no navegador: diagnóstico com peça, serviço, desconto e prazo → regulação →
> execução ("Marcar todos como executados") → notas fiscais e assinatura → "Serviços finalizados com
> sucesso" → conciliação → fatura.
> **Cuidado:** a oficina precisa anexar arquivos diferentes para a NF de peças e a de serviços; o
> mesmo arquivo nas duas é recusado. Todo problema precisa de um resultado (`Conforme`,
> `Não conforme` ou `Não realizo`) antes de enviar; a tela avisa o que falta.

### 6. Central de controle — "se algo sair diferente, vocês desligam" (3 min) · validado
1. **Configurações → Central de controle → Módulos e funções**.
2. Desligue **Portal do distribuidor** → barra de rascunho → **Publicar** → escreva o motivo e a
   senha → **Publicar agora**.
3. O item some do menu para todos. Religue do mesmo jeito. Mostre a aba **Histórico**.

### 7. Se sobrar tempo (só mostrar a tela, sem cadastrar ao vivo)
- **Orquestrador** (validado às 12:57, na empresa LogSul): **Novo Robô** → **Usar este modelo**
  (Comparador de checklist) → nome → **Próximo** → escolha o formulário, a questão e o valor
  **Não OK** → **Próximo** → título do card → **Próximo** → o resumo descreve o robô em frase
  corrida → **Salvar robô**. O robô nasce desligado; ligue na lista.
- **Preventiva**: a régua com as quatro situações (Em dia, Prevista, Perto de vencer, Vencida) e o
  plano "Revisão dos 20 mil km".
- **Almoxarifado**: inventário com localização e curva, 2 itens abaixo do mínimo, aba Movimentações.
- **Configurações → Ordem de Serviço**: categorias com cor e a regra de responsável por categoria.

## O que evitar ao vivo

| Evite | Por quê |
|---|---|
| Aquisição de Peças: cadastrar ao vivo | abre sem erro, mas está sem dados de demonstração e sem roteiro validado |
| Financeiro: marcar fatura como paga ou cancelar | conciliar e ver a fatura foram validados; pagar e cancelar não foram clicados |
| Assistente de dados e IA de inspeção | as telas abrem sem erro, mas as funções não foram clicadas. E não prometa além do que fazem: o assistente transforma a pergunta numa consulta por regras fixas (não é um modelo de linguagem) e a inspeção por imagem avalia só a qualidade da foto — escura, estourada, borrada ou de baixa resolução; não reconhece avaria |
| Aplicativo de celular | não foi instalado nem testado em aparelho nesta rodada; use o preenchimento por link |
| Login único (Microsoft) | não configurado na demonstração |
| Envio de e-mail (convites, links) | nesta máquina o e-mail não sai de verdade; por isso o link é copiado da tela |

## Se perguntarem

- **"Vamos perder o que tínhamos?"** Os formulários são recriados no editor (colar lista, duplicar,
  importar de arquivo). O histórico antigo só entra se tiver sido exportado antes.
- **"E se uma função nova atrapalhar?"** A Central de controle desliga módulo ou função para a
  empresa toda, com registro de quem desligou e por quê; os dados ficam guardados.
- **"A oficina precisa de login?"** Não. Recebe um link, responde pelo celular; o link tem validade
  e pode ser cancelado ou reenviado.
- **"Quem vê o quê?"** Condutor e vistoriador não entram nas telas de gestão; quem só consulta não
  altera; segurança e configuração são do administrador.
