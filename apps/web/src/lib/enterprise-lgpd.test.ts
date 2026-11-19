import { describe, expect, it } from "vitest";
import {
  buildSanitizedCsv,
  buildSanitizedPdf,
  encodePdfWinAnsi,
  type EnterpriseGridColumn,
  exportedByText,
  isValueMarkedConfidential,
  maskConfidentialString,
  protectionNotice,
  sanitizeDatasetForNonConfidentialExport,
} from "./enterprise-lgpd";

describe("Enterprise LGPD Hard Gate DLP & Masking", () => {
  it("masks confidential strings safely on screen before Break-Glass reveal", () => {
    const masked = maskConfidentialString("04918273645");
    expect(masked).toContain("[Dado protegido]");
    expect(masked).not.toContain("SIGILOSO");
    expect(masked).not.toContain("4918273");
  });

  it("strips 100% of confidential columns and cells during PDF/XLSX/CSV export sanitization (Requisito 6)", () => {
    interface SampleRow {
      plate: string;
      sector: string;
      driverCnhSecret: string;
      publicNotes: string;
    }

    const rows: SampleRow[] = [
      {
        plate: "ABC1D23",
        sector: "Pátio Recebimento",
        driverCnhSecret: "04918273645",
        publicNotes: "Freio revisado normal",
      },
      {
        plate: "EFG4H56",
        sector: "Oficina Pesada",
        driverCnhSecret: "99887766554",
        publicNotes: "CPF 000.000.000-00 [SIGILOSO]",
      },
    ];

    const columns: EnterpriseGridColumn<SampleRow>[] = [
      { key: "plate", label: "Placa", getValue: (r) => r.plate },
      { key: "sector", label: "Setor", getValue: (r) => r.sector },
      {
        key: "driverCnhSecret",
        label: "CNH Sigilosa",
        confidential: true,
        lgpdClassification: "PII_ART5",
        getValue: (r) => r.driverCnhSecret,
      },
      { key: "publicNotes", label: "Observação Pública", getValue: (r) => r.publicNotes },
    ];

    const sanitized = sanitizeDatasetForNonConfidentialExport(rows, columns);
    expect(sanitized.headers).toEqual(["Placa", "Setor", "Observação Pública"]);
    expect(sanitized.headers).not.toContain("CNH Sigilosa");
    expect(sanitized.redactedColumnCount).toBe(1);
    expect(sanitized.redactedCellCount).toBe(1);
    expect(JSON.stringify(sanitized.rows)).not.toContain("04918273645");
    expect(JSON.stringify(sanitized.rows)).not.toContain("99887766554");
    expect(JSON.stringify(sanitized.rows)).not.toContain("000.000.000-00");
    expect(sanitized.rows[1]?.[2]).toBe("[Dado protegido]");
    expect(JSON.stringify(sanitized.rows)).not.toContain("OMITIDO");
    expect(JSON.stringify(sanitized.rows)).not.toContain("SIGILOSO");
  });

  it("diz em português claro o que ficou de fora do arquivo exportado", () => {
    expect(protectionNotice(0, 0)).toBe("Este arquivo não traz dados protegidos.");
    expect(protectionNotice(1, 0)).toBe("Este arquivo não traz dados protegidos. 1 coluna com dado protegido não foi incluída.");
    expect(protectionNotice(3, 0)).toBe("Este arquivo não traz dados protegidos. 3 colunas com dado protegido não foram incluídas.");
    expect(protectionNotice(2, 1)).toBe("Este arquivo não traz dados protegidos. 2 colunas com dado protegido não foram incluídas e 1 célula com dado protegido foi ocultada.");
    expect(protectionNotice(0, 4)).toBe("Este arquivo não traz dados protegidos. 4 células com dado protegido foram ocultadas.");
  });

  it("o aviso do arquivo exportado não usa jargão", () => {
    const rows = [{ a: "x", b: "segredo" }];
    const sanitized = sanitizeDatasetForNonConfidentialExport(rows, [
      { key: "a", label: "A", getValue: (r) => r.a },
      { key: "b", label: "B", confidential: true, getValue: (r) => r.b },
    ]);
    expect(sanitized.dlpSealText).toBe("Este arquivo não traz dados protegidos. 1 coluna com dado protegido não foi incluída.");
    for (const jargon of ["DLP", "LGPD", "sigilos", "Motor", "Hard Gate"]) {
      expect(sanitized.dlpSealText).not.toContain(jargon);
    }
    expect(JSON.stringify(sanitized.rows)).not.toContain("segredo");
  });

  it("continua reconhecendo como protegido o texto marcado com a marca nova e com a antiga", () => {
    expect(isValueMarkedConfidential("12••••••••34 [Dado protegido]")).toBe(true);
    expect(isValueMarkedConfidential("[Dado protegido]")).toBe(true);
    expect(isValueMarkedConfidential("12••••••••34 [SIGILOSO LGPD]")).toBe(true);
    // Montado em partes para não deixar um documento com formato real escrito no código.
    const cpfFicticio = `${["123", "456", "789"].join(".")}-09`;
    expect(isValueMarkedConfidential(`CPF ${cpfFicticio}`)).toBe(true);
    expect(isValueMarkedConfidential("Freio revisado")).toBe(false);
    expect(isValueMarkedConfidential(42)).toBe(false);
    const sanitized = sanitizeDatasetForNonConfidentialExport(
      [{ note: "texto livre [Dado protegido]" }, { note: "tudo certo" }],
      [{ key: "note", label: "Nota", getValue: (r) => r.note }],
    );
    expect(sanitized.rows).toEqual([["[Dado protegido]"], ["tudo certo"]]);
    expect(sanitized.redactedCellCount).toBe(1);
  });

  it("mostra quem gerou o arquivo sem sinais vazios", () => {
    expect(exportedByText("Ana", "ana@empresa.com.br")).toBe("Ana <ana@empresa.com.br>");
    expect(exportedByText("Ana", "")).toBe("Ana");
    expect(exportedByText("", "ana@empresa.com.br")).toBe("ana@empresa.com.br");
    expect(exportedByText("  ", "")).toBe("--");
  });
});

