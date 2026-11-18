import { describe, expect, it } from "vitest";
import { buildLabelSheetHtml } from "./suprimentos-etiquetas";

describe("folha de etiquetas", () => {
  it("imprime o código em texto e um QR de verdade para cada peça", () => {
    const html = buildLabelSheetHtml([
      { code: "KX-STK-001", name: "Pastilha de freio", sku: "FL-BRK-001", location: "A1 · N1 · P01" },
      { code: "KX-STK-002", name: "Filtro", sku: "FL-FIL-002", location: "" },
    ]);
    expect(html).toContain("KX-STK-001");
    expect(html).toContain("KX-STK-002");
    expect(html.match(/<svg/g)).toHaveLength(2);
    expect(html).toContain("@page { size: A4");
  });

  it("não deixa texto da peça virar HTML", () => {
    const html = buildLabelSheetHtml([{ code: "X", name: "<script>alert(1)</script>", sku: "S", location: "" }]);
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
  });
});
