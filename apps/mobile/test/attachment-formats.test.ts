import { describe, expect, it } from "vitest";

import {
  ATTACHMENT_CONTENT_TYPES, acceptedContentTypes, attachmentFormatMessage, checkMediaFile, contentTypeFromFile, extensionFor, fileExtension,
  isKnownContentType, maxBytesFor,
} from "../src/features/vistoria/media";
import { appendMedia } from "../src/features/vistoria/mediaDraft";
import { queueEntryProblem } from "../src/sync/uploadStrategy";
import type { CapturedPhoto, InspectionDraft, PhotoContentType } from "../src/types";

const MIB = 1024 * 1024;
const attachment = { type: "attachment" as const, label: "Anexo" };

const CASES: Array<[string, PhotoContentType]> = [
  ["a.pdf", "application/pdf"],
  ["a.txt", "text/plain"],
  ["a.csv", "text/csv"],
  ["a.xls", "application/vnd.ms-excel"],
  ["a.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ["a.doc", "application/msword"],
  ["a.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ["a.xml", "application/xml"],
  ["a.json", "application/json"],
  ["a.zip", "application/zip"],
  ["a.jpeg", "image/jpeg"],
  ["a.webp", "image/webp"],
];

describe("formatos de documento do item attachment (SPEC onda 3 E)", () => {
  it("mapeia extensão (sem depender do MIME) para o content type", () => {
    for (const [name, type] of CASES) {
      expect(contentTypeFromFile(undefined, name)).toBe(type);
      expect(contentTypeFromFile("application/octet-stream", name.toUpperCase())).toBe(type);
    }
  });

  it("mapeia MIME, incluindo apelidos comuns dos seletores", () => {
    for (const [, type] of CASES) expect(contentTypeFromFile(type, "sem-extensao")).toBe(type);
    expect(contentTypeFromFile("text/xml", "x")).toBe("application/xml");
    expect(contentTypeFromFile("application/x-zip-compressed", "x")).toBe("application/zip");
    expect(contentTypeFromFile("text/x-csv", "x")).toBe("text/csv");
  });

  it("formatos fora da lista não mapeiam (rar, bmp, heic, exe)", () => {
    for (const name of ["a.rar", "a.bmp", "a.heic", "a.exe", "semextensao"]) expect(contentTypeFromFile("application/octet-stream", name)).toBeUndefined();
  });

  it("extensão de volta e tipos conhecidos para a fila", () => {
    for (const [name, type] of CASES.filter(([, candidate]) => candidate !== "image/jpeg")) {
      expect(extensionFor(type)).toBe(name.split(".")[1]);
      expect(isKnownContentType(type)).toBe(true);
    }
    expect(fileExtension("Relatório Final.XLSX")).toBe("xlsx");
    expect(fileExtension("sem")).toBe("");
  });

  it("attachment aceita os documentos e jpeg/webp (não png)", () => {
    expect(ATTACHMENT_CONTENT_TYPES).toHaveLength(12);
    for (const [, type] of CASES) expect(acceptedContentTypes(attachment)).toContain(type);
    expect(acceptedContentTypes(attachment)).not.toContain("image/png");
    // Os demais tipos de item não mudam.
    expect(acceptedContentTypes({ type: "photo" })).toEqual(["image/jpeg", "image/webp"]);
    expect(acceptedContentTypes({ type: "video" })).toEqual(["video/mp4", "video/quicktime"]);
  });

  it("limite de 15 MiB para todo documento, 2 MiB para imagem", () => {
    for (const [, type] of CASES.filter(([, candidate]) => !candidate.startsWith("image/"))) expect(maxBytesFor(type)).toBe(15 * MIB);
    expect(maxBytesFor("image/jpeg")).toBe(2 * MIB);
  });

  it("mensagem exata de tamanho (com nome do arquivo) e de formato", () => {
    expect(checkMediaFile(attachment, { contentType: "application/zip", bytes: 15 * MIB, fileName: "a.zip" })).toBeUndefined();
    expect(checkMediaFile(attachment, { contentType: "application/zip", bytes: 15 * MIB + 1, fileName: "a.zip" })).toBe("Tamanho máximo de 15MB por arquivo excedido!");
    expect(checkMediaFile(attachment, { contentType: undefined, bytes: 10, fileName: "foto.heic" })).toBe("Formato de arquivo .heic não permitido!");
    expect(checkMediaFile(attachment, { contentType: "image/png", bytes: 10, fileName: "a.PNG" })).toBe("Formato de arquivo .png não permitido!");
    expect(attachmentFormatMessage("modelo.rar")).toBe("Formato de arquivo .rar não permitido!");
  });

  it("sem nome do arquivo valem as mensagens da onda 2 (compatibilidade)", () => {
    expect(checkMediaFile(attachment, { contentType: "image/png", bytes: 10 })).toContain("Formato não aceito");
    expect(checkMediaFile(attachment, { contentType: "application/pdf", bytes: 15 * MIB + 1 })).toContain("PDF");
  });

  it("a fila de upload confere tipo e tamanho dos documentos novos", () => {
    for (const [, type] of CASES.filter(([, candidate]) => !candidate.startsWith("image/"))) {
      expect(queueEntryProblem({ contentType: type, bytes: 15 * MIB })).toBeUndefined();
      expect(queueEntryProblem({ contentType: type, bytes: 15 * MIB + 1 })).toContain("15 MiB");
    }
    expect(queueEntryProblem({ contentType: "application/x-rar" as PhotoContentType, bytes: 10 })).toContain("não suportado");
  });

  it("appendMedia aceita o documento e recusa o formato com a mensagem exata", () => {
    const draft: InspectionDraft = {
      id: "d", templateVersionId: "v", templateName: "T",
      schema: { sections: [{ code: "s", label: "S", items: [{ code: "anexo", label: "Anexo", type: "attachment", required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false }] }] },
      vehicles: [], startedAt: "2026-01-01T00:00:00Z", odometerKm: null, answers: {}, photos: [], status: "in_progress", updatedAt: "2026-01-01T00:00:00Z",
    };
    const doc: CapturedPhoto = { id: "1", itemCode: "anexo", uri: "file:///a.xlsx", bytes: 1000, sha256: "a".repeat(64), contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", takenAt: "2026-01-01T00:00:00Z", fileName: "a.xlsx" };
    expect(appendMedia(draft, doc).photos).toHaveLength(1);
    const big = { ...doc, bytes: 16 * MIB };
    expect(() => appendMedia(draft, big)).toThrow("Tamanho máximo de 15MB por arquivo excedido!");
  });
});
