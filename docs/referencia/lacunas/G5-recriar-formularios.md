# G5 - Recriar formulários à mão: quanto trabalho dá e o que acelera

Base: worktree `C:\kaxcav\kxfleet-central-de-controle`. Caminhos abaixo relativos a ela. Rabbot: `C:\kaxcav\EngReversaRobota`. Nenhum site foi acessado; nenhum arquivo de projeto foi alterado.
Abreviações: TE = `apps/web/src/features/cadastros/template-editor`; B = bundle `evidence/mfe/mf-forms-635.b7f9791e7a9c0ca5.js`.

## Parte A - o editor do kxfleet hoje

### A.1 Passo a passo para criar um formulário de 40 questões

1. Lista "Formulários" > "Novo formulário" (`cadastros/templates-page.tsx:117`) > digitar nome (mín. 3 letras, `:169`) > "Próximo". Cria `POST /templates` com `kind:"custom"` (`:52`; API `apps/api/internal/catalog/templates.go:106`) e abre o editor. Não há escolha de tipo (pré-viagem etc.) nem de modelo nesse passo.
2. Editor (`TE/editor-workspace.tsx`). Formulário vazio: "Adicionar seção" (`:181`, cria seção com 1 item vazio, `TE/schema.ts:18-20`). Seção: campo "Nome da seção na tela" (`TE/section-card.tsx:28`); o nome interno é gerado sozinho (`TE/codes.ts:33`, escondido em "Opções avançadas", `TE/advanced-code.tsx:54`).
3. Cada questão é um cartão grande, todos abertos ao mesmo tempo, com todos os campos visíveis (`TE/item-card.tsx:43-114`). Botão "Adicionar pergunta" por seção (`TE/section-card.tsx:40`), sempre ao FIM da seção (`editor-workspace.tsx:104`). Não há "adicionar acima/abaixo".
4. Item novo nasce como `ok_nok_na`, obrigatória, gravidade média (`TE/schema.ts:15-17`).

Obrigatório por questão: só "Nome na tela" (`TE/schema.ts:297`; servidor `templates.go:317+`, "rótulo obrigatório"). O código interno sai do nome. Tipo, obrigatoriedade e gravidade já têm padrão.

Escolher o tipo: Select agrupado em 8 grupos (`TE/item-type-meta.ts:237-264`; usado em `TE/item-card.tsx:59-62`) = 2 cliques (abrir + escolher). Não há atalho de teclado nem tipo padrão configurável.

Cenário "Sim - Não com foto" (o caso típico):
- O rótulo "Sim – Não / escolha única" é `single_choice` (`TE/item-type-meta.ts:239`). Ao trocar o tipo NENHUMA opção é criada (`TE/schema.ts:83-99`) e cliente e servidor exigem ao menos 1 opção (`TE/schema.ts:243`, `templates.go:450-470`). Logo, para cada questão: "Adicionar opção" x2 (`TE/options-editor.tsx:32,50`), digitar "Sim" e "Não" (2 campos), ligar "Marcar com atenção" no "Não" (`options-editor.tsx:42`, 1 clique).
- Foto obrigatória: só existe "Exigir foto se reprovado" (`TE/item-card.tsx:111`) e ele só aparece depois que há uma opção de atenção (`TE/item-type-meta.ts:316-320`). 1 clique. "Foto sempre" exige outra questão do tipo Foto.
- Salto ("Ir para"): select no item (`item-card.tsx:88`, `TE/jump-select.tsx`) ou em cada opção de escolha única (`options-editor.tsx:43`); só aponta para itens POSTERIORES que já tenham nome (`TE/schema.ts:106-111`).
- Contagem: ~11 ações por questão Sim/Não com foto (adicionar pergunta, digitar nome, abrir+escolher tipo = 2, adicionar opção x2, digitar Sim, digitar Não, atenção, foto). Com o tipo padrão `ok_nok_na` ("OK / Não OK / N/A") seriam ~3 (adicionar, nome, foto), mas o rótulo para o motorista deixa de ser "Sim/Não". 40 questões = 120 a 440 ações, tudo em rolagem de uma página longa.

### A.2 O que existe (procurei no código; "NÃO" = busca sem ocorrência)

