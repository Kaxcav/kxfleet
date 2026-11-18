import type { InspectionDraft } from "../../types";
import { firstStep, flowCodes, type FlowStep } from "./flow";
import { ALL_ON, usesOnePerScreen, type AppAccess } from "../access/appAccess";
import { draftPathAnswers } from "./path";

// Rota de entrada/retomada do preenchimento (depois do cabeçalho): telas por seção como sempre, ou a
// primeira (ou última aberta) questão do fluxo "uma questão por tela".

export type FillRoute =
  | { pathname: "/vistoria/[id]/secao/[n]"; params: { id: string; n: string } }
  | { pathname: "/vistoria/[id]/questao/[code]"; params: { id: string; code: string } }
  | { pathname: "/vistoria/[id]/finalizar"; params: { id: string } };

export function stepRoute(id: string, step: FlowStep): FillRoute {
  return step.kind === "final"
    ? { pathname: "/vistoria/[id]/finalizar", params: { id } }
    : { pathname: "/vistoria/[id]/questao/[code]", params: { id, code: step.code } };
}

/** Onde o preenchimento deve abrir/retomar. Sem `presentation: one_per_screen` é a tela da seção salva (ou da primeira). */
export function fillRoute(draft: InspectionDraft, access: AppAccess = ALL_ON): FillRoute {
  // Chave app.uma_questao_por_tela desligada: o formulário one_per_screen abre pelo fluxo por seções (as respostas são as mesmas).
  if (!usesOnePerScreen(draft.schema, access)) {
    return { pathname: "/vistoria/[id]/secao/[n]", params: { id: draft.id, n: String(draft.sectionIndex ?? 0) } };
  }
  const answers = draftPathAnswers(draft.answers);
  const saved = draft.questionCode;
  if (saved && flowCodes(draft.schema, answers).includes(saved)) return stepRoute(draft.id, { kind: "item", code: saved });
  return stepRoute(draft.id, firstStep(draft.schema, answers));
}
