import { useId, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CheckCircle2, Clock3, GitBranch, Pause, Play, SkipForward, TimerReset, Workflow, XCircle, Zap } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, KpiTile } from "ui";
import { opsApi, type AutomationRobot, type RobotNode } from "../../lib/ops-api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatDecimal, formatPercent } from "./module-utils";

const robotsQueryKey = ["ops", "robots"] as const;
const nodeWidth = 264;
const nodeHeight = 164;
const columnGap = 96;
const rowGap = 24;
const graphPadding = 24;
const graphHeader = 52;

const auditedNodeTypes: Record<string, string> = {
  "trigger:form-answered": "Gatilho por formulário respondido",
  "trigger:preventive": "Gatilho da calculadora preventiva",
  "condition:form-answer": "Condição sobre resposta do checklist",
  "action:update-field": "Atualização automática de campo",
  "action:move-card": "Movimentação de card no Kanban",
  "action:send-email": "Envio de comunicação",
  "action:schedule-formanswer": "Agendamento de formulário e OS",
};

const statusLabels: Record<AutomationRobot["last_status"], string> = {
  success: "Sucesso",
  skipped: "Ignorada",
  failed: "Falha",
};

interface NodePosition {
  x: number;
  y: number;
}

function RobotDag({ robot }: { robot: AutomationRobot }) {
  const markerId = useId().replaceAll(":", "");
  const layout = useMemo(() => {
    const nodesByKey = new Map(robot.nodes.map((node) => [node.node_key, node]));
    const depths = new Map<string, number>();
    const visiting = new Set<string>();

    function depthOf(node: RobotNode): number {
      const cached = depths.get(node.node_key);
      if (cached !== undefined) return cached;
      if (visiting.has(node.node_key)) return 0;
      visiting.add(node.node_key);
      const parents = node.parent_keys.map((key) => nodesByKey.get(key)).filter((parent): parent is RobotNode => Boolean(parent));
      const depth = parents.length === 0 ? 0 : Math.max(...parents.map(depthOf)) + 1;
      visiting.delete(node.node_key);
      depths.set(node.node_key, depth);
      return depth;
    }

    const maxDepth = robot.nodes.reduce((maximum, node) => Math.max(maximum, depthOf(node)), 0);
    const levels = Array.from({ length: maxDepth + 1 }, (_, depth) => robot.nodes.filter((node) => depthOf(node) === depth));
    const maxRows = Math.max(1, ...levels.map((level) => level.length));
    const positions = new Map<string, NodePosition>();

    levels.forEach((level, depth) => {
      const levelHeight = level.length * nodeHeight + Math.max(0, level.length - 1) * rowGap;
      const fullHeight = maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap;
      const offsetY = (fullHeight - levelHeight) / 2;
      level.forEach((node, index) => {
        positions.set(node.node_key, {
          x: graphPadding + depth * (nodeWidth + columnGap),
          y: graphHeader + offsetY + index * (nodeHeight + rowGap),
        });
      });
    });

    return {
      positions,
      levels,
      width: graphPadding * 2 + levels.length * nodeWidth + Math.max(0, levels.length - 1) * columnGap,
      height: graphHeader + graphPadding + maxRows * nodeHeight + Math.max(0, maxRows - 1) * rowGap,
    };
  }, [robot.nodes]);

  if (robot.nodes.length === 0) {
    return <EmptyState icon={Workflow} title="DAG ainda não configurado" description="Este robô não possui gatilhos, condições ou ações para visualizar." />;
  }

  return <div className="overflow-x-auto rounded-lg border bg-muted/20 p-3" aria-label={`Grafo acíclico direcionado do robô ${robot.name}`}>
    <div className="relative min-w-full" style={{ width: layout.width, height: layout.height }}>
      {layout.levels.map((level, depth) => {
        const kind = level[0]?.node_kind;
        const label = kind === "trigger" ? "Trigger" : kind === "condition" ? "Condition" : "Actions";
        return <div key={depth} className="absolute top-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground" style={{ left: graphPadding + depth * (nodeWidth + columnGap), width: nodeWidth }}>
          <span className="grid size-6 place-items-center rounded-full border bg-background font-mono">{depth + 1}</span>{label}
        </div>;
      })}
      <svg className="pointer-events-none absolute inset-0 text-muted-foreground" width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true">
        <defs>
          <marker id={markerId} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
            <path d="M0,0 L8,4 L0,8 Z" fill="currentColor" />
          </marker>
        </defs>
        {robot.nodes.flatMap((node) => node.parent_keys.map((parentKey) => {
          const source = layout.positions.get(parentKey);
          const target = layout.positions.get(node.node_key);
          if (!source || !target) return null;
          const sourceX = source.x + nodeWidth;
          const sourceY = source.y + nodeHeight / 2;
          const targetX = target.x;
          const targetY = target.y + nodeHeight / 2;
          const curve = Math.max(36, (targetX - sourceX) / 2);
          return <path key={`${parentKey}-${node.node_key}`} d={`M ${sourceX} ${sourceY} C ${sourceX + curve} ${sourceY}, ${targetX - curve} ${targetY}, ${targetX} ${targetY}`} fill="none" stroke="currentColor" strokeWidth="1.5" markerEnd={`url(#${markerId})`} opacity="0.65" />;
        }))}
      </svg>
      {robot.nodes.map((node) => {
        const position = layout.positions.get(node.node_key);
        if (!position) return null;
        const Icon = node.node_kind === "trigger" ? Zap : node.node_kind === "condition" ? GitBranch : Play;
        const kindLabel = node.node_kind === "trigger" ? "Trigger" : node.node_kind === "condition" ? "Condition" : "Action";
        return <article key={node.node_key} className="absolute flex flex-col rounded-lg border bg-card p-3 shadow-sm" style={{ left: position.x, top: position.y, width: nodeWidth, height: nodeHeight }}>
          <div className="flex items-center justify-between gap-2">
            <Badge variant={node.node_kind === "trigger" ? "secondary" : node.node_kind === "condition" ? "outline" : "default"}><Icon aria-hidden="true" />{kindLabel}</Badge>
            <span className="font-mono text-[10px] text-muted-foreground">{node.node_key}</span>
          </div>
          <h4 className="mt-2 line-clamp-3 text-sm font-medium leading-5">{node.label}</h4>
          <code className="mt-auto block truncate pt-2 font-mono text-[10px] text-muted-foreground" title={auditedNodeTypes[node.type] ?? node.type}>{node.type}</code>
        </article>;
      })}
    </div>
  </div>;
}