| Recurso | Existe? | Evidência |
|---|---|---|
| Duplicar questão | NÃO | `item-card.tsx` só tem arrastar e lixeira (`:45,53`); busca por "duplic/copy" em `TE/` só acha validação de código repetido (`schema.ts:209-298`) |
| Duplicar seção | NÃO | `section-card.tsx` só tem arrastar e lixeira (`:25,33`) |
| Reordenar arrastando | SIM | dnd-kit: `editor-workspace.tsx:2,53,128-159,182`; alça `item-card.tsx:45`, `section-card.tsx:25`; item pode mudar de seção; teclado também (`:53`) |
| Duplicar formulário inteiro | SIM (só na lista, mesma empresa) | `templates-page.tsx:62-101,152`; copia a ÚLTIMA versão (rascunho incluso, `TE/copy-template.ts:7-13`), nome "<nome> (cópia)", sem diálogo; 3 chamadas não atômicas (falha parcial deixa formulário vazio, tratada em `:89`); limpa a origem de importado (`clearSourceSettings`, `TE/settings.ts`) |
| Colar várias questões de uma vez | NÃO | busca por `onPaste` em TE e página: sem ocorrência |
| Importar de planilha/CSV/JSON | NÃO na tela | busca `FileReader`, `type="file"`, `.csv`: sem ocorrência no editor. A API também não tem rota de importação (`openapi.yaml`: só `/templates`, `/{id}`, `/versions`, `/{v}`, `/publish`, `/archive`). Existe só uma CLI de operador: `apps/api/cmd/import-rabbot/main.go` (lê JSON da Rabbot, grava `<slug>.template.json` com `{name, kind, schema}` (`:36-40`); `-apply` grava direto no banco com `DATABASE_URL_MIGRATE`). Não serve ao cliente final |
| Exportar formulário para arquivo | NÃO | busca `Blob`, `download`: sem ocorrência |
| Levar formulário para outra empresa | NÃO | cópia é por tenant (`templates-page.tsx:67-79`, `X-Tenant-Id` em `lib/api.ts:36`); sem biblioteca compartilhada |
| Modelos prontos para começar | NÃO | "Novo formulário" só pede nome (`templates-page.tsx:50-52,165-172`). Instalação: `cmd/bootstrap/main.go` só cria parceiro e admin (nenhuma menção a template). O único formulário de exemplo é o da demo: `apps/api/internal/demo/generator.go:165-226` (6 seções, 38 itens `ok_nok`), gravado por `db/queries/demo.sql:228-234`, só com `DEMO_MODE=true` (`internal/demo/api.go:4,154`) e `cmd/seed` |
| Pré-visualização no celular | NÃO | o tipo de questão "Pré-visualização" (`item-type-meta.ts:260`) é um item de resumo do formulário, não um modo de prévia do editor. Única prévia: imagem de exemplo da foto (`item-config-fields.tsx:193`). Dá para testar publicando e usando "Gerar link de preenchimento" (`templates-page.tsx:149`, `features/public/form-fill/`) |
| Rascunho salvo automaticamente | NÃO | só "Salvar rascunho" manual (`editor-workspace.tsx:167`); sem timer nem localStorage no editor (busca `localStorage|autosave` em TE: sem ocorrência) |

Outros fatos: busca de formulário por título (`templates-page.tsx:122`); aba "Detalhes" tem uso, tipos de ativo, apresentação etc. (`TE/settings-panel.tsx`); os tipos de questão cobrem os da Rabbot (`item-type-meta.ts`); schema = `TemplateSchema` (`packages/contracts/openapi.yaml:3734`), item `TemplateItemDef` (`:3470`), `TemplateSettings` (`:3678`).

### A.3 Onde se perde trabalho

