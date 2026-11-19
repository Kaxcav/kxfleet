import { describe, expect, it } from "vitest";
import { checklistsTodaySuffix } from "./hoje-format";

describe("checklistsTodaySuffix", () => {
  it("não mostra 'de 0 previstos' quando não há previsão cadastrada", () => {
    expect(checklistsTodaySuffix(0)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(-1)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(null)).toBe("feitos hoje");
    expect(checklistsTodaySuffix(undefined)).toBe("feitos hoje");
  });

  it("mostra a previsão formatada em português quando maior que zero", () => {
    expect(checklistsTodaySuffix(1)).toBe("de 1 previsto");
    expect(checklistsTodaySuffix(20)).toBe("de 20 previstos");
    expect(checklistsTodaySuffix(1250)).toBe("de 1.250 previstos");
  });
});
