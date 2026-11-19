import { describe, expect, it } from "vitest";
import { acceptAttribute, ATTACHMENT_SIZE_MESSAGE, canAddMore, canRecompress, checkMediaFile, contentTypeFromFile, DEFAULT_LIMITS, mediaAttachedLabel, mediaCountLabel, mediaMaxMessage, mediaMinMessage, planScale } from "./media-rules";

const photo = { type: "photo" as const, label: "Foto do freio" };
const attachment = { type: "attachment" as const, label: "Laudo" };
const video = { type: "video" as const, label: "Vídeo" };
const MIB = 1024 * 1024;

describe("tipos e tamanhos do contrato", () => {
  it("descobre o tipo pelo MIME ou pela extensão", () => {
    expect(contentTypeFromFile("image/jpg", "a.jpg")).toBe("image/jpeg");
    expect(contentTypeFromFile("", "laudo.PDF")).toBe("application/pdf");
    expect(contentTypeFromFile("", "planilha.xlsx")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(contentTypeFromFile("video/quicktime", "v.mov")).toBe("video/quicktime");
    expect(contentTypeFromFile("video/webm;codecs=vp9,opus", "gravacao.webm")).toBe("video/webm");
    expect(contentTypeFromFile("", "gravacao.WEBM")).toBe("video/webm");
  });

  it("foto: só JPEG/WebP até 2 MiB", () => {
    expect(checkMediaFile(photo, { contentType: "image/jpeg", bytes: 2 * MIB, name: "a.jpg" })).toBeUndefined();
    expect(checkMediaFile(photo, { contentType: "image/jpeg", bytes: 2 * MIB + 1, name: "a.jpg" })).toContain("passa do limite");
    expect(checkMediaFile(photo, { contentType: "image/png", bytes: 10, name: "a.png" })).toContain("imagem JPEG ou WebP");
    expect(checkMediaFile(photo, { contentType: "image/jpeg", bytes: 0, name: "a.jpg" })).toContain("vazio");
  });

  it("anexo: textos exatos da plataforma anterior", () => {
    expect(checkMediaFile(attachment, { contentType: undefined, bytes: 10, name: "arquivo.exe" })).toBe("Formato de arquivo .exe não permitido!");
    expect(checkMediaFile(attachment, { contentType: "application/pdf", bytes: 15 * MIB + 1, name: "a.pdf" })).toBe(ATTACHMENT_SIZE_MESSAGE);
    expect(ATTACHMENT_SIZE_MESSAGE).toBe("Tamanho máximo de 15MB por arquivo excedido!");
    expect(checkMediaFile(attachment, { contentType: "application/pdf", bytes: 15 * MIB, name: "a.pdf" })).toBeUndefined();
  });

  it("vídeo: MP4, MOV ou WebM até 50 MiB, com limites que o servidor devolve", () => {
    expect(checkMediaFile(video, { contentType: "video/mp4", bytes: 50 * MIB, name: "v.mp4" })).toBeUndefined();
    expect(checkMediaFile(video, { contentType: "video/webm", bytes: 50 * MIB, name: "v.webm" })).toBeUndefined();
    expect(checkMediaFile(video, { contentType: "video/webm", bytes: 50 * MIB + 1, name: "v.webm" })).toContain("O vídeo");
    expect(checkMediaFile(photo, { contentType: "video/webm", bytes: 1024, name: "v.webm" })).toContain("imagem JPEG ou WebP");
    expect(checkMediaFile(video, { contentType: "video/mp4", bytes: 50 * MIB + 1, name: "v.mp4" })).toContain("O vídeo");
    expect(checkMediaFile(video, { contentType: "video/mp4", bytes: 6 * MIB, name: "v.mp4" }, { ...DEFAULT_LIMITS, max_video_bytes: 5 * MIB })).toContain("passa do limite");
  });
});

describe("quantidade e mensagens", () => {
  it("singular e plural", () => {
    expect(mediaCountLabel(photo, 1)).toBe("1 foto");
    expect(mediaCountLabel(photo, 3)).toBe("3 fotos");
    expect(mediaCountLabel(video, 2)).toBe("2 vídeos");
    expect(mediaMinMessage(photo, 1)).toBe("Para prosseguir, você precisa anexar 1 foto.");
    expect(mediaMinMessage(attachment, 2)).toBe("Para prosseguir, você precisa enviar 2 arquivos.");
    expect(mediaMaxMessage(video)).toBe("Você atingiu o número máximo de vídeos. Exclua um ou mais vídeos para anexar novamente.");
  });
  it("respeita o limite do item", () => {
    expect(canAddMore({ type: "photo", config: { media_limit: 2 } }, 1)).toBe(true);
    expect(canAddMore({ type: "photo", config: { media_limit: 2 } }, 2)).toBe(false);
    expect(canAddMore({ type: "photo" }, 99)).toBe(true);
    expect(canAddMore({ type: "signature" }, 1)).toBe(false);
  });
  it("o seletor do aparelho oferece a câmera para foto e vídeo", () => {
    expect(acceptAttribute(photo)).toBe("image/*");
    expect(acceptAttribute(video)).toContain("video/webm");
    expect(acceptAttribute(attachment)).toContain(".pdf");
  });
});

describe("compressão de foto no navegador", () => {
  it("reduz proporcionalmente o maior lado e não amplia", () => {
    expect(planScale(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(planScale(800, 600, 2000)).toEqual({ width: 800, height: 600 });
  });
  it("só refaz imagem em item de foto ou anexo de imagem", () => {
    expect(canRecompress("image/jpeg", photo)).toBe(true);
    expect(canRecompress("application/pdf", attachment)).toBe(false);
    expect(canRecompress("video/mp4", video)).toBe(false);
  });
});

describe("contagem de anexos", () => {
  it("concorda com o tipo e com a quantidade", () => {
    expect(mediaAttachedLabel({ type: "photo" }, 1)).toBe("1 foto anexada");
    expect(mediaAttachedLabel({ type: "photo" }, 3)).toBe("3 fotos anexadas");
    expect(mediaAttachedLabel({ type: "video" }, 1)).toBe("1 vídeo anexado");
    expect(mediaAttachedLabel({ type: "attachment" }, 2)).toBe("2 arquivos anexados");
  });
});
