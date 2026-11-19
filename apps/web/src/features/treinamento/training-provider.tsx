/**
 * Provedor do treinamento na tela. Vive no shell (dentro do roteador) e cuida de:
 *  - guardar o progresso por usuário e empresa;
 *  - abrir sozinho o treinamento da tela na primeira visita, quando as regras de `rules.ts` deixam;
 *  - atender o "Ver de novo" da página Ajuda;
 *  - mostrar o balão do passo atual (pausado enquanto houver diálogo aberto).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { isPathEnabled } from "../controle/menu-map";
import type { AppSearch } from "../shared/search";
import { isDialogOpen, isUserTyping, readPageState, resolveAnchor } from "./dom";
import { onReplayRequest, requestReplay } from "./replay";
import { TRAININGS, trainingById } from "./registry";
import {
  decideAutoStart, isBalloonVisible, normalizePath, playableStepIds, screenMatches, trainingStatus, withOptOut, withRecord,
} from "./rules";
import { browserStorage, loadProgress, saveProgress, storageKey } from "./storage";
import { TourBalloon } from "./tour-balloon";
import type { Training, TrainingOutcome, TrainingProgress, TrainingStatus } from "./types";

/** Intervalo (ms) com que o provedor olha a tela. Barato: só lê o DOM. */
const TICK_MS = 500;
/** Leituras seguidas "pronta" antes de abrir sozinho (cerca de um segundo de tela estável). */
const STABLE_TICKS = 2;
/** Um pedido de "Ver de novo" sem tela pronta caduca depois deste tempo. */
const REPLAY_TIMEOUT_MS = 20_000;
/** Quando falta escolher um item (ex.: abrir um formulário), a pessoa tem mais tempo. */
const REPLAY_CHOOSE_TIMEOUT_MS = 120_000;

export interface TrainingListItem {
  training: Training;
  status: TrainingStatus;
}

export interface TrainingContextValue {
  items: readonly TrainingListItem[];
  /** O usuário escolheu não ver treinamentos sozinhos. */
  optOut: boolean;
  setOptOut(value: boolean): void;
  /** Falso quando a empresa desligou a chave `ajuda.treinamento` na Central de controle. */
  companyEnabled: boolean;
  replay(trainingId: string): void;
}

const EMPTY_CONTEXT: TrainingContextValue = {
  items: [], optOut: false, setOptOut: () => undefined, companyEnabled: true, replay: () => undefined,
};

const TrainingContext = createContext<TrainingContextValue>(EMPTY_CONTEXT);

export function useTrainingContext(): TrainingContextValue {
  return useContext(TrainingContext);
}

interface ActiveTour {
  training: Training;
  stepIds: string[];
  index: number;
}

interface PendingReplay { trainingId: string; at: number }

