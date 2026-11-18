import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "ui";
import { PageHeader } from "../shared/states";
import { ChecklistDetailView, useChecklistTitle } from "./checklist-detail";

/** Página /checklists/$id: o mesmo conteúdo do painel lateral, para link direto. */
export function ChecklistDetailPage() {
  const { id } = useParams({ from: "/_authenticated/checklists/$id" });
  const title = useChecklistTitle(id);
  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/checklists"><ArrowLeft aria-hidden="true" />Voltar para checklists realizados</Link></Button>
      <PageHeader title={title} description="Resultado completo do checklist: datas, fotos, local e respostas." />
      <div className="max-w-4xl"><ChecklistDetailView id={id} layout="page" /></div>
    </div>
  );
}
