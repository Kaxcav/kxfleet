import { useCallback, useEffect, useRef, useState } from "react";
import { browserStorage, clearLocalDraft, draftStorageKey, purgeStaleDrafts, recoverableDraft, writeLocalDraft, type DraftIdentity, type LocalDraft } from "./draft-storage";
import { toSchema } from "./schema";
import type { EditableSchema, EditorSection, TemplateSchema } from "./types";

/** Atraso entre a última mudança e a gravação da cópia local. */
export const LOCAL_SAVE_DELAY_MS = 1000;

interface Options {
  identity: DraftIdentity;
  /** Só rascunho editável guarda cópia local. */
  enabled: boolean;
  /** Schema como veio do servidor (para saber se a cópia local é diferente). */
  serverSchema: EditableSchema | TemplateSchema;
  sections: EditorSection[];
  extras: Record<string, unknown>;
  dirty: boolean;
}

export interface LocalDraftControl {
  /** Cópia local diferente do servidor, esperando a decisão do usuário. */
  recoverable: LocalDraft | undefined;
  /** A última gravação local falhou (armazenamento cheio ou bloqueado). */
  saveFailed: boolean;
  /** Fecha o aviso sem apagar a cópia (depois de recuperar: ela continua valendo até salvar). */
  acknowledge(): void;
  /** "Descartar": apaga a cópia e fecha o aviso. */
  discard(): void;
  /** Salvou no servidor: a cópia local não é mais necessária. */
  clear(): void;
}

/**
 * Cópia local do rascunho: grava no navegador ~1 s depois de cada mudança, oferece recuperar ao abrir e
 * nunca quebra a tela se o armazenamento estiver indisponível ou cheio.
 */
export function useLocalDraft({ identity, enabled, serverSchema, sections, extras, dirty }: Options): LocalDraftControl {
  const [store] = useState(browserStorage);
  const key = draftStorageKey(identity);
  const [recoverable, setRecoverable] = useState<LocalDraft | undefined>(() => (enabled ? recoverableDraft(store, key, serverSchema) : undefined));
  const [saveFailed, setSaveFailed] = useState(false);
  const latest = useRef({ key, enabled, dirty, sections, extras, paused: Boolean(recoverable) });

  useEffect(() => { latest.current = { key, enabled, dirty, sections, extras, paused: Boolean(recoverable) }; });
  useEffect(() => { purgeStaleDrafts(store, Date.now()); }, [store]);

  // Com o aviso aberto a cópia local é a única que existe: não pode ser sobrescrita até o usuário decidir.
  useEffect(() => {
    if (!enabled || !dirty || recoverable || !key) return;
    const timer = setTimeout(() => setSaveFailed(!writeLocalDraft(store, key, toSchema({ extras, sections }), Date.now())), LOCAL_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [store, key, enabled, dirty, recoverable, sections, extras]);

  // Saiu da tela dentro do atraso: grava o que estiver pendente.
  useEffect(() => () => {
    const current = latest.current;
    if (current.enabled && current.dirty && !current.paused && current.key) writeLocalDraft(store, current.key, toSchema({ extras: current.extras, sections: current.sections }), Date.now());
  }, [store]);

  const acknowledge = useCallback(() => setRecoverable(undefined), []);
  const discard = useCallback(() => { clearLocalDraft(store, key); setRecoverable(undefined); }, [store, key]);
  const clear = useCallback(() => { clearLocalDraft(store, key); setSaveFailed(false); }, [store, key]);
  return { recoverable, saveFailed, acknowledge, discard, clear };
}
