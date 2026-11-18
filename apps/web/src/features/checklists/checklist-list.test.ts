import { describe, expect, it } from "vitest";
import {
  answerNumber, bucketForPeriod, buildListQuery, buildSeriesQuery, cursorRangeLabel, defaultPeriod, isQuestionFilterActive,
  orMissing, periodDays, responsibleOf, questionOptions, seriesLabel, shortCode,
} from "./checklist-list";
import type { EditableSchema } from "../cadastros/template-editor/types";

const period = { from: "2026-11-01", to: "2026-11-30" };

describe("shortCode", () => {
  it("usa os 8 últimos caracteres em maiúsculas", () => {
    expect(shortCode("0192f3aa-1b2c-7d4e-8f90-abcdef123456")).toBe("EF123456");
  });
  it("é estável e devolve -- sem id", () => {
    expect(shortCode("a-b-c-d-e-f-g-h-i-j")).toBe("CDEFGHIJ");
    expect(shortCode(undefined)).toBe("--");
  });
});

describe("agrupamento do gráfico", () => {
  it("conta os dias do período de forma inclusiva", () => {
    expect(periodDays("2026-11-01", "2026-11-01")).toBe(1);
    expect(periodDays("2026-11-01", "2026-11-30")).toBe(30);
  });
  it("diário abaixo de 14 dias, semanal abaixo de 60, mensal acima", () => {
    expect(bucketForPeriod("2026-11-01", "2026-11-13")).toBe("day");
    expect(bucketForPeriod("2026-11-01", "2026-11-14")).toBe("week");
    expect(bucketForPeriod("2026-10-01", "2026-11-28")).toBe("week");
    expect(bucketForPeriod("2026-09-01", "2026-11-30")).toBe("month");
  });
  it("rotula dia/semana como dd/MM e mês como Mmm/aa", () => {
    expect(seriesLabel("2026-11-18T03:00:00.000Z", "day")).toBe("18/11");
    expect(seriesLabel("2026-11-01T03:00:00.000Z", "month")).toBe("Nov/26");
  });
});

describe("período padrão", () => {
  it("são os últimos 30 dias", () => {
    expect(defaultPeriod("2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
  });
});

describe("buildListQuery", () => {
  it("monta período, página e ignora filtros vazios", () => {
    const query = buildListQuery({}, period, "America/Sao_Paulo", 20);
    expect(query.limit).toBe(20);
    expect(query.from).toBe("2026-11-01T03:00:00.000Z");
    expect(query.to).toBe("2026-12-01T03:00:00.000Z");
    expect(query.template_id).toBeUndefined();
    expect(query.attention).toBeUndefined();
    expect(query.item_code).toBeUndefined();
  });
  it("manda a questão só com formulário, questão e texto", () => {
    const question = { itemCode: "freio", mode: "contains" as const, text: " gasto " };
    expect(buildListQuery({ question }, period, "America/Sao_Paulo", 20).item_code).toBeUndefined();
    const withTemplate = buildListQuery({ templateId: "t1", question }, period, "America/Sao_Paulo", 50, "cur");
    expect(withTemplate).toMatchObject({ template_id: "t1", item_code: "freio", answer_contains: "gasto", cursor: "cur", limit: 50 });
    expect(withTemplate.answer_not_contains).toBeUndefined();
  });
  it("Não contém usa o parâmetro próprio", () => {
    const query = buildListQuery({ templateId: "t1", question: { itemCode: "freio", mode: "not_contains", text: "ok" }, attention: true }, period, "America/Sao_Paulo", 20);
    expect(query.answer_not_contains).toBe("ok");
    expect(query.answer_contains).toBeUndefined();
    expect(query.attention).toBe(true);
  });
  it("só considera ativa a questão completa", () => {
    expect(isQuestionFilterActive({ itemCode: "a", mode: "contains", text: "  " })).toBe(false);
    expect(isQuestionFilterActive(undefined)).toBe(false);
  });
});

describe("buildSeriesQuery", () => {
  it("leva formulário, filial e o agrupamento escolhido", () => {
    expect(buildSeriesQuery({ unitId: "u1", templateId: "t1", result: "rejected" }, period, "America/Sao_Paulo", "week")).toEqual({
      unit_id: "u1", template_id: "t1", from: "2026-11-01T03:00:00.000Z", to: "2026-12-01T03:00:00.000Z", bucket: "week",
    });
  });
});

describe("paginação por cursor e utilitários", () => {
  it("mostra o intervalo sem total", () => {
    expect(cursorRangeLabel(0, 20)).toBe("Exibindo 1 - 20");
    expect(cursorRangeLabel(40, 7)).toBe("Exibindo 41 - 47");
    expect(cursorRangeLabel(0, 0)).toBe("Exibindo 0");
  });
  it("numera respostas com dois dígitos", () => {
    expect(answerNumber(0)).toBe("01");
    expect(answerNumber(11)).toBe("12");
  });
  it("usa -- para valor ausente", () => {
    expect(orMissing(undefined)).toBe("--");
    expect(orMissing("")).toBe("--");
    expect(orMissing("Rua A")).toBe("Rua A");
  });
});

describe("questionOptions", () => {
  const schema = { sections: [{ code: "s", label: "S", items: [
    { code: "freio", label: "Freio de serviço", type: "ok_nok" },
    { code: "foto", label: "Foto", type: "photo" },
    { code: "obs", label: "", type: "text" },
    { code: "cpf", label: "CPF", type: "text", confidential: true },
  ] }] } as unknown as EditableSchema;
  it("lista só questões filtráveis (sem mídia nem sigilosas) na ordem do formulário", () => {
    expect(questionOptions(schema)).toEqual([{ code: "freio", label: "Freio de serviço" }, { code: "obs", label: "obs" }]);
    expect(questionOptions(undefined)).toEqual([]);
  });
});

describe("origem do checklist", () => {
  it("envia origin só quando escolhida", () => {
    expect(buildListQuery({}, period, "America/Sao_Paulo", 20).origin).toBeUndefined();
    expect(buildListQuery({ origin: "link" }, period, "America/Sao_Paulo", 20).origin).toBe("link");
  });
  it("mostra quem respondeu por link, com selo", () => {
    expect(responsibleOf({ origin: "link", responder_name: "João da Oficina" })).toEqual({ name: "João da Oficina", viaLink: true });
    expect(responsibleOf({ origin: "link" })).toEqual({ name: "--", viaLink: true });
  });
  it("sem os campos novos, comporta-se como antes", () => {
    expect(responsibleOf({ inspector_name: "Maria" })).toEqual({ name: "Maria", viaLink: false });
    expect(responsibleOf({ origin: "app", inspector_name: "Maria" })).toEqual({ name: "Maria", viaLink: false });
    expect(responsibleOf({})).toEqual({ name: "--", viaLink: false });
  });
});
