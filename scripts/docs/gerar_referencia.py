#!/usr/bin/env python3
"""Gera as páginas de referência da documentação técnica a partir do código.

Uso (na raiz do repositório):  python scripts/docs/gerar_referencia.py

Escreve em docs/tecnica/referencia/. Tudo o que está lá sai deste script: para corrigir uma
página, corrija o código (ou este script) e rode de novo — não edite a página à mão.

Fontes:
  - apps/api/cmd/docgen           rotas, perfil mínimo por rota e catálogo da Central de controle
  - apps/api/internal/platform/config/config.go   variáveis de ambiente do servidor
  - apps/api/db/migrations/*.sql  migrações
  - o banco local (docker compose)  tabelas, colunas e isolamento por empresa
  - apps/web/src/app/router.tsx e app/shell/navigation.ts   telas e menu do site
  - apps/api/cmd/*/main.go e Taskfile.yml   comandos

Precisa de Go no PATH (para rodar o docgen). A página de tabelas é lida do banco local
(`task db:up` e `task db:migrate` antes); as demais não precisam de banco.
"""
from __future__ import annotations

import io
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "docs" / "tecnica" / "referencia"
HEADER = (
    "> Página gerada por `scripts/docs/gerar_referencia.py` a partir do código. "
    "Não edite à mão: corrija o código e rode o script de novo.\n\n"
)


