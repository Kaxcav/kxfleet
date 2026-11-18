/**
 * Cores do selo de situação do apontamento.
 *
 * EXCEÇÃO JUSTIFICADA ao verificador de cores (scripts/check-colors.sh): estes valores são os literais
 * da plataforma que os colaboradores já conhecem (spec "O.S. de verdade", seção 3.2: fundo 10% de
 * transparência / texto / borda) e precisam ficar idênticos para o selo ser reconhecido de relance.
 * Não existe token equivalente. Cada linha leva o marcador `color-literal-ok`, que o verificador aceita
 * para cores obrigatórias. Não copie estes valores para outras telas: use os tokens do projeto.
 */
import type { CSSProperties } from "react";
import type { AppointmentStatus } from "../../../lib/ops-api";

interface StatusColors { background: string; color: string; borderColor: string }

const GREEN: StatusColors = { background: "#4caf501a", color: "#357a38", borderColor: "#3d8b40" }; // color-literal-ok

export const APPOINTMENT_STATUS_COLORS: Record<AppointmentStatus, StatusColors> = {
  unresolved: { background: "#f443361a", color: "#d2190b", borderColor: "#ea1c0d" }, // color-literal-ok
  in_resolution: { background: "#2196f31a", color: "#0a6ebd", borderColor: "#0c7cd5" }, // color-literal-ok
  awaiting_validation: { background: "#ff98001a", color: "#b36a00", borderColor: "#cc7a00" }, // color-literal-ok
  resolved: GREEN,
  no_action_needed: GREEN,
  archived: { background: "#9e9e9e1a", color: "#787878", borderColor: "#858585" }, // color-literal-ok
};

export function appointmentStatusStyle(status: AppointmentStatus): CSSProperties {
  const { background, color, borderColor } = APPOINTMENT_STATUS_COLORS[status];
  return { backgroundColor: background, color, borderColor };
}
