#!/usr/bin/env python3
"""Converte os documentos do cliente de Markdown para Word (.docx).

Uso (na raiz do repositório):
    python scripts/docs/gerar_word.py                 # todos os .md de docs/cliente/
    python scripts/docs/gerar_word.py docs/cliente/dossie-tecnico.md

Grava o .docx ao lado do .md. Precisa de python-docx (pip install python-docx).

Entende o subconjunto de Markdown usado nesses documentos: títulos (#, ##, ###, ####), parágrafos,
listas com "-" e numeradas (com um nível de recuo), tabelas, citações (>) como caixa de nota,
blocos de código, imagens ![legenda](caminho) e, dentro do texto, **negrito**, `código` e
[texto](endereço). A primeira linha "# Título" vira a capa; a linha seguinte em itálico (_..._),
se houver, vira o subtítulo.
"""
from __future__ import annotations

import re
import sys
from datetime import date
from pathlib import Path

from docx import Document
from docx.enum.section import WD_ORIENT
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_BREAK
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[2]
INK = RGBColor(0x1F, 0x29, 0x37)
MUTED = RGBColor(0x5B, 0x65, 0x74)
ACCENT = RGBColor(0x0F, 0x5C, 0x9E)
FONT = "Calibri"
MONO = "Consolas"
MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
          "outubro", "novembro", "dezembro"]


def shade(cell, color: str) -> None:
    props = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:color"), "auto")
    shd.set(qn("w:fill"), color)
    props.append(shd)


def field(paragraph, code: str) -> None:
    """Insere um campo do Word (número de página, sumário) que o Word calcula ao abrir."""
    run = paragraph.add_run()
    for kind, text in (("begin", None), (None, code), ("separate", None), (None, " "), ("end", None)):
        if kind:
            el = OxmlElement("w:fldChar")
            el.set(qn("w:fldCharType"), kind)
            if kind == "begin":
                el.set(qn("w:dirty"), "true")
        else:
            el = OxmlElement("w:instrText" if text == code else "w:t")
            el.set(qn("xml:space"), "preserve")
            el.text = text
        run._r.append(el)


INLINE = re.compile(r"(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))")


def add_inline(paragraph, text: str, *, size: float | None = None, color: RGBColor | None = None, bold: bool = False) -> None:
    for part in INLINE.split(text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**"):
            run = paragraph.add_run(part[2:-2])
            run.bold = True
        elif part.startswith("`") and part.endswith("`"):
            run = paragraph.add_run(part[1:-1])
            run.font.name = MONO
            run._element.rPr.rFonts.set(qn("w:eastAsia"), MONO)
            run.font.size = Pt((size or 11) - 1)
        elif part.startswith("["):
            m = re.match(r"\[([^\]]+)\]\(([^)]+)\)", part)
            label, target = m.group(1), m.group(2)
            run = paragraph.add_run(label)
            if target.startswith("http"):
                run.font.color.rgb = ACCENT
                if label != target:
                    tail = paragraph.add_run(f" ({target})")
                    tail.font.size = Pt((size or 11) - 1)
                    tail.font.color.rgb = MUTED
        else:
            run = paragraph.add_run(part)
        if bold:
            run.bold = True
        if size and not part.startswith("`"):
            run.font.size = Pt(size)
        if color is not None and not part.startswith("["):
            run.font.color.rgb = color


def setup(doc: Document, title: str) -> None:
    section = doc.sections[0]
    section.orientation = WD_ORIENT.PORTRAIT
    section.page_width, section.page_height = Cm(21), Cm(29.7)
    section.left_margin = section.right_margin = Cm(2.3)
    section.top_margin, section.bottom_margin = Cm(2.2), Cm(2.2)

    normal = doc.styles["Normal"]
    normal.font.name = FONT
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(7)
    normal.paragraph_format.line_spacing = 1.2
    for level, size, before in ((1, 20, 22), (2, 15, 16), (3, 12.5, 12), (4, 11, 10)):
        style = doc.styles[f"Heading {level}"]
        style.font.name = FONT
        style.font.size = Pt(size)
        style.font.bold = True
        style.font.color.rgb = ACCENT if level <= 2 else INK
        style.paragraph_format.space_before = Pt(before)
        style.paragraph_format.space_after = Pt(6)
        style.paragraph_format.keep_with_next = True
        style.element.rPr.rFonts.set(qn("w:asciiTheme"), "")
        style.element.rPr.rFonts.set(qn("w:ascii"), FONT)
        style.element.rPr.rFonts.set(qn("w:hAnsi"), FONT)

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = footer.add_run(f"{title} · página ")
    run.font.size = Pt(8.5)
    run.font.color.rgb = MUTED
    field(footer, "PAGE")
    for r in footer.runs:
        r.font.size = Pt(8.5)
        r.font.color.rgb = MUTED


def cover(doc: Document, title: str, subtitle: str) -> None:
    for _ in range(7):
        doc.add_paragraph()
    p = doc.add_paragraph()
    run = p.add_run("HyperFleet")
    run.font.size = Pt(15)
    run.font.color.rgb = ACCENT
    run.bold = True
    p = doc.add_paragraph()
    run = p.add_run(title)
    run.font.size = Pt(30)
    run.bold = True
    run.font.color.rgb = INK
    p.paragraph_format.space_after = Pt(10)
    if subtitle:
        p = doc.add_paragraph()
        run = p.add_run(subtitle)
        run.font.size = Pt(13)
        run.font.color.rgb = MUTED
    today = date.today()
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(40)
    run = p.add_run(f"{today.day} de {MONTHS[today.month - 1]} de {today.year}")
    run.font.size = Pt(11)
    run.font.color.rgb = MUTED
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)

    h = doc.add_paragraph()
    run = h.add_run("Sumário")
    run.font.size = Pt(20)
    run.bold = True
    run.font.color.rgb = ACCENT
    toc = doc.add_paragraph()
    field(toc, 'TOC \\o "1-2" \\h \\z \\u')
    note = doc.add_paragraph()
    run = note.add_run("Se o sumário aparecer vazio, clique nele com o botão direito e escolha “Atualizar campo”.")
    run.font.size = Pt(8.5)
    run.font.color.rgb = MUTED
    doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)


