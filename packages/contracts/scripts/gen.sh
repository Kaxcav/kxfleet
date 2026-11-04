#!/bin/sh
# Gera código a partir de packages/contracts/openapi.yaml (Parte 8.2).
# Requer: oapi-codegen (Go) e openapi-typescript (pnpm dlx).
set -eu

cd "$(dirname "$0")/.."

mkdir -p ../../apps/api/internal/gen/api gen/ts

oapi-codegen -generate strict-server,types -package api openapi.yaml > ../../apps/api/internal/gen/api/gen.go

pnpm dlx openapi-typescript openapi.yaml -o gen/ts/types.ts

echo "gen OK: apps/api/internal/gen/api/gen.go + packages/contracts/gen/ts/types.ts"
