/** Cartão "Robôs": lista, histórico de atividades e editor em passos. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog, DialogContent, DialogDescription,
  DialogFooter, DialogHeader, DialogTitle, Skeleton, Tabs, TabsList, TabsTrigger,
} from "ui";
import { robotErrorText, robotsApi, type Robot, type RobotExecuteResult } from "../../../lib/ops/robots-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { ErrorState, formatDateTime } from "../../shared/states";
import { useOsAccess } from "../os/os-data";
import { SelectField, TextField } from "./robot-fields";
import { RobotEditor } from "./robot-editor";
import { RobotHistory, activitiesKey } from "./robot-history";
import {
  TRIGGER_LABELS, TRIGGER_TYPES, draftFromNodes, draftFromRobot, emptyDraft, filterRobots, lastRunText, type RobotDraft, robotPermissions, type SituationFilter,
} from "./robots-logic";

const robotsKey = ["ops", "robots", "list"] as const;
const catalogKey = ["ops", "robots", "catalog"] as const;
const templatesKey = ["ops", "robots", "templates"] as const;

type View = { kind: "list" } | { kind: "choose" } | { kind: "editor"; draft: RobotDraft; robot?: Robot };

export function RobotsSection() {
  const queryClient = useQueryClient();
  const access = useOsAccess();
  const { canOperate: can, canDelete } = robotPermissions(access);
  const [tab, setTab] = useState<"robots" | "history">("robots");
  const [view, setView] = useState<View>({ kind: "list" });
  const [filters, setFilters] = useState<{ situation: SituationFilter; trigger: string }>({ situation: "all", trigger: "" });
  const [historyRobotId, setHistoryRobotId] = useState("");
  const [renaming, setRenaming] = useState<Robot | null>(null);
  const [deleting, setDeleting] = useState<Robot | null>(null);
  const [running, setRunning] = useState<Robot | null>(null);
  const [result, setResult] = useState<RobotExecuteResult | null>(null);

  const robots = useQuery({ queryKey: robotsKey, queryFn: () => robotsApi.list() });
  const editing = view.kind !== "list";
  const catalog = useQuery({ queryKey: catalogKey, queryFn: () => robotsApi.catalog(), enabled: editing });
  const templates = useQuery({ queryKey: templatesKey, queryFn: () => robotsApi.templates(), enabled: view.kind === "choose" });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["ops", "robots"] });
  };
  const fail = (fallback: string) => (error: unknown) => notify.errorText(robotErrorText(error, fallback));

  const toggle = useMutation({
    mutationFn: (id: string) => robotsApi.toggle(id),
    onSuccess: (r) => { notify.success(r.enabled ? `Robô ${r.name} ligado.` : `Robô ${r.name} desligado.`); refresh(); },
    onError: fail("Não foi possível ligar ou desligar o robô."),
  });
  const duplicate = useMutation({
    mutationFn: (id: string) => robotsApi.duplicate(id),
    onSuccess: (r) => { notify.success(`Robô ${r.name} criado. Ele começa desligado.`); refresh(); },
    onError: fail("Não foi possível duplicar o robô."),
  });
  const remove = useMutation({
    mutationFn: (id: string) => robotsApi.remove(id),
    onSuccess: () => { notify.success(`Robô ${deleting?.name ?? ""} excluído.`); setDeleting(null); refresh(); },
    onError: fail("Não foi possível excluir o robô."),
  });
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => robotsApi.update(id, { name }),
    onSuccess: (r) => { notify.success(`Robô renomeado para ${r.name}.`); setRenaming(null); refresh(); },
    onError: fail("Não foi possível renomear o robô."),
  });
  const execute = useMutation({
    mutationFn: (id: string) => robotsApi.execute(id),
    onSuccess: (r) => { setRunning(null); setResult(r); refresh(); },
    onError: (error) => { setRunning(null); notify.errorText(robotErrorText(error, "Não foi possível executar o robô.")); },
  });

  const backToList = () => setView({ kind: "list" });
  const items = robots.data?.items ?? [];
  const visible = filterRobots(items, filters);

  const header = (
    <CardHeader>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2"><Bot className="size-5" aria-hidden="true" /> Robôs</CardTitle>
          <CardDescription>Um robô espera por um gatilho, confere condições e faz as ações que você escolher. Tudo o que ele fez fica no histórico de atividades.</CardDescription>
        </div>
        {can && view.kind === "list" ? <Button size="sm" onClick={() => setView({ kind: "choose" })}>Novo Robô</Button> : null}
      </div>
    </CardHeader>
  );

  if (view.kind !== "list") {
    return (
      <Card className="border-border">
        {header}
        <CardContent>
          <h3 className="mb-4 text-base font-semibold">{view.kind === "editor" && view.robot ? `Editar: ${view.robot.name}` : "Novo Robô"}</h3>
          {catalog.isPending ? <div role="status" aria-label="Carregando opções"><Skeleton className="h-32 w-full" /></div> : null}
          {catalog.isError ? <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} title="Não foi possível carregar as opções do robô" /> : null}
          {catalog.data && view.kind === "choose" ? (
            <div className="space-y-4">
              <p className="text-sm font-medium">Começar de um modelo</p>
              {templates.isPending ? <Skeleton className="h-16 w-full" /> : null}
              {templates.isError ? <ErrorState error={templates.error} onRetry={() => void templates.refetch()} title="Não foi possível carregar os modelos" /> : null}
              {templates.data && templates.data.items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum modelo disponível.</p> : null}
              <ul className="grid gap-3 md:grid-cols-2">
                {(templates.data?.items ?? []).map((t) => (
                  <li key={t.id} className="rounded-lg border p-4">
                    <p className="text-sm font-semibold">{t.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t.description}</p>
                    <Button className="mt-3" size="sm" onClick={() => setView({ kind: "editor", draft: draftFromNodes(t.name, t.description, t.nodes) })}>Usar este modelo</Button>
                  </li>
                ))}
                <li className="rounded-lg border p-4">
                  <p className="text-sm font-semibold">Em branco</p>
                  <p className="mt-1 text-xs text-muted-foreground">Monte o robô do zero.</p>
                  <Button className="mt-3" size="sm" variant="outline" onClick={() => setView({ kind: "editor", draft: emptyDraft() })}>Começar em branco</Button>
                </li>
              </ul>
              <Button variant="ghost" onClick={backToList}>Cancelar</Button>
            </div>
          ) : null}
          {catalog.data && view.kind === "editor" ? (
            <RobotEditor initial={view.draft} robot={view.robot} catalog={catalog.data} onCancel={backToList}
              onSaved={() => { backToList(); refresh(); }} />
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-border">
      {header}
      <CardContent className="space-y-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v === "history" ? "history" : "robots")}>
          <TabsList>
            <TabsTrigger value="robots">Robôs</TabsTrigger>
            <TabsTrigger value="history">Histórico de atividades</TabsTrigger>
          </TabsList>
        </Tabs>

        {tab === "history" ? (
          robots.isError ? <ErrorState error={robots.error} onRetry={() => void robots.refetch()} /> :
            <RobotHistory robots={items} robotId={historyRobotId} onRobotIdChange={setHistoryRobotId} />
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
              <SelectField label="Situação" value={filters.situation} onChange={(v) => setFilters((f) => ({ ...f, situation: v as SituationFilter }))}
                options={[{ value: "all", label: "Todas" }, { value: "on", label: "Ligada" }, { value: "off", label: "Desligada" }]} />
              <SelectField label="Gatilho" value={filters.trigger} onChange={(v) => setFilters((f) => ({ ...f, trigger: v }))} placeholder="Todos"
                options={TRIGGER_TYPES.map((value) => ({ value, label: TRIGGER_LABELS[value] ?? value }))} />
            </div>
            {robots.isPending ? <div role="status" aria-label="Carregando robôs" className="space-y-2"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div> : null}
            {robots.isError ? <ErrorState error={robots.error} onRetry={() => void robots.refetch()} title="Não foi possível carregar os robôs" /> : null}
            {robots.data && items.length === 0 ? (
              <div className="rounded-lg border border-dashed p-8 text-center">
                <p className="text-sm font-medium">Nenhum robô cadastrado</p>
                <p className="mt-1 text-sm text-muted-foreground">{can ? "Crie o primeiro robô: escolha o gatilho, as condições e as ações." : "Quem opera o sistema pode criar robôs."}</p>
                {can ? <Button className="mt-4" onClick={() => setView({ kind: "choose" })}>Novo Robô</Button> : null}
              </div>
            ) : null}
            {robots.data && items.length > 0 && visible.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Nenhum robô com esses filtros.</p> : null}
            <ul className="grid gap-4 md:grid-cols-2">
              {visible.map((robot) => (
                <li key={robot.id} className="rounded border border-border bg-card p-4 shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold">{robot.name}</h4>
                      <p className="mt-1 text-xs text-muted-foreground">{robot.description || "Sem descrição"}</p>
                    </div>
                    <Badge variant={robot.enabled ? "secondary" : "outline"}>{robot.enabled ? "Ligada" : "Desligada"}</Badge>
                  </div>
                  <p className="mt-3 text-xs text-muted-foreground">Gatilho: <span className="font-medium text-foreground">{robot.trigger_summary || TRIGGER_LABELS[robot.trigger_type]}</span></p>
                  <p className="mt-1 text-xs text-muted-foreground">{lastRunText(robot, formatDateTime)}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {can ? <Button size="sm" variant="outline" onClick={() => setView({ kind: "editor", draft: draftFromRobot(robot), robot })}>Editar</Button> : null}
                    {can ? <Button size="sm" variant="outline" onClick={() => setRenaming(robot)}>Renomear</Button> : null}
                    {can ? <Button size="sm" variant="outline" disabled={duplicate.isPending} onClick={() => duplicate.mutate(robot.id)}>Duplicar</Button> : null}
                    {can ? <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate(robot.id)}>{robot.enabled ? "Desligar" : "Ligar"}</Button> : null}
                    <Button size="sm" variant="outline" onClick={() => { setHistoryRobotId(robot.id); setTab("history"); }}>Histórico de atividades</Button>
                    {can && robot.trigger_type === "schedule" ? <Button size="sm" onClick={() => setRunning(robot)}>Executar agora</Button> : null}
                    {canDelete ? <Button size="sm" variant="destructive" onClick={() => setDeleting(robot)}>Excluir</Button> : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>

      {renaming ? <RenameDialog robot={renaming} pending={rename.isPending} onClose={() => setRenaming(null)} onSave={(name) => rename.mutate({ id: renaming.id, name })} /> : null}
      {deleting ? (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setDeleting(null); }} title={`Excluir o robô ${deleting.name}?`}
          description="O robô e o histórico de atividades dele são apagados. Isto não pode ser desfeito." confirmLabel="Excluir" pending={remove.isPending}
          onConfirm={() => remove.mutate(deleting.id)} />
      ) : null}
      {running ? (
        <ConfirmDialog open onOpenChange={(open) => { if (!open) setRunning(null); }} title={`Executar o robô ${running.name} agora?`}
          description="O robô roda já, fora do horário, e faz as ações dele de verdade." confirmLabel="Executar agora" tone="default" pending={execute.isPending}
          onConfirm={() => execute.mutate(running.id)} />
      ) : null}
      {result ? (
        <Dialog open onOpenChange={(open) => { if (!open) setResult(null); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{result.executed ? `${result.robot.name} executou` : `${result.robot.name} não executou`}</DialogTitle>
              <DialogDescription>{result.detail || (result.executed ? "Execução concluída." : "Nada foi feito.")}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => { setHistoryRobotId(result.robot.id); setTab("history"); setResult(null); void queryClient.invalidateQueries({ queryKey: activitiesKey }); }}>Ver no histórico</Button>
              <Button onClick={() => setResult(null)}>Fechar</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </Card>
  );
}

function RenameDialog({ robot, pending, onClose, onSave }: { robot: Robot; pending: boolean; onClose(): void; onSave(name: string): void }) {
  const [name, setName] = useState(robot.name);
  const valid = name.trim().length > 0;
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={(e) => { e.preventDefault(); if (valid && !pending) onSave(name.trim()); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Renomear o robô</DialogTitle>
            <DialogDescription>Só o nome muda; o resto do robô fica como está.</DialogDescription>
          </DialogHeader>
          <TextField label="Nome do robô" value={name} onChange={setName} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancelar</Button>
            <Button type="submit" disabled={!valid || pending}>{pending ? "Salvando..." : "Salvar"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
