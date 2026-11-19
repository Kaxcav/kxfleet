import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { Button } from "ui";
import { RenameTemplateDialog } from "./rename-template-dialog";

interface EditorHeaderProps {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** Identificador do formulário; quando presente e `canRename` for verdadeiro, exibe "Renomear" no cabeçalho. */
  templateId?: string;
  canRename?: boolean;
}

/**
 * Cabeçalho do editor de formulário: corta nomes muito longos com reticências (preservando o nome
 * inteiro em `title`) para que os botões de ação nunca sejam empurrados para fora da tela.
 */
export function EditorHeader({ title, description, actions, templateId, canRename = true }: EditorHeaderProps) {
  const [renaming, setRenaming] = useState(false);
  return (
    <>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h1 title={title} className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
            {templateId && canRename ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                aria-label={`Renomear formulário ${title}`}
                onClick={() => setRenaming(true)}
              >
                <Pencil aria-hidden="true" />Renomear
              </Button>
            ) : null}
          </div>
          {description ? <p className="mt-1 text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
      </div>
      {renaming && templateId ? (
        <RenameTemplateDialog
          templateId={templateId}
          currentName={title}
          onClose={() => setRenaming(false)}
        />
      ) : null}
    </>
  );
}