export function OrquestradorPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: robotsQueryKey, queryFn: () => opsApi.listRobots() });
  const execute = useMutation({
    mutationFn: (id: string) => opsApi.executeRobot(id),
    onSuccess: ({ robot }) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: current.items.map((item) => item.id === robot.id ? robot : item) } : current);
      toast.success(`Disparo de “${robot.name}” executado com sucesso.`);
    },
    onError: (error) => toast.error(error.message),
  });
  const toggle = useMutation({
    mutationFn: (id: string) => opsApi.toggleRobot(id),
    onSuccess: (robot) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: current.items.map((item) => item.id === robot.id ? robot : item) } : current);
      toast.success(robot.enabled ? "Robô ativado." : "Robô pausado.");
    },
    onError: (error) => toast.error(error.message),
  });

  const header = <ModuleHeader slug="orquestrador" title="Orquestrador de robôs" description="Automações auditáveis com gatilhos, condições e ações conectadas em um DAG visual." />;
  if (query.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (query.error) return <>{header}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const robots = query.data.items;
  const activeRobots = robots.filter((robot) => robot.enabled).length;
  const runs = robots.reduce((total, robot) => total + robot.runs_count, 0);
  const successful = robots.filter((robot) => robot.last_status === "success").length;
  const successRate = robots.length > 0 ? (successful / robots.length) * 100 : 0;
  const savedHours = (runs * 12) / 60;

  return <div>
    {header}
    <section aria-label="KPIs de automação" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Robôs ativos" value={`${activeRobots}/${robots.length}`} intent={activeRobots > 0 ? "ok" : "neutral"} />
      <KpiTile label="Execuções no período" value={runs} intent="neutral" />
      <KpiTile label="Taxa de sucesso" value={formatPercent(successRate)} intent={successRate >= 90 ? "ok" : "warn"} />
      <KpiTile label="Tempo economizado" value={`${formatDecimal(savedHours, 1)} h`} intent="ok" />
    </section>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">A taxa considera a última execução de cada robô. O tempo economizado é uma estimativa de 12 minutos de trabalho manual evitados por execução.</p>

    {robots.length === 0 ? <div className="mt-6"><EmptyState icon={Bot} title="Nenhum robô configurado" description="Quando uma automação for cadastrada, seus gatilhos e ações aparecerão aqui." action={<Button onClick={() => void query.refetch()}>Atualizar robôs</Button>} /></div> : <div className="mt-6 space-y-6">
      {robots.map((robot) => {
        const executing = execute.isPending && execute.variables === robot.id;
        const toggling = toggle.isPending && toggle.variables === robot.id;
        return <Card key={robot.id}>
          <CardHeader>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="max-w-4xl">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="flex items-center gap-2"><Bot className="size-5" aria-hidden="true" />{robot.name}</CardTitle>
                  <Badge variant={robot.enabled ? "secondary" : "outline"}>{robot.enabled ? "Ativo" : "Pausado"}</Badge>
                </div>
                <CardDescription className="mt-2 leading-6">{robot.description}</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate(robot.id)} aria-pressed={robot.enabled}>
                  {robot.enabled ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}{toggling ? "Salvando…" : robot.enabled ? "Pausar" : "Ativar"}
                </Button>
                <Button disabled={execute.isPending} onClick={() => execute.mutate(robot.id)}>
                  <Play aria-hidden="true" />{executing ? "Executando disparo…" : "Executar / Simular Disparo Agora"}
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="mb-4 grid gap-3 rounded-lg border bg-muted/20 p-3 text-sm sm:grid-cols-3">
              <div><span className="block text-xs text-muted-foreground">Gatilho configurado</span><code className="mt-1 block text-xs">{robot.trigger_summary}</code></div>
              <div><span className="block text-xs text-muted-foreground">Execuções acumuladas</span><strong className="mt-1 block font-mono tabular-nums">{robot.runs_count}</strong></div>
              <div><span className="block text-xs text-muted-foreground">Última execução</span><span className="mt-1 flex flex-wrap items-center gap-2"><Badge variant={robot.last_status === "success" ? "secondary" : robot.last_status === "failed" ? "destructive" : "outline"}>{robot.last_status === "success" ? <CheckCircle2 aria-hidden="true" /> : robot.last_status === "failed" ? <XCircle aria-hidden="true" /> : <SkipForward aria-hidden="true" />}{statusLabels[robot.last_status]}</Badge><time className="text-xs text-muted-foreground" dateTime={robot.last_run_at}>{formatDateTime(robot.last_run_at)}</time></span></div>
            </div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="flex items-center gap-2 text-sm font-semibold"><Workflow className="size-4" aria-hidden="true" />DAG visual da automação</h3>
              <span className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 aria-hidden="true" />Fluxo da esquerda para a direita</span>
            </div>
            <RobotDag robot={robot} />
            <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><TimerReset className="size-3.5" aria-hidden="true" />As ramificações representam ações em paralelo; cada seta preserva a dependência configurada entre os nós.</p>
          </CardContent>
        </Card>;
      })}
    </div>}
  </div>;
}
