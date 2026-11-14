import { useState, useRef, type MouseEvent as ReactMouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { 
  Bot, Clock3, Workflow, Plus, Trash2, ArrowRight, PlayCircle, ShieldAlert, PlaySquare, Move
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "ui";
import { opsApi, type AutomationRobot, type RobotTriggerType } from "../../lib/ops-api";
import { ErrorState, formatDateTime, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { useEnterpriseStore, type ChecklistFlowNode, type ChecklistFlowEdge } from "../../lib/enterprise-lgpd";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const robotsQueryKey = ["ops", "robots"] as const;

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

  const { state, update } = useEnterpriseStore();
  const { nodes, edges } = state.checklistFlows;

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

    update((prev) => ({
      ...prev,
      checklistFlows: {
        ...prev.checklistFlows,
        nodes: prev.checklistFlows.nodes.map(n => 
          n.id === draggingNode ? { ...n, x: newX, y: newY } : n
        )
      }
    }));
  };

  const handlePointerUp = () => {
    setDraggingNode(null);
  };

  // Dialog states
  const [isNodeDialogOpen, setIsNodeDialogOpen] = useState(false);
  const [isEdgeDialogOpen, setIsEdgeDialogOpen] = useState(false);

  // Add Node State
  const [newNodeTitle, setNewNodeTitle] = useState("");
  const [newNodeTemplate] = useState("Vistoria Cegonheira Padrão");
  const [newNodeDept, setNewNodeDept] = useState("Operações Cegonheira");
  const [newNodeSector, setNewNodeSector] = useState("Pátio Zero-KM Betim/MG");
  const [newNodeSla, setNewNodeSla] = useState("15");
  const [newRequiresConfidential, setNewRequiresConfidential] = useState(false);

  const handleAddNode = () => {
    const nextOrder = nodes.length > 0 ? Math.max(...nodes.map(n => n.stepOrder)) + 1 : 1;
    const newNode: ChecklistFlowNode = {
      id: `node-${generateId()}`,
      stepOrder: nextOrder,
      title: newNodeTitle || `Etapa ${nextOrder}`,
      templateName: newNodeTemplate,
      companyName: state.activeCompanyId,
      departmentName: newNodeDept,
      sectorName: newNodeSector,
      x: 100,
      y: 100,
      slaMinutes: parseInt(newNodeSla, 10) || 15,
      blocksVehicleOnNok: true,
      requiresConfidentialCheck: newRequiresConfidential,
      status: "idle",
    };
    update(prev => ({
      ...prev,
      checklistFlows: {
        ...prev.checklistFlows,
        nodes: [...prev.checklistFlows.nodes, newNode]
      }
    }));
    setIsNodeDialogOpen(false);
    toast.success("Nó flutuante adicionado ao Canvas.");
  };

  const handleDeleteNode = (id: string) => {
    update(prev => ({
      ...prev,
      checklistFlows: {
        nodes: prev.checklistFlows.nodes.filter(n => n.id !== id),
        edges: prev.checklistFlows.edges.filter(e => e.fromNodeId !== id && e.toNodeId !== id)
      }
    }));
  };

  // Add Edge State
  const [newEdgeFrom, setNewEdgeFrom] = useState("");
  const [newEdgeTo, setNewEdgeTo] = useState("");
  const [newEdgeCondition, setNewEdgeCondition] = useState<"on_approved" | "on_restrictions" | "on_critical_nc" | "on_confidential_flag">("on_approved");
  const [newEdgeLabel, setNewEdgeLabel] = useState("");

  const handleAddEdge = () => {
    if (!newEdgeFrom || !newEdgeTo) return toast.error("Selecione origem e destino.");
    const newEdge: ChecklistFlowEdge = {
      id: `edge-${generateId()}`,
      fromNodeId: newEdgeFrom,
      toNodeId: newEdgeTo,
      condition: newEdgeCondition,
      label: newEdgeLabel || "Nova Conexão"
    };
    update(prev => ({
      ...prev,
      checklistFlows: {
        ...prev.checklistFlows,
        edges: [...prev.checklistFlows.edges, newEdge]
      }
    }));
    setIsEdgeDialogOpen(false);
    toast.success("Conexão criada.");
  };

  const handleDeleteEdge = (id: string) => {
    update(prev => ({
      ...prev,
      checklistFlows: {
        ...prev.checklistFlows,
        edges: prev.checklistFlows.edges.filter(e => e.id !== id)
      }
    }));
  };

  // Simulator
  const [simPlate, setSimPlate] = useState("SDA1D23");
  const [simResult, setSimResult] = useState("approved");
  const [simActiveNode, setSimActiveNode] = useState<string | null>(null);
  
  const handleSimulate = () => {
    if (nodes.length === 0) return;
    const startNode = nodes.reduce((a, b) => a.stepOrder < b.stepOrder ? a : b);
    setSimActiveNode(startNode.id);
    
    toast.success(`Iniciando simulação de telemetria para veículo ${simPlate}...`, { duration: 1500 });
    
    setTimeout(() => {
      const matchingEdges = edges.filter(e => e.fromNodeId === startNode.id);
      let targetCondition = "on_approved";
      if (simResult === "critical") targetCondition = "on_critical_nc";
      if (simResult === "confidential") targetCondition = "on_confidential_flag";
      
      const edge = matchingEdges.find(e => e.condition === targetCondition) || matchingEdges[0];
      if (edge) {
        setSimActiveNode(edge.toNodeId);
        toast.info(`Condição atingida! Movendo para o próximo setor: ${nodes.find(n => n.id === edge.toNodeId)?.sectorName}`, { duration: 2500 });
      } else {
        setSimActiveNode(null);
        toast.warning("Fim do fluxo atingido. Sem conexões correspondentes.");
      }
    }, 2000);
  };

  const header = <ModuleHeader slug="orquestrador" title="Orquestrador de Fluxos & Automações Industriais" description="Sequencie a execução de checklists, defina gatilhos LGPD e simule roteamentos de veículos da frota cegonheira." />;
  if (query.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (query.error) return <>{header}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const gridRows = nodes.map(n => ({
    id: n.id,
    step: n.stepOrder,
    title: n.title,
    dept: n.departmentName,
    sector: n.sectorName,
    sla: n.slaMinutes,
    confidential: n.requiresConfidentialCheck
  }));

  type FlowGridRow = (typeof gridRows)[number];

  const gridColumns: EnterpriseExcelGridColumn<FlowGridRow>[] = [
    { key: "step", label: "Ordem", getValue: (r) => r.step },
    { key: "title", label: "Título do Checklist", getValue: (r) => r.title },
    { key: "dept", label: "Departamento", getValue: (r) => r.dept },
    { key: "sector", label: "Setor", getValue: (r) => r.sector },
    { key: "sla", label: "SLA (min)", getValue: (r) => r.sla },
    { key: "confidential", label: "Trava Sigilo (LGPD)", getValue: (r) => r.confidential ? "Sim" : "Não" },
  ];

  return <div className="space-y-6 pb-20">
    {header}
    
    <Card className="border-border">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Workflow className="size-5 text-primary" />
          Construtor Visual de Fluxo Flutuável (Canvas DAG)
        </CardTitle>
        <CardDescription>
          Arraste e solte as etapas. Conecte saídas lógicas de checklists para direcionar veículos no pátio automaticamente.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button onClick={() => setIsNodeDialogOpen(true)} variant="default" size="sm" className="bg-primary hover:bg-primary/90 text-primary-foreground">
            <Plus className="mr-1 size-4"/> Nova Etapa
          </Button>
          <Button onClick={() => setIsEdgeDialogOpen(true)} variant="outline" size="sm" className="border-primary/30 text-primary hover:bg-primary/10">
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
            {edges.map(e => {
              const source = nodes.find(n => n.id === e.fromNodeId);
              const target = nodes.find(n => n.id === e.toNodeId);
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
                  <path d={d} fill="none" stroke={color} strokeWidth="3" markerEnd={marker} className="opacity-80 transition-all hover:opacity-100 hover:stroke-[4px]" style={{ pointerEvents: 'auto', cursor: 'pointer' }} onClick={() => handleDeleteEdge(e.id)} />
                  <text x={(startX + endX)/2} y={(startY + endY)/2 - 10} fill={color} fontSize="12" textAnchor="middle" fontWeight="bold" className="pointer-events-none drop-shadow-md bg-white px-1">{e.label}</text>
                </g>
              );
            })}
          </svg>

          {nodes.map(n => (
            <div 
              key={n.id}
              onMouseDown={(e) => handlePointerDown(e, n.id, n.x, n.y)}
              className={`absolute cursor-grab active:cursor-grabbing flex w-[280px] flex-col rounded-xl border bg-card p-4 shadow-lg transition-shadow hover:shadow-xl ${simActiveNode === n.id ? 'ring-4 ring-ring ring-offset-2 scale-105 transition-transform' : 'ring-1 ring-border'}`}
              style={{ left: n.x, top: n.y, zIndex: draggingNode === n.id ? 50 : 10 }}
            >
              <div className="flex items-center justify-between mb-2">
                <Badge variant="outline" className="font-mono text-[10px] border-border"><Move className="size-3 mr-1"/> Etapa {n.stepOrder}</Badge>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10" onClick={() => handleDeleteNode(n.id)}>
                  <Trash2 className="size-4"/>
                </Button>
              </div>
              <h4 className="text-sm font-bold leading-tight">{n.title}</h4>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-1">{n.sectorName} ({n.departmentName})</p>
              
              <div className="mt-3 flex items-center justify-between">
                <span className="flex items-center text-[10px] text-muted-foreground"><Clock3 className="mr-1 size-3"/> {n.slaMinutes} min</span>
                {n.requiresConfidentialCheck && <Badge variant="secondary" className="bg-muted text-foreground border-border text-[10px]"><ShieldAlert className="size-3 mr-1"/> LGPD</Badge>}
              </div>
              
              {/* Output Ports (visual) */}
              <div className="absolute -right-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-muted shadow-sm" title="Conector de Saída" />
              {/* Input Ports (visual) */}
              <div className="absolute -left-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-muted shadow-sm" title="Conector de Entrada" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>

    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-1 bg-status-ok/10 border-status-ok/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-status-ok"><PlaySquare className="size-5"/> Simulador de Telemetria</CardTitle>
          <CardDescription>Teste o fluxo e veja para qual setor o veículo cegonha será roteado.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Placa do Veículo</Label>
            <Input value={simPlate} onChange={(e) => setSimPlate(e.target.value)} className="focus-visible:ring-ring" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Resultado da Vistoria</Label>
            <Select value={simResult} onValueChange={setSimResult}>
              <SelectTrigger className="focus:ring-ring"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="approved">Aprovado</SelectItem>
                <SelectItem value="critical">Reprovado c/ NC Crítica (Vermelho)</SelectItem>
                <SelectItem value="confidential">Aprovado mas c/ Campo Sigiloso (Carbono)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleSimulate} className="w-full mt-2 bg-primary hover:bg-primary/90 text-primary-foreground"><PlayCircle className="mr-2 size-4"/> Simular Sequenciamento</Button>
        </CardContent>
      </Card>
      
      <div className="lg:col-span-2">
        <EnterpriseExcelGrid 
          title="Matriz de Etapas do Fluxo" 
          subtitle="Lista completa de checklists orquestrados no Pátio Zero-KM e oficinas."
          moduleName="orquestrador" 
          rows={gridRows} 
          columns={gridColumns} 
          getRowId={(r) => r.id} 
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
    <Dialog open={isNodeDialogOpen} onOpenChange={setIsNodeDialogOpen}>
      <DialogContent className="border-border">
        <DialogHeader><DialogTitle>Adicionar Etapa Flutuante</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5"><Label>Título da Etapa</Label><Input value={newNodeTitle} onChange={e=>setNewNodeTitle(e.target.value)} placeholder="Ex: Portaria Recebimento" className="focus-visible:ring-ring" /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><Label>Departamento</Label><Input value={newNodeDept} onChange={e=>setNewNodeDept(e.target.value)} className="focus-visible:ring-ring" /></div>
            <div className="space-y-1.5"><Label>Setor</Label><Input value={newNodeSector} onChange={e=>setNewNodeSector(e.target.value)} className="focus-visible:ring-ring" /></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><Label>SLA (minutos)</Label><Input type="number" value={newNodeSla} onChange={e=>setNewNodeSla(e.target.value)} className="focus-visible:ring-ring" /></div>
            <div className="flex items-center pt-6 space-x-2">
              <input type="checkbox" id="conf" checked={newRequiresConfidential} onChange={e=>setNewRequiresConfidential(e.target.checked)} className="rounded border-border text-primary focus:ring-ring"/>
              <Label htmlFor="conf">Validação Sigilosa LGPD</Label>
            </div>
          </div>
        </div>
        <DialogFooter><Button onClick={handleAddNode} className="bg-primary hover:bg-primary/90 text-primary-foreground">Adicionar ao Canvas</Button></DialogFooter>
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
              <SelectContent>{nodes.map(n=><SelectItem key={n.id} value={n.id}>{n.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Condição de Saída</Label>
            <Select value={newEdgeCondition} onValueChange={(v) => setNewEdgeCondition(v as ChecklistFlowEdge["condition"])}>
              <SelectTrigger className="focus:ring-ring"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="on_approved">Aprovado</SelectItem>
                <SelectItem value="on_restrictions">Com Restrições (Âmbar)</SelectItem>
                <SelectItem value="on_critical_nc">Reprovado / NC Crítica (Vermelho)</SelectItem>
                <SelectItem value="on_confidential_flag">Campo Sigiloso / Auditoria (Carbono)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Etapa de Destino</Label>
            <Select value={newEdgeTo} onValueChange={setNewEdgeTo}>
              <SelectTrigger className="focus:ring-ring"><SelectValue placeholder="Selecione..."/></SelectTrigger>
              <SelectContent>{nodes.map(n=><SelectItem key={n.id} value={n.id}>{n.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Rótulo Visível (Opcional)</Label><Input value={newEdgeLabel} onChange={e=>setNewEdgeLabel(e.target.value)} placeholder="Ex: Bloqueia e envia para oficina" className="focus-visible:ring-ring" /></div>
        </div>
        <DialogFooter><Button onClick={handleAddEdge} className="bg-primary hover:bg-primary/90 text-primary-foreground">Criar Conexão</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
