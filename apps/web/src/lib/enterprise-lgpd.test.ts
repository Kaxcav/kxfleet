import { describe, expect, it } from "vitest";
import {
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
