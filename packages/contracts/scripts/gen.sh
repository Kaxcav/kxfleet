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

pnpm exec openapi-typescript openapi.yaml -o gen/ts/types.ts

pnpm exec openapi-zod-client openapi.yaml --export-schemas --export-types -o gen/ts/zod.ts

echo "gen OK: apps/api/internal/gen/api/gen.go + packages/contracts/gen/ts/{types.ts,zod.ts}"
