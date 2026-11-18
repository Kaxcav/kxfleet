/** Canal simples para a página Ajuda pedir "Ver de novo" ao provedor do treinamento (que vive no shell). */
type Listener = (trainingId: string) => void;

const listeners = new Set<Listener>();

export function requestReplay(trainingId: string): void {
  listeners.forEach((listener) => listener(trainingId));
}

export function onReplayRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
