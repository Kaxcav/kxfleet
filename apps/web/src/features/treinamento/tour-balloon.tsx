/**
 * Balão do treinamento: realça o elemento do passo e mostra título, texto, "2 de 5" e os botões.
 * Não bloqueia a tela (não há véu por cima): quem quiser clicar em outro lugar clica.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "ui";
import { cn } from "cn";
import { BALLOON_ATTRIBUTE, prefersReducedMotion, resolveAnchor } from "./dom";
import { computeBalloonPosition, isLargeAnchor, type BalloonPosition, type Rect, type Size } from "./position";
import type { TourStep } from "./types";

/** Quanto tempo (ms) a âncora pode sumir antes de o passo ser pulado: tolera re-renderização da tela. */
const ANCHOR_GRACE_MS = 900;
const RING_PADDING = 4;
const FALLBACK_SIZE: Size = { width: 320, height: 180 };

interface TourBalloonProps {
  step: TourStep;
  /** Posição do passo na lista exibível (começa em 1) e total, para "2 de 5". */
  position: number;
  total: number;
  onBack(): void;
  onNext(): void;
  onSkip(): void;
  /** A âncora do passo sumiu da tela: pule o passo. */
  onAnchorMissing(): void;
}

function toRect(rect: DOMRect): Rect {
  return { top: Math.round(rect.top), left: Math.round(rect.left), width: Math.round(rect.width), height: Math.round(rect.height) };
}

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.left === b.left && a.width === b.width && a.height === b.height;
}

export function TourBalloon({ step, position, total, onBack, onNext, onSkip, onAnchorMissing }: TourBalloonProps) {
  const titleId = useId();
  const textId = useId();
  const balloonRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const missingSince = useRef<number | null>(null);
  const [anchorRect, setAnchorRect] = useState<Rect | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [viewport, setViewport] = useState<Size>(() => ({ width: window.innerWidth, height: window.innerHeight }));
  const anchored = Boolean(step.anchor);
  const isLast = position === total;

  const measure = useCallback(() => {
    setViewport((previous) => (previous.width === window.innerWidth && previous.height === window.innerHeight ? previous : { width: window.innerWidth, height: window.innerHeight }));
    if (!step.anchor) return;
    const element = resolveAnchor(step.anchor);
    if (!element) {
      missingSince.current ??= Date.now();
      if (Date.now() - missingSince.current >= ANCHOR_GRACE_MS) onAnchorMissing();
      return;
    }
    missingSince.current = null;
    const next = toRect(element.getBoundingClientRect());
    setAnchorRect((previous) => (sameRect(previous, next) ? previous : next));
  }, [step.anchor, onAnchorMissing]);

  // Novo passo: traz o elemento para a vista (se estiver fora dela) e mede.
  useLayoutEffect(() => {
    missingSince.current = null;
    setAnchorRect(null);
    const element = step.anchor ? resolveAnchor(step.anchor) : null;
    if (element) {
      const rect = element.getBoundingClientRect();
      const outside = rect.bottom < 0 || rect.top > window.innerHeight;
      if (outside) element.scrollIntoView({ block: "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
    measure();
  }, [step, measure]);

  // Acompanha rolagem, redimensionamento e mudanças de layout.
  useEffect(() => {
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : undefined;
    const element = step.anchor ? resolveAnchor(step.anchor) : null;
    if (element) observer?.observe(element);
    const timer = window.setInterval(measure, 400);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
      window.clearInterval(timer);
    };
  }, [step, measure]);

  // Tamanho real do balão (muda com o texto).
  useLayoutEffect(() => {
    const element = balloonRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setSize((previous) => (previous && previous.width === Math.round(rect.width) && previous.height === Math.round(rect.height) ? previous : { width: Math.round(rect.width), height: Math.round(rect.height) }));
    };
    update();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(update) : undefined;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [step]);

  // Foco no botão principal a cada passo: quem usa teclado segue com Enter.
  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, [step]);

  const ready = !anchored || anchorRect !== null;
  const place: BalloonPosition | null = ready
    ? computeBalloonPosition({ anchor: anchored ? anchorRect : null, balloon: size ?? FALLBACK_SIZE, viewport })
    : null;
  const showRing = anchored && anchorRect !== null && !isLargeAnchor(anchorRect, viewport);
  const anchorElementVisible = anchored ? anchorRect !== null : true;

  return createPortal(
    <>
      {showRing && anchorRect ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[59] rounded-lg ring-2 ring-primary ring-offset-2 ring-offset-background"
          style={{
            top: anchorRect.top - RING_PADDING,
            left: anchorRect.left - RING_PADDING,
            width: anchorRect.width + RING_PADDING * 2,
            height: anchorRect.height + RING_PADDING * 2,
          }}
        />
      ) : null}
      <div
        ref={balloonRef}
        {...{ [BALLOON_ATTRIBUTE]: "" }}
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={textId}
        className={cn(
          "fixed z-[60] w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-lg",
          (!place || !anchorElementVisible) && "invisible",
        )}
        style={place ? { top: place.top, left: place.left } : { top: 0, left: 0 }}
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-muted-foreground">{position} de {total}</p>
          <div className="flex gap-1" aria-hidden="true">
            {Array.from({ length: total }, (_, index) => (
              <span key={index} className={cn("size-1.5 rounded-full", index < position ? "bg-primary" : "bg-muted-foreground/30")} />
            ))}
          </div>
        </div>
        <h2 id={titleId} className="mt-2 text-sm font-semibold">{step.title}</h2>
        <p id={textId} className="mt-1.5 text-sm leading-6 text-muted-foreground">{step.text}</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <Button type="button" variant="ghost" size="sm" className="-ml-2 text-muted-foreground" onClick={onSkip}>
            Pular treinamento
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onBack} disabled={position === 1}>Voltar</Button>
            <Button ref={primaryRef} type="button" size="sm" onClick={onNext}>{isLast ? "Concluir" : "Próximo"}</Button>
          </div>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {`Passo ${position} de ${total}: ${step.title}. ${step.text}`}
        </p>
      </div>
    </>,
    document.body,
  );
}