def add_table(doc: Document, rows: list[list[str]]) -> None:
    cols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=cols)
    table.style = "Table Grid"
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for i, row in enumerate(rows):
        for j in range(cols):
            cell = table.cell(i, j)
            cell.text = ""
            p = cell.paragraphs[0]
            p.paragraph_format.space_after = Pt(2)
            p.paragraph_format.line_spacing = 1.1
            add_inline(p, row[j] if j < len(row) else "", size=9.5, bold=(i == 0))
            if i == 0:
                shade(cell, "E8EEF5")
    # largura das colunas proporcional ao texto mais longo de cada uma (entre 16% e 62% da página)
    plain = lambda t: re.sub(r"[*`]|\]\([^)]*\)|\[", "", t)
    longest = [max((len(plain(r[j])) if j < len(r) else 0) for r in rows) for j in range(cols)]
    weights = [min(max(n, 8), 70) for n in longest]
    total = float(sum(weights))
    shares = [min(max(w / total, 0.16), 0.62) for w in weights]
    norm = sum(shares)
    table.autofit = False
    for j in range(cols):
        width = Cm(16.4 * shares[j] / norm)
        for i in range(len(rows)):
            table.cell(i, j).width = width
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_note(doc: Document, lines: list[str]) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.style = "Table Grid"
    cell = table.cell(0, 0)
    shade(cell, "FFF6DD")
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(2)
    add_inline(p, " ".join(lines), size=10)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_code(doc: Document, lines: list[str]) -> None:
    table = doc.add_table(rows=1, cols=1)
    table.style = "Table Grid"
    cell = table.cell(0, 0)
    shade(cell, "F3F4F6")
    cell.text = ""
    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.line_spacing = 1.0
    for i, line in enumerate(lines):
        run = p.add_run(line)
        run.font.name = MONO
        run._element.rPr.rFonts.set(qn("w:eastAsia"), MONO)
        run.font.size = Pt(8.5)
        if i < len(lines) - 1:
            run.add_break()
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_image(doc: Document, base: Path, alt: str, target: str) -> None:
    path = (base / target).resolve()
    if not path.exists():
        p = doc.add_paragraph()
        run = p.add_run(f"[imagem não encontrada: {target}]")
        run.font.color.rgb = RGBColor(0xB4, 0x23, 0x18)
        return
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.keep_with_next = True
    p.add_run().add_picture(str(path), width=Cm(16.2))
    if alt:
        c = doc.add_paragraph()
        c.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run = c.add_run(alt)
        run.font.size = Pt(9)
        run.italic = True
        run.font.color.rgb = MUTED


