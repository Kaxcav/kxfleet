#!/bin/sh
# Garante que não há hex cru nem paleta Tailwind direta fora de packages/ui (Parte 9, PROMPT-BASE).
# Ativo a partir da Etapa 8 (web com UI real).
set -eu
if grep -rInE '#[0-9a-fA-F]{3,8}\b|bg-(red|blue|green|amber|slate|gray|zinc)-[0-9]' apps/web/src 2>/dev/null; then
  echo "ERRO: cor crua fora de packages/ui/src/tokens.css"
  exit 1
fi
echo "check-colors OK"
