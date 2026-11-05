#!/bin/sh
# Garante que não há hex cru nem paleta Tailwind direta fora de packages/ui (Parte 9, PROMPT-BASE).
# Ativo a partir da Etapa 8 (web com UI real).
set -eu
if grep -rInE '#[0-9a-fA-F]{3,8}\b|\b(bg|text|border|ring|fill|stroke|from|via|to)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-[0-9]{2,3}\b' apps/web/src packages/ui/src/domain 2>/dev/null; then
  echo "ERRO: cor crua fora de packages/ui/src/tokens.css e tokens.ts"
  exit 1
fi
echo "check-colors OK"
