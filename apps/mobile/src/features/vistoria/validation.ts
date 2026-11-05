import { answerKey, type InspectionDraft } from "../../types";
import { validContractNumber } from "./number";

export function inspectionProgress(draft: InspectionDraft): { answered: number; total: number } {
  const items = draft.schema.sections.flatMap((section) => section.items.filter((item) => item.type !== "photo" && item.type !== "signature"));
  const answered = items.filter((item) => {
    const section = draft.schema.sections.find((candidate) => candidate.items.some((candidateItem) => candidateItem.code === item.code));
    return section ? Boolean(draft.answers[answerKey(section.code, item.code)]) : false;
  }).length;
  return { answered, total: items.length };
}

export function validateInspection(draft: InspectionDraft): string | undefined {
  for (const section of draft.schema.sections) {
    for (const item of section.items) {
      if (item.type === "photo" || item.type === "signature") continue;
      const answer = draft.answers[answerKey(section.code, item.code)];
      if (item.required !== false && !answer) return `Responda “${item.label}”.`;
      if (!answer) continue;
      if (item.type === "number" && !validContractNumber(answer.valueNumber, answer.numberInvalid)) {
        return `Informe um número finito válido em “${item.label}”. Use vírgula ou ponto para decimais.`;
      }
      if (item.type === "text" && item.required !== false && !answer.valueText?.trim()) return `Informe o texto em “${item.label}”.`;
      if (answer.answer === "nok" && !answer.valueText?.trim()) return `Descreva a não conformidade em “${item.label}”.`;
      if (answer.answer === "nok" && item.photo_required_on_nok && !draft.photos.some((photo) => photo.itemCode === item.code)) {
        return `Tire uma foto de “${item.label}”.`;
      }
    }
  }
  if (!draft.signature) return "Assine a vistoria antes de enviar.";
  return undefined;
}
