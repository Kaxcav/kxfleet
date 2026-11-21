// Lógica pura das variantes de componentes visuais (sem react-native) para testes em Node/Vitest.

import type { DraftStatus } from "../types";
import type { IconName } from "./icons";
import type { ColorTokens } from "./tokens";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";

export interface ButtonVisualSpec {
  backgroundColor: string | undefined;
  pressedBackgroundColor: string;
  foregroundColor: string;
  borderColor: string | undefined;
  borderWidth: number;
  minHeight: number;
}

export const BUTTON_MIN_HEIGHT = 48;
export const BUTTON_PRIMARY_HEIGHT = 56;

export function resolveButtonSpec(
  colors: ColorTokens,
  variant: ButtonVariant = "primary",
  large = false,
): ButtonVisualSpec {
  const minHeight = variant === "primary" || large ? BUTTON_PRIMARY_HEIGHT : BUTTON_MIN_HEIGHT;
  switch (variant) {
    case "primary":
      return {
        backgroundColor: colors.primary,
        pressedBackgroundColor: colors.primary,
        foregroundColor: colors.primaryForeground,
        borderColor: colors.primary,
        borderWidth: 1,
        minHeight,
      };
    case "secondary":
      return {
        backgroundColor: colors.secondary,
        pressedBackgroundColor: colors.accent,
        foregroundColor: colors.secondaryForeground,
        borderColor: colors.border,
        borderWidth: 1,
        minHeight,
      };
    case "danger":
      return {
        backgroundColor: colors.destructive,
        pressedBackgroundColor: colors.destructive,
        foregroundColor: colors.destructiveForeground,
        borderColor: colors.destructive,
        borderWidth: 1,
        minHeight,
      };
    case "ghost":
      return {
        backgroundColor: undefined,
        pressedBackgroundColor: colors.accent,
        foregroundColor: colors.foreground,
        borderColor: undefined,
        borderWidth: 0,
        minHeight,
      };
  }
}

export type StatusChipTone =
  | "ok"
  | "warn"
  | "fail"
  | "critical"
  | "pending"
  | "sent"
  | "live"
  | "neutral";

export interface StatusChipSpec {
  backgroundColor: string;
  foregroundColor: string;
  borderColor: string;
  icon: IconName;
  defaultLabel: string;
}

export function resolveStatusChipSpec(colors: ColorTokens, status: StatusChipTone): StatusChipSpec {
  switch (status) {
    case "ok":
      return {
        backgroundColor: colors.statusOk,
        foregroundColor: colors.statusOkForeground,
        borderColor: colors.statusOk,
        icon: "checkmark-circle",
        defaultLabel: "OK",
      };
    case "sent":
      return {
        backgroundColor: colors.statusOk,
        foregroundColor: colors.statusOkForeground,
        borderColor: colors.statusOk,
        icon: "cloud-done",
        defaultLabel: "Enviado",
      };
    case "warn":
      return {
        backgroundColor: colors.statusWarn,
        foregroundColor: colors.statusWarnForeground,
        borderColor: colors.statusWarn,
        icon: "warning",
        defaultLabel: "Atenção",
      };
    case "pending":
      return {
        backgroundColor: colors.statusWarn,
        foregroundColor: colors.statusWarnForeground,
        borderColor: colors.statusWarn,
        icon: "time-outline",
        defaultLabel: "Esperando para enviar",
      };
    case "fail":
      return {
        backgroundColor: colors.statusFail,
        foregroundColor: colors.statusFailForeground,
        borderColor: colors.statusFail,
        icon: "close-circle",
        defaultLabel: "Não OK",
      };
    case "critical":
      return {
        backgroundColor: colors.statusCritical,
        foregroundColor: colors.statusCriticalForeground,
        borderColor: colors.statusCritical,
        icon: "alert-circle",
        defaultLabel: "Crítico",
      };
    case "live":
      return {
        backgroundColor: colors.statusLive,
        foregroundColor: colors.statusLiveForeground,
        borderColor: colors.statusLive,
        icon: "sync",
        defaultLabel: "Enviando",
      };
    case "neutral":
      return {
        backgroundColor: colors.secondary,
        foregroundColor: colors.secondaryForeground,
        borderColor: colors.border,
        icon: "ellipse-outline",
        defaultLabel: "Em andamento",
      };
  }
}

/** Mapeia o `DraftStatus` persistido localmente para o tom correspondente do `StatusChip`. */
export function draftStatusTone(status: DraftStatus): StatusChipTone {
  switch (status) {
    case "synced":
      return "sent";
    case "queued":
    case "failed":
      return "pending";
    case "syncing":
      return "live";
    case "rejected":
      return "fail";
    case "completed":
      return "ok";
    case "draft":
    case "in_progress":
      return "neutral";
  }
}

export interface ProgressComputation {
  percent: number;
  label: string;
}

/** Calcula o percentual [0..100] e o rótulo ("Parte X de Y", vocabulário da plataforma anterior) da barra de progresso. */
export function computeProgress(input: {
  current?: number;
  total?: number;
  percent?: number;
  label?: string;
  unitLabel?: string;
}): ProgressComputation {
  const unit = input.unitLabel?.trim() || "Parte";
  const hasSteps = typeof input.total === "number" && Number.isFinite(input.total) && input.total > 0;
  const safeTotal = hasSteps ? Math.max(1, Math.floor(input.total ?? 1)) : 0;
  const rawCurrent = typeof input.current === "number" && Number.isFinite(input.current) ? Math.floor(input.current) : 1;
  const safeCurrent = hasSteps ? Math.min(safeTotal, Math.max(1, rawCurrent)) : 0;

  let rawPercent: number;
  if (typeof input.percent === "number" && Number.isFinite(input.percent)) {
    rawPercent = input.percent;
  } else if (hasSteps) {
    rawPercent = (safeCurrent / safeTotal) * 100;
  } else {
    rawPercent = 0;
  }
  const percent = Math.min(100, Math.max(0, Math.round(rawPercent)));
  const customLabel = input.label?.trim();
  const label = customLabel ?? (hasSteps ? `${unit} ${safeCurrent} de ${safeTotal}` : `${percent}%`);
  return { percent, label };
}
