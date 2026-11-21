import { describe, expect, it } from "vitest";
import {
  answerNumber, bucketForPeriod, buildChecklistSearch, buildListQuery, buildResponsibleOptions, buildSeriesQuery,
  canAnonymizeChecklistResponder, canConfirmChecklistResponderAnonymize, canUseSeriesTotal, checklistPaginationInfo,
  clearChecklistSearch, cursorRangeLabel, defaultPeriod, encodeLinkResponder, isContradictoryChecklistFilter,
  isQuestionFilterActive, matchesLinkResponder, orMissing, parseChecklistSearch, parseResponsibleFilter, periodDays,
  questionOptions, responsibleOf, SERIES_LINK_RESPONDER_NOTICE, seriesFilterNotice, seriesLabel, shortCode, sumSeriesTotal,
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
  it("passa todos os filtros da tabela aceitos por /checklists/series", () => {
    expect(
      buildSeriesQuery(
        {
          unitId: "u1",
          templateId: "t1",
          vehicleId: "v1",
          inspectorUserId: "i1",
          result: "rejected",
          attention: true,
          origin: "app",
          question: { itemCode: "freio", mode: "contains", text: " gasto " },
        },
        period,
        "America/Sao_Paulo",
        "week",
      ),
    ).toEqual({
      unit_id: "u1",
      template_id: "t1",
      vehicle_id: "v1",
      inspector_user_id: "i1",
      result: "rejected",
      attention: true,
      origin: "app",
      item_code: "freio",
      answer_contains: "gasto",
      answer_not_contains: undefined,
      from: "2026-11-01T03:00:00.000Z",
      to: "2026-12-01T03:00:00.000Z",
      bucket: "week",
    });
  });

  it("suporta modo 'não contém', exige formulário na questão e ignora linkResponder na série", () => {
    expect(
      buildSeriesQuery(
        {
          templateId: "t1",
          question: { itemCode: "freio", mode: "not_contains", text: " ok " },
          linkResponder: "Marcos Antunes",
          inspectorUserId: "ignorado-quando-link",
        },
        period,
        "America/Sao_Paulo",
        "day",
      ),
    ).toEqual({
      unit_id: undefined,
      template_id: "t1",
      vehicle_id: undefined,
      inspector_user_id: undefined,
      result: undefined,
      attention: undefined,
      origin: undefined,
      item_code: "freio",
      answer_contains: undefined,
      answer_not_contains: "ok",
      from: "2026-11-01T03:00:00.000Z",
      to: "2026-12-01T03:00:00.000Z",
      bucket: "day",
    });

    expect(
      buildSeriesQuery(
        { question: { itemCode: "freio", mode: "contains", text: "gasto" } },
        period,
        "America/Sao_Paulo",
        "month",
      ).item_code,
    ).toBeUndefined();
  });

  it("mostra aviso discreto somente quando linkResponder está ativo", () => {
    expect(seriesFilterNotice({})).toBeUndefined();
    expect(seriesFilterNotice({ inspectorUserId: "u1", origin: "link" })).toBeUndefined();
    expect(seriesFilterNotice({ linkResponder: "Marcos Antunes" })).toBe(
      "O gráfico não considera o filtro de quem respondeu pelo link.",
    );
    expect(SERIES_LINK_RESPONDER_NOTICE).toBe("O gráfico não considera o filtro de quem respondeu pelo link.");
  });
});