export function TrainingProvider({ userId, tenantId, children }: { userId: string; tenantId: string; children: ReactNode }) {
  const access = useAccess();
  const location = useLocation();
  const navigate = useNavigate();
  const pathname = normalizePath(location.pathname);
  const key = storageKey(userId, tenantId);
  const storage = useMemo(() => browserStorage(), []);

  const [progress, setProgress] = useState<TrainingProgress>(() => loadProgress(storage, key));
  const [active, setActiveState] = useState<ActiveTour | null>(null);
  const [paused, setPaused] = useState(false);

  const progressRef = useRef(progress);
  const activeRef = useRef<ActiveTour | null>(null);
  const pendingRef = useRef<PendingReplay | null>(null);
  const autoStartedPathRef = useRef<string | null>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const latest = useRef({ pathname, isAdmin: access.isAdmin, companyEnabled: true, accessReady: false, screenEnabled: true });

  const companyEnabled = access.isEnabled(ACCESS_KEYS.ajudaTreinamento);
  const accessReady = !access.loading;
  const screenEnabled = isPathEnabled(pathname, access.modules);

  useEffect(() => {
    latest.current = { pathname, isAdmin: access.isAdmin, companyEnabled, accessReady, screenEnabled };
  });

  const commit = useCallback((update: (previous: TrainingProgress) => TrainingProgress) => {
    const next = update(progressRef.current);
    if (next === progressRef.current) return;
    progressRef.current = next;
    setProgress(next);
    saveProgress(storage, key, next);
  }, [storage, key, setProgress]);

  const setActive = useCallback((next: ActiveTour | null) => {
    activeRef.current = next;
    setActiveState(next);
    setPaused(next ? isDialogOpen() : false);
  }, [setActiveState, setPaused]);

  const restoreFocus = useCallback(() => {
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target && target.isConnected) target.focus({ preventScroll: true });
  }, []);

  const closeSilently = useCallback(() => {
    if (!activeRef.current) return;
    setActive(null);
    restoreFocus();
  }, [restoreFocus, setActive]);

  const finish = useCallback((outcome: TrainingOutcome) => {
    const current = activeRef.current;
    if (!current) return;
    commit((previous) => withRecord(previous, current.training, outcome, new Date()));
    setActive(null);
    restoreFocus();
  }, [commit, restoreFocus, setActive]);

  const startTraining = useCallback((training: Training, manual: boolean): boolean => {
    const visible = (id: string) => {
      const step = training.steps.find((item) => item.id === id);
      return step ? resolveAnchor(step.anchor) !== null : false;
    };
    const stepIds = playableStepIds(training.steps.map((step) => ({ id: step.id, anchored: Boolean(step.anchor) })), visible);
    if (stepIds.length === 0) return false;
    returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setActive({ training, stepIds, index: 0 });
    // Abriu sozinho: já conta como visto (se a pessoa fechar a aba no meio, não volta a aparecer).
    if (!manual) commit((previous) => withRecord(previous, training, "iniciado", new Date()));
    return true;
  }, [commit, setActive]);

  // Reage na hora quando um diálogo abre ou fecha, sem esperar o próximo ciclo de 500 ms.
  useEffect(() => {
    if (!active || typeof MutationObserver !== "function" || !document.body) return;
    const syncDialog = () => {
      if (!activeRef.current) return;
      const dialog = isDialogOpen();
      setPaused((previous) => (previous === dialog ? previous : dialog));
    };
    const frame = window.requestAnimationFrame(syncDialog);
    const observer = new MutationObserver(syncDialog);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open", "data-state", "role", "aria-modal", "hidden", "aria-hidden", "style", "class"],
    });
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [active]);

  // Olha a tela a cada meio segundo: abre o treinamento da primeira visita, atende "Ver de novo" e pausa por diálogo.
  useEffect(() => {
    if (autoStartedPathRef.current !== pathname) autoStartedPathRef.current = null;
    let stable = 0;
    const tick = () => {
      const open = activeRef.current;
      if (open) {
        // Saiu da tela do treinamento: fecha sem mexer no registro (quem abriu sozinho fica como "Visto em parte").
        if (!screenMatches(open.training.screen, latest.current.pathname)) {
          closeSilently();
          return;
        }
        const dialog = isDialogOpen();
        setPaused((previous) => (previous === dialog ? previous : dialog));
        return;
      }
      if (document.visibilityState === "hidden") return;
      const state = readPageState();
      stable = state === "pronta" ? stable + 1 : 0;
      const settled = state === "pronta" && stable < STABLE_TICKS ? "carregando" : state;
      const view = latest.current;

      const pending = pendingRef.current;
      if (pending) {
        const training = trainingById(pending.trainingId);
        if (!training || Date.now() - pending.at > (training.replayPath ? REPLAY_CHOOSE_TIMEOUT_MS : REPLAY_TIMEOUT_MS)) {
          pendingRef.current = null;
        } else if (screenMatches(training.screen, view.pathname) && settled === "pronta" && !isDialogOpen()) {
          if (startTraining(training, true)) pendingRef.current = null;
        }
        return;
      }

      const decision = decideAutoStart({
        trainings: TRAININGS,
        pathname: view.pathname,
        progress: progressRef.current,
        companyEnabled: view.companyEnabled,
        accessReady: view.accessReady,
        isAdmin: view.isAdmin,
        pageState: settled,
        active: false,
        autoStartedThisVisit: autoStartedPathRef.current === view.pathname,
        dialogOpen: isDialogOpen(),
        userTyping: isUserTyping(),
        screenEnabled: view.screenEnabled,
      });
      if (decision.start && decision.training && startTraining(decision.training, false)) {
        autoStartedPathRef.current = view.pathname;
      }
    };
    const timer = window.setInterval(tick, TICK_MS);
    return () => window.clearInterval(timer);
  }, [pathname, startTraining, closeSilently]);

  // "Ver de novo" da página Ajuda.
  useEffect(() => onReplayRequest((trainingId) => {
    const training = trainingById(trainingId);
    const view = latest.current;
    if (!training || !view.companyEnabled || (training.adminOnly && !view.isAdmin)) return;
    closeSilently();
    pendingRef.current = { trainingId, at: Date.now() };
    if (!screenMatches(training.screen, view.pathname)) {
      const destination = training.screen.includes("$") ? training.replayPath : training.screen;
      if (destination) void navigate({ to: destination, search: (previous: AppSearch) => previous });
    }
  }), [closeSilently, navigate]);

  const currentStepId = active?.stepIds[active.index];
  const currentStep = active && currentStepId ? active.training.steps.find((step) => step.id === currentStepId) : undefined;

  // Esc fecha (conta como pular), a não ser que um diálogo esteja aberto e use o Esc para si.
  const visible = isBalloonVisible({ active: active !== null, hasStep: currentStep !== undefined, paused });
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || isDialogOpen()) return;
      finish("pulado");
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [visible, finish]);

  const onNext = useCallback(() => {
    const current = activeRef.current;
    if (!current) return;
    if (current.index + 1 >= current.stepIds.length) finish("concluido");
    else setActive({ ...current, index: current.index + 1 });
  }, [finish, setActive]);
  const onBack = useCallback(() => {
    const current = activeRef.current;
    if (current && current.index > 0) setActive({ ...current, index: current.index - 1 });
  }, [setActive]);
  const onAnchorMissing = useCallback(() => {
    const current = activeRef.current;
    if (!current || !currentStepId || current.stepIds[current.index] !== currentStepId) return;
    const stepIds = current.stepIds.filter((id) => id !== currentStepId);
    if (stepIds.length === 0) closeSilently();
    else if (current.index >= stepIds.length) finish("concluido");
    else setActive({ ...current, stepIds });
  }, [closeSilently, currentStepId, finish, setActive]);

  const setOptOut = useCallback((value: boolean) => commit((previous) => withOptOut(previous, value)), [commit]);
  const replay = requestReplay;

  const items = useMemo<TrainingListItem[]>(
    () => TRAININGS
      .filter((training) => !training.adminOnly || access.isAdmin)
      .map((training) => ({ training, status: trainingStatus(training, progress) })),
    [access.isAdmin, progress],
  );
  const value = useMemo<TrainingContextValue>(
    () => ({ items, optOut: progress.optOut, setOptOut, companyEnabled, replay }),
    [items, progress.optOut, setOptOut, companyEnabled, replay],
  );

  return (
    <TrainingContext.Provider value={value}>
      {children}
      {visible && active && currentStep ? (
        <TourBalloon
          key={`${active.training.id}:${currentStep.id}`}
          step={currentStep}
          position={active.index + 1}
          total={active.stepIds.length}
          onBack={onBack}
          onNext={onNext}
          onSkip={() => finish("pulado")}
          onAnchorMissing={onAnchorMissing}
        />
      ) : null}
    </TrainingContext.Provider>
  );
}
