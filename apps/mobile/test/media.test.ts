import { describe, expect, it } from "vitest";

import {
  allowedContentTypes, canAddMore, checkMediaFile, contentTypeFromFile, maxBytesFor, mediaError, mediaLimit, PHOTO_GUIDES, photoGuideFor,
} from "../src/features/vistoria/media";
import { appendMedia, removeMedia } from "../src/features/vistoria/mediaDraft";
import { draftToPayload, prunedPhotos } from "../src/features/vistoria/payload";
import { validateInspection, validateItem, validateSectionItem } from "../src/features/vistoria/validation";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../src/types";

const MIB = 1024 * 1024;
const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
let counter = 0;
const file = (itemCode: string, extra: Partial<CapturedPhoto> = {}): CapturedPhoto => ({
  id: `f-${itemCode}-${(counter += 1)}`, itemCode, uri: "file:///a.jpg", bytes: 1000, sha256: "a".repeat(64), contentType: "image/jpeg", takenAt: "2026-01-01T00:00:00Z", ...extra,
});

function draftWith(items: TemplateItem[], answers: DraftAnswer[], photos: CapturedPhoto[] = []): InspectionDraft {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    templateVersionId: "version-1",
    templateName: "Pré-viagem",
    schema: { sections: [{ code: "s1", label: "S1", items }] },
    vehicles: [{ id: "veh-1", tenant_id: "t1", plate: "ABC1D23" } as InspectionDraft["vehicles"][number]],
    startedAt: "2026-01-01T00:00:00Z",
    completedAt: "2026-01-01T01:00:00Z",
    odometerKm: 1000,
    answers: Object.fromEntries(answers.map((answer) => [answerKey(answer.sectionCode, answer.itemCode), answer])),
    photos,
    signature: { id: "sig", uri: "data:image/png;base64,", bytes: 3, sha256: "sig-hash", contentType: "image/png" },
    status: "completed",
    updatedAt: "2026-01-01T01:00:00Z",
  };
}

describe("content type e tamanho por tipo", () => {
  it("tamanho máximo do servidor por tipo", () => {
    expect(maxBytesFor("image/jpeg")).toBe(2 * MIB);
    expect(maxBytesFor("image/webp")).toBe(2 * MIB);
    expect(maxBytesFor("image/png")).toBe(2 * MIB);
    expect(maxBytesFor("application/pdf")).toBe(15 * MIB);
    expect(maxBytesFor("video/mp4")).toBe(50 * MIB);
    expect(maxBytesFor("video/quicktime")).toBe(50 * MIB);
  });

  it("tipos aceitos por tipo de item", () => {
    expect(allowedContentTypes(item("s", "signature"))).toEqual(["image/png"]);
    expect(allowedContentTypes(item("v", "video"))).toEqual(["video/mp4", "video/quicktime"]);
    expect(allowedContentTypes(item("a", "attachment"))).toEqual(["application/pdf", "image/jpeg", "image/webp"]);
    expect(allowedContentTypes(item("p", "photo"))).toEqual(["image/jpeg", "image/webp"]);
    expect(allowedContentTypes(item("o", "ok_nok"))).toEqual(["image/jpeg", "image/webp"]);
  });

  it("mapeia MIME e extensão para content type", () => {
    expect(contentTypeFromFile("application/pdf", "x")).toBe("application/pdf");
    expect(contentTypeFromFile("image/jpg", "x")).toBe("image/jpeg");
    expect(contentTypeFromFile(undefined, "VIDEO.MOV")).toBe("video/quicktime");
    expect(contentTypeFromFile("application/octet-stream", "clip.mp4")).toBe("video/mp4");
    expect(contentTypeFromFile("video/mp4; codecs=avc1", "x")).toBe("video/mp4");
    expect(contentTypeFromFile("image/heic", "foto.heic")).toBeUndefined();
  });

  it("recusa tipo e tamanho ANTES de aceitar, com mensagem", () => {
    const video = item("v", "video");
    expect(checkMediaFile(video, { contentType: "video/mp4", bytes: 50 * MIB })).toBeUndefined();
    expect(checkMediaFile(video, { contentType: "video/mp4", bytes: 50 * MIB + 1 })).toContain("excede o limite de 50 MiB");
    expect(checkMediaFile(video, { contentType: "application/pdf", bytes: 10 })).toContain("Formato não aceito");
    const attachment = item("a", "attachment");
    expect(checkMediaFile(attachment, { contentType: "application/pdf", bytes: 15 * MIB })).toBeUndefined();
    expect(checkMediaFile(attachment, { contentType: "application/pdf", bytes: 15 * MIB + 1 })).toContain("PDF");
    expect(checkMediaFile(attachment, { contentType: "image/jpeg", bytes: 2 * MIB + 1 })).toContain("2 MiB");
    expect(checkMediaFile(attachment, { contentType: "image/png", bytes: 10 })).toContain("Formato não aceito");
    expect(checkMediaFile(item("s", "signature"), { contentType: "image/jpeg", bytes: 10 })).toContain("PNG");
    expect(checkMediaFile(item("p", "photo"), { contentType: "image/webp", bytes: 0 })).toContain("vazio");
  });
});

