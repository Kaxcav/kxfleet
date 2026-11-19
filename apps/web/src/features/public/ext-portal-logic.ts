/**
 * Regras puras da página pública por link (`ext-portal-page.tsx`):
 * disponibilidade explícita na cotação do fornecedor (em estoque vs. sob encomenda)
 * e validade verdadeira do convite de cotação conforme a fase atual no servidor.
 */
import type { ExternalPortalPayload } from "../../lib/ops-api";
import { portalAvailability, type PortalAvailability } from "./portal-utils";

export type QuoteAvailabilityChoice = "" | "in_stock" | "on_order";

export const QUOTE_AVAILABILITY_OPTIONS: readonly { id: Exclude<QuoteAvailabilityChoice, "">; label: string }[] = [
  { id: "in_stock", label: "Tenho em estoque" },
  { id: "on_order", label: "Sob encomenda — prazo em dias" },
];

export interface QuoteFormDraft {
  itemId: string;
  unitPrice: string;
  leadDays: string;
  brand: string;
  availability: QuoteAvailabilityChoice;
}

export interface ValidatedSupplierQuotePayload {
  item_id: string;
  unit_price: number;
  lead_days: number;
  brand_offered: string;
  in_stock: boolean;
  availability: "in_stock" | "on_order";
}

export type QuoteFormValidation =
  | { ok: true; payload: ValidatedSupplierQuotePayload }
  | { ok: false; error: string };

/** Valida os campos do fornecedor, exigindo escolha explícita de disponibilidade antes de enviar. */
export function validateSupplierQuoteForm(draft: QuoteFormDraft): QuoteFormValidation {
  const itemId = draft.itemId.trim();
  if (!itemId) {
    return { ok: false, error: "Escolha o item que está sendo cotado." };
  }
  const priceText = draft.unitPrice.trim().replace(",", ".");
  const price = priceText === "" ? Number.NaN : Number(priceText);
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, error: "Informe um preço unitário maior que zero." };
  }
  if (draft.availability !== "in_stock" && draft.availability !== "on_order") {
    return { ok: false, error: "Escolha a disponibilidade do item: tenho em estoque ou sob encomenda." };
  }
  const leadText = draft.leadDays.trim();
  const days = leadText === "" ? Number.NaN : Number(leadText);
  if (draft.availability === "on_order") {
    if (!Number.isInteger(days) || days < 1) {
      return { ok: false, error: "Para item sob encomenda, informe o prazo de entrega de pelo menos 1 dia." };
    }
  } else if (!Number.isInteger(days) || days < 0) {
    return { ok: false, error: "Informe o prazo de entrega em dias inteiros, maior ou igual a zero." };
  }
  const brand = draft.brand.trim();
  if (!brand) {
    return { ok: false, error: "Informe a marca ofertada." };
  }
  return {
    ok: true,
    payload: {
      item_id: itemId,
      unit_price: price,
      lead_days: days,
      brand_offered: brand,
      in_stock: draft.availability === "in_stock",
      availability: draft.availability,
    },
  };
}

/** Diz se a cotação ainda está aberta para propostas segundo os dados devolvidos pelo servidor. */
export function isSupplierQuoteOpen(data: Record<string, unknown> | undefined): boolean {
  if (!data) return true;
  return !(data.quote_open === false || data.canceled === true);
}

export interface ExtPortalAvailability extends PortalAvailability {
  /** Título exibido na mensagem principal de bloqueio quando diferente do selo curto. */
  title?: string;
}

function inviteExpiresAt(portal: ExternalPortalPayload): string {
  if (portal.expires_at.trim() !== "") return portal.expires_at.trim();
  const raw = portal.data?.invite_expires_at;
  return typeof raw === "string" ? raw.trim() : "";
}

/** Calcula a disponibilidade do portal externo, encerrando o convite quando a cotação já saiu da fase Cotação. */
export function resolveExtPortalAvailability(portal: ExternalPortalPayload, nowMs: number): ExtPortalAvailability {
  if (portal.scope === "quote_supplier") {
    const base = portalAvailability(portal.scope, portal.status, inviteExpiresAt(portal), nowMs);
    if (base.unavailable) return base;
    if (!isSupplierQuoteOpen(portal.data)) {
      return {
        unavailable: true,
        label: "Cotação encerrada",
        title: "Esta cotação já foi encerrada",
        reason: portal.data?.canceled === true
          ? "Esta cotação foi cancelada pela empresa e o link não aceita mais propostas."
          : "Esta cotação já avançou para aprovação e o link não aceita mais propostas.",
      };
    }
    return base;
  }
  return portalAvailability(portal.scope, portal.status, portal.expires_at, nowMs);
}

export type PortalValidityDisplay =
  | { kind: "expires_at"; expiresAt: string }
  | { kind: "quote_open_until"; text: string; expiresAt: string }
  | { kind: "text"; text: string };

/** Texto da barra de validade do link, refletindo a regra real de aceitação de propostas no servidor. */
export function resolvePortalValidityDisplay(portal: ExternalPortalPayload): PortalValidityDisplay {
  if (portal.scope === "quote_supplier") {
    if (!isSupplierQuoteOpen(portal.data)) {
      return { kind: "text", text: "Esta cotação já foi encerrada" };
    }
    const until = inviteExpiresAt(portal);
    if (until && !Number.isNaN(new Date(until).getTime())) {
      return {
        kind: "quote_open_until",
        text: "Este link aceita propostas enquanto a cotação estiver aberta",
        expiresAt: until,
      };
    }
    return { kind: "text", text: "Este link aceita propostas enquanto a cotação estiver aberta" };
  }
  if (portal.expires_at && !Number.isNaN(new Date(portal.expires_at).getTime())) {
    return { kind: "expires_at", expiresAt: portal.expires_at };
  }
  return { kind: "text", text: "Este link não tem data de validade" };
}
