import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button, Checkbox, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "ui";
import { setupApi, type DetailOwnerType, type ExecutorMode, type PartListType, type SetupCategory } from "../../../lib/ops/setup-api";
import { notify } from "../../shared/notify";
import { reportSetupError } from "./report-error";
import {
  changeExecutorMode, draftFromCategory, EXECUTOR_MODE_LABELS, ruleInputFromDraft, validateRuleDraft, type RuleDraft,
} from "./setup-logic";

const NONE = "none";

/** Diálogo "Configurar <categoria>": quem detalha, quem realiza e o tipo de lista de peças. */
export function CategoryRuleDialog({ category, users, readOnly, onClose }: {
  category: SetupCategory | null;
  users: { id: string; name: string }[];
  readOnly: boolean;
  onClose(): void;
}) {
  return (
    <Dialog open={category !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      {category ? <RuleForm key={category.id} category={category} users={users} readOnly={readOnly} onClose={onClose} /> : null}
    </Dialog>
  );
}

function RuleForm({ category, users, readOnly, onClose }: {
  category: SetupCategory;
  users: { id: string; name: string }[];
  readOnly: boolean;
  onClose(): void;
}) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<RuleDraft>(() => draftFromCategory(category));
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () => setupApi.saveCategoryRule(category.id, ruleInputFromDraft(draft)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["setup-os"] });
      notify.success(draft.enabled ? `Regra da categoria ${category.name} aplicada.` : `A categoria ${category.name} ficou sem configuração própria.`);
      onClose();
    },
    onError: (error) => reportSetupError(error, "Não foi possível salvar a regra da categoria."),
  });

  const apply = () => {
    const message = validateRuleDraft(draft);
    setProblem(message);
    if (!message) save.mutate();
  };

  const patch = (changes: Partial<RuleDraft>) => setDraft((current) => ({ ...current, ...changes }));
  const toggleExecutor = (id: string, on: boolean) =>
    patch({ executorIds: on ? [...draft.executorIds, id] : draft.executorIds.filter((item) => item !== id) });
  const disabled = readOnly || !draft.enabled;

  return (
    <>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Configurar {category.name}</DialogTitle>
          <DialogDescription>Configurar quem detalha e realiza a O.S. desta categoria.</DialogDescription>
        </DialogHeader>

        <div className="space-y-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id="rule-enabled"
                checked={draft.enabled}
                disabled={readOnly}
                onCheckedChange={(checked) => patch({ enabled: checked === true })}
              />
              <Label htmlFor="rule-enabled">Usar configuração própria para esta categoria</Label>
            </div>
            <p className="pl-6 text-xs text-muted-foreground">
              Sem configuração própria, esta categoria não define responsável nem executor automaticamente.
            </p>
          </div>

          <fieldset className="space-y-3" disabled={disabled}>
            <legend className="text-sm font-semibold">Selecione o executor</legend>
            <p className="text-xs text-muted-foreground">Escolha quem irá realizar a O.S</p>
            <div className="space-y-1.5">
              <Label htmlFor="rule-mode">Como definir o executor?</Label>
              <Select value={draft.executorMode} disabled={disabled} onValueChange={(value) => setDraft(changeExecutorMode(draft, value as ExecutorMode))}>
                <SelectTrigger id="rule-mode" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(EXECUTOR_MODE_LABELS) as ExecutorMode[]).map((mode) => (
                    <SelectItem key={mode} value={mode}>{EXECUTOR_MODE_LABELS[mode]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {draft.executorMode === "specific" ? (
              <div className="space-y-1.5">
                <Label htmlFor="rule-executor">Executor</Label>
                <Select value={draft.executorIds[0] ?? NONE} disabled={disabled} onValueChange={(value) => patch({ executorIds: value === NONE ? [] : [value] })}>
                  <SelectTrigger id="rule-executor" className="w-full"><SelectValue placeholder="Selecionar executor" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Selecionar executor</SelectItem>
                    {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {draft.executorMode === "group" ? (
              <>
                <div className="space-y-1.5">
                  <p className="text-sm font-medium" id="rule-group-label">Selecione os executores</p>
                  {users.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum usuário encontrado</p>
                  ) : (
                    <ul aria-labelledby="rule-group-label" className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
                      {users.map((user) => (
                        <li key={user.id} className="flex items-center gap-2">
                          <Checkbox
                            id={`rule-user-${user.id}`}
                            checked={draft.executorIds.includes(user.id)}
                            disabled={disabled}
                            onCheckedChange={(checked) => toggleExecutor(user.id, checked === true)}
                          />
                          <Label htmlFor={`rule-user-${user.id}`} className="font-normal">{user.name}</Label>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="rule-auction">Decisão</Label>
                  <Select value={draft.firstAccept ? "auction" : "detail"} disabled={disabled} onValueChange={(value) => patch({ firstAccept: value === "auction" })}>
                    <SelectTrigger id="rule-auction" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auction">Regra de leilão (primeiro a aceitar)</SelectItem>
                      <SelectItem value="detail">Definir no detalhamento da O.S</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : null}
          </fieldset>

          <fieldset className="space-y-3" disabled={disabled}>
            <legend className="text-sm font-semibold">Selecione os responsáveis</legend>
            <div className="space-y-1.5">
              <Label htmlFor="rule-detail">Escolha quem irá detalhar a O.S</Label>
              <Select value={draft.detailOwnerType} disabled={disabled} onValueChange={(value) => patch({ detailOwnerType: value as DetailOwnerType })}>
                <SelectTrigger id="rule-detail" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="responsible">Responsável</SelectItem>
                  <SelectItem value="executor">Executor</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {draft.detailOwnerType === "responsible" ? (
              <div className="space-y-1.5">
                <Label htmlFor="rule-responsible">Responsável</Label>
                <Select value={draft.responsibleId || NONE} disabled={disabled} onValueChange={(value) => patch({ responsibleId: value === NONE ? "" : value })}>
                  <SelectTrigger id="rule-responsible" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>Sem responsável fixo</SelectItem>
                    {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </fieldset>

          <fieldset disabled={disabled} className="space-y-1.5">
            <Label htmlFor="rule-parts">Tipo de lista de peças</Label>
            <Select value={draft.partListType || NONE} disabled={disabled} onValueChange={(value) => patch({ partListType: (value === NONE ? "" : value) as PartListType })}>
              <SelectTrigger id="rule-parts" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Não definido</SelectItem>
                <SelectItem value="cavalo">Cavalo</SelectItem>
                <SelectItem value="carreta">Carreta</SelectItem>
              </SelectContent>
            </Select>
          </fieldset>

          {problem ? <p role="alert" className="text-sm text-destructive">{problem}</p> : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          {readOnly ? null : <Button type="button" disabled={save.isPending} onClick={apply}>{save.isPending ? "Aplicando…" : "Aplicar"}</Button>}
        </DialogFooter>
      </DialogContent>
    </>
  );
}
