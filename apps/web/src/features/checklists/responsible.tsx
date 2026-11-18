import { Badge } from "ui";
import { responsibleOf } from "./checklist-list";

/** Responsável do checklist: o nome e, quando veio por link de preenchimento, o selo discreto "Por link". */
export function ResponsibleCell({ item }: { item: { origin?: string; responder_name?: string; inspector_name?: string | null } }) {
  const { name, viaLink } = responsibleOf(item);
  if (!viaLink) return <>{name}</>;
  return <span className="inline-flex flex-wrap items-center gap-1.5">{name}<Badge variant="outline" className="font-normal text-muted-foreground">Por link</Badge></span>;
}
