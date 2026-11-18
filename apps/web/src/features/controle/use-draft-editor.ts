import { useCallback, useMemo, useRef, useState } from "react";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, api } from "../../lib/api";
import { unwrap, unwrapEmpty } from "../shared/api";
import { computeChanges, withValue, type Change, type PolicyDocument, type Toggle } from "./policy";
import { POLICY_KEY, type PolicyState } from "./queries";

const SAVE_KEY = ["access-draft-save"] as const;

export interface DraftEditor {
  /** Documento em edição (o que a tela mostra), mesmo antes de o servidor confirmar. */
  doc: PolicyDocument;
  /** Mudanças em relação ao publicado. */
  changes: Change[];
  /** Existe rascunho no servidor ou edição em andamento. */
  hasDraft: boolean;
  saving: boolean;
  /** Outro administrador alterou o rascunho: é preciso recarregar. */
  conflict: boolean;
  setToggle(toggle: Toggle, value: boolean): void;
  replaceDocument(doc: PolicyDocument): void;
  reload(): void;
  discard: { run(): void; pending: boolean };
}

/**
 * Edição sempre em rascunho: cada mudança grava o rascunho no servidor (PUT com
 * expected_updated_at). As gravações rodam em fila (uma por vez) e a tela mostra o
 * valor novo na hora; o servidor continua sendo a fonte da verdade.
 */
export function useDraftEditor(catalog: readonly Toggle[], state: PolicyState): DraftEditor {
  const queryClient = useQueryClient();
  const [overlay, setOverlay] = useState<PolicyDocument | null>(null);
  const [conflict, setConflict] = useState(false);
  const inflight = useRef(0);
  const savingCount = useIsMutating({ mutationKey: SAVE_KEY });

  const serverDoc = state.draft?.document ?? state.published.document;
  const doc = overlay ?? serverDoc;

  const resync = useCallback(() => {
    setOverlay(null);
    setConflict(false);
    void queryClient.invalidateQueries({ queryKey: POLICY_KEY });
  }, [queryClient]);

  const save = useMutation({
    mutationKey: SAVE_KEY,
    scope: { id: "access-draft" },
    mutationFn: (next: PolicyDocument) => {
      const current = queryClient.getQueryData<PolicyState>(POLICY_KEY);
      return unwrap(api.PUT("/access/policy/draft", { body: { document: next, expected_updated_at: current?.draft?.updated_at } }));
    },
    onSuccess: (saved) => {
      if (inflight.current > 1) {
        // Há gravações na fila: só atualiza o carimbo para a próxima não dar conflito falso.
        queryClient.setQueryData<PolicyState>(POLICY_KEY, (old) => (old ? { ...old, draft: saved.draft ?? old.draft } : saved));
        return;
      }
      queryClient.setQueryData(POLICY_KEY, saved);
      setOverlay(null);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        setConflict(true);
        return;
      }
      toast.error(`Não foi possível salvar o rascunho. ${error.message}`);
      resync();
    },
    onSettled: () => { inflight.current = Math.max(0, inflight.current - 1); },
  });

  const replaceDocument = useCallback((next: PolicyDocument) => {
    inflight.current += 1;
    setOverlay(next);
    save.mutate(next);
  }, [save]);

  const setToggle = useCallback((toggle: Toggle, value: boolean) => {
    replaceDocument(withValue(doc, toggle, value));
  }, [doc, replaceDocument]);

  const discard = useMutation({
    mutationFn: () => unwrapEmpty(api.DELETE("/access/policy/draft")),
    onSuccess: () => {
      queryClient.setQueryData<PolicyState>(POLICY_KEY, (old) => (old ? { published: old.published } : old));
      setOverlay(null);
      setConflict(false);
      toast.success("Rascunho descartado. Nada mudou para os usuários.");
    },
    onError: (error) => toast.error(`Não foi possível descartar o rascunho. ${error.message}`),
  });

  const changes = useMemo(() => computeChanges(catalog, state.published.document, doc), [catalog, state.published.document, doc]);

  return {
    doc,
    changes,
    hasDraft: state.draft !== undefined || overlay !== null,
    saving: savingCount > 0,
    conflict,
    setToggle,
    replaceDocument,
    reload: resync,
    discard: { run: () => discard.mutate(), pending: discard.isPending },
  };
}
