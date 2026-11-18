#!/usr/bin/env python3
"""Gera docs/demo/prompt-testador.md: o pedido para um testador (pessoa ou agente no navegador)
percorrer o sistema inteiro, controle por controle.

Uso (na raiz do repositório):  python scripts/docs/gerar_prompt_testador.py [endereço]

A lista de telas e de controles vem de docs/cliente/inventario-telas.json (rode antes
scripts/docs/inventario_telas.mjs para atualizá-la) e a lista de funções da Central de controle vem
de docs/tecnica/referencia/central-de-controle.md. Nada da lista é escrito à mão.
"""
from __future__ import annotations

import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INV = ROOT / "docs" / "cliente" / "inventario-telas.json"
OUT = ROOT / "docs" / "demo" / "prompt-testador.md"
BASE = sys.argv[1] if len(sys.argv) > 1 else "https://hyperfleet-759835246302.southamerica-east1.run.app"

# Textos de botão que são dado da empresa (placas, nomes, códigos), não controle da tela.
DATA = re.compile(r"^(OS-\d|[A-Z]{3}\d[A-Z0-9]\d{2}\b|Gerente |Administrador |admin@|\d+$|[\d.,]+ ?(h|km|%)$)")

HEAD = """# Prompt para o testador: tudo, um a um

Cole o bloco abaixo inteiro no agente que vai operar o navegador. A lista de controles foi gerada
do próprio sistema em execução por `scripts/docs/gerar_prompt_testador.py`.

---

Você vai testar um sistema web de gestão de frota chamado HyperFleet, usando o navegador como uma
pessoa usaria: clicando, preenchendo e lendo o que a tela responde. Não tem acesso ao código.

O objetivo é testar **100% do site**: cada tela, cada aba, cada botão, cada campo e cada coluna tem
de ser exercitado e receber um veredito. Quem construiu o sistema está saindo da empresa: o que
você não testar agora ninguém mais vai testar, e o que você relatar com precisão é o que será consertado.

**Não há limite de tempo.** O teste pode durar a noite inteira, ou mais. Cobertura completa vale
mais do que terminar cedo: não pule item para ganhar tempo, não resuma um grupo de itens num
veredito só, e não encerre enquanto houver item sem veredito. Ninguém estará acompanhando; não
pare para perguntar nem para pedir confirmação. Quando tiver dúvida sobre como testar algo, escolha
o caminho que testa mais, registre a escolha e siga.

**A lista abaixo é o mínimo, não o limite.** Ela foi tirada do próprio sistema, mas não viu tudo:
não abriu a maioria dos diálogos, menus de três pontos, páginas de detalhe nem as páginas por link.
Tudo o que você encontrar por conta própria e que não esteja escrito aqui — um botão, um menu, um
diálogo, uma tela inteira, um caminho entre telas, uma combinação de filtros — você pode e deve
testar, com a mesma regra dos itens da lista, e acrescentar ao relatório marcado como "fora da
lista". Explore: abra cada menu, cada linha de tabela, cada cartão, cada link. Se uma ideia de
teste lhe ocorrer e não estiver aqui, faça.

## Onde e com que conta

- Endereço: {base}
- Conta para **gravar** (criar, alterar, apagar à vontade): `admin@logsul.demo` · senha `Logsul#Demo2026`
- Conta **só para olhar**: `admin@transnorte.demo` · senha `Transnorte#Demo2026`

Faça todo teste que grava alguma coisa na LogSul. A TransNorte é a empresa mostrada ao cliente: nela
você só abre telas, filtra e abre detalhes — use-a para ver as telas com volume de dados. Em
qualquer conta: não troque senha, não suspenda nem remova usuários, e tudo o que desligar na Central
de controle você religa antes de seguir.

A LogSul começa quase vazia de ordens de serviço, estoque e oficinas. Criar esses dados é parte do
teste: siga a ordem da seção "Caminhos de ponta a ponta" primeiro, porque ela produz o que as
outras telas precisam para ter o que mostrar.

## Como testar cada item

Para cada linha da lista:

1. **Botão ou link**: clique. Veja se faz o que o nome promete. Se abrir um diálogo ou formulário,
   teste tudo o que há dentro dele (cada campo, cada botão, salvar e cancelar) antes de voltar.
2. **Campo**: preencha com valor válido e salve; depois tente vazio, valor absurdo (negativo, zero,
   texto muito longo, letras onde cabe número) e veja se a tela explica o erro.
3. **Aba**: abra e teste o conteúdo como se fosse uma tela.
4. **Coluna de tabela**: confira se o dado faz sentido; se o cabeçalho ordenar ou filtrar, use.
5. **Filtro ou busca**: aplique, confira o resultado, limpe.

Em cada tela, além dos itens: recarregue a página no meio de uma edição, use o botão voltar do
navegador, clique duas vezes rápido no botão de salvar, estreite a janela para a largura de um
celular e troque o tema (claro e escuro). Depois de salvar qualquer coisa, recarregue e confira se
ficou gravado — "salvou e não gravou" é o defeito mais caro.

Três coisas não funcionam neste ambiente e não são defeito, desde que a tela avise com clareza:
envio de e-mail (os links são copiados da tela), entrada com a conta Microsoft, e o aplicativo de
celular (não faz parte deste teste). Se uma delas quebrar a tela em vez de avisar, aí é defeito.

## Como registrar

Mantenha uma tabela com **uma linha por item da lista**, nesta forma:

| Tela | Item | Veredito | O que aconteceu |
|---|---|---|---|

Vereditos possíveis, e só estes: `funciona`, `defeito`, `confuso` (funciona, mas um usuário se
perderia), `não testado` (com o motivo). Não deixe item sem linha.

Para cada `defeito` ou `confuso`, escreva à parte: os passos exatos com os valores digitados, o que
você esperava, o que aconteceu (copie a mensagem de erro inteira), se repetiu na segunda tentativa
e a gravidade — `impede` (não dá para concluir a tarefa), `atrapalha` ou `acabamento`.

Antes de marcar `defeito`, tente uma segunda vez. Quando não souber se é defeito ou comportamento
pretendido, marque `confuso` e explique a dúvida, em vez de decidir sozinho.

Como o teste é longo, **grave o progresso enquanto avança**, sem esperar o fim. Se você puder
gravar arquivos, mantenha um arquivo de relatório e acrescente a ele, a cada tela concluída, as
linhas da tabela dessa tela e os defeitos novos; se não puder, escreva na conversa o relatório
parcial de cada tela assim que terminá-la. Assim nada se perde se a sessão cair, e quem ler de manhã
vê até onde você chegou. Se a sessão for interrompida e retomada, leia o que já está registrado e
continue do primeiro item sem veredito, sem refazer o que já tem.

Ao final, entregue o relatório completo com: a tabela inteira; os defeitos em ordem de gravidade; o
que você testou "fora da lista"; e a lista do que ficou `não testado`, com o motivo de cada um. Um
item só pode ficar `não testado` se for impossível testá-lo neste ambiente (por exemplo, depende de
e-mail) — falta de tempo não é motivo. Termine com a contagem: quantos itens, quantos de cada
veredito.

## Caminhos de ponta a ponta (faça primeiro, na LogSul, nesta ordem)

1. Configurações → Formulários: criar um formulário com duas seções; adicionar uma questão de cada
   tipo que o editor oferecer; colar várias questões de uma vez; tornar uma obrigatória; exigir foto
   na reprovação; marcar uma como sigilosa; fazer uma pular para outra; duplicar e reordenar; salvar;
   publicar; criar o próximo rascunho; duplicar o formulário; exportar para arquivo e importar de volta; arquivar a cópia.
2. Gerar link de preenchimento para uma placa. Abrir em outra aba, em janela estreita, e responder
   até o fim: reprovar um item que exige foto (confira que a tela não deixa avançar sem a foto),
   anexar foto, assinar, finalizar. Abrir o mesmo link de novo (deve dizer que já foi respondido).
   Gerar outro link e cancelá-lo antes de responder (deve dizer que foi cancelado).
3. Dados da operação: achar o checklist enviado; abrir o painel; ver a foto e a assinatura; abrir o
   PDF; exportar a planilha; usar cada filtro; revelar o item sigiloso escrevendo a justificativa.
4. Não conformidades: criar a O.S. a partir do item reprovado.
5. Serviços: criar também uma O.S. pelo botão de nova O.S., com dois apontamentos; detalhar; mudar
   responsável, criticidade e situação de cada apontamento; marcar SOS; criar O.S. filha; avançar de
   etapa; imprimir; cancelar uma.
6. Gestão diária: mover um cartão arrastando e pelo menu; tarefas; comentários; etiquetas; data de
   entrega; visão em lista; cada filtro; metas e vagas das etapas; criar, renomear, reordenar e excluir uma etapa.
7. Cadastrar uma oficina. Na O.S., gerar o link da oficina (sem e-mail), abri-lo em janela estreita e
   fazer o papel dela: resultado de cada problema, peça, serviço, desconto, prazo, enviar o diagnóstico.
8. Como gestor: regulação — aceitar um item, recusar outro, confirmar. No link da oficina: marcar
   executado, anexar nota de peças e nota de serviços (arquivos diferentes; depois tente o mesmo
   arquivo nas duas e veja a recusa), assinar e finalizar.
9. Financeiro: conciliar a O.S.; abrir a fatura; marcar como paga. Repetir o ciclo com outra O.S. e cancelar a fatura.
10. Preventiva: criar um plano; ajustar a régua; abrir uma O.S. preventiva; concluí-la e ver a régua mudar.
11. Peças e Almoxarifado: cadastrar peça; dar entrada e saída; fazer uma solicitação; inventário.
12. Aquisição de Peças: pedido, aprovação, convite a fornecedor (abrir o link dele em outra aba e
    responder a cotação), recebimento; conferir que o estoque subiu.
13. Orquestrador: criar um robô pelo modelo e outro em branco; ligar; provocar o gatilho (enviar um
    checklist com a resposta que a condição espera) e conferir no histórico que ele agiu; editar; excluir.
14. Integrações: cadastrar um endereço de teste que você controle (por exemplo um serviço público de
    captura de pedidos), provocar um evento e conferir que o aviso chegou assinado; ver a lista de entregas.
15. Usuários: convidar alguém (o convite não chega por e-mail: veja o que a tela oferece); mudar
    perfil e filiais; definir os formulários do aplicativo. Filiais e Ativos: criar, editar, bloquear, desbloquear, trocar o código QR.
16. Central de controle: para **cada** função da lista do fim deste documento — desligar, publicar
    com motivo e senha, conferir que o efeito descrito acontece (item some do menu, tela avisa),
    religar, publicar. Ao fim, conferir o histórico e restaurar uma versão anterior.

## Lista completa, tela por tela

Cada tela traz o endereço (acrescente-o ao endereço base) e os controles que o inventário encontrou
nela. "Ao criar" e "No detalhe" são o que aparece ao abrir o formulário de criação e o detalhe de um item.
"""