describe("paginação por cursor, total e utilitários", () => {
  it("mostra o intervalo sem total em cursorRangeLabel", () => {
    expect(cursorRangeLabel(0, 20)).toBe("Exibindo 1 - 20");
    expect(cursorRangeLabel(40, 7)).toBe("Exibindo 41 - 47");
    expect(cursorRangeLabel(0, 0)).toBe("Exibindo 0");
  });
  it("mostra total exato e Página X de Y quando conhecido ou na última página", () => {
    expect(checklistPaginationInfo({ page: 1, pageSize: 20, before: 0, shown: 20, hasNext: true, exactTotal: 303 })).toEqual({
      rangeText: "Exibindo 1 - 20 de 303",
      pageText: "Página 1 de 16",
      totalKnown: true,
      total: 303,
      totalPages: 16,
    });
    expect(checklistPaginationInfo({ page: 2, pageSize: 20, before: 20, shown: 7, hasNext: false })).toEqual({
      rangeText: "Exibindo 21 - 27 de 27",
      pageText: "Página 2 de 2",
      totalKnown: true,
      total: 27,
      totalPages: 2,
    });
  });
  it("mostra 'mais de N' e página atual quando há mais páginas sem total do servidor", () => {
    expect(checklistPaginationInfo({ page: 2, pageSize: 20, before: 20, shown: 20, hasNext: true })).toEqual({
      rangeText: "Exibindo 21 - 40 de mais de 40",
      pageText: "Página 2",
      totalKnown: false,
    });
  });
  it("soma total da série somente quando não há filtro exclusivo da tela (linkResponder)", () => {
    expect(
      canUseSeriesTotal({
        unitId: "u1",
        templateId: "t1",
        vehicleId: "v1",
        inspectorUserId: "i1",
        result: "approved",
        origin: "link",
        attention: true,
        question: { itemCode: "freio", mode: "contains", text: "ok" },
      }),
    ).toBe(true);
    expect(canUseSeriesTotal({ linkResponder: "Marcos" })).toBe(false);
    const points = [{ count: 10, nok_count: 2 }, { count: 5, nok_count: 1 }];
    expect(sumSeriesTotal(points, false)).toBe(15);
    expect(sumSeriesTotal(points, true)).toBe(3);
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

describe("origem do checklist e filtro de responsável pelo link", () => {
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
  it("inclui quem respondeu pelo link como '<Nome> (pelo link)' sem duplicar e filtra na tela", () => {
    const options = buildResponsibleOptions(
      [{ id: "u1", name: "Ana Silva" }],
      [
        { origin: "link", responder_name: "Marcos Antunes" },
        { origin: "link", responder_name: "marcos  antunes " },
        { origin: "link", responder_name: "Testador QA" },
        { origin: "app", responder_name: "Ignorado" },
      ],
    );
    expect(options).toEqual([
      { value: "u1", label: "Ana Silva" },
      { value: "link:Marcos Antunes", label: "Marcos Antunes (pelo link)" },
      { value: "link:Testador QA", label: "Testador QA (pelo link)" },
    ]);
    expect(parseResponsibleFilter(encodeLinkResponder("Marcos Antunes"))).toEqual({ linkResponder: "Marcos Antunes" });
    expect(parseResponsibleFilter("u1")).toEqual({ inspectorUserId: "u1" });
    expect(matchesLinkResponder({ origin: "link", responder_name: "Marcos Antunes" }, "marcos antunes")).toBe(true);
    expect(matchesLinkResponder({ origin: "app", responder_name: "Marcos Antunes" }, "Marcos Antunes")).toBe(false);
    expect(buildListQuery({ linkResponder: "Marcos Antunes" }, period, "America/Sao_Paulo", 20)).toMatchObject({
      origin: "link",
      inspector_user_id: undefined,
    });
    expect(isContradictoryChecklistFilter({ linkResponder: "Marcos Antunes", origin: "app" })).toBe(true);
  });

  it("só mostra Anonimizar quem respondeu em checklist por link para administrador e exige digitar o nome", () => {
    expect(
      canAnonymizeChecklistResponder({
        isAdmin: true,
        origin: "link",
        responderName: "Marcos Antunes",
      }),
    ).toBe(true);
    expect(
      canAnonymizeChecklistResponder({
        isAdmin: false,
        origin: "link",
        responderName: "Marcos Antunes",
      }),
    ).toBe(false);
    expect(
      canAnonymizeChecklistResponder({
        isAdmin: true,
        origin: "app",
        responderName: "Marcos Antunes",
      }),
    ).toBe(false);
    expect(
      canAnonymizeChecklistResponder({
        isAdmin: true,
        origin: "link",
        responderName: "Pessoa anonimizada 1122AABB",
      }),
    ).toBe(false);

    expect(canConfirmChecklistResponderAnonymize("Marcos Antunes", "Marcos Antunes")).toBe(true);
    expect(canConfirmChecklistResponderAnonymize("  marcos antunes ", "Marcos Antunes")).toBe(true);
    expect(canConfirmChecklistResponderAnonymize("Outro Nome", "Marcos Antunes")).toBe(false);
    expect(canConfirmChecklistResponderAnonymize("Marcos Antunes", "Marcos Antunes", true)).toBe(false);
  });
});

describe("endereço (URL) dos filtros de checklists", () => {
  it("grava e restaura todos os filtros pela URL", () => {
    const built = buildChecklistSearch(
      { tenant: "t1", unit: "u1", period: "30d" },
      {
        responsible: "link:Marcos Antunes",
        result: "approved_with_restrictions",
        templateId: "tpl-1",
        attention: true,
        origin: "link",
        question: { itemCode: "freio", mode: "not_contains", text: "gasto" },
        pageSize: 50,
      },
    );
    expect(built).toMatchObject({ formulario: "tpl-1", origem: "link", questao: "freio", modo: "not_contains", texto: "gasto", linhas: "50" });
    expect(parseChecklistSearch(built)).toEqual({
      responsible: "link:Marcos Antunes",
      result: "approved_with_restrictions",
      templateId: "tpl-1",
      attention: true,
      origin: "link",
      question: { itemCode: "freio", mode: "not_contains", text: "gasto" },
      pageSize: 50,
    });
  });

  it("lê parâmetros diretos (?formulario=...&origem=...) e ignora a busca livre de outras telas", () => {
    expect(parseChecklistSearch({ formulario: "tpl-2", origem: "app", linhas: "100" })).toMatchObject({
      templateId: "tpl-2",
      origin: "app",
      pageSize: 100,
    });
    expect(parseChecklistSearch({ q: "ABC1D23", attention: "overdue" })).toEqual({
      responsible: undefined,
      result: undefined,
      templateId: undefined,
      attention: false,
      origin: undefined,
      question: undefined,
      pageSize: 20,
    });
    expect(clearChecklistSearch({ tenant: "t1", unit: "u1", period: "30d", result: "rejected", formulario: "tpl-1" }, 50)).toEqual({
      tenant: "t1",
      unit: "u1",
      period: "30d",
      from: undefined,
      to: undefined,
      tour: undefined,
      linhas: "50",
    });
  });
});
