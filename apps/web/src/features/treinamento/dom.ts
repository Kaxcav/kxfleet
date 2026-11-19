/**
 * Leitura da página (DOM) para o treinamento: achar o elemento do passo, saber se a tela está pronta,
 * se há diálogo aberto e se a pessoa está digitando. Nada aqui lança erro: seletor inválido = sem elemento.
 */
import { isBlockingOverlay, pageStateFromSignals } from "./rules";
import type { PageState, TourAnchor } from "./types";

/** Marca do próprio balão: ele nunca conta como "diálogo aberto". */
export const BALLOON_ATTRIBUTE = "data-tour-balloon";

export function isElementVisible(element: Element): boolean {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  if (element.getClientRects().length === 0) return false;
  const style = window.getComputedStyle(element);
  if (style.visibility === "hidden" || style.display === "none") return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function queryAll(selector: string): HTMLElement[] {
  try {
    return Array.from(document.querySelectorAll<HTMLElement>(selector));
  } catch {
    return [];
  }
}

/** Primeiro elemento visível da âncora (o menu existe duas vezes: no computador e no celular). */
export function resolveAnchor(anchor: TourAnchor | undefined): HTMLElement | null {
  if (!anchor) return null;
  const selector = anchor.tour ? `[data-tour="${anchor.tour.replace(/["\\]/g, "")}"]` : anchor.selector;
  if (!selector) return null;
  return queryAll(selector).find(isElementVisible) ?? null;
}

const CONTENT_SELECTOR = "main#conteudo";
const LOADING_SELECTOR = '[data-slot="skeleton"], [aria-busy="true"], [aria-label^="Carregando"]';
const ERROR_SELECTOR = '[role="alert"]';
const ERROR_TEXT = "Não foi possível carregar";

/** Sinais da região principal: carregando (esqueleto), erro (alerta ou aviso de falha) ou pronta (tem título). */
export function readPageState(): PageState {
  const main = document.querySelector(CONTENT_SELECTOR);
  if (!main) return "carregando";
  const errorByRole = main.querySelectorAll(ERROR_SELECTOR).length;
  const errorByText = (main.textContent ?? "").includes(ERROR_TEXT) ? 1 : 0;
  return pageStateFromSignals({
    hasHeading: main.querySelector("h1") !== null,
    loadingMarkers: main.querySelectorAll(LOADING_SELECTOR).length,
    errorMarkers: errorByRole + errorByText,
  });
}

const DIALOG_SELECTOR = [
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  "dialog[open]",
  '[aria-modal="true"]',
  '[data-slot="dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="drawer-content"]',
].join(", ");

/** Diálogo, gaveta ou menu aberto (fora o balão do treinamento). */
export function isDialogOpen(): boolean {
  return queryAll(DIALOG_SELECTOR).some((element) => {
    if (!(element instanceof HTMLElement) || !element.isConnected) return false;
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return isBlockingOverlay({
      insideBalloon: element.closest(`[${BALLOON_ATTRIBUTE}]`) !== null,
      dataState: element.getAttribute("data-state"),
      hidden: element.hasAttribute("hidden"),
      ariaHidden: element.getAttribute("aria-hidden") === "true",
      isDialogTagOpen: element.tagName === "DIALOG" && element.hasAttribute("open"),
      displayNone: style.display === "none",
      visibilityHidden: style.visibility === "hidden",
      hasBox: element.getClientRects().length > 0 && rect.width > 0 && rect.height > 0,
    });
  });
}

/** Foco em campo de digitação: não interrompa quem está escrevendo. */
export function isUserTyping(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return false;
  if (active.closest(`[${BALLOON_ATTRIBUTE}]`)) return false;
  if (active.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName);
}

export function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
