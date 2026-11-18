// Permissões: por que o aplicativo pede e o que fazer se foi negado. Funções PURAS.

export type PermissionKind = "camera_foto" | "camera_codigo" | "camera_microfone" | "localizacao" | "notificacoes";

export interface PermissionStatus {
  granted: boolean;
  /** false = o sistema não pergunta mais; só os ajustes do aparelho resolvem. */
  canAskAgain: boolean;
}

export interface PermissionCopy {
  /** Antes de pedir: por que o aplicativo precisa. */
  why: string;
  /** Depois de negar: o que fazer. */
  denied: string;
  /** Mostrar "Abrir ajustes do celular"? */
  showSettings: boolean;
}

export const OPEN_SETTINGS_LABEL = "Abrir ajustes do celular";

const WHY: Record<PermissionKind, string> = {
  camera_foto: "Precisamos da câmera para tirar a foto do item.",
  camera_codigo: "Precisamos da câmera para ler o código (QR ou etiqueta).",
  camera_microfone: "Precisamos da câmera e do microfone para gravar o vídeo deste item.",
  localizacao: "Precisamos da sua localização para registrar onde o checklist começou e terminou.",
  notificacoes: "Precisamos da sua permissão para avisar quando um checklist for recusado ou houver novidade de O.S.",
};

const WHAT: Record<PermissionKind, string> = {
  camera_foto: "a câmera",
  camera_codigo: "a câmera",
  camera_microfone: "a câmera e o microfone",
  localizacao: "a localização",
  notificacoes: "as notificações",
};

export function permissionCopy(kind: PermissionKind, status?: PermissionStatus): PermissionCopy {
  const why = WHY[kind];
  const blocked = status !== undefined && !status.granted && !status.canAskAgain;
  if (blocked) {
    return {
      why,
      denied: `${why} A permissão foi negada. Abra os ajustes do celular, entre em Permissões e permita ${WHAT[kind]} para o HyperFleet.`,
      showSettings: true,
    };
  }
  return { why, denied: `${why} Toque em Permitir quando o celular perguntar.`, showSettings: false };
}