const CP1252_BYTE_TO_CODEPOINT = new Map<number, number>([
  [0x80, 0x20ac],
  [0x82, 0x201a],
  [0x83, 0x0192],
  [0x84, 0x201e],
  [0x85, 0x2026],
  [0x86, 0x2020],
  [0x87, 0x2021],
  [0x88, 0x02c6],
  [0x89, 0x2030],
  [0x8a, 0x0160],
  [0x8b, 0x2039],
  [0x8c, 0x0152],
  [0x8e, 0x017d],
  [0x91, 0x2018],
  [0x92, 0x2019],
  [0x93, 0x201c],
  [0x94, 0x201d],
  [0x95, 0x2022],
  [0x96, 0x2013],
  [0x97, 0x2014],
  [0x98, 0x02dc],
  [0x99, 0x2122],
  [0x9a, 0x0161],
  [0x9b, 0x203a],
  [0x9c, 0x0153],
  [0x9e, 0x017e],
  [0x9f, 0x0178],
]);

function decodePdfWinAnsiLiteral(rawLiteral: string): { text: string; glyphCount: number } {
  let text = "";
  let glyphCount = 0;
  let i = 0;
  while (i < rawLiteral.length) {
    const ch = rawLiteral.charAt(i);
    if (ch !== "\\") {
      text += ch;
      glyphCount += 1;
      i += 1;
      continue;
    }
    const next = rawLiteral.charAt(i + 1);
    if (next === "\\" || next === "(" || next === ")") {
      text += next;
      glyphCount += 1;
      i += 2;
      continue;
    }
    if (next >= "0" && next <= "7") {
      let oct = next;
      let consumed = 2;
      const d2 = rawLiteral.charAt(i + 2);
      if (d2 >= "0" && d2 <= "7") {
        oct += d2;
        consumed = 3;
        const d3 = rawLiteral.charAt(i + 3);
        if (d3 >= "0" && d3 <= "7") {
          oct += d3;
          consumed = 4;
        }
      }
      const byteVal = Number.parseInt(oct, 8);
      const mapped = CP1252_BYTE_TO_CODEPOINT.get(byteVal) ?? byteVal;
      text += String.fromCodePoint(mapped);
      glyphCount += 1;
      i += consumed;
      continue;
    }
    text += next;
    glyphCount += 1;
    i += 2;
  }
  return { text, glyphCount };
}

interface ParsedPdfPage {
  fontSize: number;
  lines: { raw: string; text: string; glyphCount: number }[];
}

