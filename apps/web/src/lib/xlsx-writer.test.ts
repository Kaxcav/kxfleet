import { describe, expect, it } from "vitest";
import { buildXlsx, columnName, crc32, escapeXml, sanitizeSheetName, XLSX_MIME_TYPE } from "./xlsx-writer";

interface ParsedZipEntry {
  name: string;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
  content: string;
  rawBytes: Uint8Array;
}

function parseStoredZip(archive: Uint8Array): ParsedZipEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const decoder = new TextDecoder();

  expect(archive.byteLength).toBeGreaterThan(22);
  const eocdOffset = archive.byteLength - 22;
  expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);

  const entryCount = view.getUint16(eocdOffset + 10, true);
  const centralDirSize = view.getUint32(eocdOffset + 12, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  expect(centralDirOffset + centralDirSize).toBe(eocdOffset);

  const entries: ParsedZipEntry[] = [];
  let cursor = centralDirOffset;
  for (let i = 0; i < entryCount; i += 1) {
    expect(view.getUint32(cursor, true)).toBe(0x02014b50);
    const compressionMethod = view.getUint16(cursor + 10, true);
    const centralCrc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);

    const name = decoder.decode(archive.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    expect(view.getUint32(localOffset, true)).toBe(0x04034b50);
    const localCrc = view.getUint32(localOffset + 14, true);
    const localNameLen = view.getUint16(localOffset + 26, true);
    const localExtraLen = view.getUint16(localOffset + 28, true);
    expect(localCrc).toBe(centralCrc);

    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const rawBytes = archive.subarray(dataStart, dataStart + compressedSize);
    entries.push({
      name,
      crc: centralCrc,
      compressedSize,
      uncompressedSize,
      compressionMethod,
      content: decoder.decode(rawBytes),
      rawBytes,
    });
  }

  return entries;
}

describe("xlsx-writer", () => {
  it("calcula o CRC-32 padrão IEEE 802.3 para vetores conhecidos", () => {
    const encoder = new TextEncoder();
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
    expect(crc32(new Uint8Array([0x00]))).toBe(0xd202ef8d);
    expect(crc32(encoder.encode("123456789"))).toBe(0xcbf43926);
  });

  it("gera um pacote ZIP OOXML válido com assinatura PK, 6 entradas padrão e CRC exato", () => {
    const bytes = buildXlsx(
      "Usuários",
      ["Nome", "E-mail", "Situação", "Acessos"],
      [
        ["Ana Silva", "ana@logsul.demo", "Ativo", 2],
        ['Setor "A" & <Filial>', "setor@logsul.demo", "Suspenso", 0],
      ],
    );

    expect(XLSX_MIME_TYPE).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    // Assinatura Local File Header no início: PK\x03\x04
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    // Assinatura End of Central Directory no registro final (22 bytes): PK\x05\x06
    expect(Array.from(bytes.subarray(bytes.length - 22, bytes.length - 18))).toEqual([0x50, 0x4b, 0x05, 0x06]);

    const entries = parseStoredZip(bytes);
    expect(entries.map((e) => e.name)).toEqual([
      "[Content_Types].xml",
      "_rels/.rels",
      "xl/workbook.xml",
      "xl/_rels/workbook.xml.rels",
      "xl/worksheets/sheet1.xml",
      "xl/styles.xml",
    ]);

    for (const entry of entries) {
      expect(entry.compressionMethod).toBe(0);
      expect(entry.compressedSize).toBe(entry.uncompressedSize);
      expect(entry.crc).toBe(crc32(entry.rawBytes));
    }

    // Confere o CRC de uma entrada conhecida (_rels/.rels) contra o XML esperado
    const expectedRootRels = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
      "</Relationships>",
    ].join("");
    const rootRelsEntry = entries.find((e) => e.name === "_rels/.rels");
    expect(rootRelsEntry?.content).toBe(expectedRootRels);
    expect(rootRelsEntry?.crc).toBe(crc32(new TextEncoder().encode(expectedRootRels)));

    const stylesEntry = entries.find((e) => e.name === "xl/styles.xml");
    expect(stylesEntry?.content).toContain("<b/>");

    const sheetEntry = entries.find((e) => e.name === "xl/worksheets/sheet1.xml");
    const sheetXml = sheetEntry?.content ?? "";
    // Linha 1 em negrito (s="1") com inlineStr
    expect(sheetXml).toContain('<row r="1"><c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Nome</t></is></c>');
    // Textos como inlineStr com escape XML e números como células numéricas (t="n")
    expect(sheetXml).toContain('<c r="C2" t="inlineStr"><is><t xml:space="preserve">Ativo</t></is></c>');
    expect(sheetXml).toContain('<c r="D2" t="n"><v>2</v></c>');
    expect(sheetXml).toContain("Setor &quot;A&quot; &amp; &lt;Filial&gt;");
    expect(sheetXml).toContain('<c r="D3" t="n"><v>0</v></c>');
  });

  it("converte índices de coluna e higieniza nomes de aba e XML", () => {
    expect(columnName(0)).toBe("A");
    expect(columnName(25)).toBe("Z");
    expect(columnName(26)).toBe("AA");
    expect(columnName(51)).toBe("AZ");
    expect(columnName(52)).toBe("BA");

    expect(escapeXml(`A & B <C> "D" 'E'\u0000`)).toBe("A &amp; B &lt;C&gt; &quot;D&quot; &apos;E&apos;");
    expect(sanitizeSheetName("  'Relatório: [Usuários] / Ativos* 2026 com nome longo demais'  ")).toBe(
      "Relatório Usuários Ativos 2026",
    );
    expect(sanitizeSheetName(" / ? * ")).toBe("Dados");
  });
});
