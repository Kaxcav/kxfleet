import * as Location from "expo-location";

import type { FontesDePosicao } from "./posicao";

/** As duas fontes de posição do aparelho, ligadas ao expo-location (a regra fica em `posicao.ts`). */
export const fontesDePosicaoDoAparelho: FontesDePosicao = {
  atual: () => Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
  ultima: (maxAgeMs) => Location.getLastKnownPositionAsync({ maxAge: maxAgeMs }),
};
