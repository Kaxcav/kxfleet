import { create } from "zustand";

import { ALL_ON, type AppAccess } from "../features/access/appAccess";
import type { SessionBranding, StoredSession } from "../types";

interface QueueSummary { checklists: number; photos: number; attention: number }

export interface LastAlert {
  alertId: string;
  severity: string;
  route: string;
  receivedAt: string;
}

interface AppState {
  authStatus: "loading" | "login" | "pin" | "ready";
  session?: StoredSession;
  /** Marca da empresa ativa (persistida junto da sessão para abrir sem internet). */
  branding?: SessionBranding;
  /** Nome da empresa ativa vindo do `/bootstrap`. */
  tenantName?: string;
  online: boolean;
  syncing: boolean;
  queue: QueueSummary;
  notificationCount: number;
  lastAlert?: LastAlert;
  /** Chaves app.* da Central de controle (padrão: tudo ligado). */
  access: AppAccess;
  setAccess: (access: AppAccess) => void;
  setAuth: (status: AppState["authStatus"], session?: StoredSession) => void;
  setBrand: (branding?: SessionBranding, tenantName?: string) => void;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setQueue: (queue: QueueSummary) => void;
  recordAlert: (alert: LastAlert) => void;
}

export const useAppStore = create<AppState>((set) => ({
  authStatus: "loading",
  online: true,
  syncing: false,
  queue: { checklists: 0, photos: 0, attention: 0 },
  notificationCount: 0,
  access: ALL_ON,
  setAccess: (access) => set({ access }),
  setAuth: (authStatus, session) => set({
    authStatus,
    session,
    branding: session?.branding,
    tenantName: session?.tenantName,
  }),
  setBrand: (branding, tenantName) => set({ branding, tenantName }),
  setOnline: (online) => set({ online }),
  setSyncing: (syncing) => set({ syncing }),
  setQueue: (queue) => set({ queue }),
  recordAlert: (lastAlert) => set((state) => ({
    notificationCount: state.notificationCount + 1,
    lastAlert,
  })),
}));
