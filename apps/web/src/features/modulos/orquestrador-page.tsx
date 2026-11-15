import { useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { 
  Bot, Clock3, Workflow, Plus, Trash2, ArrowRight, PlayCircle, ShieldAlert, Move
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "ui";
import { opsApi, type AutomationRobot, type RobotTriggerType } from "../../lib/ops-api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { useEnterpriseStore, type ChecklistFlowNode, type ChecklistFlowEdge } from "../../lib/enterprise-lgpd";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const robotsQueryKey = ["ops", "robots"] as const;
const orgQueryKey = ["org"] as const;

const edgeConditionLabels: Record<ChecklistFlowEdge["condition"], string> = {
  on_approved: "Aprovado",
  on_restrictions: "Com Restrições",
  on_critical_nc: "Reprovado / NC Crítica",
  on_confidential_flag: "Campo Sigiloso / LGPD",
};

const robotTriggerLabels: Record<RobotTriggerType, string> = {
  nc_critical_to_os: "NC crítica sem OS → abrir OS corretiva",
  stock_replenishment: "Estoque abaixo do ponto → gerar aquisição",
  overdue_os_alert: "OS fora do SLA → apontar atrasos",
};
const robotTriggerHelp: Record<RobotTriggerType, string> = {
  nc_critical_to_os: "Varre as não conformidades críticas em aberto que ainda não têm OS e abre uma OS corretiva vinculada para cada uma.",
  stock_replenishment: "Gera uma cesta de aquisição com os itens do almoxarifado cujo saldo está no ponto de reposição ou abaixo.",
  overdue_os_alert: "Conta as ordens de serviço em aberto cujo prazo de SLA já venceu. Não altera nada, apenas aponta.",
};

function generateId() {
  return Math.random().toString(36).substring(2, 9);
}

export function OrquestradorPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: robotsQueryKey, queryFn: () => opsApi.listRobots() });
  const toggle = useMutation({
    mutationFn: (id: string) => opsApi.toggleRobot(id),
    onSuccess: (robot) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: current.items.map((item) => item.id === robot.id ? robot : item) } : current);
      toast.success(robot.enabled ? "Robô ativado." : "Robô pausado.");
    },
    onError: (error) => toast.error(error.message),
  });
  const execute = useMutation({
    mutationFn: (id: string) => opsApi.executeRobot(id),
    onSuccess: (result) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: current.items.map((item) => item.id === result.robot.id ? result.robot : item) } : current);
      if (!result.executed) toast.info("Robô desabilitado — ative antes de executar.");
      else toast.success(`${result.robot.name}: ${result.detail}`);
    },
    onError: (error) => toast.error(`Falha ao executar o robô: ${error.message}`),
  });
  const [robotDialogOpen, setRobotDialogOpen] = useState(false);
  const [robotForm, setRobotForm] = useState({ name: "", description: "", triggerType: "nc_critical_to_os" as RobotTriggerType });
  const createRobot = useMutation({
    mutationFn: (payload: Partial<AutomationRobot>) => opsApi.createRobot(payload),
    onSuccess: (robot) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: [...current.items, robot] } : { items: [robot] });
      setRobotDialogOpen(false);
      setRobotForm({ name: "", description: "", triggerType: "nc_critical_to_os" });
      toast.success(`Robô ${robot.name} cadastrado.`);
    },
    onError: (error) => toast.error(`Não foi possível cadastrar o robô: ${error.message}`),
  });

  const orgQuery = useQuery({ queryKey: orgQueryKey, queryFn: () => opsApi.listOrg() });
  const companies = useMemo(() => orgQuery.data?.companies ?? [], [orgQuery.data]);
  const departments = useMemo(() => orgQuery.data?.departments ?? [], [orgQuery.data]);
  const sectors = useMemo(() => orgQuery.data?.sectors ?? [], [orgQuery.data]);
  const orgIncomplete =
    !orgQuery.isPending &&
    !orgQuery.isError &&
    (companies.length === 0 || departments.length === 0 || sectors.length === 0);

  const { state, update } = useEnterpriseStore();
  const rawFlows = useMemo(
    () =>
      state.checklistFlows as unknown as {
        nodes?: ChecklistFlowNode[];
        edges?: ChecklistFlowEdge[];
      },
    [state.checklistFlows],
  );
  const nodes = useMemo<ChecklistFlowNode[]>(
    () => (Array.isArray(rawFlows?.nodes) ? rawFlows.nodes : []),
    [rawFlows],
  );
  const edges = useMemo<ChecklistFlowEdge[]>(
    () => (Array.isArray(rawFlows?.edges) ? rawFlows.edges : []),
    [rawFlows],
  );

  const updateFlows = (
    updater: (prev: { nodes: ChecklistFlowNode[]; edges: ChecklistFlowEdge[] }) => {
      nodes: ChecklistFlowNode[];
      edges: ChecklistFlowEdge[];
    },
  ) => {
    update((prev) => {
      const current = prev.checklistFlows as unknown as {
        nodes?: ChecklistFlowNode[];
        edges?: ChecklistFlowEdge[];
      };
      const next = updater({
        nodes: Array.isArray(current?.nodes) ? current.nodes : [],
        edges: Array.isArray(current?.edges) ? current.edges : [],
      });
      return {
        ...prev,
        checklistFlows: next as unknown as typeof prev.checklistFlows,
      };
    });
  };

  const [draggingNode, setDraggingNode] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const canvasRef = useRef<HTMLDivElement>(null);

  const handlePointerDown = (e: ReactMouseEvent, id: string, x: number, y: number) => {
    e.stopPropagation();
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    setDragOffset({ x: clickX - x, y: clickY - y });
    setDraggingNode(id);
  };

  const handlePointerMove = (e: ReactMouseEvent) => {
    if (!draggingNode || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    let newX = e.clientX - rect.left - dragOffset.x;
    let newY = e.clientY - rect.top - dragOffset.y;
    newX = Math.max(0, Math.min(newX, 1500));
    newY = Math.max(0, Math.min(newY, 1500));

    updateFlows((prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) => (n.id === draggingNode ? { ...n, x: newX, y: newY } : n)),
    }));
  };

  const handlePointerUp = () => {
    setDraggingNode(null);
  };

  // Dialog states
  const [isNodeDialogOpen, setIsNodeDialogOpen] = useState(false);
  const [isEdgeDialogOpen, setIsEdgeDialogOpen] = useState(false);

  // Add Node State (populado por cadastro real via opsApi.listOrg, ou digitado quando vazio)
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [newNodeTemplate, setNewNodeTemplate] = useState("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [selectedDeptId, setSelectedDeptId] = useState("");
  const [selectedSectorId, setSelectedSectorId] = useState("");
  const [typedCompanyName, setTypedCompanyName] = useState("");
  const [typedDeptName, setTypedDeptName] = useState("");
  const [typedSectorName, setTypedSectorName] = useState("");
  const [newNodeSla, setNewNodeSla] = useState("15");
  const [newRequiresConfidential, setNewRequiresConfidential] = useState(false);

  const availableDepartments = useMemo(() => {
    if (!selectedCompanyId) return departments;
    return departments.filter((d) => !d.company_id || d.company_id === selectedCompanyId);
  }, [departments, selectedCompanyId]);

  const availableSectors = useMemo(() => {
    if (!selectedDeptId) return sectors;
    return sectors.filter((s) => !s.department_id || s.department_id === selectedDeptId);
  }, [sectors, selectedDeptId]);

  const resetNodeForm = () => {
    setNewNodeTitle("");
    setNewNodeTemplate("");
    setSelectedCompanyId("");
    setSelectedDeptId("");
    setSelectedSectorId("");
    setTypedCompanyName("");
    setTypedDeptName("");
    setTypedSectorName("");
    setNewNodeSla("15");
    setNewRequiresConfidential(false);
  };

  const handleCompanySelect = (companyId: string) => {
    setSelectedCompanyId(companyId);
    if (selectedDeptId) {
      const stillValid = departments.some(
        (d) => d.id === selectedDeptId && (!d.company_id || d.company_id === companyId),
      );
      if (!stillValid) {
        setSelectedDeptId("");
        setSelectedSectorId("");
      }
    }
  };

  const handleDeptSelect = (deptId: string) => {
    setSelectedDeptId(deptId);
    const dept = departments.find((d) => d.id === deptId);
    if (dept?.company_id && !selectedCompanyId && companies.some((c) => c.id === dept.company_id)) {
      setSelectedCompanyId(dept.company_id);
    }
    if (selectedSectorId) {
      const stillValid = sectors.some(
        (s) => s.id === selectedSectorId && (!s.department_id || s.department_id === deptId),
      );
      if (!stillValid) {
        setSelectedSectorId("");
      }
    }
  };

  const handleSectorSelect = (sectorId: string) => {
    setSelectedSectorId(sectorId);
    const sec = sectors.find((s) => s.id === sectorId);
    if (sec?.department_id && !selectedDeptId) {
      const dept = departments.find((d) => d.id === sec.department_id);
      if (dept) {
        setSelectedDeptId(dept.id);
        if (dept.company_id && !selectedCompanyId && companies.some((c) => c.id === dept.company_id)) {
          setSelectedCompanyId(dept.company_id);
        }
      }
    }
    if (sec && sec.sla_minutes > 0) {
      setNewNodeSla(String(sec.sla_minutes));
    }
  };

  const handleAddNode = () => {
    const chosenCompany = companies.find((c) => c.id === selectedCompanyId);
    const chosenDept =
      availableDepartments.find((d) => d.id === selectedDeptId) ??
      departments.find((d) => d.id === selectedDeptId);
    const chosenSector =
      availableSectors.find((s) => s.id === selectedSectorId) ??
      sectors.find((s) => s.id === selectedSectorId);

    const companyName = (chosenCompany?.name ?? chosenDept?.company_name ?? typedCompanyName).trim();
    const departmentName = (chosenDept?.name ?? chosenSector?.department_name ?? typedDeptName).trim();
    const sectorName = (chosenSector?.name ?? typedSectorName).trim();

    const nextOrder = nodes.length > 0 ? Math.max(...nodes.map((n) => n.stepOrder)) + 1 : 1;
    const col = nodes.length % 4;
    const row = Math.floor(nodes.length / 4);
    const newNode: ChecklistFlowNode = {
      id: `node-${generateId()}`,
      stepOrder: nextOrder,
      title: newNodeTitle.trim() || `Etapa ${nextOrder}`,
      templateName: newNodeTemplate.trim(),
      companyName,
      departmentName,
      sectorName,
      x: 48 + col * 310,
      y: 48 + row * 180,
      slaMinutes: Math.max(1, parseInt(newNodeSla, 10) || 15),
      blocksVehicleOnNok: true,
      requiresConfidentialCheck: newRequiresConfidential,
      status: "idle",
    };

    updateFlows((prev) => ({
      ...prev,
      nodes: [...prev.nodes, newNode],
    }));
    resetNodeForm();
    setIsNodeDialogOpen(false);
    toast.success("Etapa adicionada ao fluxo.");
  };

  const handleDeleteNode = (id: string) => {
    updateFlows((prev) => ({
      nodes: prev.nodes.filter((n) => n.id !== id),
      edges: prev.edges.filter((e) => e.fromNodeId !== id && e.toNodeId !== id),
    }));
  };

  // Add Edge State
  const [newEdgeFrom, setNewEdgeFrom] = useState("");
  const [newEdgeTo, setNewEdgeTo] = useState("");
  const [newEdgeCondition, setNewEdgeCondition] = useState<ChecklistFlowEdge["condition"]>("on_approved");
  const [newEdgeLabel, setNewEdgeLabel] = useState("");

  const handleAddEdge = () => {
    if (!newEdgeFrom || !newEdgeTo) return toast.error("Selecione origem e destino.");
    if (newEdgeFrom === newEdgeTo) return toast.error("Selecione etapas diferentes para origem e destino.");

    const newEdge: ChecklistFlowEdge = {
      id: `edge-${generateId()}`,
      fromNodeId: newEdgeFrom,
      toNodeId: newEdgeTo,
      condition: newEdgeCondition,
      label: newEdgeLabel.trim() || edgeConditionLabels[newEdgeCondition],
    };
    updateFlows((prev) => ({
      ...prev,
      edges: [...prev.edges, newEdge],
    }));
    setNewEdgeFrom("");
    setNewEdgeTo("");
    setNewEdgeLabel("");
    setNewEdgeCondition("on_approved");
    setIsEdgeDialogOpen(false);
    toast.success("Conexão criada.");
  };

  const handleDeleteEdge = (id: string) => {
    updateFlows((prev) => ({
      ...prev,
      edges: prev.edges.filter((e) => e.id !== id),
    }));
  };

  // Pré-visualização estrutural (sem execução ou dados simulados)
  const sortedNodes = useMemo(
    () => [...nodes].sort((a, b) => a.stepOrder - b.stepOrder),
    [nodes],
  );
  const [previewStartNodeId, setPreviewStartNodeId] = useState("");
  const [previewCondition, setPreviewCondition] = useState<ChecklistFlowEdge["condition"]>("on_approved");
  const [isPreviewVisible, setIsPreviewVisible] = useState(false);

  const effectivePreviewStartId = sortedNodes.some((n) => n.id === previewStartNodeId)
    ? previewStartNodeId
    : (sortedNodes[0]?.id ?? "");

  const previewTraversal = useMemo(() => {
    if (!isPreviewVisible || nodes.length === 0 || !effectivePreviewStartId) return null;
    const startNode = nodes.find((n) => n.id === effectivePreviewStartId);
    if (!startNode) return null;

    const steps: Array<{ node: ChecklistFlowNode; viaEdge: ChecklistFlowEdge | null }> = [
      { node: startNode, viaEdge: null },
    ];
    const visitedIds = new Set<string>([startNode.id]);
    let currentNode = startNode;
    let stoppedReason: "end_of_flow" | "no_matching_condition" | "cycle_detected" = "end_of_flow";
    let cycleTargetTitle: string | undefined;

    while (true) {
      const outgoing = edges.filter((e) => e.fromNodeId === currentNode.id);
      if (outgoing.length === 0) {
        stoppedReason = "end_of_flow";
        break;
      }
      const matchingEdge = outgoing.find((e) => e.condition === previewCondition);
      if (!matchingEdge) {
        stoppedReason = "no_matching_condition";
        break;
      }
      const nextNode = nodes.find((n) => n.id === matchingEdge.toNodeId);
      if (!nextNode) {
        stoppedReason = "end_of_flow";
        break;
      }
      if (visitedIds.has(nextNode.id)) {
        stoppedReason = "cycle_detected";
        cycleTargetTitle = nextNode.title;
        break;
      }
      visitedIds.add(nextNode.id);
      steps.push({ node: nextNode, viaEdge: matchingEdge });
      currentNode = nextNode;
    }

    const lastNode = steps[steps.length - 1]?.node;
    const availableNextConditions = lastNode
      ? edges.filter((e) => e.fromNodeId === lastNode.id).map((e) => e.condition)
      : [];

    return {
      steps,
      visitedIds,
      stoppedReason,
      availableNextConditions,
      cycleTargetTitle,
    };
  }, [isPreviewVisible, nodes, edges, effectivePreviewStartId, previewCondition]);

  const handlePreviewPath = () => {
    if (nodes.length === 0) return;
    setIsPreviewVisible(true);
  };

  const header = (
    <ModuleHeader
      slug="orquestrador"
      title="Orquestrador de Fluxos & Automações Industriais"
      description="Sequencie etapas de checklist por empresa, departamento e setor, inspecione o caminho estrutural e opere robôs reais de automação."
    />
  );
  if (query.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (query.error) return <>{header}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const gridRows = sortedNodes.map((n) => ({
    id: n.id,
    step: n.stepOrder,
    title: n.title,
    template: n.templateName || "—",
    company: n.companyName || "—",
    dept: n.departmentName || "—",
    sector: n.sectorName || "—",
    sla: n.slaMinutes,
    confidential: n.requiresConfidentialCheck,
  }));

  type FlowGridRow = (typeof gridRows)[number];

  const gridColumns: EnterpriseExcelGridColumn<FlowGridRow>[] = [
    { key: "step", label: "Ordem", getValue: (r) => r.step },
    { key: "title", label: "Título da Etapa", getValue: (r) => r.title },
    { key: "template", label: "Rótulo / Checklist", getValue: (r) => r.template },
    { key: "company", label: "Empresa", getValue: (r) => r.company },
    { key: "dept", label: "Departamento", getValue: (r) => r.dept },
    { key: "sector", label: "Setor", getValue: (r) => r.sector },
    { key: "sla", label: "SLA (min)", getValue: (r) => r.sla },
    { key: "confidential", label: "Trava Sigilo (LGPD)", getValue: (r) => (r.confidential ? "Sim" : "Não") },
  ];

  return <div className="space-y-6 pb-20">
    {header}
    
    <Card className="border-border">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Workflow className="size-5 text-primary" />
          Construtor Visual de Fluxo (Canvas DAG)
        </CardTitle>
        <CardDescription>
          Adicione etapas vinculadas à sua estrutura organizacional e conecte condições de transição entre elas.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button
            onClick={() => {
              resetNodeForm();
              setIsNodeDialogOpen(true);
            }}
            variant="default"
            size="sm"
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="mr-1 size-4"/> Nova Etapa
          </Button>
          <Button
            onClick={() => {
              setNewEdgeFrom(sortedNodes[0]?.id ?? "");
              setNewEdgeTo(sortedNodes[1]?.id ?? "");
              setNewEdgeLabel("");
              setNewEdgeCondition("on_approved");
              setIsEdgeDialogOpen(true);
            }}
            disabled={nodes.length < 2}
            variant="outline"
            size="sm"
            className="border-primary/30 text-primary hover:bg-primary/10"
          >
            <ArrowRight className="mr-1 size-4"/> Conectar Etapas
          </Button>
        </div>

        <div 
          ref={canvasRef}
          className="relative h-[600px] w-full overflow-hidden rounded-xl border bg-muted/50 shadow-inner border-border"
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={handlePointerUp}
        >
          {/* Background grid */}
          <div className="pointer-events-none absolute inset-0 opacity-[0.03] dark:opacity-[0.05]" style={{ backgroundImage: 'radial-gradient(var(--foreground) 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>
          
          {nodes.length === 0 ? (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-md rounded-xl border border-dashed border-border bg-card/95 p-8 text-center shadow-sm">
                <Workflow className="mx-auto size-10 text-muted-foreground/70" />
                <h3 className="mt-3 text-base font-semibold">Nenhuma etapa cadastrada no fluxo</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Adicione a primeira etapa do seu fluxo de checklist usando as empresas, departamentos e setores cadastrados em Unidades.
                </p>
                <Button
                  onClick={() => {
                    resetNodeForm();
                    setIsNodeDialogOpen(true);
                  }}
                  size="sm"
                  className="mt-4 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <Plus className="mr-1.5 size-4" /> Adicionar Primeira Etapa
                </Button>
              </div>
            </div>
          ) : (
            <>
              <svg className="pointer-events-none absolute inset-0 h-full w-full">
                <defs>
                  <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--primary)" />
                  </marker>
                  <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--status-warn)" />
                  </marker>
                  <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--status-fail)" />
                  </marker>
                  <marker id="arrow-carbon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                    <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--foreground)" />
                  </marker>
                </defs>
                {edges.map((e) => {
                  const source = nodes.find((n) => n.id === e.fromNodeId);
                  const target = nodes.find((n) => n.id === e.toNodeId);
                  if (!source || !target) return null;

                  const startX = source.x + 280;
                  const startY = source.y + 70;
                  const endX = target.x;
                  const endY = target.y + 70;

                  const d = `M ${startX} ${startY} C ${startX + 80} ${startY}, ${endX - 80} ${endY}, ${endX} ${endY}`;

                  let color = "var(--primary)";
                  let marker = "url(#arrow-green)";
                  if (e.condition === "on_restrictions") { color = "var(--status-warn)"; marker = "url(#arrow-amber)"; }
                  if (e.condition === "on_critical_nc") { color = "var(--status-fail)"; marker = "url(#arrow-red)"; }
                  if (e.condition === "on_confidential_flag") { color = "var(--foreground)"; marker = "url(#arrow-carbon)"; }

                  return (
                    <g key={e.id}>
                      <path
                        d={d}
                        fill="none"
                        stroke={color}
                        strokeWidth="3"
                        markerEnd={marker}
                        className="opacity-80 transition-all hover:opacity-100 hover:stroke-[4px]"
                        style={{ pointerEvents: "auto", cursor: "pointer" }}
                        onClick={() => handleDeleteEdge(e.id)}
                      />
                      <text
                        x={(startX + endX) / 2}
                        y={(startY + endY) / 2 - 10}
                        fill={color}
                        fontSize="12"
                        textAnchor="middle"
                        fontWeight="bold"
                        className="pointer-events-none drop-shadow-md bg-white px-1"
                      >
                        {e.label}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {nodes.map((n) => {
                const orgSummary = [n.sectorName, n.departmentName, n.companyName].filter(Boolean).join(" · ");
                const isHighlighted = previewTraversal?.visitedIds.has(n.id) ?? false;
                return (
                  <div
                    key={n.id}
                    onMouseDown={(e) => handlePointerDown(e, n.id, n.x, n.y)}
                    className={`absolute cursor-grab active:cursor-grabbing flex w-[280px] flex-col rounded-xl border bg-card p-4 shadow-lg transition-shadow hover:shadow-xl ${isHighlighted ? "ring-4 ring-ring ring-offset-2 scale-105 transition-transform" : "ring-1 ring-border"}`}
                    style={{ left: n.x, top: n.y, zIndex: draggingNode === n.id ? 50 : 10 }}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Badge variant="outline" className="font-mono text-[10px] border-border">
                        <Move className="size-3 mr-1" /> Etapa {n.stepOrder}
                      </Badge>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={() => handleDeleteNode(n.id)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                    <h4 className="text-sm font-bold leading-tight">{n.title}</h4>
                    <p className="mt-1 text-xs text-muted-foreground line-clamp-1">
                      {orgSummary || "Sem vínculo organizacional"}
                    </p>
                    {n.templateName && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground line-clamp-1">
                        Checklist: {n.templateName}
                      </p>
                    )}

                    <div className="mt-3 flex items-center justify-between">
                      <span className="flex items-center text-[10px] text-muted-foreground">
                        <Clock3 className="mr-1 size-3" /> {n.slaMinutes} min
                      </span>
                      {n.requiresConfidentialCheck && (
                        <Badge variant="secondary" className="bg-muted text-foreground border-border text-[10px]">
                          <ShieldAlert className="size-3 mr-1" /> LGPD
                        </Badge>
                      )}
                    </div>

                    {/* Output Ports (visual) */}
                    <div className="absolute -right-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-muted shadow-sm" title="Conector de Saída" />
                    {/* Input Ports (visual) */}
                    <div className="absolute -left-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-muted shadow-sm" title="Conector de Entrada" />
                  </div>
                );
              })}
            </>
          )}
        </div>
      </CardContent>
    </Card>

    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-1 border-border">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Workflow className="size-5 text-primary" /> Pré-visualização Estrutural
          </CardTitle>
          <CardDescription>
            Percorre apenas as etapas e conexões cadastradas no fluxo para inspecionar o caminho estrutural.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {nodes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Adicione pelo menos uma etapa no canvas acima para inspecionar o caminho estrutural do fluxo.
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Etapa Inicial</Label>
                <Select value={effectivePreviewStartId} onValueChange={setPreviewStartNodeId}>
                  <SelectTrigger className="focus:ring-ring">
                    <SelectValue placeholder="Selecione a etapa inicial" />
                  </SelectTrigger>
                  <SelectContent>
                    {sortedNodes.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        Etapa {n.stepOrder}: {n.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Condição de Transição</Label>
                <Select
                  value={previewCondition}
                  onValueChange={(v) => setPreviewCondition(v as ChecklistFlowEdge["condition"])}
                >
                  <SelectTrigger className="focus:ring-ring">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(edgeConditionLabels) as ChecklistFlowEdge["condition"][]).map((cond) => (
                      <SelectItem key={cond} value={cond}>
                        {edgeConditionLabels[cond]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={handlePreviewPath}
                  className="flex-1 bg-primary hover:bg-primary/90 text-primary-foreground"
                >
                  <PlayCircle className="mr-2 size-4" /> Visualizar Caminho
                </Button>
                {isPreviewVisible && (
                  <Button variant="outline" onClick={() => setIsPreviewVisible(false)}>
                    Limpar
                  </Button>
                )}
              </div>

              {previewTraversal && (
                <div className="space-y-2 rounded-lg border border-border bg-muted/40 p-3 text-xs">
                  <p className="font-medium text-foreground">
                    Sequência estrutural ({previewTraversal.steps.length}{" "}
                    {previewTraversal.steps.length === 1 ? "etapa" : "etapas"}):
                  </p>
                  <ol className="space-y-2">
                    {previewTraversal.steps.map((step, idx) => (
                      <li key={step.node.id} className="space-y-1">
                        {step.viaEdge && (
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground pl-2">
                            <ArrowRight className="size-3 shrink-0" />
                            <span>
                              [{edgeConditionLabels[step.viaEdge.condition]}] {step.viaEdge.label}
                            </span>
                          </div>
                        )}
                        <div className="rounded border border-border bg-card px-2.5 py-1.5">
                          <div className="font-medium text-foreground">
                            {idx + 1}. Etapa {step.node.stepOrder} · {step.node.title}
                          </div>
                          {(step.node.sectorName || step.node.departmentName || step.node.companyName) && (
                            <div className="text-[11px] text-muted-foreground">
                              {[step.node.companyName, step.node.departmentName, step.node.sectorName]
                                .filter(Boolean)
                                .join(" / ")}
                            </div>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                  <p className="pt-1 text-[11px] text-muted-foreground">
                    {previewTraversal.stoppedReason === "cycle_detected"
                      ? `Ciclo estrutural detectado ao retornar para "${previewTraversal.cycleTargetTitle ?? ""}".`
                      : previewTraversal.stoppedReason === "no_matching_condition"
                        ? `Sem transição cadastrada para "${edgeConditionLabels[previewCondition]}" na última etapa.${previewTraversal.availableNextConditions.length > 0 ? ` Saídas existentes: ${previewTraversal.availableNextConditions.map((c) => edgeConditionLabels[c]).join(", ")}.` : ""}`
                        : "Fim do caminho estrutural (etapa sem conexões de saída)."}
                  </p>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      
      <div className="lg:col-span-2">
        <EnterpriseExcelGrid 
          title="Matriz de Etapas do Fluxo" 
          subtitle="Lista das etapas configuradas no fluxo de checklists."
          moduleName="orquestrador" 
          rows={gridRows} 
          columns={gridColumns} 
          getRowId={(r) => r.id}
          emptyMessage="Nenhuma etapa cadastrada neste fluxo."
        />
      </div>
    </div>

    <Card className="border-border">
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2"><Bot className="size-5" /> Robôs de automação</CardTitle>
            <CardDescription>Cada robô age sobre dados reais da operação. Executar devolve quantos registros foram afetados — nada é simulado.</CardDescription>
          </div>
          <Button size="sm" onClick={() => setRobotDialogOpen(true)}>Novo robô</Button>
        </div>
      </CardHeader>
      <CardContent>
        {query.data.items.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center">
            <p className="text-sm font-medium">Nenhum robô cadastrado</p>
            <p className="mt-1 text-sm text-muted-foreground">Cadastre um robô e escolha o gatilho: abrir OS para NC crítica sem OS, gerar ressuprimento do almoxarifado ou apontar OS fora do SLA.</p>
            <Button className="mt-4" onClick={() => setRobotDialogOpen(true)}>Novo robô</Button>
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {query.data.items.map(robot => (
              <div key={robot.id} className="rounded border p-4 shadow-sm bg-card border-border">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-sm">{robot.name}</h4>
                    <p className="text-xs text-muted-foreground mt-1">{robot.description || "Sem descrição"}</p>
                  </div>
                  <Badge variant={robot.enabled ? "secondary" : "outline"}>{robot.enabled ? "Ativo" : "Pausado"}</Badge>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">Gatilho: <span className="font-medium text-foreground">{robotTriggerLabels[robot.trigger_type]}</span></p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {robot.runs_count} execução(ões){robot.last_run_at ? ` · última em ${formatDateTime(robot.last_run_at)}` : ""}
                  {robot.last_status ? ` · ${robot.last_status === "success" ? "afetou registros" : robot.last_status === "skipped" ? "nada a fazer" : "falhou"}` : ""}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button size="sm" disabled={!robot.enabled || execute.isPending} onClick={() => execute.mutate(robot.id)}>
                    {execute.isPending && execute.variables === robot.id ? "Executando..." : "Executar agora"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => toggle.mutate(robot.id)}>
                    {robot.enabled ? "Pausar" : "Ativar"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>

    <Dialog open={robotDialogOpen} onOpenChange={(open) => { setRobotDialogOpen(open); if (!open) setRobotForm({ name: "", description: "", triggerType: "nc_critical_to_os" }); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Novo robô de automação</DialogTitle></DialogHeader>
        <div className="space-y-4">
          <div><Label htmlFor="robot-name">Nome</Label><Input id="robot-name" value={robotForm.name} onChange={(event) => setRobotForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Ex.: Abrir OS para NC crítica" className="mt-2" /></div>
          <div><Label htmlFor="robot-desc">Descrição</Label><Input id="robot-desc" value={robotForm.description} onChange={(event) => setRobotForm((prev) => ({ ...prev, description: event.target.value }))} placeholder="O que este robô faz" className="mt-2" /></div>
          <div><Label htmlFor="robot-trigger">Gatilho</Label><Select value={robotForm.triggerType} onValueChange={(value) => setRobotForm((prev) => ({ ...prev, triggerType: value as RobotTriggerType }))}><SelectTrigger id="robot-trigger" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent>{(Object.keys(robotTriggerLabels) as RobotTriggerType[]).map((value) => <SelectItem key={value} value={value}>{robotTriggerLabels[value]}</SelectItem>)}</SelectContent></Select><p className="mt-2 text-xs text-muted-foreground">{robotTriggerHelp[robotForm.triggerType]}</p></div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setRobotDialogOpen(false)}>Cancelar</Button>
          <Button disabled={robotForm.name.trim().length === 0 || createRobot.isPending} onClick={() => createRobot.mutate({ name: robotForm.name.trim(), description: robotForm.description.trim(), trigger_type: robotForm.triggerType, trigger_summary: robotTriggerLabels[robotForm.triggerType], enabled: true })}>
            {createRobot.isPending ? "Cadastrando..." : "Cadastrar robô"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Dialogs */}
    <Dialog
      open={isNodeDialogOpen}
      onOpenChange={(open) => {
        setIsNodeDialogOpen(open);
        if (!open) resetNodeForm();
      }}
    >
      <DialogContent className="border-border">
        <DialogHeader><DialogTitle>Adicionar Etapa ao Fluxo</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          {orgQuery.isPending && (
            <p className="text-xs text-muted-foreground">Carregando estrutura organizacional...</p>
          )}
          {orgIncomplete && (
            <div className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              Cadastre empresas/setores em Unidades primeiro. Você ainda pode criar a etapa informando os nomes abaixo.
            </div>
          )}
          {orgQuery.isError && (
            <div className="rounded-md border border-border bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              Não foi possível carregar Unidades agora. Você pode informar os nomes manualmente.
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="node-title">Título da Etapa</Label>
            <Input
              id="node-title"
              value={newNodeTitle}
              onChange={(e) => setNewNodeTitle(e.target.value)}
              placeholder="Ex: Conferência de entrada"
              className="focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="node-template">Rótulo do Checklist / Template (opcional)</Label>
            <Input
              id="node-template"
              value={newNodeTemplate}
              onChange={(e) => setNewNodeTemplate(e.target.value)}
              placeholder="Ex: Checklist padrão de inspeção"
              className="focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Empresa</Label>
            {companies.length > 0 ? (
              <Select value={selectedCompanyId} onValueChange={handleCompanySelect}>
                <SelectTrigger className="focus:ring-ring">
                  <SelectValue placeholder="Selecione uma empresa cadastrada" />
                </SelectTrigger>
                <SelectContent>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Input
                value={typedCompanyName}
                onChange={(e) => setTypedCompanyName(e.target.value)}
                placeholder="Nome da empresa"
                className="focus-visible:ring-ring"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label>Departamento</Label>
              {availableDepartments.length > 0 ? (
                <Select value={selectedDeptId} onValueChange={handleDeptSelect}>
                  <SelectTrigger className="focus:ring-ring">
                    <SelectValue placeholder="Selecione o departamento" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableDepartments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={typedDeptName}
                  onChange={(e) => setTypedDeptName(e.target.value)}
                  placeholder="Nome do departamento"
                  className="focus-visible:ring-ring"
                />
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Setor</Label>
              {availableSectors.length > 0 ? (
                <Select value={selectedSectorId} onValueChange={handleSectorSelect}>
                  <SelectTrigger className="focus:ring-ring">
                    <SelectValue placeholder="Selecione o setor" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableSectors.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={typedSectorName}
                  onChange={(e) => setTypedSectorName(e.target.value)}
                  placeholder="Nome do setor"
                  className="focus-visible:ring-ring"
                />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="node-sla">SLA (minutos)</Label>
              <Input
                id="node-sla"
                type="number"
                min={1}
                value={newNodeSla}
                onChange={(e) => setNewNodeSla(e.target.value)}
                className="focus-visible:ring-ring"
              />
            </div>
            <div className="flex items-center pt-6 space-x-2">
              <input
                type="checkbox"
                id="conf"
                checked={newRequiresConfidential}
                onChange={(e) => setNewRequiresConfidential(e.target.checked)}
                className="rounded border-border text-primary focus:ring-ring"
              />
              <Label htmlFor="conf">Validação Sigilosa LGPD</Label>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setIsNodeDialogOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={handleAddNode} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            Adicionar ao Canvas
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={isEdgeDialogOpen} onOpenChange={setIsEdgeDialogOpen}>
      <DialogContent className="border-border">
        <DialogHeader><DialogTitle>Conectar Etapas (Transição)</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Etapa de Origem</Label>
            <Select value={newEdgeFrom} onValueChange={setNewEdgeFrom}>
              <SelectTrigger className="focus:ring-ring"><SelectValue placeholder="Selecione..."/></SelectTrigger>
              <SelectContent>
                {sortedNodes.map((n) => (
                  <SelectItem key={n.id} value={n.id}>
                    Etapa {n.stepOrder}: {n.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Condição de Saída</Label>
            <Select value={newEdgeCondition} onValueChange={(v) => setNewEdgeCondition(v as ChecklistFlowEdge["condition"])}>
              <SelectTrigger className="focus:ring-ring"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="on_approved">{edgeConditionLabels.on_approved}</SelectItem>
                <SelectItem value="on_restrictions">{edgeConditionLabels.on_restrictions} (Âmbar)</SelectItem>
                <SelectItem value="on_critical_nc">{edgeConditionLabels.on_critical_nc} (Vermelho)</SelectItem>
                <SelectItem value="on_confidential_flag">{edgeConditionLabels.on_confidential_flag} (Carbono)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Etapa de Destino</Label>
            <Select value={newEdgeTo} onValueChange={setNewEdgeTo}>
              <SelectTrigger className="focus:ring-ring"><SelectValue placeholder="Selecione..."/></SelectTrigger>
              <SelectContent>
                {sortedNodes.map((n) => (
                  <SelectItem key={n.id} value={n.id}>
                    Etapa {n.stepOrder}: {n.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Rótulo Visível (Opcional)</Label>
            <Input
              value={newEdgeLabel}
              onChange={(e) => setNewEdgeLabel(e.target.value)}
              placeholder="Ex: Encaminhar para etapa seguinte"
              className="focus-visible:ring-ring"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setIsEdgeDialogOpen(false)}>
            Cancelar
          </Button>
          <Button onClick={handleAddEdge} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            Criar Conexão
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
