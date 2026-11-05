import { create } from "zustand";

import type { StoredSession } from "../types";

interface QueueSummary { checklists: number; photos: number; attention: number }

interface AppState {
  authStatus: "loading" | "login" | "pin" | "ready";
  session?: StoredSession;
  online: boolean;
  syncing: boolean;
  queue: QueueSummary;
  setAuth: (status: AppState["authStatus"], session?: StoredSession) => void;
  setOnline: (online: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setQueue: (queue: QueueSummary) => void;
}

export const useAppStore = create<AppState>((set) => ({
  authStatus: "loading",
  online: true,
  syncing: false,
  queue: { checklists: 0, photos: 0, attention: 0 },
  setAuth: (authStatus, session) => set({ authStatus, session }),
  setOnline: (online) => set({ online }),
  setSyncing: (syncing) => set({ syncing }),
  setQueue: (queue) => set({ queue }),
}));
