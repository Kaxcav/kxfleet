import { historyVisible, type AppAccess } from "../access/appAccess";

// Primeiro uso: três cartões "Como funciona", dispensáveis, guardados POR USUÁRIO e reabertos em Conta.
// Lógica pura sobre um armazenamento chave/valor injetado (no app, os metadados do banco local).

export interface KeyValueStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

export interface IntroCard {
  id: "novo_checklist" | "sem_internet" | "enviados";
  title: string;
  text: string;
}

export const INTRO_TITLE = "Como funciona";

/** Os três cartões; o terceiro se adapta quando a aba "Checklists realizados" está desligada pela empresa. */
export function introCards(access: AppAccess): IntroCard[] {
  return [
    {
      id: "novo_checklist",
      title: "Novo checklist",
      text: "Toque em Novo checklist, escolha o veículo pela placa ou pelo QR e responda as perguntas.",
    },
    {
      id: "sem_internet",
      title: "Funciona sem internet",
      text: "Suas respostas ficam salvas neste aparelho. Quando houver internet, o checklist é enviado sozinho.",
    },
    {
      id: "enviados",
      title: "Onde ver os enviados",
      text: historyVisible(access)
        ? "Na aba Checklists realizados você vê o que já foi enviado e o que ainda está esperando."
        : "No Início você vê se está tudo enviado ou o que ainda está esperando para enviar.",
    },
  ];
}

export function introKey(userId: string): string {
  return `como_funciona.v1.${userId}`;
}

/** Mostrar os cartões? Sim na primeira vez do usuário e sempre que ele pedir de novo. */
export async function shouldShowIntro(store: KeyValueStore, userId: string): Promise<boolean> {
  return (await store.get(introKey(userId))) !== "dispensado";
}

export async function dismissIntro(store: KeyValueStore, userId: string): Promise<void> {
  await store.set(introKey(userId), "dispensado");
}

/** Conta > "Ver como funciona". */
export async function reopenIntro(store: KeyValueStore, userId: string): Promise<void> {
  await store.set(introKey(userId), "reaberto");
}