def restart_numbering(doc: Document) -> int:
    """Cria uma numeração nova (1, 2, 3...) com o mesmo formato do estilo "List Number".

    Sem isto o Word continua a contagem de uma lista para a seguinte ao longo do documento inteiro.
    """
    numbering = doc.part.numbering_part.numbering_definitions._numbering
    style_num_id = doc.styles["List Number"].element.pPr.numPr.numId.val
    abstract_id = numbering.num_having_numId(style_num_id).abstractNumId.val
    num = numbering.add_num(abstract_id)
    num.add_lvlOverride(ilvl=0).add_startOverride(1)
    return num.numId


def apply_numbering(paragraph, num_id: int) -> None:
    num_pr = paragraph._p.get_or_add_pPr().get_or_add_numPr()
    num_pr.get_or_add_ilvl().val = 0
    num_pr.get_or_add_numId().val = num_id


def split_row(line: str) -> list[str]:
    cells = re.split(r"(?<!\\)\|", line.strip().strip("|"))
    return [c.strip().replace("\\|", "|") for c in cells]


def convert(md: Path) -> Path:
    lines = md.read_text(encoding="utf-8").splitlines()
    title = next((l[2:].strip() for l in lines if l.startswith("# ")), md.stem)
    start = next(i for i, l in enumerate(lines) if l.startswith("# ")) + 1
    subtitle = ""
    while start < len(lines) and not lines[start].strip():
        start += 1
    if start < len(lines) and re.fullmatch(r"_.+_", lines[start].strip()):
        subtitle = lines[start].strip().strip("_")
        start += 1

    doc = Document()
    setup(doc, title)
    cover(doc, title, subtitle)

    i = start
    paragraph: list[str] = []
    numbered = {"id": None}   # numeração da lista em curso; None = a próxima lista recomeça do 1

    def flush() -> None:
        if paragraph:
            add_inline(doc.add_paragraph(), " ".join(s.strip() for s in paragraph))
            paragraph.clear()
            numbered["id"] = None

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if stripped.startswith("```"):
            flush()
            block = []
            i += 1
            while i < len(lines) and not lines[i].strip().startswith("```"):
                block.append(lines[i])
                i += 1
            add_code(doc, block)
            numbered["id"] = None
        elif re.match(r"^#{1,4} ", stripped):
            flush()
            level = len(stripped) - len(stripped.lstrip("#"))
            # no documento, "##" é o capítulo (nível 1 do Word); "#" é só a capa
            heading = doc.add_heading(level=max(1, level - 1))
            add_inline(heading, stripped[level:].strip())
            numbered["id"] = None
        elif stripped.startswith("|") and i + 1 < len(lines) and re.match(r"^\|?\s*:?-{2,}", lines[i + 1].strip()):
            flush()
            rows = [split_row(stripped)]
            i += 2
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i]))
                i += 1
            add_table(doc, rows)
            numbered["id"] = None
            continue
        elif stripped.startswith(">"):
            flush()
            note = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                note.append(lines[i].strip().lstrip(">").strip())
                i += 1
            add_note(doc, [n for n in note if n])
            numbered["id"] = None
            continue
        elif re.match(r"^!\[[^\]]*\]\([^)]+\)$", stripped):
            flush()
            m = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", stripped)
            add_image(doc, md.parent, m.group(1), m.group(2))
            numbered["id"] = None
        elif re.match(r"^(\s*)([-*]|\d+\.)\s+", line):
            flush()
            m = re.match(r"^(\s*)([-*]|\d+\.)\s+(.*)$", line)
            indent, marker, text = len(m.group(1)), m.group(2), m.group(3)
            i += 1
            while i < len(lines) and lines[i].startswith(" ") and lines[i].strip() and not re.match(r"^\s*([-*]|\d+\.)\s+", lines[i]):
                text += " " + lines[i].strip()
                i += 1
            style = "List Number" if marker[0].isdigit() else "List Bullet"
            if indent >= 2:
                style += " 2"
            p = doc.add_paragraph(style=style)
            p.paragraph_format.space_after = Pt(3)
            if style == "List Number":
                if numbered["id"] is None:
                    numbered["id"] = restart_numbering(doc)
                apply_numbering(p, numbered["id"])
            add_inline(p, text)
            continue
        elif stripped == "---":
            flush()
            doc.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
        elif not stripped:
            flush()
        else:
            paragraph.append(line)
        i += 1
    flush()

    out = md.with_suffix(".docx")
    doc.save(str(out))
    return out


def main() -> None:
    args = [Path(a).resolve() for a in sys.argv[1:]] or sorted((ROOT / "docs" / "cliente").glob("*.md"))
    for md in args:
        out = convert(md)
        print(f"  {out.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
