# Roteiro da demonstração — 18/11/2026, 16:30

Tudo o que está marcado **validado** foi percorrido num navegador de verdade, com cliques, nesta
máquina, na manhã do dia 18. O que não foi validado está dito com todas as letras: não improvise
nesses pontos ao vivo.

## Antes de começar

| O quê | Como |
|---|---|
| Endereço | `http://localhost:5173` — use **localhost**, não `127.0.0.1` |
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

> Mostre os cartões das O.S. `OS-2026-0100` a `0107`: têm responsável, tarefas e etiquetas.
> **Não validado:** arrastar o cartão com o mouse ao vivo. Use o menu "Mover card" se quiser mover.

### 5. A oficina orça pelo link (4 min) · validado até a regulação
1. Em **Serviços**, busque `OS-2026-0102` → **Detalhar O.S** → role até **REGULAÇÃO DO ORÇAMENTO**:
   a oficina já enviou o diagnóstico (peça e serviço, desconto, prazo). Mostre **Aceitar todos** e
   **Confirmar regulação**.
2. Para mostrar o lado da oficina do zero: abra outra O.S. (ex.: `OS-2026-0107`), bloco
   **DIRECIONAMENTO DA OFICINA** → escolha a oficina → desmarque "Enviar o link por e-mail" →
   **Gerar link** → abra na janela "celular": "Começar orçamento", `Não conforme`, `+ Peça`,
   `+ Serviço`, "Salvar e enviar diagnóstico".

> **Não validado no navegador:** a execução e a finalização pela oficina (marcar executado, anexar
> nota fiscal, assinar) e a conciliação com fatura. Existem e passam nos testes do servidor, mas
> ninguém clicou nelas ainda. Pare na regulação.

### 6. Central de controle — "se algo sair diferente, vocês desligam" (3 min) · validado
1. **Configurações → Central de controle → Módulos e funções**.
2. Desligue **Portal do distribuidor** → barra de rascunho → **Publicar** → escreva o motivo e a
   senha → **Publicar agora**.
3. O item some do menu para todos. Religue do mesmo jeito. Mostre a aba **Histórico**.

### 7. Se sobrar tempo (só mostrar a tela, sem cadastrar ao vivo)
- **Preventiva**: a régua com as quatro situações (Em dia, Prevista, Perto de vencer, Vencida) e o
  plano "Revisão dos 20 mil km".
- **Almoxarifado**: inventário com localização e curva, 2 itens abaixo do mínimo, aba Movimentações.
- **Configurações → Ordem de Serviço**: categorias com cor e a regra de responsável por categoria.

## O que evitar ao vivo

| Evite | Por quê |
|---|---|
| Orquestrador: criar robô ao vivo | a tela abre, mas a criação pelo navegador não foi percorrida |
| Aquisição de Peças e Financeiro: cadastrar ao vivo | abrem sem erro, mas estão sem dados de demonstração e sem roteiro validado |
| Assistente de dados e IA de inspeção | dependem de serviço externo que não está ligado nesta máquina |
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
