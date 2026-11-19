import { describe, expect, it } from "vitest";
import {
  decideAutoStart, emptyProgress, isBalloonVisible, isBlockingOverlay, normalizePath, pageStateFromSignals, playableStepIds,
  screenMatches, trainingsForScreen, trainingStatus, withOptOut, withRecord, type AutoStartContext, type OverlayDescriptor,
} from "./rules";
import type { Training, TrainingProgress } from "./types";

const NOW = new Date("2026-01-10T12:00:00.000Z");

function training(overrides: Partial<Training> = {}): Training {
  return {
    id: "alertas", screen: "/alertas", version: 1, title: "Alertas", summary: "Resumo",
    steps: [{ id: "a", title: "A", text: "Texto A" }],
    ...overrides,
  };
}

function context(overrides: Partial<AutoStartContext> = {}): AutoStartContext {
  return {
    trainings: [training()],
    pathname: "/alertas",
    progress: emptyProgress(),
    companyEnabled: true,
    accessReady: true,
    isAdmin: false,
    pageState: "pronta",
    active: false,
    autoStartedThisVisit: false,
    dialogOpen: false,
    userTyping: false,
    screenEnabled: true,
    ...overrides,
  };
}

describe("trainingStatus", () => {
  it("é novo quando nunca foi visto", () => {
    expect(trainingStatus(training(), emptyProgress())).toBe("novo");
  });
  it.each(["iniciado", "concluido", "pulado"] as const)("devolve %s quando a versão é a atual", (outcome) => {
    const progress: TrainingProgress = { optOut: false, records: { alertas: { version: 1, outcome, at: "" } } };
    expect(trainingStatus(training(), progress)).toBe(outcome);
  });
  it("volta a ser novo quando a versão do texto subiu", () => {
    const progress: TrainingProgress = { optOut: false, records: { alertas: { version: 1, outcome: "concluido", at: "" } } };
    expect(trainingStatus(training({ version: 2 }), progress)).toBe("novo");
  });
});

