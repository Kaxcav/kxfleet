import { useCallback, useEffect, useRef, useState } from "react";
import { newUuid } from "../form-fill/uuid";
import { workshopPublicApi } from "./api";
import {
  buildDiagnosticBody, draftFromBody, evidenceScope, QUOTE_SCOPE, storedFilesFromBody,
  type ComplementaryDraft, type DiagnosticDraft,
} from "./logic";
import { clearLocalDraft, hasWork, loadLocalDraft, saveLocalDraft, type ClientIds, type DraftStorage } from "./local-draft";
import type { PublicState } from "./types";
import { useUploads, type Uploads } from "./use-uploads";

export type DraftStatus = "idle" | "saving" | "saved" | "local";

export interface Session {
  diagnostic: DiagnosticDraft;
  setDiagnostic(next: DiagnosticDraft | ((current: DiagnosticDraft) => DiagnosticDraft)): void;
  complementary: ComplementaryDraft | null;
  setComplementary(next: ComplementaryDraft | null | ((current: ComplementaryDraft | null) => ComplementaryDraft | null)): void;
  signerName: string;
  setSignerName(value: string): void;
  conciliateLater: boolean;
  setConciliateLater(value: boolean): void;
  uploads: Uploads;
  draftStatus: DraftStatus;
  /** O rascunho foi recuperado do aparelho ou do servidor ao abrir. */
  restored: boolean;
  /** Mesmo `client_id` em toda nova tentativa do mesmo envio: reenviar não duplica nada. */
  clientId(kind: keyof ClientIds): string;
  forgetClientId(kind: keyof ClientIds): void;
  /** Apaga o rascunho local (depois de um envio aceito). */
  discard(): void;
}

function browserStorage(): DraftStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

const LOCAL_DELAY_MS = 500;
const SERVER_DELAY_MS = 4000;

/**
 * Tudo o que a oficina preenche: rascunho local (a cada mudança) + rascunho do servidor (depois de uns
 * segundos parado, só no diagnóstico). Nada se perde ao cair a rede ou recarregar a página.
 */
export function useSession(token: string, state: PublicState): Session {
  const storage = browserStorage();
  const baseVersion = state.quote?.version ?? 0;
  // O rascunho do aparelho é lido uma vez só, ao abrir.
  const [local] = useState(() => loadLocalDraft(storage, token, baseVersion));

  const [diagnostic, setDiagnostic] = useState<DiagnosticDraft>(() => local?.diagnostic ?? draftFromBody(state.draft));
  const [complementary, setComplementary] = useState<ComplementaryDraft | null>(() => local?.complementary ?? null);
  const [signerName, setSignerName] = useState(local?.signerName ?? "");
  const [conciliateLater, setConciliateLater] = useState(local?.conciliateLater ?? false);
  const [draftStatus, setDraftStatus] = useState<DraftStatus>("idle");
  const clientIds = useRef<ClientIds>({ ...(local?.clientIds ?? {}) });
  const [tick, setTick] = useState(0);
  const bump = useCallback(() => setTick((value) => value + 1), []);
  const uploads = useUploads(token, state.limits.files, bump);
  const [restored] = useState(() => Boolean(local) || state.draft !== null);

  // Arquivos já enviados: do aparelho, ou (sem rascunho local) do que o servidor já cita.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    uploads.restore(local ? local.files : storedFilesFromBody(state.draft));
  }, [uploads, local, state.draft]);

  const lastServer = useRef("");

  // Rascunho local: a cada mudança, depois de meio segundo.
  useEffect(() => {
    const timer = setTimeout(() => {
      const snapshot = { v: 1 as const, baseVersion, savedAt: new Date().toISOString(), diagnostic, complementary, files: uploads.toStored(), clientIds: clientIds.current, signerName, conciliateLater };
      if (hasWork(snapshot) || signerName !== "" || conciliateLater) saveLocalDraft(storage, token, snapshot);
    }, LOCAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [diagnostic, complementary, signerName, conciliateLater, tick, baseVersion, storage, token, uploads]);

  // Rascunho do servidor: só no diagnóstico, depois de 4 s sem mudar, e só se algo mudou.
  useEffect(() => {
    if (state.phase !== "diagnostic") return undefined;
    const timer = setTimeout(() => {
      const body = buildDiagnosticBody(diagnostic, state.appointments, { quote: uploads.idsOf(QUOTE_SCOPE)[0] ?? "", evidence: (id) => uploads.idsOf(evidenceScope(id)) });
      const serialized = JSON.stringify(body);
      if (serialized === lastServer.current) return;
      const anything = hasWork({ diagnostic, files: uploads.toStored(), complementary: null });
      if (!anything) return;
      setDraftStatus("saving");
      workshopPublicApi.saveDraft(token, body).then(() => { lastServer.current = serialized; setDraftStatus("saved"); }).catch(() => setDraftStatus("local"));
    }, SERVER_DELAY_MS);
    return () => clearTimeout(timer);
  }, [diagnostic, tick, state.phase, state.appointments, token, uploads]);

  const clientId = useCallback((kind: keyof ClientIds): string => {
    const current = clientIds.current[kind];
    if (current) return current;
    const created = newUuid();
    clientIds.current = { ...clientIds.current, [kind]: created };
    return created;
  }, []);

  const forgetClientId = useCallback((kind: keyof ClientIds) => {
    clientIds.current = Object.fromEntries(Object.entries(clientIds.current).filter(([name]) => name !== kind));
  }, []);

  const discard = useCallback(() => clearLocalDraft(storage, token), [storage, token]);

  return {
    diagnostic, setDiagnostic, complementary, setComplementary, signerName, setSignerName, conciliateLater, setConciliateLater,
    uploads, draftStatus, restored, clientId, forgetClientId, discard,
  };
}
