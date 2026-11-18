import { Link } from "@tanstack/react-router";
import { CircleX, SearchX } from "lucide-react";
import { Button, EmptyState } from "ui";
import { errorKind, friendlyError } from "../features/shared/errors";

const GENERIC_ERROR = "Algo deu errado ao abrir esta tela. Tente de novo; se continuar, avise o suporte informando a hora.";

/** Hora no formato dd/MM/aaaa HH:mm, para o usuário informar ao suporte. */
export function formatSupportTime(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Texto do erro de tela: nunca o texto técnico; erros conhecidos ganham a frase própria. */
export function routeErrorDescription(error: unknown, now: Date = new Date()): string {
  const base = errorKind(error) === "unknown" ? GENERIC_ERROR : `${friendlyError(error)} Se continuar, avise o suporte informando a hora.`;
  return `${base} Hora: ${formatSupportTime(now)}.`;
}

export function RouteErrorPage({ error }: { error: unknown }) {
  return (
    <div className="mx-auto flex min-h-screen max-w-xl items-center p-6">
      <EmptyState
        icon={CircleX}
        title="Não foi possível abrir esta página"
        description={routeErrorDescription(error)}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={() => window.location.reload()}>Tentar de novo</Button>
            <Button asChild variant="outline"><Link to="/">Ir para o início</Link></Button>
          </div>
        }
      />
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="mx-auto flex min-h-screen max-w-xl items-center p-6">
      <EmptyState
        icon={SearchX}
        title="Página não encontrada"
        description="Não encontramos esta página. Ela pode ter sido movida ou você pode não ter permissão para vê-la."
        action={<Button asChild><Link to="/">Ir para o início</Link></Button>}
      />
    </div>
  );
}
