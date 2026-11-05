import { describe, expect, it } from "vitest";
import { addCalendarDays, calendarDate, dateTimeEnd, dateTimeStart, periodDates } from "./api";

describe("calendário e limites por timezone", () => {
  it("usa o dia civil da unidade perto da meia-noite UTC", () => {
    const instant = new Date("2026-11-06T02:00:00.000Z");
    expect(calendarDate(instant, "America/Sao_Paulo")).toBe("2026-11-05");
    expect(calendarDate(instant, "America/New_York")).toBe("2026-11-05");
    expect(periodDates("today", undefined, undefined, "America/Sao_Paulo", instant)).toEqual({ from: "2026-11-05", to: "2026-11-05" });
    expect(periodDates("7d", undefined, undefined, "America/New_York", instant)).toEqual({ from: "2026-10-30", to: "2026-11-05" });
  });

  it("converte início inclusivo e próximo dia exclusivo de São Paulo", () => {
    expect(dateTimeStart("2026-11-05", "America/Sao_Paulo")).toBe("2026-11-05T03:00:00.000Z");
    expect(dateTimeEnd("2026-11-05", "America/Sao_Paulo")).toBe("2026-11-06T03:00:00.000Z");
  });

  it("preserva a hora civil durante transições DST", () => {
    expect(dateTimeStart("2026-03-08", "America/New_York")).toBe("2026-03-08T05:00:00.000Z");
    expect(dateTimeEnd("2026-03-08", "America/New_York")).toBe("2026-03-09T04:00:00.000Z");
    expect(dateTimeStart("2026-11-01", "America/New_York")).toBe("2026-11-01T04:00:00.000Z");
    expect(dateTimeEnd("2026-11-01", "America/New_York")).toBe("2026-11-02T05:00:00.000Z");
  });

  it("calcula mês e intervalos sem mutar a data base", () => {
    const instant = new Date("2026-11-20T15:00:00.000Z");
    expect(periodDates("month", undefined, undefined, "America/Sao_Paulo", instant)).toEqual({ from: "2026-11-01", to: "2026-11-20" });
    expect(addCalendarDays("2026-11-20", -29)).toBe("2026-10-22");
    expect(periodDates(undefined, "2026-10-01", "2026-10-31", "UTC", instant)).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });
});
