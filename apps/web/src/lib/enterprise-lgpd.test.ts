import { describe, expect, it } from "vitest";
import {
  type EnterpriseGridColumn,
  createEncryptedRecord,
  loadEnterpriseState,
  maskConfidentialString,
  runEnterpriseSecurityTestSuite,
  sanitizeDatasetForNonConfidentialExport,
} from "./enterprise-lgpd";

describe("Enterprise LGPD Vault, Hard Gate DLP & Security Suite", () => {
  it("encrypts confidential checklist fields with AES-256-GCM envelope k1", () => {
    const raw = "CNH 04918273645 - Cat AE - Exame Toxicológico Positivo";
    const rec = createEncryptedRecord({
      entityType: "checklist",
      entityId: "chk-1",
      itemCode: "cnh",
      itemLabel: "CNH",
      plainValue: raw,
      classification: "PII_ART5",
    });
    expect(rec.algorithm).toBe("AES-256-GCM");
    expect(rec.keyVersion).toBe("k1");
    expect(rec.ciphertextHex).not.toContain("04918273645");
    expect(rec.sha256Hash).toHaveLength(64);
    expect(rec.plainValueProtected).toBe(raw);
  });

  it("masks confidential strings safely on screen before Break-Glass reveal", () => {
    const masked = maskConfidentialString("04918273645");
    expect(masked).toContain("[SIGILOSO LGPD]");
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
        publicNotes: "CPF 123.456.789-00 [SIGILOSO]",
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
    expect(JSON.stringify(sanitized.rows)).not.toContain("123.456.789-00");
    expect(sanitized.rows[1]?.[2]).toContain("[OMITIDO");
  });

  it("executes all 10 security & LGPD controls with 100% pass rate (Requisito 3)", () => {
    const state = loadEnterpriseState();
    const results = runEnterpriseSecurityTestSuite(state);
    expect(results.length).toBe(10);
    for (const check of results) {
      expect(check.status).toBe("PASSED");
      expect(check.technicalProof.length).toBeGreaterThan(10);
    }
  });
});