def clean(items: list[str]) -> list[str]:
    seen, out = set(), []
    for item in items:
        text = re.sub(r"\s+", " ", item).strip()
        if not text or len(text) > 90 or DATA.search(text) or text.lower() in seen:
            continue
        seen.add(text.lower())
        out.append(text)
    return out


def block(title: str, data: dict) -> str:
    lines = []
    tabs = {t.lower() for t in clean(data.get("abas", []))}
    for label, key in (("Aba", "abas"), ("Botão", "botoes"), ("Campo", "campos"), ("Coluna", "colunas")):
        for item in clean(data.get(key, [])):
            if key == "botoes" and item.lower() in tabs:
                continue   # a aba já está na lista como aba
            lines.append(f"- [ ] {label}: {item}")
    if not lines:
        return ""
    return (f"\n**{title}**\n\n" if title else "\n") + "\n".join(lines) + "\n"


def main() -> None:
    inv = json.loads(INV.read_text(encoding="utf-8"))
    body = HEAD.format(base=BASE)
    total = 0
    for screen in inv["telas"]:
        name = (screen.get("titulos") or [screen["id"]])[0]
        body += f"\n### {name} — `{screen['rota']}`\n"
        body += block("", screen)
        if "novo" in screen:
            body += block("Ao criar", screen["novo"])
        if "detalhe" in screen:
            body += block("No detalhe", screen["detalhe"])
    total = body.count("- [ ] ")

    body += (
        "\n### Telas que o inventário não abriu\n\n"
        "Não há lista pronta para estas; enumere você mesmo os controles ao chegar e teste todos. São só as "
        "que já se sabe que faltam: qualquer outra que você achar entra do mesmo jeito.\n\n"
        "- [ ] o editor de formulário (aberto a partir de Configurações → Formulários);\n"
        "- [ ] a página de preenchimento por link, do começo ao fim, incluindo as mensagens de link vencido, cancelado e já respondido;\n"
        "- [ ] a página da oficina por link, em cada fase;\n"
        "- [ ] a página do fornecedor (cotação) e a de aprovação de orçamento por link;\n"
        "- [ ] o assistente de quatro etapas do robô, com cada gatilho, cada condição e cada ação;\n"
        "- [ ] a página de um ativo e a página de um checklist;\n"
        "- [ ] as regras de alerta, com cada tipo de regra;\n"
        "- [ ] cada cartão da tela Configurações que leve a uma tela não listada acima;\n"
        "- [ ] a tela de entrada: senha errada cinco vezes seguidas (deve bloquear por um minuto e dizer isso), e \"Esqueci minha senha\".\n"
    )

    ref = (ROOT / "docs" / "tecnica" / "referencia" / "central-de-controle.md").read_text(encoding="utf-8")
    rows = [r.split("|") for r in ref.splitlines() if r.startswith("| `")]
    body += (
        f"\n## Central de controle: as {len(rows)} funções, uma a uma\n\n"
        "Para cada uma: desligar, publicar, conferir o efeito descrito, religar, publicar. Nas funções cujo "
        "efeito é no aplicativo de celular, confira só que a chave desliga, publica e religa sem erro.\n\n"
        "| Função | O que deve acontecer ao desligar |\n|---|---|\n"
    )
    for r in rows:
        body += f"| {r[2].strip()} | {r[4].strip()} |\n"

    io.open(OUT, "w", encoding="utf-8", newline="\n").write(body)
    print(f"{OUT.relative_to(ROOT)}: {len(inv['telas'])} telas, {total} itens, {len(rows)} funções da Central de controle")


if __name__ == "__main__":
    main()
