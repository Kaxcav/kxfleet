import { useState } from "react";
import { Link2 } from "lucide-react";
import { Button } from "ui";
import { ACCESS_KEYS, useAccess } from "../../../lib/access-projection";
import type { Schema } from "../../shared/api";
import { templateSituation } from "../templates-list";
import { canGenerateLink } from "./form-link-logic";
import { FormLinksDialog, type FormLinksView } from "./form-links-dialog";

/** Botões do editor: "Gerar link de preenchimento" (formulário publicado e chave ligada) e a lista dos links. */
export function FormLinksButtons({ template }: { template: Schema["Template"] }) {
  const enabled = useAccess().isEnabled(ACCESS_KEYS.portaisExternos);
  const [view, setView] = useState<FormLinksView>();
  const canGenerate = canGenerateLink(template, enabled);
  const hasLinks = templateSituation(template) !== "draft";
  if (!canGenerate && !hasLinks) return null;
  return <>
    {canGenerate ? <Button variant="outline" onClick={() => setView("generate")}><Link2 aria-hidden="true" />Gerar link de preenchimento</Button> : null}
    {hasLinks ? <Button variant="outline" onClick={() => setView("list")}>Links de preenchimento</Button> : null}
    {view ? <FormLinksDialog key={view} template={template} initialView={view} canGenerate={canGenerate} onClose={() => setView(undefined)} /> : null}
  </>;
}
