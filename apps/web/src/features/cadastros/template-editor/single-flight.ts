/**
 * Trava síncrona contra cliques repetidos antes de o React re-renderizar o botão desabilitado.
 * Compatível com `MutableRefObject<boolean>` (`useRef(false)`).
 */
export interface LockRef {
  current: boolean;
}

export function tryAcquireLock(lock: LockRef): boolean {
  if (lock.current) return false;
  lock.current = true;
  return true;
}

export function releaseLock(lock: LockRef): void {
  lock.current = false;
}
