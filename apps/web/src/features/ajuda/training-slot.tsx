/**
 * PONTO DE EXTENSÃO da frente de treinamento (Web-D).
 *
 * A página Ajuda mostra `TrainingSlot`. Hoje não há treinamentos cadastrados, então aparece o aviso "em breve".
 * Para preencher: devolver os treinamentos em `useTrainingItems()` (id, título, descrição) e tratar o
 * "Ver de novo" em `replayTraining(id)` (reabrir o passo a passo daquela tela). Nada mais precisa mudar na página.
 */
import { GraduationCap } from "lucide-react";
import { Button, EmptyState } from "ui";

export interface TrainingItem {
  id: string;
  title: string;
  description: string;
  /** Verdadeiro quando o usuário já concluiu ou pulou este treinamento. */
  done?: boolean;
}

/** Lista de treinamentos de tela. A frente de treinamento troca este retorno pela lista real. */
export function useTrainingItems(): readonly TrainingItem[] {
  return [];
}

/** Reabre o treinamento da tela. A frente de treinamento implementa; até lá não faz nada. */
export function replayTraining(id: string): void {
  void id;
}

export function TrainingSlot() {
  const items = useTrainingItems();
  if (items.length === 0) {
    return (
      <EmptyState
        icon={GraduationCap}
        className="min-h-40 py-8"
        title="Treinamentos em breve"
        description="Em breve cada tela terá um passo a passo curto, e você poderá rever quando quiser."
      />
    );
  }
  return (
    <ul className="divide-y rounded-lg border bg-card">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">{item.title}</p>
            <p className="text-xs text-muted-foreground">{item.description}</p>
          </div>
          <Button variant="outline" size="sm" onClick={() => replayTraining(item.id)}>Ver de novo</Button>
        </li>
      ))}
    </ul>
  );
}