describe("media_limit", () => {
  it("lê o limite; assinatura é sempre 1", () => {
    expect(mediaLimit(item("p", "photo"))).toBeUndefined();
    expect(mediaLimit(item("p", "photo", { config: { media_limit: 3 } }))).toBe(3);
    expect(mediaLimit(item("s", "signature"))).toBe(1);
    expect(canAddMore(item("p", "photo", { config: { media_limit: 2 } }), 1)).toBe(true);
    expect(canAddMore(item("p", "photo", { config: { media_limit: 2 } }), 2)).toBe(false);
  });
});

describe("validação de mídia", () => {
  it("obrigatório exige >=1 arquivo; opcional não", () => {
    for (const type of ["photo", "video", "attachment", "signature"] as const) {
      expect(validateSectionItem(item("m", type), undefined, [])).toBeTruthy();
      expect(validateSectionItem(item("m", type, { required: false }), undefined, [])).toBeUndefined();
    }
    const png = file("m", { contentType: "image/png" });
    expect(validateSectionItem(item("m", "signature"), undefined, [png])).toBeUndefined();
    expect(validateSectionItem(item("m", "photo"), undefined, [file("m")])).toBeUndefined();
    // Arquivos de OUTRO item não contam (validateInspection passa todas as fotos do rascunho).
    expect(validateSectionItem(item("m", "photo"), undefined, [file("outro")])).toContain("foto");
  });

  it("respeita media_limit e tipo/tamanho dos arquivos já anexados", () => {
    const photo = item("p", "photo", { config: { media_limit: 2 } });
    expect(mediaError(photo, [file("p"), file("p")])).toBeUndefined();
    expect(mediaError(photo, [file("p"), file("p"), file("p")])).toContain("no máximo 2");
    expect(mediaError(item("v", "video"), [file("v", { contentType: "video/mp4", bytes: 60 * MIB })])).toContain("50 MiB");
  });

  it("plate_chassis: foto é evidência (não obrigatória), mas o limite vale", () => {
    const plate = item("pl", "plate_chassis", { config: { media_limit: 1 } });
    const answer: DraftAnswer = { sectionCode: "s", itemCode: "pl", answer: "ok", valueNumber: null, valueText: "ABC1D23" };
    expect(validateItem(plate, answer, [])).toBeUndefined();
    expect(validateItem(plate, answer, [file("pl"), file("pl")])).toContain("no máximo 1");
  });

  it("item de mídia obrigatório só é cobrado se alcançável", () => {
    const items = [item("c", "single_choice", { options: [{ code: "a", label: "A", attention: false, next_item_code: "$end" }, { code: "b", label: "B", attention: false }] }), item("v", "video")];
    const choose = (option: string): DraftAnswer => ({ sectionCode: "s1", itemCode: "c", answer: "ok", valueNumber: null, valueText: null, valueOptions: [option] });
    expect(validateInspection(draftWith(items, [choose("a")]))).toBeUndefined();
    expect(validateInspection(draftWith(items, [choose("b")]))).toContain("vídeo");
  });
});

