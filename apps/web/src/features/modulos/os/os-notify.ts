import { toast } from "sonner";
import { NOTIFY_TITLES } from "../../shared/notify";

/** Aviso de O.S. criada, com o atalho "Abrir a O.S." quando se sabe o id. Mesmo visual dos demais avisos. */
export function notifyOrderCreated(message: string, onOpen?: () => void): void {
  toast.success(NOTIFY_TITLES.success, {
    description: message,
    duration: 10_000,
    action: onOpen ? { label: "Abrir a O.S.", onClick: onOpen } : undefined,
  });
}
