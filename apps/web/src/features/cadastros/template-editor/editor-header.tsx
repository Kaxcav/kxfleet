import type { ReactNode } from "react";

interface EditorHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
}

/**
 * Cabeçalho do editor de formulário: corta nomes muito longos com reticências (preservando o nome
 * inteiro em `title`) para que os botões de ação nunca sejam empurrados para fora da tela.
 */
export function EditorHeader({ title, description, actions }: EditorHeaderProps) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0 flex-1">
        <h1 title={title} className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}