describe("guias de enquadramento", () => {
  it("os 15 valores de photo_guide (none sem guia, 14 com legenda)", () => {
    const values = ["none", "key", "document", "light_spare_tire", "heavy_spare_tire", "heavy_front_cabin", "light_front", "heavy_right_cabin", "heavy_left_cabin", "light_right_side", "light_left_side", "heavy_trailer_bumper", "light_tire", "heavy_back", "light_back"];
    expect(values).toHaveLength(15);
    for (const value of values) {
      const guide = photoGuideFor({ config: { photo_guide: value } });
      if (value === "none") expect(guide).toBeUndefined();
      else {
        expect(guide?.caption).toBeTruthy();
        expect(guide?.aspect).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(PHOTO_GUIDES)).toHaveLength(14);
    expect(photoGuideFor({ config: { photo_guide: "inexistente" } })).toBeUndefined();
    expect(photoGuideFor({})).toBeUndefined();
  });
});

describe("anexar e remover mídia no rascunho", () => {
  const items = [item("p", "photo", { config: { media_limit: 2 } }), item("v", "video"), item("s", "signature")];

  it("aceita dentro do limite e recusa acima, sem mutar o rascunho", () => {
    let draft = draftWith(items, []);
    draft = appendMedia(draft, file("p"));
    draft = appendMedia(draft, file("p"));
    expect(draft.photos).toHaveLength(2);
    expect(() => appendMedia(draft, file("p"))).toThrow("limite de 2");
    expect(draft.photos).toHaveLength(2);
  });

  it("recusa tipo e tamanho errados para o item", () => {
    const draft = draftWith(items, []);
    expect(() => appendMedia(draft, file("v", { contentType: "video/mp4", bytes: 51 * MIB }))).toThrow("50 MiB");
    expect(() => appendMedia(draft, file("v"))).toThrow("Formato não aceito");
    expect(appendMedia(draft, file("v", { contentType: "video/quicktime", bytes: 5 * MIB })).photos).toHaveLength(1);
  });

  it("assinar de novo substitui; remover tira só o arquivo escolhido", () => {
    let draft = draftWith(items, []);
    draft = appendMedia(draft, file("s", { contentType: "image/png" }));
    draft = appendMedia(draft, file("s", { contentType: "image/png", sha256: "b".repeat(64) }));
    expect(draft.photos).toHaveLength(1);
    expect(draft.photos[0]?.sha256).toBe("b".repeat(64));
    const withPhoto = appendMedia(draft, file("p"));
    const [first] = withPhoto.photos;
    expect(removeMedia(withPhoto, first?.id ?? "").photos).toHaveLength(1);
  });
});

describe("poda de mídia fora do caminho", () => {
  const items = [
    item("c", "single_choice", { options: [{ code: "pula", label: "Pula", attention: false, next_item_code: "fim" }, { code: "segue", label: "Segue", attention: false }] }),
    item("v", "video"),
    item("fim", "photo"),
  ];
  const answered = (option: string): DraftAnswer => ({ sectionCode: "s1", itemCode: "c", answer: "ok", valueNumber: null, valueText: null, valueOptions: [option] });
  const files = [file("v", { id: "vid", contentType: "video/mp4", bytes: 5 * MIB }), file("fim", { id: "foto" }), file("desconhecido", { id: "solta" })];

  it("remove arquivos de itens conhecidos fora do caminho (payload e fila)", () => {
    const draft = draftWith(items, [answered("pula")], files);
    expect(draftToPayload(draft).photos?.map((photo) => photo.client_photo_id)).toEqual(["foto", "solta"]);
    expect(prunedPhotos(draft).map((photo) => photo.id)).toEqual(["foto", "solta"]);
  });

  it("mantém quando alcançável e envia o content type novo", () => {
    const draft = draftWith(items, [answered("segue")], files);
    const photos = draftToPayload(draft).photos ?? [];
    expect(photos.map((photo) => photo.client_photo_id)).toEqual(["vid", "foto", "solta"]);
    expect(photos[0]).toMatchObject({ item_code: "v", content_type: "video/mp4", bytes: 5 * MIB });
  });
});