def read(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def write(name: str, title: str, body: str) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    text = f"# {title}\n\n{HEADER}{body.rstrip()}\n"
    io.open(OUT / name, "w", encoding="utf-8", newline="\n").write(text)
    print(f"  {name}")


def cell(text: str) -> str:
    return (text or "").replace("|", "\\|").replace("\n", " ").strip()


def table(headers: list[str], rows: list[list[str]]) -> str:
    out = ["| " + " | ".join(headers) + " |", "|" + "|".join("---" for _ in headers) + "|"]
    out += ["| " + " | ".join(cell(str(c)) for c in row) + " |" for row in rows]
    return "\n".join(out) + "\n"


# ---------------------------------------------------------------- rotas e Central de controle

def docgen() -> dict:
    result = subprocess.run(
        ["go", "run", "./cmd/docgen"], cwd=ROOT / "apps" / "api", capture_output=True, check=False
    )
    if result.returncode != 0:
        sys.exit("docgen falhou:\n" + result.stderr.decode("utf-8", "replace"))
    return json.loads(result.stdout.decode("utf-8"))


def keys_text(keys: list[str] | None, labels: dict[str, str]) -> str:
    if not keys:
        return "— (sempre disponível)"
    return ", ".join(f"{labels.get(k, k)} (`{k}`)" for k in keys)


def gen_contract(data: dict, labels: dict[str, str]) -> None:
    by_tag: dict[str, list[dict]] = defaultdict(list)
    for op in data["operations"]:
        by_tag[(op.get("tags") or ["sem etiqueta"])[0]].append(op)
    body = (
        f"O contrato público da API fica em `packages/contracts/openapi.yaml`. São "
        f"**{len(data['operations'])} operações**, agrupadas abaixo pela etiqueta do contrato. "
        "O servidor e os clientes (site e aplicativo) são gerados desse arquivo; ver "
        "[07 — Contrato da API](../07-contrato-da-api.md).\n\n"
        "A coluna **Depende de** mostra a função da Central de controle que precisa estar ligada "
        "para a operação responder; “sempre disponível” é o núcleo, que não se desliga.\n\n"
    )
    for tag in sorted(by_tag):
        body += f"## {tag}\n\n"
        body += table(
            ["Método", "Caminho", "Operação", "O que faz", "Depende de"],
            [[op["method"], f"`{op['path']}`", f"`{op['operation_id']}`", op.get("summary", ""),
              keys_text(op.get("keys"), labels)] for op in by_tag[tag]],
        ) + "\n"
    write("rotas-do-contrato.md", "Referência — operações do contrato da API", body)


def area_of(path: str) -> str:
    parts = path.split("/")  # ['', 'v1', 'ops', 'service-orders', ...]
    if len(parts) > 3 and parts[2] == "ops":
        return parts[3]
    return "/".join(parts[2:4])


def gen_ops(data: dict, labels: dict[str, str]) -> None:
    internal = [r for r in data["ops_routes"] if not r["public"]]
    public = [r for r in data["ops_routes"] if r["public"]]
    body = (
        f"Estas rotas **não estão no contrato OpenAPI**: são escritas à mão em `apps/api/internal/ops` "
        f"(e, para o formulário por link, em `apps/api/internal/checklist`). São **{len(internal)} rotas "
        f"com sessão** e **{len(public)} rotas públicas por token**. Os clientes do site ficam em "
        "`apps/web/src/lib/ops-api.ts` e `apps/web/src/lib/ops/`.\n\n"
        "- **Depende de**: função da Central de controle que precisa estar ligada (regras em "
        "`apps/api/internal/access/routes.go`).\n"
        "- **Quem pode**: perfil mínimo no cadastro da empresa (regra em "
        "`apps/api/internal/ops/roleguard.go`). Condutor e vistoriador não acessam nenhuma rota `/ops`.\n\n"
        "## Rotas com sessão\n\n"
    )
    by_area: dict[str, list[dict]] = defaultdict(list)
    for r in internal:
        by_area[area_of(r["path"])].append(r)
    for area in sorted(by_area):
        body += f"### {area}\n\n"
        body += table(
            ["Método", "Caminho", "Depende de", "Quem pode"],
            [[r["method"], f"`{r['path']}`", keys_text(r.get("keys"), labels), r["role"]] for r in by_area[area]],
        ) + "\n"
    body += (
        "## Rotas públicas (por token, sem sessão)\n\n"
        "Usadas pelas páginas que terceiros abrem por link: oficina, fornecedor, aprovador de orçamento "
        "e quem responde um formulário. O token vai no caminho; há limite de pedidos por endereço e por token.\n\n"
    )
    body += table(["Método", "Caminho"], [[r["method"], f"`{r['path']}`"] for r in public])
    write("rotas-fora-do-contrato.md", "Referência — rotas fora do contrato (/ops e públicas)", body)


def gen_toggles(data: dict) -> None:
    groups: dict[str, list[dict]] = defaultdict(list)
    for t in data["toggles"]:
        groups[t["group"]].append(t)
    names = {t["id"]: t["label"] for t in data["toggles"]}
    origin = {"anterior": "já existia na plataforma anterior", "novo": "novo no HyperFleet"}
    body = (
        f"O catálogo tem **{len(data['toggles'])} módulos e funções** que o administrador liga e desliga "
        "em Configurações → Central de controle. A fonte é `apps/api/internal/access/catalog.go`; cada chave "
        "tem pelo menos um ponto no servidor onde é aplicada (há teste que falha se uma chave ficar sem "
        "efeito: `apps/api/internal/access/coverage_test.go`).\n\n"
    )
    for group in groups:
        body += f"## Grupo: {group}\n\n"
        body += table(
            ["Chave", "Nome na tela", "O que é", "O que acontece ao desligar", "Origem", "Depende de"],
            [[f"`{t['id']}`", t["label"], t["description"], t["consequence"],
              origin.get(t["origin"], t["origin"]),
              names.get(t["parent_id"], "—") if t["parent_id"] else "—"] for t in groups[group]],
        ) + "\n"
    write("central-de-controle.md", "Referência — módulos e funções da Central de controle", body)


# ---------------------------------------------------------------- variáveis de ambiente

def gen_env() -> None:
    src = read("apps/api/internal/platform/config/config.go")
    block = src[src.index("type Config struct {"):]
    block = block[: block.index("\n}\n")]
    rows, comment = [], []
    for line in block.splitlines()[1:]:
        stripped = line.strip()
        if stripped.startswith("//"):
            comment.append(stripped.lstrip("/ ").strip())
            continue
        m = re.match(r'(\w+)\s+(\w+)\s+`envconfig:"([A-Z0-9_]+)"(.*)`', stripped)
        if not m:
            comment = []
            continue
        field, kind, name, rest = m.groups()
        default = re.search(r'default:"([^"]*)"', rest)
        optional = 'optional:"true"' in rest
        if default:
            need = f"opcional (padrão `{default.group(1)}`)"
        elif optional:
            need = "opcional"
        elif kind == "string":
            need = "**obrigatória**"
        else:
            need = "opcional"
        text = " ".join(comment)
        text = re.sub(rf"^{field}:\s*", "", text)
        rows.append([f"`{name}`", need, text])
        comment = []
    body = (
        "Variáveis lidas pelo servidor ao iniciar (`apps/api/internal/platform/config/config.go`). "
        "Se uma obrigatória faltar, o servidor não sobe e diz qual falta. O significado de cada uma está em "
        "[08 — Publicação e operação](../08-publicacao-e-operacao.md).\n\n"
        + table(["Variável", "Obrigatória?", "Observação no código"], rows)
    )
    web = sorted(set(re.findall(r"import\.meta\.env\.(VITE_[A-Z0-9_]+)", "\n".join(
        p.read_text(encoding="utf-8", errors="ignore") for p in (ROOT / "apps/web/src").rglob("*.ts*")))))
    mobile = sorted(set(re.findall(r"process\.env\.(EXPO_PUBLIC_[A-Z0-9_]+)", "\n".join(
        p.read_text(encoding="utf-8", errors="ignore") for p in (ROOT / "apps/mobile").rglob("*.ts*")
        if "node_modules" not in p.parts))))
    migrate = sorted(set(re.findall(r'"(KXFLEET_[A-Z_]+|DATABASE_URL_MIGRATE)"', "\n".join(
        p.read_text(encoding="utf-8", errors="ignore") for p in (ROOT / "apps/api/cmd/migrate").glob("*.go")))))
    body += "\n## Site (lidas na construção, não em execução)\n\n" + table(
        ["Variável"], [[f"`{v}`"] for v in web]) + "\n"
    body += "## Aplicativo de celular (lidas na construção)\n\n" + table(
        ["Variável"], [[f"`{v}`"] for v in mobile]) + "\n"
    body += "## Comando de migração (`apps/api/cmd/migrate`)\n\n" + table(
        ["Variável"], [[f"`{v}`"] for v in migrate])
    write("variaveis-de-ambiente.md", "Referência — variáveis de ambiente", body)


# ---------------------------------------------------------------- migrações e tabelas

def gen_migrations() -> None:
    files = sorted((ROOT / "apps/api/db/migrations").glob("*.sql"))
    rows, created, forced, dropped = [], {}, set(), set()
    for f in files:
        text = f.read_text(encoding="utf-8")
        up = text.split("-- +goose Down")[0]
        first = ""
        for line in up.splitlines():
            s = line.strip()
            if s.startswith("--") and "+goose" not in s:
                first = s.lstrip("- ").strip()
                break
        tables = re.findall(r"create table (?:if not exists )?(?:public\.)?([a-z_0-9]+)", up, re.I)
        for t in tables:
            created.setdefault(t.lower(), f.name)
        for t in re.findall(r"alter table (?:only )?(?:public\.)?([a-z_0-9]+)\s+force row level security", up, re.I):
            forced.add(t.lower())
        for t in re.findall(r"drop table (?:if exists )?(?:public\.)?([a-z_0-9]+)", up, re.I):
            dropped.add(t.lower())
        rows.append([f"`{f.name}`", first, ", ".join(f"`{t}`" for t in tables) or "—"])
    body = (
        f"São **{len(files)} migrações** em `apps/api/db/migrations`, aplicadas em ordem pelo goose "
        "(`task db:migrate`, ou `go run ./cmd/migrate up` dentro de `apps/api`). A coluna do meio é o primeiro "
        "comentário do arquivo.\n\n"
        + table(["Arquivo", "Do que trata", "Tabelas que cria"], rows)
    )
    write("migracoes.md", "Referência — migrações do banco", body)

    gen_tables(created)


TABLES_SQL = """
select c.relname,
       (select count(*) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped),
       c.relrowsecurity, c.relforcerowsecurity,
       (select count(*) from pg_policy p where p.polrelid = c.oid),
       c.relkind = 'p'
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p')
  and not exists (select 1 from pg_inherits i where i.inhrelid = c.oid)
order by 1
"""


def gen_tables(created: dict[str, str]) -> None:
    """A lista de tabelas vem do banco de verdade: várias migrações ligam o isolamento por SQL
    montado em execução, e ler só o texto dos arquivos dava a lista errada."""
    cmd = ["docker", "compose", "exec", "-T", "postgres", "sh", "-c",
           'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -At -F "|" -c "$0"', " ".join(TABLES_SQL.split())]
    result = subprocess.run(cmd, cwd=ROOT, capture_output=True, check=False)
    if result.returncode != 0:
        print("  tabelas.md NÃO gerada: o banco local não respondeu. Suba com `task db:up` e "
              "`task db:migrate` e rode de novo.")
        return
    rows = []
    for line in result.stdout.decode("utf-8").splitlines():
        parts = line.strip().split("|")
        if len(parts) != 6:
            continue
        name, cols, rls, forced, policies, partitioned = parts
        if rls == "t" and forced == "t":
            iso = "forçado"
        elif rls == "t":
            iso = "ligado"
        else:
            iso = "—"
        rows.append([f"`{name}`", cols, iso, policies if policies != "0" else "—",
                     "sim" if partitioned == "t" else "—",
                     f"`{created[name]}`" if name in created else "—"])
    forced_n = sum(1 for r in rows if r[2] == "forçado")
    body = (
        f"Lidas do banco local depois de todas as migrações: **{len(rows)} tabelas** (as partições mensais "
        f"de tabelas particionadas não são listadas uma a uma). **{forced_n}** têm isolamento por empresa "
        "**forçado** (`FORCE ROW LEVEL SECURITY`): nem o dono da tabela lê linhas de outra empresa. "
        "“Ligado” é o isolamento sem o forçar (o dono enxerga tudo). Ver "
        "[04 — Banco de dados](../04-banco-de-dados.md).\n\n"
        + table(["Tabela", "Colunas", "Isolamento por empresa", "Regras (policies)", "Particionada", "Criada em"], rows)
    )
    write("tabelas.md", "Referência — tabelas do banco", body)


# ---------------------------------------------------------------- telas do site

def gen_screens() -> None:
    router = read("apps/web/src/app/router.tsx")
    nav = read("apps/web/src/app/shell/navigation.ts")
    comp_file = {}
    for name, path in re.findall(r"const (\w+) = lazyRouteComponent\(\(\) => import\(\"([^\"]+)\"\)", router):
        comp_file[name] = "apps/web/src/" + path.replace("../", "", 1) + ".tsx"
    labels = dict(re.findall(r'\{ to: "([^"]+)", label: "([^"]+)"', nav))
    protected = re.findall(r'feature\("([^"]+)",\s*(\w+)\)', router)
    rows = []
    for path, comp in protected:
        rows.append([f"`{path}`", labels.get(path, "—"), f"`{comp_file.get(comp, comp)}`"])
    public = re.findall(r'createRoute\(\{ getParentRoute: \(\) => rootRoute, path: "([^"]+)", component: (\w+)', router)
    body = (
        f"Rotas do site em `apps/web/src/app/router.tsx`. **{len(protected)} telas com login** e "
        f"**{len([p for p, _ in public if p != '$'])} rotas sem login** (entrada, convite e páginas abertas por link).\n\n"
        "## Telas com login\n\n"
        + table(["Endereço", "Nome no menu", "Arquivo da tela"], rows)
        + "\n“—” no nome do menu: a tela é aberta de dentro de outra (detalhe, ou cartão de Configurações).\n\n"
        "## Rotas sem login\n\n"
        + table(["Endereço", "Componente"], [[f"`{p}`", f"`{c}`"] for p, c in public if p != "$"])
    )
    write("telas.md", "Referência — telas do site", body)


# ---------------------------------------------------------------- comandos

def gen_commands() -> None:
    rows = []
    for main in sorted((ROOT / "apps/api/cmd").glob("*/main.go")):
        # comentário de pacote: o bloco de // imediatamente acima de "package", até a primeira linha vazia dele
        block: list[str] = []
        for line in main.read_text(encoding="utf-8").splitlines():
            if line.startswith("//"):
                block.append(line[2:].strip())
            elif line.startswith("package"):
                break
            else:
                block = []
        paragraph: list[str] = []
        for line in block:
            if not line:
                break
            paragraph.append(line)
        text = " ".join(paragraph) or "(sem comentário de pacote)"
        rows.append([f"`go run ./cmd/{main.parent.name}`", text])
    body = (
        "## Programas do servidor (`apps/api/cmd`)\n\nRodam de dentro de `apps/api`. A descrição é o "
        "primeiro parágrafo do comentário do pacote.\n\n"
        + table(["Comando", "O que faz"], rows)
    )
    tasks: list[list[str]] = []
    name = ""
    for line in read("Taskfile.yml").splitlines():
        m = re.match(r"^  ([a-z][a-z0-9:_-]*):\s*$", line)
        if m:
            name = m.group(1)
            continue
        d = re.match(r'^    desc:\s*"?(.*?)"?\s*$', line)
        if d and name:
            tasks.append([f"`task {name}`", d.group(1)])
            name = ""
    body += "\n## Tarefas (`Taskfile.yml`, comando `task <nome>` na raiz)\n\n" + table(["Tarefa", "O que faz"], tasks)
    write("comandos.md", "Referência — comandos", body)


def main() -> None:
    print("Gerando docs/tecnica/referencia/ …")
    data = docgen()
    labels = {t["id"]: t["label"] for t in data["toggles"]}
    gen_contract(data, labels)
    gen_ops(data, labels)
    gen_toggles(data)
    gen_env()
    gen_migrations()
    gen_screens()
    gen_commands()
    print("Pronto.")


if __name__ == "__main__":
    main()
