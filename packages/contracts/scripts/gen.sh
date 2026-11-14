#!/bin/sh
# Gera código a partir de packages/contracts/openapi.yaml (Parte 8.2).
# Ferramentas: oapi-codegen (Go, PATH), openapi-typescript e openapi-zod-client
# (devDependencies de packages/contracts — nunca editar */gen/* à mão).
set -eu

cd "$(dirname "$0")/.."

mkdir -p ../../apps/api/internal/gen/api gen/ts

# strict-server exige um server base (chi-server) para emitir as interfaces;
# spec embute a spec (GetSwagger) para o middleware de validação kin-openapi (6.3).
oapi-codegen -generate strict-server,chi-server,types,spec -package api openapi.yaml > ../../apps/api/internal/gen/api/gen.go

# Pós-geração determinística (idempotente): o id de dashboard aceita um slug legível
# além de uuid — QueryDashboard deriva um uuidv5 estável quando o path não é uuid,
# evitando 400 em /indicadores. oapi-codegen não emite isso; re-aplicado aqui para o
# código gerado ficar sem drift (CI roda `task gen` + `git diff --exit-code`).
python3 - ../../apps/api/internal/gen/api/gen.go <<'PATCH'
import sys
p = sys.argv[1]
s = open(p).read()
if '"github.com/google/uuid"' not in s:
    s = s.replace('\t"github.com/go-chi/chi/v5"\n', '\t"github.com/go-chi/chi/v5"\n\t"github.com/google/uuid"\n', 1)
marker = 'func (siw *ServerInterfaceWrapper) QueryDashboard(w http.ResponseWriter, r *http.Request) {'
i = s.index(marker)
old = (
    '\tvar id IdPath\n\n'
    '\terr = runtime.BindStyledParameterWithOptions("simple", "id", chi.URLParam(r, "id"), &id, runtime.BindStyledParameterOptions{ParamLocation: runtime.ParamLocationPath, Explode: false, Required: true, Type: "string", Format: "uuid", ValueIsUnescaped: r.URL.RawPath == ""})\n'
    '\tif err != nil {'
)
new = (
    '\tvar id IdPath\n\n'
    '\trawID := chi.URLParam(r, "id")\n'
    '\terr = runtime.BindStyledParameterWithOptions("simple", "id", rawID, &id, runtime.BindStyledParameterOptions{ParamLocation: runtime.ParamLocationPath, Explode: false, Required: true, Type: "string", Format: "uuid", ValueIsUnescaped: r.URL.RawPath == ""})\n'
    '\tif err != nil && rawID != "" {\n'
    '\t\tid = uuid.NewSHA1(uuid.NameSpaceURL, []byte("kxfleet:dashboard:"+rawID))\n'
    '\t\terr = nil\n'
    '\t}\n'
    '\tif err != nil {'
)
seg = s[i:]
if old in seg:
    s = s[:i] + seg.replace(old, new, 1)
    open(p, "w").write(s)
PATCH

pnpm exec openapi-typescript openapi.yaml -o gen/ts/types.ts

pnpm exec openapi-zod-client openapi.yaml --export-schemas --export-types -o gen/ts/zod.ts

echo "gen OK: apps/api/internal/gen/api/gen.go + packages/contracts/gen/ts/{types.ts,zod.ts}"
