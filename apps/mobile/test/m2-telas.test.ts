import { describe, expect, it } from "vitest";

import {
  continuarRascunhos, countdownLabel, esperandoResumo, historicoDeEnviados, iniciais, pinDots, pinGuide, sanitizePin, savedWhenLabel,
  sincronizacaoLabel, totalEsperando,
} from "../src/features/conta/telas";

describe("PIN", () => {
  it("aceita só números, no máximo 6", () => {
    expect(sanitizePin("12a3-4 5678")).toBe("123456");
  });
  it("mostra pontos cheios na quantidade digitada", () => {
    expect(pinDots(2)).toEqual([true, true, false, false, false, false]);
    expect(pinDots(9).every(Boolean)).toBe(true);
    expect(pinDots(-1).some(Boolean)).toBe(false);
  });
  it("criação em dois passos diz o que falta", () => {
    expect(pinGuide(true, "12", "").missing).toContain("Passo 1");
    expect(pinGuide(true, "1234", "").missing).toContain("Passo 2");
    expect(pinGuide(true, "1234", "12").ready).toBe(false);
    expect(pinGuide(true, "1234", "99").missing).toContain("não confere");
    expect(pinGuide(true, "1234", "1234")).toMatchObject({ ready: true, missing: "" });
  });
  it("desbloqueio exige 4 números", () => {
    expect(pinGuide(false, "123", "").ready).toBe(false);
    expect(pinGuide(false, "1234", "").ready).toBe(true);
  });
  it("contagem regressiva em m:ss", () => {
    expect(countdownLabel(65_000)).toBe("1:05");
    expect(countdownLabel(1)).toBe("0:01");
    expect(countdownLabel(-5)).toBe("0:00");
  });
});

describe("rascunhos e histórico", () => {
  const now = new Date(2026, 10, 20, 15, 0);
  it("diz quando foi salvo", () => {
    expect(savedWhenLabel(new Date(2026, 10, 20, 14, 32), now)).toBe("hoje às 14:32");
    expect(savedWhenLabel(new Date(2026, 10, 19, 9, 5), now)).toBe("ontem às 09:05");
    expect(savedWhenLabel(new Date(2026, 10, 1, 9, 5), now)).toBe("01/11 às 09:05");
    expect(savedWhenLabel("lixo", now)).toBe("");
  });
  const drafts = [
    { id: "a", status: "draft" as const, updatedAt: "2026-11-18T10:00:00Z" },
    { id: "b", status: "synced" as const, updatedAt: "2026-11-17T10:00:00Z" },
    { id: "c", status: "in_progress" as const, updatedAt: "2026-11-19T10:00:00Z" },
    { id: "d", status: "rejected" as const, updatedAt: "2026-11-19T12:00:00Z" },
  ];
  it("separa o que continuar do que já foi enviado, do mais novo ao mais antigo", () => {
    expect(continuarRascunhos(drafts).map((d) => d.id)).toEqual(["c", "a"]);
    expect(historicoDeEnviados(drafts).map((d) => d.id)).toEqual(["d", "b"]);
  });
});

describe("envio e perfil", () => {
  it("resume a fila", () => {
    expect(esperandoResumo({ checklists: 0, photos: 0 })).toBe("");
    expect(esperandoResumo({ checklists: 1, photos: 3 })).toBe("1 checklist e 3 fotos");
    expect(totalEsperando({ checklists: 2, photos: 3 })).toBe(5);
  });
  it("frase da sincronização", () => {
    expect(sincronizacaoLabel({ checklists: 0, photos: 0 }, true)).toContain("Tudo enviado");
    expect(sincronizacaoLabel({ checklists: 2, photos: 0 }, true)).toBe("2 checklists esperando para enviar.");
    expect(sincronizacaoLabel({ checklists: 2, photos: 0 }, false)).toContain("voltar a internet");
  });
  it("iniciais", () => {
    expect(iniciais("Maria da Silva")).toBe("MS");
    expect(iniciais("Joao")).toBe("J");
    expect(iniciais("")).toBe("?");
  });
});