describe("decideAutoStart", () => {
  it("abre na primeira visita", () => {
    const decision = decideAutoStart(context());
    expect(decision).toMatchObject({ start: true, reason: "ok" });
    expect(decision.training?.id).toBe("alertas");
  });

  it.each(["concluido", "pulado", "iniciado"] as const)("não reaparece depois de %s", (outcome) => {
    const progress = withRecord(emptyProgress(), training(), outcome, NOW);
    expect(decideAutoStart(context({ progress }))).toMatchObject({ start: false, reason: "sem-treinamento" });
  });

  it("versão nova volta a aparecer uma vez", () => {
    const old = withRecord(emptyProgress(), training(), "concluido", NOW);
    const v2 = training({ version: 2 });
    const first = decideAutoStart(context({ trainings: [v2], progress: old }));
    expect(first.start).toBe(true);
    const seen = withRecord(old, v2, "pulado", NOW);
    expect(decideAutoStart(context({ trainings: [v2], progress: seen })).start).toBe(false);
  });

  it("empresa desligou", () => {
    expect(decideAutoStart(context({ companyEnabled: false }))).toMatchObject({ start: false, reason: "empresa-desligou" });
  });

  it("espera a projeção de acesso carregar antes de decidir", () => {
    expect(decideAutoStart(context({ accessReady: false }))).toMatchObject({ start: false, reason: "acesso-carregando" });
  });

  it("usuário desligou para si", () => {
    const progress = withOptOut(emptyProgress(), true);
    expect(decideAutoStart(context({ progress }))).toMatchObject({ start: false, reason: "usuario-desligou" });
  });

  it("religar volta a abrir", () => {
    const progress = withOptOut(withOptOut(emptyProgress(), true), false);
    expect(decideAutoStart(context({ progress })).start).toBe(true);
  });

  it("não abre com a página carregando nem com erro", () => {
    expect(decideAutoStart(context({ pageState: "carregando" }))).toMatchObject({ start: false, reason: "pagina-carregando" });
    expect(decideAutoStart(context({ pageState: "erro" }))).toMatchObject({ start: false, reason: "pagina-com-erro" });
  });

  it("não abre por cima de diálogo nem enquanto a pessoa digita", () => {
    expect(decideAutoStart(context({ dialogOpen: true }))).toMatchObject({ start: false, reason: "dialogo-aberto" });
    expect(decideAutoStart(context({ userTyping: true }))).toMatchObject({ start: false, reason: "usuario-digitando" });
  });

  it("um treinamento por vez", () => {
    expect(decideAutoStart(context({ active: true }))).toMatchObject({ start: false, reason: "treinamento-ativo" });
    expect(decideAutoStart(context({ autoStartedThisVisit: true }))).toMatchObject({ start: false, reason: "ja-mostrado-nesta-visita" });
  });

  it("com dois treinamentos na mesma tela, abre o primeiro e depois o segundo em outra visita", () => {
    const welcome = training({ id: "boas-vindas", screen: "/" });
    const home = training({ id: "inicio", screen: "/" });
    const first = decideAutoStart(context({ trainings: [welcome, home], pathname: "/" }));
    expect(first.training?.id).toBe("boas-vindas");
    const progress = withRecord(emptyProgress(), welcome, "concluido", NOW);
    const second = decideAutoStart(context({ trainings: [welcome, home], pathname: "/", progress }));
    expect(second.training?.id).toBe("inicio");
  });

  it("treinamento de administrador só abre para administrador", () => {
    const admin = training({ id: "controle", screen: "/configuracoes/controle", adminOnly: true });
    const base = { trainings: [admin], pathname: "/configuracoes/controle" };
    expect(decideAutoStart(context({ ...base, isAdmin: false }))).toMatchObject({ start: false, reason: "sem-treinamento" });
    expect(decideAutoStart(context({ ...base, isAdmin: true })).start).toBe(true);
  });

  it("não abre em tela de outro caminho nem em tela desligada pela Central de controle", () => {
    expect(decideAutoStart(context({ pathname: "/indicadores" }))).toMatchObject({ start: false, reason: "sem-treinamento" });
    expect(decideAutoStart(context({ screenEnabled: false }))).toMatchObject({ start: false, reason: "tela-indisponivel" });
  });
});

describe("progresso", () => {
  it("withRecord grava versão e resultado e não rebaixa versão mais nova", () => {
    const v2 = withRecord(emptyProgress(), training({ version: 2 }), "concluido", NOW);
    expect(v2.records.alertas).toEqual({ version: 2, outcome: "concluido", at: NOW.toISOString() });
    expect(withRecord(v2, training({ version: 1 }), "pulado", NOW)).toBe(v2);
  });
  it("withOptOut não cria objeto novo sem mudança", () => {
    const progress = emptyProgress();
    expect(withOptOut(progress, false)).toBe(progress);
  });
});

describe("normalizePath e trainingsForScreen", () => {
  it("ignora barra final, busca e âncora", () => {
    expect(normalizePath("/alertas/")).toBe("/alertas");
    expect(normalizePath("/alertas?status=open")).toBe("/alertas");
    expect(normalizePath("/")).toBe("/");
  });
  it("filtra por tela", () => {
    expect(trainingsForScreen([training()], "/alertas/", false)).toHaveLength(1);
    expect(trainingsForScreen([training()], "/veiculos", false)).toHaveLength(0);
  });
});

describe("screenMatches", () => {
  it("rota fixa só bate com o mesmo endereço", () => {
    expect(screenMatches("/alertas", "/alertas")).toBe(true);
    expect(screenMatches("/alertas", "/alertas/")).toBe(true);
    expect(screenMatches("/alertas", "/alertas/regras")).toBe(false);
    expect(screenMatches("/", "/")).toBe(true);
    expect(screenMatches("/", "/alertas")).toBe(false);
  });
  it("segmento com $ vale para qualquer valor, mas não para vazio nem para endereço mais curto", () => {
    expect(screenMatches("/cadastros/templates/$id", "/cadastros/templates/abc-123")).toBe(true);
    expect(screenMatches("/cadastros/templates/$id", "/cadastros/templates")).toBe(false);
    expect(screenMatches("/cadastros/templates/$id", "/cadastros/templates/abc/extra")).toBe(false);
    expect(trainingsForScreen([training({ id: "editor", screen: "/cadastros/templates/$id" })], "/cadastros/templates/x", false)).toHaveLength(1);
  });
});

