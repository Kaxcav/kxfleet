#!/usr/bin/env python3
"""Reúne os capítulos de docs/cliente/manual/ no arquivo único docs/cliente/manual-de-uso.md.

Uso (na raiz do repositório):  python scripts/docs/montar_manual.py

Os capítulos entram em ordem de nome (01-..., 02-...). Cada um começa com "## Título"; uma quebra
de página ("---") separa um do outro. A capa e a apresentação ficam em
docs/cliente/manual/00-apresentacao.md. O arquivo gerado é o que scripts/docs/gerar_word.py
converte para Word; não o edite à mão — edite o capítulo e rode de novo.
"""
from __future__ import annotations

import io
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "cliente" / "manual"
OUT = ROOT / "docs" / "cliente" / "manual-de-uso.md"


def main() -> None:
    chapters = sorted(SRC.glob("[0-9][0-9]-*.md"))
    if not chapters:
        raise SystemExit("Nenhum capítulo em docs/cliente/manual/")
    parts: list[str] = []
    for i, chapter in enumerate(chapters):
        text = chapter.read_text(encoding="utf-8").strip()
        if i > 1:   # 00 é a capa e a apresentação; a quebra entra antes de cada capítulo seguinte ao primeiro
            parts.append("---")
        parts.append(text)
    io.open(OUT, "w", encoding="utf-8", newline="\n").write("\n\n".join(parts) + "\n")
    print(f"{len(chapters)} capítulos em {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
