/** Coluna do quadro = etapa da empresa: cabeçalho com meta e vagas, menu de ações e configuração. */
import { useState, type ReactNode } from "react";
import { useDroppable } from "@dnd-kit/core";
import { Clock3, MoreHorizontal } from "lucide-react";
import {
  Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DropdownMenu, DropdownMenuContent,
  DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import type { BoardStage, DurationUnit, StageStep } from "../../../lib/ops/boards-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import type { QuadroActions } from "./quadro-data";
import { ColorPicker } from "./quadro-labels-dialog";
import {
  parseWipLimit, slaPatch, stageCountLabel, stageIsFull, stageMoveDisabled, stageSlaField, stageTimeLabel, STEP_HELP, STEP_OPTIONS,
  UNIT_OPTIONS,
} from "./quadro-logic";

type SettingsMode = "rename" | "goal";

interface ColumnProps {
  stage: BoardStage;
  stages: BoardStage[];
  canOperate: boolean;
  /** Menu da etapa (criar, editar, mover, excluir): só o administrador. */
  canManageStages: boolean;
  actions: QuadroActions;
  children: ReactNode;
  /** Quantos cartões aparecem com os filtros atuais. */
  shown: number;
  filtered: boolean;
}

export function QuadroColuna({ stage, stages, canOperate, canManageStages, actions, children, shown, filtered }: ColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, disabled: !canOperate });
  const [settings, setSettings] = useState<SettingsMode | null>(null);
  const [removing, setRemoving] = useState(false);
  const time = stageTimeLabel(stage);
  const full = stageIsFull(stage.card_count, stage.wip_limit);
  const add = (side: "left" | "right") => actions.createStage.mutate({ side, relative_to: stage.id }, { onSuccess: () => notify.success("Etapa adicionada.") });
  return <section ref={setNodeRef} aria-label={`Etapa ${stage.title}`} className={`flex w-80 shrink-0 flex-col rounded-lg border bg-muted/20 p-3 ${isOver ? "ring-2 ring-ring" : ""}`}>
    <div className="mb-3 space-y-2">
      <div className="h-1 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2">
        <h4 className="flex min-w-0 items-center gap-2 text-sm font-semibold leading-5"><span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: stage.color }} aria-hidden="true" /><span className="truncate" title={stage.title}>{stage.title}</span></h4>
        <div className="flex shrink-0 items-center gap-1">
          <Badge variant={full ? "destructive" : "secondary"}>{stageCountLabel(stage.card_count, stage.wip_limit)}</Badge>
          {canManageStages ? <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Menu da etapa ${stage.title}`}><MoreHorizontal aria-hidden="true" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => add("left")}>Adicionar etapa à esquerda</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => add("right")}>Adicionar etapa à direita</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={stageMoveDisabled(stages, stage.id, "right")} onSelect={() => actions.moveStage.mutate({ id: stage.id, direction: "right" })}>Mover etapa para direita</DropdownMenuItem>
              <DropdownMenuItem disabled={stageMoveDisabled(stages, stage.id, "left")} onSelect={() => actions.moveStage.mutate({ id: stage.id, direction: "left" })}>Mover etapa para esquerda</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setSettings("rename")}>Renomear e cor</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSettings("goal")}>Meta, vagas e situação</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}>Excluir etapa</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu> : null}
        </div>
      </div>
      {time ? <p className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="size-3.5" aria-hidden="true" />{time}</p> : null}
      {full ? <p className="text-xs font-medium text-status-fail">Etapa cheia</p> : null}
      <p className={`text-xs ${stage.overdue_count > 0 ? "font-medium text-status-fail" : "text-muted-foreground"}`}>Cards fora do prazo: {stage.overdue_count}</p>
    </div>
    <div className="min-h-24 flex-1 space-y-3">
      {shown === 0 ? <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">{filtered && stage.card_count > 0 ? "Nenhum cartão com estes filtros" : "Nenhum cartão nesta etapa"}</p> : null}
      {children}
    </div>
    {settings ? <StageSettingsDialog stage={stage} mode={settings} actions={actions} onClose={() => setSettings(null)} /> : null}
    {removing ? <ConfirmDialog open onOpenChange={(open) => { if (!open) setRemoving(false); }} title={`Excluir a etapa ${stage.title}?`} description="A etapa só pode ser excluída se estiver sem cartões e se não for a última de abertura nem a última de conclusão. Isso não pode ser desfeito." confirmLabel="Excluir etapa" pending={actions.deleteStage.isPending} onConfirm={() => actions.deleteStage.mutate(stage.id, { onSuccess: () => notify.success("Etapa excluída."), onSettled: () => setRemoving(false) })} /> : null}
  </section>;
}

function StageSettingsDialog({ stage, mode, actions, onClose }: { stage: BoardStage; mode: SettingsMode; actions: QuadroActions; onClose(): void }) {
  const initial = stageSlaField(stage);
  const [name, setName] = useState(stage.title);
  const [color, setColor] = useState(stage.color);
  const [slaValue, setSlaValue] = useState(initial.value);
  const [slaUnit, setSlaUnit] = useState<DurationUnit>(initial.unit);
  const [wip, setWip] = useState(stage.wip_limit === null ? "" : String(stage.wip_limit));
  const [step, setStep] = useState<StageStep>(stage.step);
  const save = () => {
    if (mode === "rename") {
      const text = name.trim();
      if (!text) { notify.errorText("Escreva o nome da etapa."); return; }
      actions.patchStage.mutate({ id: stage.id, patch: { name: text, color } }, { onSuccess: () => { notify.success("Etapa salva."); onClose(); } });
      return;
    }
    const sla = slaPatch(slaValue, slaUnit);
    if (!sla) { notify.errorText("Use um número maior que zero na meta de tempo."); return; }
    const limit = parseWipLimit(wip);
    if (limit === undefined) { notify.errorText("O limite de vagas precisa ser um número inteiro maior que zero."); return; }
    actions.patchStage.mutate({ id: stage.id, patch: { ...sla, wip_limit: limit, ...(step !== stage.step ? { step } : {}) } }, { onSuccess: () => { notify.success("Etapa salva."); onClose(); } });
  };
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{mode === "rename" ? `Renomear e cor · ${stage.title}` : `Meta, vagas e situação · ${stage.title}`}</DialogTitle>
        <DialogDescription>{mode === "rename" ? "O nome e a cor aparecem no alto da coluna." : "Quando a meta e as vagas estão definidas, elas aparecem no alto da coluna."}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
        {mode === "rename" ? <>
          <div><Label htmlFor="stage-name">Nome da etapa</Label><Input id="stage-name" className="mt-2" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} /></div>
          <div><Label htmlFor="stage-color">Cor da etapa</Label><ColorPicker id="stage-color" value={color} onChange={setColor} label="Cor da etapa" /></div>
        </> : <>
          <div>
            <Label htmlFor="stage-sla">SLA - Tempo médio na coluna</Label>
            <div className="mt-2 flex gap-2">
              <Input id="stage-sla" inputMode="decimal" placeholder="Sem meta" value={slaValue} onChange={(event) => setSlaValue(event.target.value)} />
              <Select value={slaUnit} onValueChange={(value) => setSlaUnit(value as DurationUnit)}>
                <SelectTrigger className="w-36" aria-label="Unidade da meta"><SelectValue /></SelectTrigger>
                <SelectContent>{UNIT_OPTIONS.map((unit) => <SelectItem key={unit.value} value={unit.value}>{unit.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div><Label htmlFor="stage-wip">Limite de vagas</Label><Input id="stage-wip" className="mt-2" inputMode="numeric" placeholder="Sem limite" value={wip} onChange={(event) => setWip(event.target.value)} /></div>
          <div>
            <Label htmlFor="stage-step">Situação da etapa</Label>
            <Select value={step} onValueChange={(value) => setStep(value as StageStep)}>
              <SelectTrigger id="stage-step" className="mt-2 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{STEP_OPTIONS.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
            </Select>
            <p className="mt-2 text-xs text-muted-foreground">{STEP_HELP}{stage.card_count > 0 ? " Esta etapa tem cartões; para mudar a situação, mova os cartões antes." : ""}</p>
          </div>
        </>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={actions.patchStage.isPending}>Salvar</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
