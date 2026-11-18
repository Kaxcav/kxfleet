import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { footerNavigation, navigation } from "../../app/shell/navigation";
import { TRAININGS, trainingById } from "./registry";
import { menuTourId, TOUR } from "./tour-ids";

const ROUTER_SOURCE = readFileSync(fileURLToPath(new URL("../../app/router.tsx", import.meta.url)), "utf8");
const ROUTED_PATHS = new Set([...ROUTER_SOURCE.matchAll(/feature\("([^"]+)"/g)].map((match) => match[1]));

const KNOWN_TOUR_IDS = new Set<string>([
  ...Object.values(TOUR),
  ...[...navigation.flatMap((group) => group.items), ...footerNavigation].map((item) => menuTourId(item.to)),
]);

const FORBIDDEN_IN_TEXT = [/rabbot/i, /paridade/i, /requisito/i, /\bmotor\b/i, /\btenant\b/i, /\bNC\b/, /vistoria/i];

describe("registro de treinamentos", () => {
  it("tem treinamentos e o roteador foi lido", () => {
    expect(TRAININGS.length).toBeGreaterThanOrEqual(12);
    expect(ROUTED_PATHS.size).toBeGreaterThan(10);
  });

  it("ids de treinamento são únicos", () => {
    const ids = TRAININGS.map((training) => training.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("ids de passo são únicos dentro de cada treinamento", () => {
    for (const training of TRAININGS) {
      const ids = training.steps.map((step) => step.id);
      expect(new Set(ids).size, training.id).toBe(ids.length);
    }
  });

  it("toda tela registrada existe na lista de rotas", () => {
    for (const training of TRAININGS) {
      expect(ROUTED_PATHS.has(training.screen), `${training.id} -> ${training.screen}`).toBe(true);
    }
  });

  it("cada treinamento tem de 1 a 5 passos, versão inteira e textos preenchidos", () => {
    for (const training of TRAININGS) {
      expect(training.steps.length, training.id).toBeGreaterThanOrEqual(1);
      expect(training.steps.length, training.id).toBeLessThanOrEqual(5);
      expect(Number.isInteger(training.version) && training.version >= 1, training.id).toBe(true);
      expect(training.title.trim(), training.id).not.toBe("");
      expect(training.summary.trim(), training.id).not.toBe("");
      for (const step of training.steps) {
        expect(step.title.trim(), `${training.id}/${step.id}`).not.toBe("");
        expect(step.text.trim(), `${training.id}/${step.id}`).not.toBe("");
      }
    }
  });

  it("todo passo ancorado aponta por data-tour conhecido ou por seletor", () => {
    for (const training of TRAININGS) {
      for (const step of training.steps) {
        if (!step.anchor) continue;
        const { tour, selector } = step.anchor;
        expect(Boolean(tour) !== Boolean(selector), `${training.id}/${step.id}: use tour OU selector`).toBe(true);
        if (tour) expect(KNOWN_TOUR_IDS.has(tour), `${training.id}/${step.id}: data-tour "${tour}" desconhecido`).toBe(true);
      }
    }
  });

  it("o texto não cita a plataforma anterior pelo nome nem usa jargão de especificação", () => {
    for (const training of TRAININGS) {
      const texts = [training.title, training.summary, ...training.steps.flatMap((step) => [step.title, step.text])];
      for (const text of texts) {
        for (const pattern of FORBIDDEN_IN_TEXT) expect(text, `${training.id}: ${text}`).not.toMatch(pattern);
      }
    }
  });

  it("passos de tela principal dizem o que continua igual e o que mudou (primeiro passo ancorado no menu)", () => {
    for (const training of TRAININGS.filter((item) => item.id !== "boas-vindas")) {
      expect(training.steps[0]?.text.length, training.id).toBeGreaterThan(40);
    }
  });

  it("as telas exigidas têm treinamento", () => {
    const screens = new Set(TRAININGS.map((training) => training.screen));
    for (const screen of [
      "/", "/checklists", "/cadastros/templates", "/veiculos", "/nao-conformidades", "/alertas", "/indicadores",
      "/modulos/gestao-diaria", "/modulos/servicos", "/configuracoes", "/configuracoes/controle",
    ]) {
      expect(screens.has(screen), screen).toBe(true);
    }
    expect(trainingById("boas-vindas")?.screen).toBe("/");
    expect(trainingById("central-de-controle")?.adminOnly).toBe(true);
  });

  it("tela com item aberto informa de onde o Ver de novo parte", () => {
    for (const training of TRAININGS) {
      if (!training.screen.includes("$")) {
        expect(training.replayPath, training.id).toBeUndefined();
        continue;
      }
      expect(training.replayPath && ROUTED_PATHS.has(training.replayPath), `${training.id} precisa de replayPath em rota existente`).toBe(true);
    }
  });

  it("cobre o painel do checklist, o editor de formulário e a página Ajuda", () => {
    expect(trainingById("checklist-painel")?.screen).toBe("/checklists");
    expect(trainingById("editor-de-formulario")?.screen).toBe("/cadastros/templates/$id");
    expect(trainingById("ajuda")?.screen).toBe("/ajuda");
  });

  it("a boas-vindas vem antes do treinamento do Início", () => {
    const ids = TRAININGS.filter((training) => training.screen === "/").map((training) => training.id);
    expect(ids).toEqual(["boas-vindas", "inicio"]);
  });
});

describe("menuTourId", () => {
  it("gera o nome do ponto do menu a partir da rota", () => {
    expect(menuTourId("/")).toBe("menu-inicio");
    expect(menuTourId("/checklists")).toBe("menu-checklists");
    expect(menuTourId("/modulos/gestao-diaria")).toBe("menu-modulos-gestao-diaria");
  });
});
