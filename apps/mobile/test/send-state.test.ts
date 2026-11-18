import { describe, expect, it } from "vitest";

import { describeSend, rejectedLabel, type SendInput } from "../src/features/envio/sendState";
import { contarChecklists, contarFotos, plural } from "../src/ui/textos";

const base: SendInput = { waiting: 0, photos: 0, rejected: 0, syncing: false, online: true };

describe("plural e contagens", () => {
  it("usa singular só para 1", () => {
    expect(plural(0, "checklist", "checklists")).toBe("0 checklists");
    expect(plural(1, "checklist", "checklists")).toBe("1 checklist");
    expect(plural(2, "checklist", "checklists")).toBe("2 checklists");
    expect(contarChecklists(1)).toBe("1 checklist");
    expect(contarFotos(1)).toBe("1 foto");
    expect(contarFotos(5)).toBe("5 fotos");
  });
});

describe("estado do envio a partir da fila", () => {
  it("fila vazia: Tudo enviado", () => {
    expect(describeSend(base)).toMatchObject({ kind: "all_sent", headline: "Tudo enviado", tone: "ok" });
  });

  it("checklists esperando: plural correto e o que fazer", () => {
    expect(describeSend({ ...base, waiting: 1 }).headline).toBe("1 checklist esperando para enviar");
    expect(describeSend({ ...base, waiting: 2 }).headline).toBe("2 checklists esperando para enviar");
    expect(describeSend({ ...base, waiting: 2, online: false }).help).toBe("Eles saem sozinhos quando o celular tiver internet.");
    expect(describeSend({ ...base, waiting: 2 }).help).toContain("Enviar agora");
  });

  it("só fotos esperando", () => {
    expect(describeSend({ ...base, photos: 1 })).toMatchObject({ kind: "photos", headline: "1 foto esperando para enviar", tone: "warn" });
    expect(describeSend({ ...base, photos: 3 }).headline).toBe("3 fotos esperando para enviar");
  });

  it("enviando só aparece quando há algo para enviar", () => {
    expect(describeSend({ ...base, waiting: 2, syncing: true })).toMatchObject({ kind: "sending", headline: "Enviando…" });
    expect(describeSend({ ...base, photos: 1, syncing: true }).kind).toBe("sending");
    // Atualização de dados em segundo plano com a fila vazia não vira "Enviando…".
    expect(describeSend({ ...base, syncing: true }).kind).toBe("all_sent");
  });

  it("recusados: texto pedido e plural", () => {
    expect(rejectedLabel(1)).toBe("1 checklist recusado — toque para corrigir");
    expect(rejectedLabel(3)).toBe("3 checklists recusados — toque para corrigir");
    expect(describeSend({ ...base, rejected: 1 })).toMatchObject({ kind: "rejected", headline: "1 checklist recusado — toque para corrigir", tone: "fail" });
  });

  it("recusado convive com a fila: a fila é a manchete e a linha dos recusados continua visível", () => {
    const state = describeSend({ ...base, waiting: 2, rejected: 1 });
    expect(state.kind).toBe("waiting");
    expect(state.rejectedLine).toBe("1 checklist recusado — toque para corrigir");
    expect(describeSend({ ...base, waiting: 1, rejected: 2, syncing: true }).rejectedLine).toBe("2 checklists recusados — toque para corrigir");
  });

  it("todas as combinações da fila respeitam a prioridade e nunca dizem 'Tudo enviado' com algo pendente", () => {
    const counts = [0, 1, 2, 7];
    for (const waiting of counts) for (const photos of counts) for (const rejected of counts) {
      for (const syncing of [false, true]) for (const online of [false, true]) {
        const state = describeSend({ waiting, photos, rejected, syncing, online });
        const pending = waiting > 0 || photos > 0;
        const expected = pending && syncing ? "sending"
          : waiting > 0 ? "waiting"
            : photos > 0 ? "photos"
              : rejected > 0 ? "rejected" : "all_sent";
        expect(state.kind).toBe(expected);
        if (pending || rejected > 0) expect(state.headline).not.toBe("Tudo enviado");
        expect(state.rejectedLine !== undefined).toBe(rejected > 0);
        if (expected === "waiting") expect(state.headline).toBe(`${plural(waiting, "checklist", "checklists")} esperando para enviar`);
        if (expected === "photos") expect(state.headline).toBe(`${plural(photos, "foto", "fotos")} esperando para enviar`);
      }
    }
  });

  it("valores negativos viram zero", () => {
    expect(describeSend({ ...base, waiting: -3, photos: -1, rejected: -2 }).kind).toBe("all_sent");
  });
});