1. Salvar rascunho NÃO aceita formulário incompleto: o botão fica desabilitado enquanto houver QUALQUER problema (`editor-workspace.tsx:60,167`: `disabled={... Boolean(problem) || !dirty}`). Um item recém-criado sem nome, uma escolha sem opção, uma seção vazia já bloqueiam o salvamento. O servidor também recusa no PATCH (`templates.go:567-600`; usa a mesma validação de código/rótulo/opções, só relaxa "ao menos uma seção", `templates.go:261,317`). Resultado: um formulário de 40 questões em construção só pode ser salvo quando TODAS as questões estiverem válidas. É o maior risco do editor.
2. Sair sem salvar: há proteção (`editor-workspace.tsx:57-59,188`: bloqueia navegação interna e `beforeunload`). Mas o diálogo oferece só "Sair sem salvar"/"Continuar editando"; como (1) pode impedir o salvamento, o usuário fica sem saída boa.
3. Sessão expirada: qualquer 401 chama `queryClient.clear()` e leva ao login (`app/providers.tsx:22-25`, `lib/api.ts:41`). O estado do editor está só em `useState` (`editor-workspace.tsx:40-45`), sem cópia local: o que não foi salvo some. O bloqueio de navegação pode interceptar, mas salvar já não funciona sem login (não testei esse caminho em execução).
4. Erro de validação do servidor ao salvar/publicar: mostra aviso e mantém a tela (`:122-125`), não apaga. Conflito 409 (versão deixou de ser rascunho, `templates.go:601`) idem, mas sem caminho de recuperação.
5. Apagar sem desfazer: remover item ou seção inteira é imediato, sem confirmação nem desfazer (`editor-workspace.tsx:84,103`; `item-card.tsx:53`, `section-card.tsx:33`).
6. Trocar o tipo apaga em silêncio opções, config, LGPD, gravidade (`TE/schema.ts:83-99`). Arrastar/remover limpa saltos que ficaram inválidos (com aviso, `editor-workspace.tsx:64-68`).
7. Duplicar formulário não é atômico (`templates-page.tsx:62-101`): falha no meio deixa formulário vazio (a mensagem explica, `:89`).
8. Publicar substitui a versão vigente (`templates.go:633+`); novo rascunho parte da publicada (`templates.go:222-232`). Só 1 rascunho por formulário (`templates.go:209-211`).

## Parte B - o que a Rabbot oferecia (evidência)

Relatórios: `docs/referencia/paridade/02-checklists-ativos-e-indicadores.md` §2.2-2.3 (linhas 184-202); `AUDITORIA-COMPLETA-V3.md` linhas 183-216 (construtor, 20 tipos, histórico, restrição de horário). Bundle B:

| Recurso Rabbot | Rótulo literal | Trecho do bundle |
|---|---|---|
| Duplicar formulário | "Duplicar" (ícone clone) na lista | `menuActionList=[{label:"Editar",...},{label:"Duplicar",icon:"fa-solid fa-clone",command:()=>this.actionTableClone(this.uniqSelect)},{label:"Excluir",...}]`; `copyForm(u){return this.http.post(globalAPI+"/v1/saas/forms/"+u+"/copy",{},...)}`. Sem confirmação, recarrega a lista |
| Duplicar questão | "Duplicar" no menu da questão | `this.items=[{label:"Duplicar",command:()=>this.sendCopy()},{label:"Excluir",...}]`; `copyQuestion(){const at={...this.selectQuestion,index:this.saveQuestions.length+1,title:this.selectQuestion.title+" Cópia",key:v4()};this.saveQuestions.push(at)...}` (copia tudo, título + " Cópia", vai para o FIM da lista) |
| Inserir questão em posição | "Adicionar questão acima" / "Adicionar questão abaixo" | `items=[{label:"Adicionar questão acima",command:()=>this.addUpQuestion(...)},{label:"Adicionar questão abaixo",...}]` (menu de contexto na lista de questões) |
| Reordenar arrastando | (sem rótulo) | `cdkDropList ... cdkDrag ... drop(s){moveItemInArray(this.dataQuestion,s.previousIndex,s.currentIndex)...}` |
| Pré-visualização celular/desktop | "Pré-visualização" (chave `PREVIEW`) | `this.preview={status:!1,device:"mobile"}`, `onPreview()`, `onChangeToMobile()`, `onChangeToDesktop()`; rota `design/formAnswer/:id` "Rabbot - Design - Preview" |
| Rascunho local | (sem rótulo) | `StorageQuestionsService`: `localStorage.getItem(`${_keyName}_${_formId}`)` e `saveQuestions(...)` chamado a cada reordenação/cópia: as questões ficavam em localStorage por formulário |
| Sim - Não pronto | "Sim - Não" | `defaultOptions=[{key:"",value:"Sim",attention:!1,targetQuestionId:""},{key:"",value:"Não",attention:!1,targetQuestionId:""}]` e `this.defaultOptions.forEach(l=>this.addQuestionOption(l))`: o tipo já vem com Sim e Não; falta só marcar atenção. Salto por opção: `targetQuestionId` |
| Tipo ao adicionar | menu "Adicionar questão" (chave `ADD_QUESTION`) | lista de tipos em `02-...md:202` (Resposta curta ... Mudar Operação) |
| Design/PDF por formulário | aba "Design" | `design/formAnswer/:id`, blocos drag-and-drop (AUDITORIA:215) |

