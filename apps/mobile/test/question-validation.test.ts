import { describe, expect, it } from "vitest";

import { mediaError, mediaMaxMessage, mediaMin, mediaMinMessage } from "../src/features/vistoria/media";
import { firstQuestionError, questionError } from "../src/features/vistoria/questionValidation";
import { validateSectionItem } from "../src/features/vistoria/validation";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../src/types";

const flags = { required: true, photo_required_on_nok: false, blocks_vehicle_on_nok: false };
const item = (code: string, type: TemplateItem["type"], extra: Partial<TemplateItem> = {}): TemplateItem => ({ code, label: code, type, ...flags, ...extra });
const ans = (itemCode: string, patch: Partial<DraftAnswer> = {}): DraftAnswer => ({ sectionCode: "s1", itemCode, answer: "ok", valueNumber: null, valueText: null, ...patch });
const file = (itemCode: string, id = "f", contentType: CapturedPhoto["contentType"] = "image/jpeg"): CapturedPhoto => ({ id, itemCode, uri: "file:///x", bytes: 1000, sha256: "a".repeat(64), contentType, takenAt: "2026-06-15T10:00:00Z" });
const files = (itemCode: string, n: number, contentType: CapturedPhoto["contentType"] = "image/jpeg") => Array.from({ length: n }, (_, index) => file(itemCode, `f${index}`, contentType));
const NOW = new Date(2026, 5, 15, 10, 30);

describe("mensagens de validação da referência (fluxo por questão)", () => {
  it("obrigatória vazia", () => {
    const required = "Questão obrigatória, responda para continuar.";
    expect(questionError(item("t", "text"), undefined, [], NOW)).toBe(required);
    expect(questionError(item("t", "long_text"), ans("t", { valueText: "  " }), [], NOW)).toBe(required);
    expect(questionError(item("n", "number"), ans("n"), [], NOW)).toBe(required);
    expect(questionError(item("c", "single_choice", { options: [{ code: "a", label: "A", attention: false }] }), ans("c", { valueOptions: [] }), [], NOW)).toBe(required);
    expect(questionError(item("k", "ok_nok"), undefined, [], NOW)).toBe(required);
    expect(questionError(item("a", "attachment"), undefined, [], NOW)).toBe(required);
  });

  it("opcional vazia passa", () => {
    expect(questionError(item("t", "text", { required: false }), undefined, [], NOW)).toBeUndefined();
    expect(questionError(item("a", "attachment", { required: false }), undefined, [], NOW)).toBeUndefined();
  });

  it("mínimo de caracteres", () => {
    const t = item("t", "text", { config: { min_length: 5 } });
    expect(questionError(t, ans("t", { valueText: "abc" }), [], NOW)).toBe("Preenchimento inválido. Mínimo 5 caracteres.");
    expect(questionError(t, ans("t", { valueText: "abcde" }), [], NOW)).toBeUndefined();
  });

  it("e-mail", () => {
    expect(questionError(item("e", "email_address"), ans("e", { valueText: "sem-arroba" }), [], NOW)).toBe("Campo deve conter um e-mail.");
    expect(questionError(item("e", "email_address"), ans("e", { valueText: "a@b.com" }), [], NOW)).toBeUndefined();
  });

  it("data e data/hora: hoje passa, ontem não; limite em dias", () => {
    const d = item("d", "date_only", { config: { block_past_date: true, limit_days: 3 } });
    expect(questionError(d, ans("d", { valueText: "2026-06-15" }), [], NOW)).toBeUndefined();
    expect(questionError(d, ans("d", { valueText: "2026-06-14" }), [], NOW)).toBe("A data informada não é permitida.");
    expect(questionError(d, ans("d", { valueText: "2026-06-19" }), [], NOW)).toBe("A data informada não é permitida.");
    const dt = item("dt", "date_time", { config: { block_past_date: true } });
    expect(questionError(dt, ans("dt", { valueText: "2026-06-14T09:00:00-03:00" }), [], NOW)).toBe("A data/hora informada não é permitida.");
  });

  it("o que a referência não cobre cai na validação existente", () => {
    const q = item("q", "number", { config: { max_length: 2 } });
    expect(questionError(q, ans("q", { valueNumber: 123, numberInput: "123" }), [], NOW)).toBe(validateSectionItem(q, ans("q", { valueNumber: 123, numberInput: "123" }), [], NOW));
    expect(questionError(item("x", "intro"), undefined, [], NOW)).toBeUndefined();
    expect(questionError(item("x", "preview"), undefined, [], NOW)).toBeUndefined();
  });

  it("template antigo nunca cobrou foto/assinatura", () => {
    expect(questionError(item("p", "photo"), undefined, [], NOW, true)).toBeUndefined();
    expect(questionError(item("p", "photo"), undefined, [], NOW, false)).toBe("Questão obrigatória, responda para continuar.");
  });

  it("primeira questão inválida do caminho (para a tela final reabri-la)", () => {
    const draft: InspectionDraft = {
      id: "d", templateVersionId: "v", templateName: "T",
      schema: { settings: { presentation: "one_per_screen" }, sections: [{ code: "s1", label: "S", items: [item("a", "text"), item("b", "text"), item("c", "text", { required: false })] }] },
      vehicles: [], startedAt: "2026-01-01T00:00:00Z", odometerKm: null,
      answers: { [answerKey("s1", "a")]: ans("a", { valueText: "ok" }) },
      photos: [], status: "in_progress", updatedAt: "2026-01-01T00:00:00Z",
    };
    expect(firstQuestionError(draft, NOW)).toEqual({ code: "b", message: "Questão obrigatória, responda para continuar." });
    const filled = { ...draft, answers: { ...draft.answers, [answerKey("s1", "b")]: ans("b", { valueText: "x" }) } };
    expect(firstQuestionError(filled, NOW)).toBeUndefined();
  });
});

