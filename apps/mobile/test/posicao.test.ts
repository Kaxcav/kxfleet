import type { LocationObject } from "expo-location";
import { describe, expect, it, vi } from "vitest";

import { LOCALIZACAO_INDISPONIVEL, posicaoAtualOuUltima, ULTIMA_POSICAO_MAX_IDADE_MS } from "../src/features/vistoria/posicao";

const ponto = (lat: number, lng: number): LocationObject => ({
  coords: { latitude: lat, longitude: lng, altitude: null, accuracy: 20, altitudeAccuracy: null, heading: null, speed: null },
  timestamp: 0,
});

describe("posicaoAtualOuUltima", () => {
  it("usa a posição atual quando o GPS responde, sem consultar a última", async () => {
    const ultima = vi.fn(async () => ponto(1, 1));
    const p = await posicaoAtualOuUltima({ atual: async () => ponto(-25.43, -49.27), ultima });
    expect(p.coords.latitude).toBe(-25.43);
    expect(ultima).not.toHaveBeenCalled();
  });

  it("usa a última posição conhecida dos últimos 10 minutos quando o GPS não responde", async () => {
    const ultima = vi.fn(async () => ponto(-25.5, -49.3));
    const p = await posicaoAtualOuUltima({
      atual: async () => { throw new Error("Current location is unavailable. Make sure that location services are enabled"); },
      ultima,
    });
    expect(p.coords.longitude).toBe(-49.3);
    expect(ultima).toHaveBeenCalledWith(ULTIMA_POSICAO_MAX_IDADE_MS);
    expect(ULTIMA_POSICAO_MAX_IDADE_MS).toBe(600_000);
  });

  it("sem posição nenhuma, falha com a mensagem em português, nunca a do Expo em inglês", async () => {
    const semGps = { atual: async () => { throw new Error("Current location is unavailable. Make sure that location services are enabled"); } };
    await expect(posicaoAtualOuUltima({ ...semGps, ultima: async () => null })).rejects.toThrow(LOCALIZACAO_INDISPONIVEL);
    await expect(posicaoAtualOuUltima({ ...semGps, ultima: async () => { throw new Error("location off"); } })).rejects.toThrow(LOCALIZACAO_INDISPONIVEL);
    expect(LOCALIZACAO_INDISPONIVEL).not.toMatch(/location|unavailable/i);
  });
});
