import type { TemplateSchema } from "../../types";

// Checklist recusado pelo sistema: código técnico do servidor -> frase clara + o que fazer. Funções PURAS.

const MOTIVOS: Record<string, string> = {
  unknown_item_code: "Uma das respostas é de um item que não existe mais neste formulário.",
  unreachable_item: "Uma resposta não faz parte do caminho deste formulário (alguma resposta anterior mudou).",
  invalid_answer: "Uma das respostas está em um formato que o sistema não aceita.",
  photo_required: "Falta a foto de um item marcado como Não OK.",
  invalid_media: "Uma foto, vídeo ou arquivo não pôde ser aceito (tipo, tamanho ou quantidade).",
  invalid_header: "Um dos campos de “Antes de começar” está em branco ou fora das opções.",
  invalid_photo_sha256: "Uma foto chegou danificada. É preciso tirar a foto de novo.",
  template_version_not_found: "O formulário usado neste checklist não existe mais no sistema.",
  template_version_not_published: "O formulário usado neste checklist foi tirado de uso.",
  vehicle_not_found: "O veículo deste checklist não está mais cadastrado.",
  duplicate_vehicle: "O mesmo veículo foi escolhido duas vezes.",
  multiple_primary_vehicles: "Há mais de um veículo principal. Escolha só um cavalo, caminhão, van ou utilitário.",
  no_primary_vehicle: "Falta o veículo principal (cavalo, caminhão, van ou utilitário).",
};

export interface RejectionExplanation {
  title: string;
  /** Motivo em português. */
  reason: string;
  /** O que fazer. */
  action: string;
  /** Código para o suporte (cru), quando houver. */
  supportCode?: string;
  /** O motivo veio do mapa (true) ou é a frase genérica (false). */
  known: boolean;
}

export const REJECTION_TITLE = "O sistema não aceitou este checklist";
export const REJECTION_ACTION = "Corrija e envie de novo. Suas respostas e fotos continuam aqui.";

export function describeRejection(code: string | undefined | null): RejectionExplanation {
  const trimmed = code?.trim();
  const mapped = trimmed ? MOTIVOS[trimmed] : undefined;
  if (mapped) {
    return { title: REJECTION_TITLE, reason: mapped, action: REJECTION_ACTION, supportCode: trimmed, known: true };
  }
  return {
    title: REJECTION_TITLE,
    reason: trimmed ? `Houve um problema que o aplicativo ainda não sabe explicar (${trimmed}).` : "Houve um problema que o aplicativo não sabe explicar.",
    action: REJECTION_ACTION,
    ...(trimmed ? { supportCode: trimmed } : {}),
    known: false,
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Procura, na mensagem do servidor, o código do item com problema (ex.: "item freio é ok_nok: ...").
 * Só devolve códigos que existem no formulário do rascunho; sem acerto devolve undefined.
 */
export function problemItemCode(message: string | undefined | null, schema: TemplateSchema): { sectionIndex: number; itemCode: string } | undefined {
  if (!message) return undefined;
  const found: Array<{ sectionIndex: number; itemCode: string }> = [];
  schema.sections.forEach((section, sectionIndex) => {
    for (const item of section.items) found.push({ sectionIndex, itemCode: item.code });
  });
  // Códigos mais longos primeiro (evita "freio" casar dentro de "freio_mao").
  found.sort((a, b) => b.itemCode.length - a.itemCode.length);
  for (const candidate of found) {
    const pattern = new RegExp(`(?:^|[^\\w])${escapeRegExp(candidate.itemCode)}(?:[^\\w]|$)`);
    if (pattern.test(message)) return candidate;
  }
  return undefined;
}