describe("media_min (SPEC onda 3 D)", () => {
  const photo = (extra: Partial<TemplateItem> = {}) => item("p", "photo", { config: { media_limit: 3, media_min: 3 }, ...extra });

  it("lê o mínimo; assinatura não tem", () => {
    expect(mediaMin(photo())).toBe(3);
    expect(mediaMin(item("p", "photo"))).toBeUndefined();
    expect(mediaMin(item("s", "signature", { config: { media_min: 2 } }))).toBeUndefined();
  });

  it("mensagens exatas: fotos (1 foto no singular), arquivos, vídeos", () => {
    expect(mediaMinMessage(item("p", "photo"), 3)).toBe("Para prosseguir, você precisa anexar 3 fotos.");
    expect(mediaMinMessage(item("p", "photo"), 1)).toBe("Para prosseguir, você precisa anexar 1 foto.");
    expect(mediaMinMessage(item("a", "attachment"), 2)).toBe("Para prosseguir, você precisa enviar 2 arquivos.");
    expect(mediaMaxMessage(item("p", "photo"))).toBe("Você atingiu o número máximo de fotos. Exclua uma ou mais fotos para anexar novamente.");
    expect(mediaMaxMessage(item("v", "video"))).toBe("Você atingiu o número máximo de vídeos. Exclua um ou mais vídeos para anexar novamente.");
  });

  it("obrigatório precisa de pelo menos media_min arquivos", () => {
    expect(mediaError(photo(), files("p", 2))).toBe("Para prosseguir, você precisa anexar 3 fotos.");
    expect(mediaError(photo(), [])).toBe("Para prosseguir, você precisa anexar 3 fotos.");
    expect(mediaError(photo(), files("p", 3))).toBeUndefined();
    expect(validateSectionItem(photo(), undefined, files("p", 2))).toBe("Para prosseguir, você precisa anexar 3 fotos.");
  });

  it("opcional: sem arquivo passa; com algum e menos que o mínimo, erro", () => {
    const optional = photo({ required: false });
    expect(mediaError(optional, [])).toBeUndefined();
    expect(mediaError(optional, files("p", 1))).toBe("Para prosseguir, você precisa anexar 3 fotos.");
    expect(mediaError(optional, files("p", 3))).toBeUndefined();
  });

  it("anexo usa 'enviar N arquivos'; arquivos de outro item não contam", () => {
    const attachment = item("a", "attachment", { config: { media_limit: 2, media_min: 2 } });
    expect(mediaError(attachment, files("a", 1, "application/pdf"))).toBe("Para prosseguir, você precisa enviar 2 arquivos.");
    expect(mediaError(attachment, [...files("outro", 5, "application/pdf"), ...files("a", 2, "application/pdf")])).toBeUndefined();
  });

  it("no fluxo por questão, acima do limite usa a mensagem do número máximo", () => {
    const p = item("p", "photo", { config: { media_limit: 2 } });
    expect(questionError(p, undefined, files("p", 3), NOW)).toBe(mediaMaxMessage(p));
  });

  it("sem media_min o comportamento de hoje não muda (obrigatório >= 1)", () => {
    expect(mediaError(item("p", "photo"), [])).toContain("foto");
    expect(mediaError(item("p", "photo"), files("p", 1))).toBeUndefined();
  });
});
