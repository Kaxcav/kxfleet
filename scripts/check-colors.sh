#!/bin/sh
# Garante que não há hex cru nem paleta Tailwind direta fora de packages/ui (Parte 9, PROMPT-BASE).
# Ativo a partir da Etapa 8 (web com UI real).
#
# Escape-hatch auditável: linhas com o marcador `color-literal-ok` são ignoradas.
# Uso restrito a literais de cor obrigatórios por não aceitarem CSS vars/tokens:
#   - cores de arquivos exportados (SpreadsheetML/Excel ss:Color, PDF jsPDF RGB);
#   - rasterização em <canvas> onde getContext exige string de cor literal.
# Nunca usar o marcador para evitar tokenizar UI renderizada em DOM/SVG.
set -eu
PALETTE='red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
PATTERN="#[0-9a-fA-F]{3,8}\\b|\\b(bg|text|border|ring|fill|stroke|from|via|to)-($PALETTE)-[0-9]{2,3}\\b"
if grep -rInE "$PATTERN" apps/web/src packages/ui/src/domain 2>/dev/null | grep -v 'color-literal-ok'; then
  echo "ERRO: cor crua fora de packages/ui/src/tokens.css e tokens.ts (use tokens semânticos; literais de export/canvas levam o marcador color-literal-ok)"
  exit 1
fi
echo "check-colors OK"