describe("pageStateFromSignals", () => {
  it("erro vence carregando", () => {
    expect(pageStateFromSignals({ hasHeading: false, loadingMarkers: 2, errorMarkers: 1 })).toBe("erro");
  });
  it("esqueleto ou falta de título = carregando", () => {
    expect(pageStateFromSignals({ hasHeading: true, loadingMarkers: 1, errorMarkers: 0 })).toBe("carregando");
    expect(pageStateFromSignals({ hasHeading: false, loadingMarkers: 0, errorMarkers: 0 })).toBe("carregando");
  });
  it("com título e sem esqueleto = pronta", () => {
    expect(pageStateFromSignals({ hasHeading: true, loadingMarkers: 0, errorMarkers: 0 })).toBe("pronta");
  });
});

describe("playableStepIds", () => {
  const steps = [
    { id: "a", anchored: true },
    { id: "b", anchored: true },
    { id: "c", anchored: false },
  ];
  it("pula os passos cuja âncora não está visível", () => {
    expect(playableStepIds(steps, (id) => id === "b")).toEqual(["b", "c"]);
  });
  it("não começa se nenhuma âncora está visível", () => {
    expect(playableStepIds(steps, () => false)).toEqual([]);
  });
  it("treinamento sem nenhuma âncora sempre pode começar", () => {
    expect(playableStepIds([{ id: "x", anchored: false }], () => false)).toEqual(["x"]);
  });
});

describe("isBlockingOverlay e isBalloonVisible", () => {
  const overlay = (overrides: Partial<OverlayDescriptor> = {}): OverlayDescriptor => ({
    insideBalloon: false,
    dataState: null,
    hidden: false,
    ariaHidden: false,
    isDialogTagOpen: false,
    displayNone: false,
    visibilityHidden: false,
    hasBox: true,
    ...overrides,
  });

  it("detecta diálogo Radix aberto já na inserção e para de bloquear assim que fecha", () => {
    expect(isBlockingOverlay(overlay({ dataState: "open", hasBox: false }))).toBe(true);
    expect(isBlockingOverlay(overlay({ dataState: "closed", hasBox: true }))).toBe(false);
  });

  it("detecta elemento <dialog open> nativo e diálogo comum visível", () => {
    expect(isBlockingOverlay(overlay({ isDialogTagOpen: true, hasBox: false }))).toBe(true);
    expect(isBlockingOverlay(overlay({ hasBox: true }))).toBe(true);
    expect(isBlockingOverlay(overlay({ hasBox: false }))).toBe(false);
  });

  it("ignora o próprio balão e elementos escondidos", () => {
    expect(isBlockingOverlay(overlay({ insideBalloon: true, dataState: "open" }))).toBe(false);
    expect(isBlockingOverlay(overlay({ hidden: true, dataState: "open" }))).toBe(false);
    expect(isBlockingOverlay(overlay({ ariaHidden: true, dataState: "open" }))).toBe(false);
    expect(isBlockingOverlay(overlay({ displayNone: true, dataState: "open" }))).toBe(false);
    expect(isBlockingOverlay(overlay({ visibilityHidden: true, dataState: "open" }))).toBe(false);
  });

  it("esconde o balão enquanto pausado por diálogo e volta quando o diálogo fecha", () => {
    expect(isBalloonVisible({ active: true, hasStep: true, paused: false })).toBe(true);
    expect(isBalloonVisible({ active: true, hasStep: true, paused: true })).toBe(false);
    expect(isBalloonVisible({ active: false, hasStep: true, paused: false })).toBe(false);
    expect(isBalloonVisible({ active: true, hasStep: false, paused: false })).toBe(false);
  });
});
