/**
 * Gerador mínimo de planilhas OOXML (.xlsx) sem dependências externas.
 * Monta um pacote ZIP sem compressão (método "stored") com CRC-32 IEEE 802.3,
 * cabeçalho na primeira linha em negrito, textos como `inlineStr` e números como `n`.
 */

export const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type XlsxCellValue = string | number | boolean | null | undefined;

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** Calcula o CRC-32 padrão IEEE 802.3 (usado pelo formato ZIP). */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    const entry = CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0;
    crc = (entry ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function stripInvalidXmlChars(input: string): string {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code >= 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      out += input.charAt(i);
    }
  }
  return out;
}

/** Escapa texto para uso seguro em elementos e atributos XML 1.0. */
export function escapeXml(value: string): string {
  return stripInvalidXmlChars(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/** Converte índice zero-based (0 -> A, 25 -> Z, 26 -> AA) em letra de coluna do Excel. */
export function columnName(index: number): string {
  let n = Math.max(0, Math.trunc(index)) + 1;
  let result = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

/** Normaliza o nome da aba respeitando o limite de 31 caracteres e caracteres proibidos do Excel. */
export function sanitizeSheetName(name: string): string {
  const cleaned = stripInvalidXmlChars(name)
    .replace(/[:\\/?*[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^'+|'+$/g, "")
    .trim();
  if (!cleaned) return "Dados";
  if (cleaned.length <= 31) return cleaned;
  let sliced = cleaned.slice(0, 31);
  const lastCode = sliced.charCodeAt(sliced.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    sliced = sliced.slice(0, -1);
  }
  return sliced.replace(/'+$/g, "").trim() || "Dados";
}

const CONTENT_TYPES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
  '<Default Extension="xml" ContentType="application/xml"/>',
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>',
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
  "</Types>",
].join("");

const ROOT_RELS_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
  "</Relationships>",
].join("");

const WORKBOOK_RELS_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>',
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
  "</Relationships>",
].join("");

const STYLES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  '<fonts count="2">',
  '<font><sz val="11"/><name val="Calibri"/></font>',
  '<font><b/><sz val="11"/><name val="Calibri"/></font>',
  "</fonts>",
  '<fills count="2">',
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
  "</fills>",
  '<borders count="1">',
  "<border><left/><right/><top/><bottom/><diagonal/></border>",
  "</borders>",
  '<cellStyleXfs count="1">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
  "</cellStyleXfs>",
  '<cellXfs count="2">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
  "</cellXfs>",
  '<cellStyles count="1">',
  '<cellStyle name="Normal" xfId="0" builtinId="0"/>',
  "</cellStyles>",
  "</styleSheet>",
].join("");

function buildWorkbookXml(sheetName: string): string {
  const safeName = sanitizeSheetName(sheetName);
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    "<sheets>",
    `<sheet name="${escapeXml(safeName)}" sheetId="1" r:id="rId1"/>`,
    "</sheets>",
    "</workbook>",
  ].join("");
}

function renderInlineStrCell(ref: string, text: string, bold: boolean): string {
  const styleAttr = bold ? ' s="1"' : "";
  return `<c r="${ref}"${styleAttr} t="inlineStr"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
}

function renderDataCell(ref: string, value: XlsxCellValue): string {
  if (typeof value === "number") {
    if (Number.isFinite(value)) {
      return `<c r="${ref}" t="n"><v>${value}</v></c>`;
    }
    return renderInlineStrCell(ref, "", false);
  }
  if (value === null || value === undefined) {
    return renderInlineStrCell(ref, "", false);
  }
  return renderInlineStrCell(ref, String(value), false);
}

function buildWorksheetXml(header: readonly string[], rows: readonly (readonly XlsxCellValue[])[]): string {
  const xmlRows: string[] = [];

  const headerCells = header
    .map((label, colIdx) => renderInlineStrCell(`${columnName(colIdx)}1`, label, true))
    .join("");
  xmlRows.push(`<row r="1">${headerCells}</row>`);

  rows.forEach((row, rowIdx) => {
    const excelRow = rowIdx + 2;
    const cells = row
      .map((cell, colIdx) => renderDataCell(`${columnName(colIdx)}${excelRow}`, cell))
      .join("");
    xmlRows.push(`<row r="${excelRow}">${cells}</row>`);
  });

  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `<sheetData>${xmlRows.join("")}</sheetData>`,
    "</worksheet>",
  ].join("");
}

interface ZipSourceEntry {
  name: string;
  content: string;
}

interface PreparedZipEntry {
  nameBytes: Uint8Array;
  dataBytes: Uint8Array;
  crc: number;
  localOffset: number;
}

function packStoredZip(entries: readonly ZipSourceEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared: PreparedZipEntry[] = [];
  let localSectionSize = 0;
  let centralDirSize = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = encoder.encode(entry.content);
    prepared.push({
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      localOffset: localSectionSize,
    });
    localSectionSize += 30 + nameBytes.length + dataBytes.length;
    centralDirSize += 46 + nameBytes.length;
  }

  const totalSize = localSectionSize + centralDirSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // Data/hora DOS fixa válida: 1980-01-01 00:00:00 (evita avisos em leitores estritos).
  const dosTime = 0x0000;
  const dosDate = 0x0021;

  let cursor = 0;
  for (const item of prepared) {
    view.setUint32(cursor, 0x04034b50, true); // PK\x03\x04
    view.setUint16(cursor + 4, 20, true); // versão mínima 2.0
    view.setUint16(cursor + 6, 0, true); // flags
    view.setUint16(cursor + 8, 0, true); // método 0 = stored
    view.setUint16(cursor + 10, dosTime, true);
    view.setUint16(cursor + 12, dosDate, true);
    view.setUint32(cursor + 14, item.crc, true);
    view.setUint32(cursor + 18, item.dataBytes.length, true);
    view.setUint32(cursor + 22, item.dataBytes.length, true);
    view.setUint16(cursor + 26, item.nameBytes.length, true);
    view.setUint16(cursor + 28, 0, true);
    cursor += 30;

    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;

    out.set(item.dataBytes, cursor);
    cursor += item.dataBytes.length;
  }

  const centralDirOffset = cursor;
  for (const item of prepared) {
    view.setUint32(cursor, 0x02014b50, true); // PK\x01\x02
    view.setUint16(cursor + 4, 20, true); // versão criadora
    view.setUint16(cursor + 6, 20, true); // versão mínima
    view.setUint16(cursor + 8, 0, true); // flags
    view.setUint16(cursor + 10, 0, true); // método 0 = stored
    view.setUint16(cursor + 12, dosTime, true);
    view.setUint16(cursor + 14, dosDate, true);
    view.setUint32(cursor + 16, item.crc, true);
    view.setUint32(cursor + 20, item.dataBytes.length, true);
    view.setUint32(cursor + 24, item.dataBytes.length, true);
    view.setUint16(cursor + 28, item.nameBytes.length, true);
    view.setUint16(cursor + 30, 0, true); // extra len
    view.setUint16(cursor + 32, 0, true); // comment len
    view.setUint16(cursor + 34, 0, true); // disk number
    view.setUint16(cursor + 36, 0, true); // internal attrs
    view.setUint32(cursor + 38, 0, true); // external attrs
    view.setUint32(cursor + 42, item.localOffset, true);
    cursor += 46;

    out.set(item.nameBytes, cursor);
    cursor += item.nameBytes.length;
  }

  view.setUint32(cursor, 0x06054b50, true); // PK\x05\x06 (End of Central Directory)
  view.setUint16(cursor + 4, 0, true);
  view.setUint16(cursor + 6, 0, true);
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, centralDirSize, true);
  view.setUint32(cursor + 16, centralDirOffset, true);
  view.setUint16(cursor + 20, 0, true);

  return out;
}

/**
 * Gera os bytes de um arquivo `.xlsx` válido (OOXML / ZIP stored) com cabeçalho
 * em negrito na linha 1, textos como `inlineStr` e números como células numéricas.
 */
export function buildXlsx(
  sheetName: string,
  header: readonly string[],
  rows: readonly (readonly XlsxCellValue[])[],
): Uint8Array {
  return packStoredZip([
    { name: "[Content_Types].xml", content: CONTENT_TYPES_XML },
    { name: "_rels/.rels", content: ROOT_RELS_XML },
    { name: "xl/workbook.xml", content: buildWorkbookXml(sheetName) },
    { name: "xl/_rels/workbook.xml.rels", content: WORKBOOK_RELS_XML },
    { name: "xl/worksheets/sheet1.xml", content: buildWorksheetXml(header, rows) },
    { name: "xl/styles.xml", content: STYLES_XML },
  ]);
}
