import { describe, expect, it } from "vitest";
import {
  buildVehicleDocumentPresignRequest,
  canConfirmVehicleDocumentDelete,
  formatVehicleDocumentDate,
  formatVehicleDocumentSize,
  formatVehicleDocumentTitle,
  validateVehicleDocumentTitle,
  VEHICLE_DOCUMENT_DELETE_SUCCESS_MESSAGE,
  VEHICLE_DOCUMENT_EMPTY_MESSAGE,
  VEHICLE_DOCUMENT_LIMIT_MESSAGE,
  VEHICLE_DOCUMENT_MAX_BYTES,
  VEHICLE_DOCUMENT_MAX_COUNT,
  VEHICLE_DOCUMENT_UPLOAD_SUCCESS_MESSAGE,
  vehicleDocumentDeleteConfirmDescription,
  vehicleDocumentFileProblem,
} from "./vehicle-documents-logic";

describe("vehicle-documents-logic", () => {
  it("valida o título obrigatório entre 1 e 120 caracteres", () => {
    expect(validateVehicleDocumentTitle("")).toBe("Informe o título do arquivo.");
    expect(validateVehicleDocumentTitle("   ")).toBe("Informe o título do arquivo.");
    expect(validateVehicleDocumentTitle("CRLV 2026")).toBe("");
    expect(validateVehicleDocumentTitle("A".repeat(120))).toBe("");
    expect(validateVehicleDocumentTitle("A".repeat(121))).toContain("120 caracteres");
  });

  it("valida tipo, tamanho e limite de 30 documentos por ativo", () => {
    const validPdf = { type: "application/pdf", size: 250_000, name: "crlv-2026.pdf" };
    expect(vehicleDocumentFileProblem(validPdf, 0)).toBe("");
    expect(vehicleDocumentFileProblem({ type: "image/jpeg", size: 1024 }, 10)).toBe("");
    expect(vehicleDocumentFileProblem({ type: "image/png", size: 1024 }, 29)).toBe("");
    expect(vehicleDocumentFileProblem({ type: "image/webp", size: 1024 }, 29)).toBe("");

    // Limite de 30 documentos atingido
    expect(vehicleDocumentFileProblem(validPdf, VEHICLE_DOCUMENT_MAX_COUNT)).toBe(
      "Este ativo já tem 30 documentos. Exclua um para enviar outro.",
    );
    expect(VEHICLE_DOCUMENT_LIMIT_MESSAGE).toBe(
      "Este ativo já tem 30 documentos. Exclua um para enviar outro.",
    );

    // Arquivo ausente, tipo inválido ou tamanho fora do limite
    expect(vehicleDocumentFileProblem(null, 0)).toBe("Escolha um arquivo para enviar.");
    expect(vehicleDocumentFileProblem({ type: "text/plain", size: 100 }, 0)).toBe(
      "Envie uma imagem (JPG, PNG ou WebP) ou um PDF.",
    );
    expect(vehicleDocumentFileProblem({ type: "application/pdf", size: 0 }, 0)).toBe(
      "O arquivo está vazio.",
    );
    expect(
      vehicleDocumentFileProblem(
        { type: "application/pdf", size: VEHICLE_DOCUMENT_MAX_BYTES + 1 },
        0,
      ),
    ).toBe("O arquivo passa de 10 MB. Envie um arquivo menor.");
  });

  it("formata título e data usando 'Sem nome' e 'Sem data' quando ausentes", () => {
    expect(formatVehicleDocumentTitle({ title: "Apólice de seguro", original_name: "ap.pdf" })).toBe(
      "Apólice de seguro",
    );
    expect(formatVehicleDocumentTitle({ title: "   ", original_name: "laudo.pdf" })).toBe(
      "laudo.pdf",
    );
    expect(formatVehicleDocumentTitle({ title: "", original_name: "" })).toBe("Sem nome");
    expect(formatVehicleDocumentTitle({})).toBe("Sem nome");

    expect(formatVehicleDocumentDate("")).toBe("Sem data");
    expect(formatVehicleDocumentDate(null)).toBe("Sem data");
    expect(formatVehicleDocumentDate("data-invalida")).toBe("Sem data");
    expect(formatVehicleDocumentDate("2026-04-15T14:30:00Z")).toMatch(/\d{2}\/\d{2}\/2026/);
  });

  it("exige digitar EXCLUIR na confirmação de exclusão e mantém as mensagens esperadas", () => {
    const desc = vehicleDocumentDeleteConfirmDescription("CRLV 2026");
    expect(desc).toContain(
      "Atenção! Por favor, esteja ciente de que você está prestes a excluir o seguinte arquivo",
    );
    expect(desc).toContain("CRLV 2026");
    expect(desc).toContain("Digite EXCLUIR para confirmar:");

    expect(canConfirmVehicleDocumentDelete("")).toBe(false);
    expect(canConfirmVehicleDocumentDelete("excluir")).toBe(false);
    expect(canConfirmVehicleDocumentDelete("EXCLUIR")).toBe(true);
    expect(canConfirmVehicleDocumentDelete(" EXCLUIR ")).toBe(true);
    expect(canConfirmVehicleDocumentDelete("EXCLUIR", true)).toBe(false);

    expect(VEHICLE_DOCUMENT_UPLOAD_SUCCESS_MESSAGE).toBe("Arquivo vinculado!");
    expect(VEHICLE_DOCUMENT_DELETE_SUCCESS_MESSAGE).toBe("Arquivo deletado com sucesso!");
    expect(VEHICLE_DOCUMENT_EMPTY_MESSAGE).toBe("Nenhum documento.");
  });

  it("monta o pedido de URL assinada e formata tamanhos de arquivo", () => {
    const req = buildVehicleDocumentPresignRequest("  Laudo do tacógrafo  ", {
      file: { type: "application/pdf", size: 2048, name: "laudo.pdf" },
      sha256: "a".repeat(64),
    });
    expect(req).toEqual({
      title: "Laudo do tacógrafo",
      files: [
        {
          title: "Laudo do tacógrafo",
          content_type: "application/pdf",
          bytes: 2048,
          sha256: "a".repeat(64),
          name: "laudo.pdf",
        },
      ],
    });

    expect(formatVehicleDocumentSize(512)).toBe("512 B");
    expect(formatVehicleDocumentSize(2048)).toBe("2 KB");
    expect(formatVehicleDocumentSize(2 * 1024 * 1024)).toBe("2,0 MB");
  });
});
