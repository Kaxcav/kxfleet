import { describe, expect, it } from "vitest";

import { applicableTemplates, assetKindsFilter, canStartTemplate, planStart, windowsForDay, type StartTemplate } from "../src/features/vistoria/startRules";
import type { TemplateSettings } from "../src/types";

const template = (id: string, settings?: TemplateSettings): StartTemplate => ({ id, name: id, schema: { sections: [], ...(settings ? { settings } : {}) } });
const tractor = { kind: "tractor" as const };
const trailer = { kind: "trailer" as const };

// 2026-06-15 é segunda-feira.
const monday = (hours: number, minutes = 0) => new Date(2026, 5, 15, hours, minutes);

describe("asset_kinds", () => {
  it("valores desconhecidos não filtram; conhecidos filtram", () => {
    expect(assetKindsFilter(undefined)).toEqual([]);
    expect(assetKindsFilter({ asset_kinds: ["Cavalo Mecânico", "barco"] })).toEqual([]);
    expect(assetKindsFilter({ asset_kinds: ["Truck", "cavalo"] })).toEqual(["truck"]);
    expect(applicableTemplates([template("a", { asset_kinds: ["truck"] }), template("b")], [tractor]).map((t) => t.id)).toEqual(["b"]);
    expect(applicableTemplates([template("a", { asset_kinds: ["truck", "tractor"] })], [tractor])).toHaveLength(1);
  });

  it("serve se algum dos veículos (cavalo ou carreta) coincide", () => {
    const onlyTrailer = template("c", { asset_kinds: ["trailer"] });
    expect(applicableTemplates([onlyTrailer], [tractor])).toHaveLength(0);
    expect(applicableTemplates([onlyTrailer], [tractor, trailer])).toHaveLength(1);
  });
});

describe("planStart (escolha do formulário)", () => {
  it("sem templates e sem aplicáveis", () => {
    expect(planStart([], [tractor])).toEqual({ kind: "none", reason: "no_templates" });
    expect(planStart([template("a", { asset_kinds: ["van"] })], [tractor])).toEqual({ kind: "none", reason: "no_match" });
  });

  it("um só segue direto; vários pedem escolha", () => {
    expect(planStart([template("a")], [tractor]).kind).toBe("single");
    expect(planStart([template("a"), template("b", { asset_kinds: ["van"] })], [tractor]).kind).toBe("single");
    const plan = planStart([template("a"), template("b")], [tractor]);
    expect(plan.kind).toBe("choose");
    if (plan.kind === "choose") expect(plan.templates.map((t) => t.id)).toEqual(["a", "b"]);
  });
});

describe("canStartTemplate", () => {
  it("template antigo sem settings sempre inicia", () => {
    expect(canStartTemplate(undefined, { online: false, now: monday(3) })).toEqual({ allowed: true });
    expect(canStartTemplate({}, { online: false, now: monday(3) })).toEqual({ allowed: true });
  });

  it("only_online bloqueia offline com mensagem", () => {
    const blocked = canStartTemplate({ only_online: true }, { online: false, now: monday(10) });
    expect(blocked).toMatchObject({ allowed: false, reason: "offline" });
    expect(blocked.allowed ? "" : blocked.message).toContain("conexão");
    expect(canStartTemplate({ only_online: true }, { online: true, now: monday(10) })).toEqual({ allowed: true });
    expect(canStartTemplate({ only_online: false }, { online: false, now: monday(10) })).toEqual({ allowed: true });
  });

  const periods = [
    { week_day: "monday", hours: [{ from: "08:00", to: "12:00" }, { from: "14:00", to: "18:00" }] },
    { week_day: "tuesday", hours: [{ from: "00:00", to: "23:59" }] },
  ];
  const settings: TemplateSettings = { time_restriction_enabled: true, time_periods: periods };

  it("dentro e fora das janelas (hora local, limites inclusivos)", () => {
    expect(canStartTemplate(settings, { online: true, now: monday(8) })).toEqual({ allowed: true });
    expect(canStartTemplate(settings, { online: true, now: monday(12) })).toEqual({ allowed: true });
    expect(canStartTemplate(settings, { online: true, now: monday(18) })).toEqual({ allowed: true });
    expect(canStartTemplate(settings, { online: true, now: monday(7, 59) }).allowed).toBe(false);
    expect(canStartTemplate(settings, { online: true, now: monday(13) }).allowed).toBe(false);
    expect(canStartTemplate(settings, { online: true, now: monday(18, 1) }).allowed).toBe(false);
  });

  it("a mensagem lista as janelas do dia; dia sem janela diz que não há horário", () => {
    const outside = canStartTemplate(settings, { online: true, now: monday(13) });
    expect(outside).toMatchObject({ allowed: false, reason: "outside_hours", windows: [{ from: "08:00", to: "12:00" }, { from: "14:00", to: "18:00" }] });
    expect(outside.allowed ? "" : outside.message).toContain("08:00 às 12:00 e 14:00 às 18:00");
    const wednesday = canStartTemplate(settings, { online: true, now: new Date(2026, 5, 17, 10) });
    expect(wednesday.allowed ? "" : wednesday.message).toContain("não há horário permitido");
  });

  it("restrição desligada ou sem janelas não bloqueia; offline vence o horário", () => {
    expect(canStartTemplate({ time_restriction_enabled: false, time_periods: periods }, { online: true, now: monday(3) })).toEqual({ allowed: true });
    expect(canStartTemplate({ time_restriction_enabled: true, time_periods: [] }, { online: true, now: monday(3) })).toEqual({ allowed: true });
    expect(canStartTemplate({ ...settings, only_online: true }, { online: false, now: monday(10) })).toMatchObject({ reason: "offline" });
  });

  it("windowsForDay ordena por início", () => {
    const windows = windowsForDay([{ week_day: "monday", hours: [{ from: "14:00", to: "18:00" }, { from: "08:00", to: "12:00" }] }], monday(9));
    expect(windows.map((w) => w.from)).toEqual(["08:00", "14:00"]);
  });
});
