import { renderToStaticMarkup } from "react-dom/server";
import { QRCodeSVG } from "qrcode.react";

/** O que sai impresso em cada etiqueta: o código da peça em texto e o mesmo código em QR. */
export interface LabelInput {
  code: string;
  name: string;
  sku: string;
  location: string;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Folha A4 pronta para imprimir pelo navegador: 3 colunas de etiquetas, com QR de verdade. */
export function buildLabelSheetHtml(labels: readonly LabelInput[]): string {
  const cells = labels.map((label) => {
    const qr = renderToStaticMarkup(<QRCodeSVG value={label.code} size={96} marginSize={0} />);
    return `<div class="label"><div class="qr">${qr}</div><div class="text"><strong class="code">${escapeHtml(label.code)}</strong><span class="name">${escapeHtml(label.name)}</span><span class="meta">${escapeHtml(label.sku)}${label.location ? ` · ${escapeHtml(label.location)}` : ""}</span></div></div>`;
  });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Etiquetas de estoque</title><style>
@page { size: A4; margin: 10mm; }
body { font-family: Arial, sans-serif; margin: 0; color: #000; } /* color-literal-ok: folha impressa em papel, fora do tema */
.sheet { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; }
.label { display: flex; gap: 3mm; align-items: center; border: 0.3mm dashed #888; padding: 3mm; height: 30mm; box-sizing: border-box; break-inside: avoid; overflow: hidden; } /* color-literal-ok: folha impressa em papel, fora do tema */
.qr svg { width: 24mm; height: 24mm; display: block; }
.text { display: flex; flex-direction: column; gap: 1mm; min-width: 0; }
.code { font-family: monospace; font-size: 9pt; word-break: break-all; }
.name { font-size: 8pt; }
.meta { font-size: 7pt; color: #333; } /* color-literal-ok: folha impressa em papel, fora do tema */
</style></head><body><div class="sheet">${cells.join("")}</div></body></html>`;
}

/** Abre a folha numa janela nova e chama a impressão. Devolve false se o navegador bloqueou a janela. */
export function openLabelSheet(html: string): boolean {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return false;
  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  printWindow.print();
  return true;
}