NÃO encontrei no bundle (grep por `Importar`, `Exportar`, `import`, `csv`, `xlsx`, `Biblioteca`, `Modelo`, `Copiar`): importação/exportação de formulário, biblioteca ou modelos prontos, colar lista de questões. Caminhos `saas/forms` achados: `/v1/saas/forms` (criar), `/forms/{id}/copy`, `/forms/{id}/questions`, `/forms/{id}/history`, `/forms/search`, `/forms/search/settings`, `/forms/type` e `/forms/type/all` (tipos de USO do formulário, não modelos), `/forms/updatebyid`. Não há `forms/import`. "Modelo" no bundle só aparece como texto "ID/Placa Descrição/Modelo" (campo de ativo). Ou seja: a Rabbot também exigia montar questão por questão; o ganho dela era duplicar (questão e formulário), inserir acima/abaixo, Sim/Não pronto, prévia e rascunho local.

## Parte C - recomendação (mais ganho por menos trabalho primeiro)

Princípio: a Rabbot era "mesmo jeito, manual"; o objetivo é cortar cliques mantendo o vocabulário.

| # | Item | O que é | Familiar (Rabbot) ou novidade | Onde mexer | Tam. |
|---|---|---|---|---|---|
| 1 | Sim - Não já com opções "Sim" e "Não" | ao escolher o tipo "Sim – Não / escolha única", pré-preencher as duas opções (Sim, Não) com "atenção" no "Não" (a Rabbot deixava atenção desligada; ligar já no "Não" é melhoria opcional). Corta ~5 ações por questão Sim/Não | Familiar: `defaultOptions` Sim/Não da Rabbot (B) | `TE/schema.ts` `changeItemType` (:83) e `newItem` (:15); testes `TE/schema.test.ts` | P |
| 2 | Duplicar questão (inserindo logo abaixo da original) | botão "Duplicar" no cartão da questão: copia tudo, nome "<nome> (cópia)", código novo e único. 1 clique vira 40 questões parecidas | Familiar (Rabbot: "Duplicar" da questão); posição abaixo é melhoria (a Rabbot mandava para o fim) | `TE/item-card.tsx` (botão), `TE/types.ts` (`ItemCallbacks`), `editor-workspace.tsx` (callback junto de `addItem` :104), `TE/codes.ts` (`slugifyCode`); limpar saltos da cópia | P |
| 3 | Salvar rascunho incompleto + cópia local | "Salvar rascunho" sem exigir validação total (publicar continua exigindo); o servidor aceita rascunho com rótulo/código/opções pendentes e valida tudo só ao publicar; além disso guardar cópia em localStorage por formulário (a Rabbot já fazia, B) e oferecer "Recuperar" ao reabrir ou relogar. Elimina o maior risco de perda (A.3 itens 1-3) | Rascunho local: familiar. Salvar incompleto: novidade | `editor-workspace.tsx:60,167` (separar `problem` de salvar x publicar); `apps/api/internal/catalog/templates.go:567-600` (relaxar validação no PATCH; manter em `:633+`); `TE/schema.ts` | M |
| 4 | Colar lista de questões | caixa "Adicionar várias" em cada seção: uma questão por linha, escolhendo o tipo padrão (ex.: Sim - Não com foto se reprovado) e obrigatoriedade; cria N itens de uma vez com código único. Colando de planilha ou Word, 40 questões em poucos minutos | Novidade (a Rabbot não tinha) | novo `TE/bulk-add-dialog.tsx` + função pura em `TE/schema.ts` (`itemsFromLines(lines, modelo)`), botão em `section-card.tsx:40`, callback em `editor-workspace.tsx` | M |
| 5 | Exportar/importar formulário em arquivo JSON | "Exportar" baixa `{name, kind, schema}` (mesmo formato do `<slug>.template.json` de `cmd/import-rabbot/main.go:36-40`); "Importar" na lista cria formulário + rascunho a partir do arquivo, validando com `validationMessage` no cliente e com a validação existente no servidor. Permite levar de uma empresa a outra e é a base para planilha/CSV (item 7). Preferir rota única atômica em vez de reusar as 3 chamadas da cópia | Novidade | `templates-page.tsx` (menu da linha e botão), novo `cadastros/template-editor/template-file.ts` (serializar e ler; reaproveita `clearSourceSettings` e o fluxo de `copy` `:62-101`); opcional `POST /templates/import` em `openapi.yaml` + `templates.go`. Atenção: categorias de NC e campos customizados citados precisam existir na empresa destino (`templates.go:261-282`): avisar | M |
| 6 | Duplicar seção; inserir acima/abaixo; confirmar ao apagar seção com itens (ou desfazer) | duplicar seção inteira (reusa o item 2 em lote); menu "Adicionar acima/abaixo" como na Rabbot; confirmação ou "Desfazer" ao remover | Familiar (acima/abaixo, Duplicar) | `section-card.tsx`, `item-card.tsx`, `editor-workspace.tsx:84,103` | P-M |
| 7 | Importar de planilha (CSV/XLSX) | colunas: seção, pergunta, tipo, obrigatória, foto se reprovado; usa o mesmo conversor do item 4 | Novidade | depois do item 5; `template-file.ts` | M |
| 8 | Pré-visualização do celular | botão "Pré-visualizar" (mobile/desktop) reaproveitando a tela de preenchimento pública (`features/public/form-fill/`) sobre o rascunho em memória | Familiar (Rabbot: "Pré-visualização" mobile/desktop, B) | `editor-workspace.tsx` + novo componente que renderiza o schema em memória | G |
| 9 | Modelos prontos genéricos | botão "Começar de um modelo" no "Novo formulário" (ex.: "Checklist de caminhão genérico") criando cópia editável | Novidade (a Rabbot não tinha) | `templates-page.tsx:165-172`; modelos como arquivos do item 5 versionados no repositório web, não no banco | M (técnico P; o conteúdo é o trabalho) |

