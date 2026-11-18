/** "Avançar para…": só para O.S. fora do fluxo da oficina (nele a etapa muda sozinha e o servidor recusa o avanço). */
import { useQuery } from "@tanstack/react-query";
import { Button } from "ui";
import type { ServiceOrderItem } from "../../../lib/ops-api";
import { workshopApi } from "../../../lib/ops/workshop-api";
import { useBusinessContext } from "../../shared/api";
import { canAdvanceManually } from "./os-workshop-logic";

export function AdvanceButton({ order, label, pending, onAdvance }: { order: ServiceOrderItem; label: string; pending: boolean; onAdvance(): void }) {
  const { tenantId } = useBusinessContext();
  // Mesma chave da visão do detalhe: abrir o detalhe depois aproveita a resposta.
  const query = useQuery({ queryKey: ["os-workshop", tenantId, order.id], staleTime: 60_000, retry: false, queryFn: () => workshopApi.view(order.id) });
  // Enquanto não se sabe (carregando ou erro) o botão não aparece: melhor não oferecer um avanço que o servidor recusaria.
  if (!query.data || !canAdvanceManually(query.data.has_flow)) return null;
  return <Button size="sm" className="mt-3 w-full" disabled={pending} onClick={onAdvance}>{label}</Button>;
}