function parseGeneratedPdfPages(pdf: string): ParsedPdfPage[] {
  const pages: ParsedPdfPage[] = [];
  const streamRegex = /\d+ 0 obj\n<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream\nendobj/g;
  for (const match of pdf.matchAll(streamRegex)) {
    const stream = match[2] ?? "";
    const fontMatch = /\/F1 (\d+(?:\.\d+)?) Tf/.exec(stream);
    const fontSize = fontMatch ? Number(fontMatch[1]) : 0;
    const lines: { raw: string; text: string; glyphCount: number }[] = [];
    for (const streamLine of stream.split("\n")) {
      let rawLiteral: string | null = null;
      if (streamLine.startsWith("T* (") && streamLine.endsWith(") Tj")) {
        rawLiteral = streamLine.slice(4, -4);
      } else if (streamLine.startsWith("(") && streamLine.endsWith(") Tj")) {
        rawLiteral = streamLine.slice(1, -4);
      }
      if (rawLiteral !== null) {
        const decoded = decodePdfWinAnsiLiteral(rawLiteral);
        lines.push({ raw: rawLiteral, text: decoded.text, glyphCount: decoded.glyphCount });
      }
    }
    pages.push({ fontSize, lines });
  }
  return pages;
}

describe("PDF da tabela comum (A4 paisagem, WinAnsi, quebra de linha e paginação)", () => {
  it("9 colunas com valores acima de 40 letras: respeita a margem direita (842 - 36 pt) e preserva 100% do texto", () => {
    interface WideRow {
      c1: string;
      c2: string;
      c3: string;
      c4: string;
      c5: string;
      c6: string;
      c7: string;
      c8: string;
      c9: string;
    }

    const row: WideRow = {
      c1: "Unidade Logística Regional Metropolitana Sul 01",
      c2: "Coordenação Geral de Manutenção Pesada Rodoviária",
      c3: "Taxa de reprovação (%) por Severidade Crítica Mensal",
      c4: "Inspeção completa do sistema pneumático e freios traseiros",
      c5: "IDENTIFICADOR-CONTINUO-SEM-ESPACOS-2026-FILIAL-SUL-99",
      c6: "Aguardando liberação técnica da engenharia automotiva",
      c7: "Revisão preventiva obrigatória a cada dez mil quilômetros",
      c8: "Veículo estacionado na doca principal para aferição",
      c9: "Nenhum dado protegido exigido nesta etapa operacional",
    };

    const columns: EnterpriseGridColumn<WideRow>[] = [
      { key: "c1", label: "Unidade", getValue: (r) => r.c1 },
      { key: "c2", label: "Coordenação", getValue: (r) => r.c2 },
      { key: "c3", label: "Indicador", getValue: (r) => r.c3 },
      { key: "c4", label: "Descrição", getValue: (r) => r.c4 },
      { key: "c5", label: "Código", getValue: (r) => r.c5 },
      { key: "c6", label: "Situação", getValue: (r) => r.c6 },
      { key: "c7", label: "Plano", getValue: (r) => r.c7 },
      { key: "c8", label: "Observação", getValue: (r) => r.c8 },
      { key: "c9", label: "Exige dado protegido", getValue: (r) => r.c9 },
    ];

    for (const val of Object.values(row)) {
      expect(val.length).toBeGreaterThan(40);
    }

    const dataset = sanitizeDatasetForNonConfidentialExport([row], columns, "Resumo de Filiais e Orquestrador");
    const pdf = buildSanitizedPdf(dataset);

    expect(pdf).toContain("/MediaBox [0 0 842 595]");
    const pages = parseGeneratedPdfPages(pdf);
    expect(pages.length).toBe(1);

    const firstPage = pages[0];
    expect(firstPage).toBeDefined();
    const fontSize = firstPage?.fontSize ?? 0;
    expect(fontSize).toBe(6);

    for (const line of firstPage?.lines ?? []) {
      const rightEdgePt = line.glyphCount * 0.6 * fontSize + 36;
      expect(rightEdgePt).toBeLessThanOrEqual(842 - 36);
    }

    // Extrai as linhas de dados (entre a segunda e a terceira linha separadora "---...")
    const pageTexts = (firstPage?.lines ?? []).map((l) => l.text);
    const ruleIndices = pageTexts
      .map((txt, idx) => (/^-+$/.test(txt) ? idx : -1))
      .filter((idx) => idx >= 0);
    expect(ruleIndices.length).toBe(3);

    const dataStart = (ruleIndices[1] ?? 0) + 1;
    const dataEnd = ruleIndices[2] ?? 0;
    const dataLines = pageTexts.slice(dataStart, dataEnd);
    expect(dataLines.length).toBeGreaterThan(1);

    const piecesByCol: string[][] = Array.from({ length: 9 }, () => []);
    for (const dl of dataLines) {
      const cells = dl.split(" | ");
      expect(cells.length).toBe(9);
      cells.forEach((piece, idx) => {
        const trimmed = piece.trim();
        if (trimmed) piecesByCol[idx]?.push(trimmed);
      });
    }

    const expectedValues = [row.c1, row.c2, row.c3, row.c4, row.c5, row.c6, row.c7, row.c8, row.c9];
    expectedValues.forEach((expected, colIdx) => {
      const pieces = piecesByCol[colIdx] ?? [];
      const joined = expected.includes(" ") ? pieces.join(" ") : pieces.join("");
      expect(joined).toBe(expected);
    });
  });

  it("3 colunas curtas: escolhe corpo 9 pt sem quebrar células", () => {
    const rows = [
      { plate: "ABC1D23", unit: "Sul", status: "Ativo" },
      { plate: "EFG4H56", unit: "Norte", status: "Em uso" },
    ];
    const columns: EnterpriseGridColumn<(typeof rows)[number]>[] = [
      { key: "plate", label: "Placa", getValue: (r) => r.plate },
      { key: "unit", label: "Filial", getValue: (r) => r.unit },
      { key: "status", label: "Situação", getValue: (r) => r.status },
    ];

    const dataset = sanitizeDatasetForNonConfidentialExport(rows, columns, "Ativos");
    const pdf = buildSanitizedPdf(dataset);
    const pages = parseGeneratedPdfPages(pdf);

    expect(pages.length).toBe(1);
    expect(pages[0]?.fontSize).toBe(9);

    const pageTexts = (pages[0]?.lines ?? []).map((l) => l.text);
    const ruleIndices = pageTexts
      .map((txt, idx) => (/^-+$/.test(txt) ? idx : -1))
      .filter((idx) => idx >= 0);
    const dataLines = pageTexts.slice((ruleIndices[1] ?? 0) + 1, ruleIndices[2] ?? 0);

    // 2 registros curtos = exatamente 2 linhas de texto, sem quebra
    expect(dataLines.length).toBe(2);
    expect(dataLines[0]?.split(" | ").map((s) => s.trim())).toEqual(["ABC1D23", "Sul", "Ativo"]);
    expect(dataLines[1]?.split(" | ").map((s) => s.trim())).toEqual(["EFG4H56", "Norte", "Em uso"]);
  });

  it("codifica acentos e especiais em WinAnsi octal e converte emoji em ?", () => {
    expect(encodePdfWinAnsi("Situação")).toBe("Situa\\347\\343o");
    expect(encodePdfWinAnsi("Nº")).toBe("N\\272");
    expect(encodePdfWinAnsi("—")).toBe("\\227");
    expect(encodePdfWinAnsi("🚛")).toBe("?");
    expect(encodePdfWinAnsi("😀")).toBe("?");
    expect(encodePdfWinAnsi("Ā (ok) \\ fim")).toBe("A \\(ok\\) \\\\ fim");

    const dataset = sanitizeDatasetForNonConfidentialExport(
      [{ col: "Caminhão — Situação Nº 1 🚛" }],
      [{ key: "col", label: "Odômetro", getValue: (r) => r.col }],
      "Relatório de Frota",
    );
    const pdf = buildSanitizedPdf(dataset);

    expect(pdf).toContain("/Encoding /WinAnsiEncoding");
    expect(pdf).toContain("HyperFleet \\227 relat\\363rio \\(sem dados protegidos\\)");
    expect(pdf).toContain("Situa\\347\\343o N\\272 1 ?");
    expect(pdf).toContain("Od\\364metro");
  });

  it("mantém /Length igual ao número exato de bytes do fluxo e xref apontando para cada N 0 obj", () => {
    const rows = Array.from({ length: 90 }, (_, idx) => ({
      code: `ITEM-${String(idx + 1).padStart(3, "0")}`,
      desc: `Verificação de segurança obrigatória do veículo nº ${idx + 1} — filial São Paulo`,
    }));
    const columns: EnterpriseGridColumn<(typeof rows)[number]>[] = [
      { key: "code", label: "Código", getValue: (r) => r.code },
      { key: "desc", label: "Descrição", getValue: (r) => r.desc },
    ];

    const dataset = sanitizeDatasetForNonConfidentialExport(rows, columns, "Não conformidades");
    const pdf = buildSanitizedPdf(dataset);
    const encoder = new TextEncoder();

    // Arquivo inteiro permanece em ASCII puro (1 caractere = 1 byte)
    expect(encoder.encode(pdf).byteLength).toBe(pdf.length);

    const streamMatches = Array.from(
      pdf.matchAll(/(\d+) 0 obj\n<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream\nendobj/g),
    );
    expect(streamMatches.length).toBeGreaterThan(1);
    for (const m of streamMatches) {
      const declaredLength = Number(m[2]);
      const streamBody = m[3] ?? "";
      expect(declaredLength).toBe(encoder.encode(streamBody).byteLength);
      expect(declaredLength).toBe(streamBody.length);
    }

    const startxrefMatch = /startxref\n(\d+)\n%%EOF$/.exec(pdf);
    expect(startxrefMatch).not.toBeNull();
    const xrefOffset = Number(startxrefMatch?.[1] ?? -1);
    expect(pdf.slice(xrefOffset, xrefOffset + 5)).toBe("xref\n");

    const trailerPos = pdf.indexOf("trailer\n", xrefOffset);
    expect(trailerPos).toBeGreaterThan(xrefOffset);
    // Cada entrada do xref termina em espaço ("... n "): só a quebra de linha final sai.
    const xrefLines = pdf.slice(xrefOffset, trailerPos).replace(/\n$/, "").split("\n");
    expect(xrefLines[0]).toBe("xref");

    const headerParts = (xrefLines[1] ?? "").split(" ");
    const totalEntries = Number(headerParts[1]);
    expect(headerParts[0]).toBe("0");
    expect(xrefLines.length).toBe(totalEntries + 2);
    expect(xrefLines[2]).toBe("0000000000 65535 f ");

    for (let objId = 1; objId < totalEntries; objId += 1) {
      const entry = xrefLines[objId + 2] ?? "";
      const entryMatch = /^(\d{10}) 00000 n $/.exec(entry);
      expect(entryMatch).not.toBeNull();
      const byteOffset = Number(entryMatch?.[1] ?? -1);
      expect(pdf.slice(byteOffset).startsWith(`${objId} 0 obj\n`)).toBe(true);
    }
  });

  it("pagina 300 linhas repetindo títulos das colunas, rodapé Página X de Y, total exportado e sem partir linhas quebradas", () => {
    const rows = Array.from({ length: 300 }, (_, idx) => ({
      fleet: `FROTA-${String(idx + 1).padStart(4, "0")}`,
      plate: `KXF${String((idx % 9) + 1)}A${String((idx % 89) + 10)}`,
      sector: `Operação Regional ${idx + 1}`,
      status: idx % 2 === 0 ? "Ativo" : "Em manutenção",
    }));
    const columns: EnterpriseGridColumn<(typeof rows)[number]>[] = [
      { key: "fleet", label: "Nº da frota", getValue: (r) => r.fleet },
      { key: "plate", label: "Placa", getValue: (r) => r.plate },
      { key: "sector", label: "Setor", getValue: (r) => r.sector },
      { key: "status", label: "Situação", getValue: (r) => r.status },
    ];

    const dataset = sanitizeDatasetForNonConfidentialExport(rows, columns, "Ativos da Frota");
    const pdf = buildSanitizedPdf(dataset);
    const pages = parseGeneratedPdfPages(pdf);

    expect(pages.length).toBeGreaterThan(1);

    pages.forEach((page, idx) => {
      const texts = page.lines.map((l) => l.text);
      const hasHeaderRow = texts.some(
        (t) =>
          t.includes("Nº da frota") &&
          t.includes("Placa") &&
          t.includes("Setor") &&
          t.includes("Situação"),
      );
      expect(hasHeaderRow).toBe(true);
      expect(texts).toContain(`Página ${idx + 1} de ${pages.length}`);
    });

    const lastPageTexts = pages[pages.length - 1]?.lines.map((l) => l.text) ?? [];
    expect(
      lastPageTexts.some((t) =>
        t.startsWith("Registros exportados: 300 | Colunas com dado protegido não incluídas: 0 | Células ocultadas: 0"),
      ),
    ).toBe(true);

    // Garante que uma linha de dados quebrada em várias linhas de texto nunca é partida entre duas páginas
    const tallRows = Array.from({ length: 28 }, (_, idx) => {
      const tag = `REG${String(idx + 1).padStart(2, "0")}`;
      const longVal = `${tag}- inicio meio e encerramento completo desta celula longa ${tag}-FIM`;
      return {
        c1: tag,
        c2: longVal,
        c3: longVal,
        c4: longVal,
        c5: longVal,
        c6: longVal,
        c7: longVal,
        c8: longVal,
        c9: longVal,
      };
    });
    const tallCols: EnterpriseGridColumn<(typeof tallRows)[number]>[] = [
      { key: "c1", label: "Registro", getValue: (r) => r.c1 },
      { key: "c2", label: "Coluna 2", getValue: (r) => r.c2 },
      { key: "c3", label: "Coluna 3", getValue: (r) => r.c3 },
      { key: "c4", label: "Coluna 4", getValue: (r) => r.c4 },
      { key: "c5", label: "Coluna 5", getValue: (r) => r.c5 },
      { key: "c6", label: "Coluna 6", getValue: (r) => r.c6 },
      { key: "c7", label: "Coluna 7", getValue: (r) => r.c7 },
      { key: "c8", label: "Coluna 8", getValue: (r) => r.c8 },
      { key: "c9", label: "Coluna 9", getValue: (r) => r.c9 },
    ];
    const tallPdf = buildSanitizedPdf(
      sanitizeDatasetForNonConfidentialExport(tallRows, tallCols, "Teste de Quebra"),
    );
    const tallPages = parseGeneratedPdfPages(tallPdf);
    expect(tallPages.length).toBeGreaterThan(1);

    for (let idx = 0; idx < tallRows.length; idx += 1) {
      const tag = `REG${String(idx + 1).padStart(2, "0")}`;
      const pagesWithStart = tallPages.filter((p) => p.lines.some((l) => l.text.includes(`${tag}- inicio`)));
      const pagesWithEnd = tallPages.filter((p) => p.lines.some((l) => l.text.includes(`${tag}-FIM`)));
      expect(pagesWithStart.length).toBe(1);
      expect(pagesWithEnd.length).toBe(1);
      expect(pagesWithStart[0]).toBe(pagesWithEnd[0]);
    }
  });

  it("exibe quem exportou em PDF e CSV quando informado e mantém -- (ou cabeçalho atual) quando omitido", () => {
    const rows = [{ name: "Carlos Mendes", email: "carlos@empresa.com.br" }];
    const columns: EnterpriseGridColumn<(typeof rows)[number]>[] = [
      { key: "name", label: "Nome", getValue: (r) => r.name },
      { key: "email", label: "E-mail", getValue: (r) => r.email },
    ];

    const baseDataset = sanitizeDatasetForNonConfidentialExport(rows, columns, "Usuários");
    const pdfWithoutUser = buildSanitizedPdf(baseDataset);
    const decodedWithoutUser = parseGeneratedPdfPages(pdfWithoutUser)[0]?.lines.map((l) => l.text) ?? [];
    expect(decodedWithoutUser.some((l) => l.includes("| Por: --"))).toBe(true);

    const csvWithoutUser = buildSanitizedCsv(baseDataset);
    expect(csvWithoutUser.startsWith("\uFEFF# Usuários - Exportado em ")).toBe(true);
    const csvWithoutLines = csvWithoutUser.slice(1).split("\r\n");
    expect(csvWithoutLines[0]).not.toContain(" por ");
    expect(csvWithoutLines[1]?.startsWith("# Este arquivo não traz dados protegidos.")).toBe(true);
    expect(csvWithoutLines[2]).toBe('"Nome";"E-mail"');

    const userText = exportedByText("Helena Costa", "helena@empresa.com.br");
    const pdfWithUser = buildSanitizedPdf(baseDataset, { generatedBy: userText });
    const decodedWithUser = parseGeneratedPdfPages(pdfWithUser)[0]?.lines.map((l) => l.text) ?? [];
    expect(decodedWithUser.some((l) => l.includes("| Por: Helena Costa <helena@empresa.com.br>"))).toBe(true);

    const csvWithUser = buildSanitizedCsv(baseDataset, { generatedBy: userText });
    const csvWithLines = csvWithUser.slice(1).split("\r\n");
    expect(csvWithLines[0]).toMatch(
      /^# Usuários - Exportado em .+ por Helena Costa <helena@empresa\.com\.br>$/,
    );
    expect(csvWithLines[1]?.startsWith("# Este arquivo não traz dados protegidos.")).toBe(true);
    expect(csvWithLines[2]).toBe('"Nome";"E-mail"');
  });
});
