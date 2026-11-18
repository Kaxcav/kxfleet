#!/usr/bin/env python3
"""Confere a documentação contra o repositório.

Uso (na raiz do repositório):  python scripts/docs/conferir.py [arquivos .md...]
Sem argumentos confere docs/tecnica/ e docs/cliente/ (menos docs/tecnica/referencia/, que é gerada)
e o README.md da raiz.

Acusa, com arquivo e linha:
  - caminho citado entre crases que não existe no repositório;
  - rota /v1/... citada que o servidor não tem;
  - variável de ambiente citada que nenhum componente lê;
  - `task <nome>` que não está no Taskfile.yml;
  - link relativo de Markdown que não leva a lugar nenhum;
  - nome que não pode aparecer (o da plataforma anterior), fora de caminho de arquivo.

Sai com código 1 se houver qualquer apontamento. Precisa de Go no PATH (lê as rotas pelo docgen).
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PATH_PREFIXES = ("apps/", "packages/", "docs/", "deploy/", "scripts/", ".github/", "k6/")
ROOT_FILES = {"Taskfile.yml", "docker-compose.yml", "package.json", "pnpm-workspace.yaml", "pnpm-lock.yaml",
              "turbo.json", "firebase.json", "railway.json", "README.md", ".firebaserc", ".gitattributes",
              ".env.example", ".dockerignore", ".gitignore"}
# Variáveis que não são de configuração do servidor mas aparecem com razão na documentação.
EXTRA_ENV = {
    "PROJECT", "REGION", "SERVICE", "TAG", "BUCKET", "SQL_INSTANCE", "SQL_TIER", "REPO", "GITHUB_REPO",
    "PUBLIC_URL", "PG_OWNER_PASSWORD", "PG_API_PASSWORD", "PG_WORKER_PASSWORD", "PG_MIGRATE_PASSWORD",
    "GCP_PROJECT", "GCP_PROJECT_NUMBER", "GCP_REGION", "GCP_SERVICE", "GCP_WIF_PROVIDER", "GCP_DEPLOY_SA",
    "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_DB", "MSYS_NO_PATHCONV", "GITHUB_SHA", "PATH",
    "DEMO_PASSWORD", "DEMO_EMAIL", "FORCE_ROW_LEVEL_SECURITY", "BYPASSRLS", "NODE_ENV", "CI", "GOFLAGS",
    "RUSTFS_ACCESS_KEY", "RUSTFS_SECRET_KEY", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_PAGES_PROJECT", "PUBLIC_DOMAIN", "RAILWAY_TOKEN", "RAILWAY_PROJECT_ID", "EXPO_TOKEN",
    "FORCE_COLOR", "KUBERNETES", "CLOUDSDK_CORE_DISABLE_PROMPTS", "WEB_IMAGE", "API_IMAGE", "RUN_SA",
    "SQL_CONNECTION", "GEMINI_API_KEY",
}
FORBIDDEN = re.compile(r"rabbot|rabot\b", re.I)


def known_env() -> set[str]:
    names = set(EXTRA_ENV)
    cfg = (ROOT / "apps/api/internal/platform/config/config.go").read_text(encoding="utf-8")
    names |= set(re.findall(r'envconfig:"([A-Z0-9_]+)"', cfg))
    for base, pattern in (("apps/api", r'(?:Getenv|LookupEnv)\("([A-Z0-9_]+)"'),
                          ("apps/api/cmd", r'"((?:KXFLEET|BOOTSTRAP|DATABASE|S3|SEED)_[A-Z0-9_]+)"'),
                          ("apps/web", r"(VITE_[A-Z0-9_]+)"), ("apps/mobile", r"(EXPO_PUBLIC_[A-Z0-9_]+)")):
        for f in (ROOT / base).rglob("*"):
            if f.suffix not in {".go", ".ts", ".tsx", ".json", ".yml", ".yaml"} or "node_modules" in f.parts:
                continue
            try:
                names |= set(re.findall(pattern, f.read_text(encoding="utf-8", errors="ignore")))
            except OSError:
                pass
    for rel in ("docker-compose.yml", ".github/workflows", "deploy/gcp"):
        p = ROOT / rel
        for f in ([p] if p.is_file() else p.rglob("*")):
            if f.is_file():
                names |= set(re.findall(r"\b([A-Z][A-Z0-9]*_[A-Z0-9_]+)\b", f.read_text(encoding="utf-8", errors="ignore")))
    return names


def known_routes() -> list[re.Pattern[str]]:
    result = subprocess.run(["go", "run", "./cmd/docgen"], cwd=ROOT / "apps" / "api", capture_output=True, check=False)
    if result.returncode != 0:
        sys.exit("docgen falhou:\n" + result.stderr.decode("utf-8", "replace"))
    data = json.loads(result.stdout.decode("utf-8"))
    paths = {o["path"] for o in data["operations"]} | {r["path"] for r in data["ops_routes"]}
    paths |= {"/v1/stream", "/healthz", "/readyz"}
    patterns = []
    for p in paths:
        rx = re.escape(p)
        rx = re.sub(r"\\\{[^}]*\\\}", r"[^/]+", rx)   # {id} casa com qualquer segmento, inclusive {id} ou :id
        rx = rx.replace(r"/\*", r"(?:/.*)?")
        patterns.append(re.compile("^" + rx + "/?$"))
    return patterns


def known_tasks() -> set[str]:
    return set(re.findall(r"^  ([a-z][a-z0-9:_-]*):\s*$", (ROOT / "Taskfile.yml").read_text(encoding="utf-8"), re.M))


def targets(argv: list[str]) -> list[Path]:
    if argv:
        return [Path(a).resolve() for a in argv]
    files = [ROOT / "README.md"]
    for base in ("docs/tecnica", "docs/cliente"):
        for f in sorted((ROOT / base).rglob("*.md")):
            if "referencia" not in f.relative_to(ROOT / base).parts:
                files.append(f)
    return [f for f in files if f.exists()]


def looks_like_path(token: str) -> bool:
    if token in ROOT_FILES:
        return True
    return token.startswith(PATH_PREFIXES) and " " not in token


def check(path: Path, env: set[str], routes: list[re.Pattern[str]], tasks: set[str]) -> list[str]:
    problems: list[str] = []
    rel = path.relative_to(ROOT).as_posix()
    in_code = False
    for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        where = f"{rel}:{n}"
        if line.strip().startswith("```"):
            in_code = not in_code
            continue
        tokens = re.findall(r"`([^`\n]+)`", line)
        # nome proibido: vale fora de crases (dentro delas só se aceita em caminho de arquivo)
        outside = re.sub(r"`[^`\n]+`", "", line)
        if FORBIDDEN.search(outside):
            problems.append(f"{where}: nome da plataforma anterior no texto")
        for tok in tokens:
            if FORBIDDEN.search(tok) and not looks_like_path(tok.split()[0].rstrip(".,;:")):
                if not re.search(r"cmd/import-rabbot|internal/rabbotimport", tok):
                    problems.append(f"{where}: nome da plataforma anterior em `{tok}`")
        if in_code:
            continue
        for tok in tokens:
            t = tok.strip().rstrip(".,;:")
            # caminho de arquivo ou pasta
            first = t.split()[0] if t else ""
            if looks_like_path(first) and not any(c in first for c in "*<>{}$"):
                candidate = first.split("#")[0].split(":")[0].rstrip("/")
                if candidate and not (ROOT / candidate).exists():
                    problems.append(f"{where}: caminho não existe: `{first}`")
            # rota
            m = re.match(r"^(?:GET|POST|PUT|PATCH|DELETE)?\s*(/v1/[^\s?]*|/healthz|/readyz)", t)
            if m and "*" not in m.group(1):   # /v1/* é curinga de texto, não rota
                route = m.group(1).rstrip("/") or "/"
                normal = re.sub(r"(\$[a-zA-Z_]+|:[a-zA-Z_]+|<[^>]+>)", "{x}", route)
                if not normal.endswith("…") and "..." not in normal and not any(p.match(normal) for p in routes):
                    prefix_ok = any(p.pattern.startswith("^" + re.escape(normal.rstrip("/"))) for p in routes)
                    if not prefix_ok:
                        problems.append(f"{where}: rota não existe no servidor: `{route}`")
            # variável de ambiente
            if re.fullmatch(r"[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+", t) and t not in env:
                problems.append(f"{where}: variável desconhecida: `{t}`")
            # tarefa
            for name in re.findall(r"\btask ([a-z][a-z0-9:_-]*)", t):
                if name not in tasks:
                    problems.append(f"{where}: tarefa não existe no Taskfile: `task {name}`")
        # link relativo
        for target in re.findall(r"\]\(([^)\s]+)\)", line):
            if re.match(r"^(https?:|mailto:|#)", target):
                continue
            file = target.split("#")[0]
            if file and not (path.parent / file).resolve().exists():
                problems.append(f"{where}: link quebrado: {target}")
    return problems


def main() -> None:
    files = targets(sys.argv[1:])
    env, routes, tasks = known_env(), known_routes(), known_tasks()
    problems: list[str] = []
    for f in files:
        problems += check(f, env, routes, tasks)
    for p in problems:
        print(p)
    print(f"{len(files)} arquivo(s) conferido(s), {len(problems)} apontamento(s).")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
