import type { InspectionDraft } from "../../types";
import { problemItemCode } from "./rejection";

// "Corrigir e enviar de novo": o checklist recusado NÃO é alterado nem apagado; as respostas, fotos e
// assinatura viram um rascunho NOVO (client_id novo), que segue o fluxo normal e gera um envio novo.

export interface CloneOptions {
  newId: string;
  /** Gerador de ids novos (fotos e assinatura reaproveitam o arquivo, mas a fila de envio usa o id como chave). */
  nextId: () => string;
  now: string;
}

/** O checklist está recusado e ainda não foi corrigido? */
export function needsCorrection(draft: Pick<InspectionDraft, "status" | "correctedBy">): boolean {
  return draft.status === "rejected" && !draft.correctedBy;
}

export function cloneForCorrection(original: InspectionDraft, options: CloneOptions): InspectionDraft {
  const problem = problemItemCode(original.rejectionMessage, original.schema);
  const rest: InspectionDraft = { ...original };
  delete rest.serverId;
  delete rest.rejectionCode;
  delete rest.rejectionMessage;
  delete rest.correctedBy;
  delete rest.completedAt;
  delete rest.geoEnd;
  delete rest.questionCode;
  delete rest.sectionIndex;
  return {
    ...rest,
    id: options.newId,
    status: "in_progress",
    correctionOf: original.id,
    answers: { ...original.answers },
    ...(original.headerValues ? { headerValues: { ...original.headerValues } } : {}),
    vehicles: [...original.vehicles],
    photos: original.photos.map((photo) => ({ ...photo, id: options.nextId() })),
    ...(original.signature ? { signature: { ...original.signature, id: options.nextId() } } : {}),
    ...(problem ? { sectionIndex: problem.sectionIndex, questionCode: problem.itemCode } : {}),
    updatedAt: options.now,
  };
}
