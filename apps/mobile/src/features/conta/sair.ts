import { contarChecklists, contarFotos } from "../../ui/textos";

// Sair da conta: o que o aplicativo realmente faz é apagar só a sessão (e o PIN); os checklists, as fotos e a
// fila de envio ficam no aparelho, separados por usuário e empresa, e só saem quando a MESMA conta entra de novo
// com internet. A confirmação diz exatamente isso.

export interface LogoutConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Há algo esperando para enviar? */
  pending: boolean;
}

export function logoutConfirmation(queue: { checklists: number; photos: number }): LogoutConfirmation {
  const checklists = Math.max(0, queue.checklists);
  const photos = Math.max(0, queue.photos);
  if (checklists === 0 && photos === 0) {
    return {
      title: "Sair da conta?",
      message: "Para voltar a usar o aplicativo, entre de novo com e-mail e senha, com internet.",
      confirmLabel: "Sair",
      cancelLabel: "Cancelar",
      pending: false,
    };
  }
  const items = [checklists > 0 ? contarChecklists(checklists) : "", photos > 0 ? contarFotos(photos) : ""].filter(Boolean).join(" e ");
  const verb = checklists + photos === 1 ? "que ainda não foi enviado" : "que ainda não foram enviados";
  return {
    title: "Sair da conta?",
    message: `Você tem ${items} ${verb}. Eles continuam guardados neste aparelho, mas só serão enviados quando você entrar de novo com a mesma conta e tiver internet.`,
    confirmLabel: "Sair",
    cancelLabel: "Cancelar",
    pending: true,
  };
}
