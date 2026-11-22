import type { LocationObject } from "expo-location";

/** Mensagem única quando o aparelho não dá posição nenhuma (início e fim do checklist). */
export const LOCALIZACAO_INDISPONIVEL = "Não conseguimos pegar a sua localização. Ative o GPS do celular e tente de novo.";

/** Idade máxima da última posição conhecida aceita no lugar da atual. */
export const ULTIMA_POSICAO_MAX_IDADE_MS = 10 * 60 * 1000;

export type FontesDePosicao = {
  /** Posição atual do GPS; falha quando o GPS não responde (local fechado, GPS recém-ligado). */
  atual: () => Promise<LocationObject>;
  /** Última posição que o aparelho guardou, se não for mais velha que `maxAgeMs`; `null` se não houver. */
  ultima: (maxAgeMs: number) => Promise<LocationObject | null>;
};

/**
 * Posição para o início ou o fim do checklist: a atual; se o GPS não responder, a última conhecida dos
 * últimos 10 minutos. Sem nenhuma das duas, falha com a mensagem em português (antes aparecia o texto em
 * inglês do Expo, "Current location is unavailable...").
 */
export async function posicaoAtualOuUltima(fontes: FontesDePosicao): Promise<LocationObject> {
  try {
    return await fontes.atual();
  } catch {
    const ultima = await fontes.ultima(ULTIMA_POSICAO_MAX_IDADE_MS).catch(() => null);
    if (ultima) return ultima;
    throw new Error(LOCALIZACAO_INDISPONIVEL);
  }
}
