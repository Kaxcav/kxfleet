/**
 * Treinamentos na página Ajuda: lista (novo / visto em parte / concluído / pulado), "Ver de novo",
 * o interruptor pessoal "Mostrar treinamentos na tela" e o aviso quando a empresa desligou o treinamento.
 * Os treinamentos em si ficam em `features/treinamento/registry.ts`.
 */
import { GraduationCap, Info } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, EmptyState, Label, Switch } from "ui";
import { requestReplay } from "../treinamento/replay";
import { useTrainingContext } from "../treinamento/training-provider";
import { STATUS_LABELS, type TrainingStatus } from "../treinamento/types";

export interface TrainingItem {
  id: string;
  title: string;
  description: string;
  status: TrainingStatus;
  /** Verdadeiro quando o usuário já concluiu ou pulou este treinamento. */
  done: boolean;
}

/** Lista de treinamentos de tela, com a situação de cada um para o usuário atual. */
export function useTrainingItems(): readonly TrainingItem[] {
  return useTrainingContext().items.map(({ training, status }) => ({
    id: training.id,
    title: training.title,
    description: training.summary,
    status,
    done: status === "concluido" || status === "pulado",
  }));
}

/** Vai até a tela do treinamento e o abre de novo. */
export function replayTraining(id: string): void {
  requestReplay(id);
}

export function TrainingSlot() {
  const items = useTrainingItems();
  const { optOut, setOptOut, companyEnabled } = useTrainingContext();
  if (items.length === 0) {
    return (
      <EmptyState
        icon={GraduationCap}
        className="min-h-40 py-8"
        title="Nenhum treinamento disponível"
        description="Quando houver um passo a passo para o seu perfil, ele aparece aqui."
      />
    );
  }
  return (
    <div className="space-y-4">
      {!companyEnabled ? (
        <Alert role="status">
          <Info aria-hidden="true" />
          <AlertTitle>Treinamentos desligados pela sua empresa</AlertTitle>
          <AlertDescription>
            A administração da sua empresa desligou os treinamentos na tela. Por isso eles não abrem. Para voltar a usar, fale com quem administra o sistema.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex items-start justify-between gap-4 rounded-lg border bg-card p-4">
        <div className="min-w-0">
          <Label htmlFor="treinamento-mostrar" className="text-sm font-medium">Mostrar treinamentos na tela</Label>
          <p id="treinamento-mostrar-ajuda" className="mt-1 text-xs text-muted-foreground">
            Ligado, cada tela mostra um passo a passo curto na sua primeira visita. Desligado, nada abre sozinho. Você ainda pode abrir qualquer um com Ver de novo.
          </p>
        </div>
        <Switch
          id="treinamento-mostrar"
          aria-describedby="treinamento-mostrar-ajuda"
          checked={!optOut}
          disabled={!companyEnabled}
          onCheckedChange={(checked) => setOptOut(!checked)}
        />
      </div>

      <ul className="divide-y rounded-lg border bg-card">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                {item.title}
                <Badge variant={item.status === "novo" ? "default" : "outline"}>{STATUS_LABELS[item.status]}</Badge>
              </p>
              <p className="text-xs text-muted-foreground">{item.description}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={!companyEnabled}
              aria-label={`Ver de novo: ${item.title}`}
              onClick={() => replayTraining(item.id)}
            >
              Ver de novo
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
