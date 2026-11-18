import { useState } from "react";
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "ui";
import type { Schema } from "../../shared/api";
import { CreatedLink } from "./created-link";
import type { CreatedFormLink } from "./form-link-logic";
import { GenerateLinkForm } from "./generate-link-form";
import { LinksList } from "./links-list";

export type FormLinksView = "generate" | "list";

type Template = Pick<Schema["Template"], "id" | "name">;

interface Props {
  template: Template;
  initialView: FormLinksView;
  /** Formulário publicado e chave `saida.portais_externos` ligada: pode gerar novo link. */
  canGenerate: boolean;
  onClose(): void;
}

/** Janela dos links de preenchimento: lista, gerar novo e o endereço mostrado uma vez. */
export function FormLinksDialog({ template, initialView, canGenerate, onClose }: Props) {
  const [view, setView] = useState<FormLinksView>(initialView);
  const [created, setCreated] = useState<CreatedFormLink>();
  const title = created ? "Link criado" : view === "generate" ? "Gerar link de preenchimento" : "Links de preenchimento";
  const description = created
    ? `Entregue este link a quem vai responder “${template.name}”.`
    : view === "generate"
      ? `Quem receber o link responde “${template.name}” pelo celular ou computador, sem precisar de usuário.`
      : `Links gerados para “${template.name}”.`;
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {created ? <CreatedLink link={created} onDone={() => { setCreated(undefined); setView("list"); }} />
        : view === "generate" ? <GenerateLinkForm templateId={template.id} templateName={template.name} onCreated={setCreated} onCancel={onClose} />
        : <LinksList templateId={template.id} onGenerate={canGenerate ? () => setView("generate") : undefined} />}
      {!created && view === "list" && canGenerate ? <div className="flex justify-end"><Button type="button" variant="outline" onClick={() => setView("generate")}>Gerar novo link</Button></div> : null}
    </DialogContent>
  </Dialog>;
}