Risco dos modelos prontos (item 9): parecem "dados de exemplo". O produto já tem camadas de demonstração que o time quer fora de produção (`docs/PLUG-AND-PLAY.md`, seção de demo); o formulário da demo (`internal/demo/generator.go:165`) tem itens de uma operação real ("Borrachão", "Contra-golpe"). Cuidados: (a) nunca gravar modelo no banco da empresa sem a pessoa pedir; só aparecer dentro do diálogo "Começar de um modelo", nunca na lista de Formulários; (b) criar sempre como RASCUNHO, nunca publicado, para o motorista não receber checklist genérico sem querer; (c) rotular "Modelo de partida - revise antes de publicar"; (d) conteúdo realmente genérico, sem nomes, placas, clientes ou categorias específicas; (e) não executar no `bootstrap`; (f) o modelo é cópia independente (sem vínculo), para a empresa poder apagar sem efeito.

Ordem sugerida: 1, 2, 3 (dor imediata e risco de perda, todos P/M), depois 4, 5, depois 6-9. Os itens 1+2+4 juntos tiram 40 questões de ~440 ações para algumas dezenas.

## Resposta curta ao "quanto trabalho dá hoje"
Cerca de 11 ações por questão Sim/Não com foto (400+ para 40 questões), em página única sem duplicar nem colar, e sem poder salvar enquanto algo estiver incompleto. Duplicar formulário inteiro existe (só na lista, mesma empresa). A Rabbot também era manual, mas já vinha com Sim/Não pronto, duplicar questão, acima/abaixo, prévia e rascunho local.
