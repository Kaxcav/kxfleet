/**
 * Folha "Imprimir O.S. para preenchimento". Só dados reais da O.S.; o que a pessoa preenche à mão
 * (peça, serviço, realizado, conforme, assinatura e data) sai em branco. Texto puro, sem React.
 */
import type { ServiceOrderAppointment, ServiceOrderItem } from "../../../lib/ops-api";

export interface PrintItem { name: string; description: string; category: string; complementary: boolean; critical: boolean }

export interface PrintSheet {
  title: string;
  code: string;
  client: string;
  category: string;
  model: string;
  plate: string;
  receivedAt: string;
  kind: "corrective" | "preventive";
  items: PrintItem[];
}

export interface PrintContext {
  /** Nome da empresa dona da frota, se conhecido. */
  client?: string;
  /** Marca e modelo do ativo, se conhecidos. */
  model?: string;
  formatDate(iso: string): string;
}

/** Monta os dados da folha. Apontamentos arquivados não entram. */
export function buildPrintSheet(order: ServiceOrderItem, appointments: readonly ServiceOrderAppointment[], context: PrintContext): PrintSheet {
  return {
    title: `O.S. ${order.code}`,
    code: order.code,
    client: context.client ?? "",
    category: order.categories.length > 0 ? order.categories.join(", ") : order.category,
    model: context.model ?? "",
    plate: order.vehicle_plate,
    receivedAt: context.formatDate(order.started_at),
    kind: order.kind,
    items: appointments
      .filter((item) => item.status !== "archived")
      .map((item) => ({ name: item.name, description: item.description ?? "", category: item.category, complementary: item.complementary, critical: item.critical })),
  };
}

export function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const BOX = "&#9744;"; // color-literal-ok: entidade HTML de caixa de seleção, não é cor

function field(label: string, value: string): string {
  return `<div class="field"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`;
}

function itemBlock(item: PrintItem | undefined, index: number): string {
  const problem = item ? [item.name, item.description].filter(Boolean).join(" — ") : "";
  const flags = item
    ? [item.category, item.critical ? "Apontamento crítico" : "", item.complementary ? "Item complementar" : ""].filter(Boolean).join(" · ")
    : "";
  return `<section class="item"><h2>${index + 1}.${flags ? ` <small>${escapeHtml(flags)}</small>` : ""}</h2>
<p><strong>Problema identificado:</strong> ${escapeHtml(problem)}</p>
<p class="line"><strong>Peça a trocar (se necessário):</strong></p>
<p class="line"><strong>Serviço a realizar:</strong></p>
<p class="checks">${BOX} Realizado &nbsp; ${BOX} Não realizado &nbsp;&nbsp;|&nbsp;&nbsp; ${BOX} Conforme &nbsp; ${BOX} Não conforme &nbsp;&nbsp;|&nbsp;&nbsp; ${BOX} Item complementar</p></section>`;
}

/** Documento HTML completo da folha (preto no branco, pronto para o navegador imprimir). */
export function renderPrintHtml(sheet: PrintSheet): string {
  const blocks = sheet.items.length > 0 ? sheet.items.map((item, index) => itemBlock(item, index)) : [itemBlock(undefined, 0)];
  const kindText = `${sheet.kind === "preventive" ? "&#9746;" : BOX} Manutenção preventiva &nbsp; ${sheet.kind === "corrective" ? "&#9746;" : BOX} Manutenção corretiva`; // color-literal-ok: entidade HTML de caixa de seleção, não é cor
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${escapeHtml(sheet.title)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:black;background:white;margin:24px;font-size:14px}
h1{font-size:20px;margin:0 0 12px}h2{font-size:15px;margin:0 0 6px}small{font-weight:normal;font-size:12px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin-bottom:12px}
.field{border-bottom:1px solid black;padding:3px 0;min-height:22px}.label{font-weight:bold;margin-right:6px}
.item{border:1px solid black;padding:10px;margin:12px 0;break-inside:avoid}.line{border-bottom:1px solid black;min-height:34px;margin:8px 0}
.checks{margin:10px 0 0}.sign{display:flex;gap:40px;margin-top:48px}.sign div{flex:1;border-top:1px solid black;padding-top:4px}
</style></head><body>
<h1>Ordem de Serviço ${escapeHtml(sheet.code)}</h1>
<div class="grid">${field("Cliente", sheet.client)}${field("Categoria", sheet.category)}${field("Modelo", sheet.model)}${field("Placa", sheet.plate)}${field("Recebido em", sheet.receivedAt)}<div class="field">${kindText}</div></div>
${blocks.join("\n")}
<div class="sign"><div>Assinatura do mecânico</div><div>Data</div></div>
</body></html>`;
}
