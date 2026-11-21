import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "ui";
import { boardsApi } from "../../lib/ops/boards-api";
import { boardsAssetsApi, type SkippedBoardAsset } from "../../lib/ops/boards-assets-api";
import { invalidateBusiness, useBusinessContext } from "../shared/api";
import { notify } from "../shared/notify";
import { invalidateOrders } from "../modulos/os/os-data";
import { BOARDS_KEY } from "../modulos/quadro/quadro-data";
import {
  ADD_TO_PROCESS_CONFIRM_LABEL,
  ADD_TO_PROCESS_DIALOG_DESCRIPTION,
  ADD_TO_PROCESS_DIALOG_TITLE,
  ADD_TO_PROCESS_FIELD_BOARD_LABEL,
  ADD_TO_PROCESS_FIELD_STAGE_LABEL,
  evaluateAddAssetsError,
  evaluateAddAssetsResponse,
  selectableProcessBoards,
  selectProcessBoard,
  stagesForProcessBoard,
  validateAddAssetsToProcess,
} from "./adicionar-no-processo-logic";

export interface AdicionarNoProcessoDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  selectedIds: ReadonlySet<string>;
  onClearSelection(): void;
}

interface DialogFeedback {
  kind: "validation" | "error" | "some_skipped";
  message: string;
  skipped: SkippedBoardAsset[];
}

function AdicionarNoProcessoForm({
  selectedIds,
  onClearSelection,
  onClose,
}: {
  selectedIds: ReadonlySet<string>;
  onClearSelection(): void;
  onClose(): void;
}) {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const [boardId, setBoardId] = useState("");
  const [stageId, setStageId] = useState("");
  const [feedback, setFeedback] = useState<DialogFeedback | null>(null);

  const boardsQuery = useQuery({
    queryKey: [BOARDS_KEY, tenantId, "adicionar-no-processo"],
    queryFn: () => boardsApi.list(""),
  });

  const processBoards = selectableProcessBoards(boardsQuery.data?.items ?? []);
  const stages = stagesForProcessBoard(processBoards, boardId);

  const addMutation = useMutation({
    mutationFn: (input: { vehicle_ids: string[]; stage_id: string }) =>
      boardsAssetsApi.addAssets(input),
    onSuccess: (response) => {
      invalidateBusiness(queryClient);
      invalidateOrders(queryClient);
      void queryClient.invalidateQueries({ queryKey: [BOARDS_KEY] });

      const outcome = evaluateAddAssetsResponse(response);
      if (outcome.kind === "all_added") {
        notify.success(outcome.message);
        onClearSelection();
        onClose();
        return;
      }

      setFeedback({
        kind: "some_skipped",
        message: outcome.message,
        skipped: outcome.skipped,
      });
      notify.warning(outcome.message);
    },
    onError: (error) => {
      const outcome = evaluateAddAssetsError(error);
      setFeedback({
        kind: "error",
        message: outcome.message,
        skipped: [],
      });
      notify.errorText(outcome.message);
    },
  });

  const handleBoardChange = (nextBoardId: string) => {
    const next = selectProcessBoard(processBoards, nextBoardId);
    setBoardId(next.boardId);
    setStageId(next.stageId);
    setFeedback(null);
  };

  const handleStageChange = (nextStageId: string) => {
    setStageId(nextStageId);
    setFeedback(null);
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const validation = validateAddAssetsToProcess({
      boardId,
      stageId,
      vehicleIds: Array.from(selectedIds),
      boards: boardsQuery.data ? processBoards : undefined,
    });
    if (!validation.ok) {
      setFeedback({
        kind: "validation",
        message: validation.message,
        skipped: [],
      });
      notify.errorText(validation.message);
      return;
    }

    setFeedback(null);
    addMutation.mutate({
      vehicle_ids: validation.vehicleIds,
      stage_id: validation.stageId,
    });
  };

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div>
        <Label htmlFor="adicionar-processo-board">{ADD_TO_PROCESS_FIELD_BOARD_LABEL}</Label>
        <Select value={boardId} onValueChange={handleBoardChange}>
          <SelectTrigger
            id="adicionar-processo-board"
            className="mt-2 w-full"
            aria-label={ADD_TO_PROCESS_FIELD_BOARD_LABEL}
          >
            <SelectValue placeholder="Selecione o processo" />
          </SelectTrigger>
          <SelectContent>
            {processBoards.map((board) => (
              <SelectItem key={board.id} value={board.id}>
                {board.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div>
        <Label htmlFor="adicionar-processo-stage">{ADD_TO_PROCESS_FIELD_STAGE_LABEL}</Label>
        <Select
          value={stageId}
          disabled={!boardId || stages.length === 0}
          onValueChange={handleStageChange}
        >
          <SelectTrigger
            id="adicionar-processo-stage"
            className="mt-2 w-full"
            aria-label={ADD_TO_PROCESS_FIELD_STAGE_LABEL}
          >
            <SelectValue placeholder="Selecione a etapa" />
          </SelectTrigger>
          <SelectContent>
            {stages.map((stage) => (
              <SelectItem key={stage.id} value={stage.id}>
                {stage.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {feedback && (feedback.kind === "validation" || feedback.kind === "error") ? (
        <p className="text-sm text-status-fail" role="alert">
          {feedback.message}
        </p>
      ) : null}

      {feedback && feedback.kind === "some_skipped" ? (
        <div
          className="space-y-2 rounded-md border border-status-warn/40 bg-status-warn/10 p-3 text-sm"
          role="alert"
        >
          <p className="font-medium text-foreground">{feedback.message}</p>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs" aria-label="Ativos não adicionados">
            {feedback.skipped.map((item) => (
              <li
                key={`${item.vehicle_id}-${item.plate}`}
                className="flex flex-wrap items-baseline justify-between gap-2 border-t border-border/60 pt-1 first:border-t-0 first:pt-0"
              >
                <span className="font-mono font-semibold text-foreground">
                  {item.plate || item.vehicle_id}
                </span>
                <span className="text-muted-foreground">{item.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancelar
        </Button>
        <Button type="submit" disabled={addMutation.isPending}>
          {ADD_TO_PROCESS_CONFIRM_LABEL}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AdicionarNoProcessoDialog({
  open,
  onOpenChange,
  selectedIds,
  onClearSelection,
}: AdicionarNoProcessoDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{ADD_TO_PROCESS_DIALOG_TITLE}</DialogTitle>
          <DialogDescription>{ADD_TO_PROCESS_DIALOG_DESCRIPTION}</DialogDescription>
        </DialogHeader>
        <AdicionarNoProcessoForm
          key={open ? "open" : "closed"}
          selectedIds={selectedIds}
          onClearSelection={onClearSelection}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
