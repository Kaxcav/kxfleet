import { useState, useRef, type MouseEvent as ReactMouseEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { 
  Bot, Clock3, Workflow, Plus, Trash2, ArrowRight, PlayCircle, ShieldAlert, PlaySquare, Move
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Label, Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "ui";
import { opsApi, type AutomationRobot } from "../../lib/ops-api";
import { ErrorState, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { useEnterpriseStore, type ChecklistFlowNode, type ChecklistFlowEdge } from "../../lib/enterprise-lgpd";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const robotsQueryKey = ["ops", "robots"] as const;

function generateId() {
  return Math.random().toString(36).substring(2, 9);
}

export function OrquestradorPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: robotsQueryKey, queryFn: () => opsApi.listRobots() });
  const execute = useMutation({
    mutationFn: (id: string) => opsApi.executeRobot(id),
    onSuccess: ({ robot }) => {
      queryClient.setQueryData<{ items: AutomationRobot[] }>(robotsQueryKey, (current) => current ? { items: current.items.map((item) => item.id === robot.id ? robot : item) } : current);
      toast.success(`Disparo executado com sucesso.`);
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
  const [newNodeTemplate, setNewNodeTemplate] = useState("Vistoria Cegonheira Padrão");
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
      let matchingEdges = edges.filter(e => e.fromNodeId === startNode.id);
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
          <Workflow className="size-5 text-emerald-600" />
          Construtor Visual de Fluxo Flutuável (Canvas DAG)
        </CardTitle>
        <CardDescription>
          Arraste e solte as etapas. Conecte saídas lógicas de checklists para direcionar veículos no pátio da SADA automaticamente.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 flex flex-wrap gap-2">
          <Button onClick={() => setIsNodeDialogOpen(true)} variant="default" size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white">
            <Plus className="mr-1 size-4"/> Nova Etapa
          </Button>
          <Button onClick={() => setIsEdgeDialogOpen(true)} variant="outline" size="sm" className="border-emerald-500/30 text-emerald-700 dark:text-emerald-500 hover:bg-emerald-600/10">
            <ArrowRight className="mr-1 size-4"/> Conectar Etapas
          </Button>
        </div>

        <div 
          ref={canvasRef}
          className="relative h-[600px] w-full overflow-hidden rounded-xl border bg-slate-50/50 shadow-inner dark:bg-slate-900/50 border-border"
          onMouseMove={handlePointerMove}
          onMouseUp={handlePointerUp}
          onMouseLeave={handlePointerUp}
        >
          {/* Background grid */}
          <div className="pointer-events-none absolute inset-0 opacity-[0.03] dark:opacity-[0.05]" style={{ backgroundImage: 'radial-gradient(#000 1px, transparent 1px)', backgroundSize: '24px 24px' }}></div>
          
          <svg className="pointer-events-none absolute inset-0 h-full w-full">
            <defs>
              <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#007A33" />
              </marker>
              <marker id="arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#eab308" />
              </marker>
              <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#dc2626" />
              </marker>
              <marker id="arrow-carbon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#08150E" />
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
              
              let color = "#007A33"; // SADA Green
              let marker = "url(#arrow-green)";
              if (e.condition === "on_restrictions") { color = "#eab308"; marker = "url(#arrow-amber)"; }
              if (e.condition === "on_critical_nc") { color = "#dc2626"; marker = "url(#arrow-red)"; }
              if (e.condition === "on_confidential_flag") { color = "#08150E"; marker = "url(#arrow-carbon)"; }
              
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
              className={`absolute cursor-grab active:cursor-grabbing flex w-[280px] flex-col rounded-xl border bg-card p-4 shadow-lg transition-shadow hover:shadow-xl ${simActiveNode === n.id ? 'ring-4 ring-emerald-500 ring-offset-2 scale-105 transition-transform' : 'ring-1 ring-border'}`}
              style={{ left: n.x, top: n.y, zIndex: draggingNode === n.id ? 50 : 10 }}
            >
              <div className="flex items-center justify-between mb-2">
                <Badge variant="outline" className="font-mono text-[10px] border-border"><Move className="size-3 mr-1"/> Etapa {n.stepOrder}</Badge>
                <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-muted-foreground hover:text-red-600 hover:bg-red-600/10" onClick={() => handleDeleteNode(n.id)}>
                  <Trash2 className="size-4"/>
                </Button>
              </div>
              <h4 className="text-sm font-bold leading-tight">{n.title}</h4>
              <p className="mt-1 text-xs text-muted-foreground line-clamp-1">{n.sectorName} ({n.departmentName})</p>
              
              <div className="mt-3 flex items-center justify-between">
                <span className="flex items-center text-[10px] text-muted-foreground"><Clock3 className="mr-1 size-3"/> {n.slaMinutes} min</span>
                {n.requiresConfidentialCheck && <Badge variant="secondary" className="bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 text-[10px]"><ShieldAlert className="size-3 mr-1"/> LGPD</Badge>}
              </div>
              
              {/* Output Ports (visual) */}
              <div className="absolute -right-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-zinc-300 dark:bg-zinc-600 shadow-sm" title="Conector de Saída" />
              {/* Input Ports (visual) */}
              <div className="absolute -left-2 top-1/2 -mt-2 size-4 rounded-full border-2 border-background bg-zinc-300 dark:bg-zinc-600 shadow-sm" title="Conector de Entrada" />
            </div>
          ))}
        </div>
      </CardContent>
    </Card>

    <div className="grid gap-6 lg:grid-cols-3">
      <Card className="lg:col-span-1 bg-emerald-50 dark:bg-emerald-950/10 border-emerald-500/30">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-emerald-800 dark:text-emerald-500"><PlaySquare className="size-5"/> Simulador de Telemetria</CardTitle>
          <CardDescription>Teste o fluxo e veja para qual setor o veículo cegonha será roteado.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-xs">Placa do Veículo (SADA)</Label>
            <Input value={simPlate} onChange={(e) => setSimPlate(e.target.value)} className="focus-visible:ring-emerald-500" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Resultado da Vistoria</Label>
            <Select value={simResult} onValueChange={setSimResult}>
              <SelectTrigger className="focus:ring-emerald-500"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="approved">Aprovado (Verde SADA)</SelectItem>
                <SelectItem value="critical">Reprovado c/ NC Crítica (Vermelho)</SelectItem>
                <SelectItem value="confidential">Aprovado mas c/ Campo Sigiloso (Carbono)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleSimulate} className="w-full mt-2 bg-emerald-600 hover:bg-emerald-700 text-white"><PlayCircle className="mr-2 size-4"/> Simular Sequenciamento</Button>
        </CardContent>
      </Card>
      
      <div className="lg:col-span-2">
        <EnterpriseExcelGrid 
          title="Matriz de Etapas do Fluxo SADA" 
          subtitle="Lista completa de checklists orquestrados no Pátio Zero-KM e oficinas."
          moduleName="orquestrador" 
          rows={gridRows} 
          columns={gridColumns} 
          getRowId={(r) => r.id} 
        />
      </div>
    </div>

    {/* Legacy API Robots display as per requirement to merge with API */}
    {query.data && query.data.items.length > 0 && (
      <Card className="border-border">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bot className="size-5" /> Automações de API em Background (Integração Sistemas SADA)</CardTitle>
          <CardDescription>Integrações assíncronas do sistema.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2">
            {query.data.items.map(robot => (
              <div key={robot.id} className="rounded border p-4 shadow-sm flex justify-between items-center bg-card border-border">
                <div>
                  <h4 className="font-semibold text-sm">{robot.name}</h4>
                  <p className="text-xs text-muted-foreground mt-1 line-clamp-1">{robot.description}</p>
                </div>
                <Button size="sm" variant={robot.enabled ? "outline" : "default"} className={robot.enabled ? "border-border hover:bg-zinc-100" : "bg-emerald-600 hover:bg-emerald-700 text-white"} onClick={() => toggle.mutate(robot.id)}>
                  {robot.enabled ? "Pausar" : "Ativar"}
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    )}

    {/* Dialogs */}
    <Dialog open={isNodeDialogOpen} onOpenChange={setIsNodeDialogOpen}>
      <DialogContent className="border-border">
        <DialogHeader><DialogTitle>Adicionar Etapa Flutuante</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5"><Label>Título da Etapa</Label><Input value={newNodeTitle} onChange={e=>setNewNodeTitle(e.target.value)} placeholder="Ex: Portaria Recebimento" className="focus-visible:ring-emerald-500" /></div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><Label>Departamento</Label><Input value={newNodeDept} onChange={e=>setNewNodeDept(e.target.value)} className="focus-visible:ring-emerald-500" /></div>
            <div className="space-y-1.5"><Label>Setor</Label><Input value={newNodeSector} onChange={e=>setNewNodeSector(e.target.value)} className="focus-visible:ring-emerald-500" /></div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5"><Label>SLA (minutos)</Label><Input type="number" value={newNodeSla} onChange={e=>setNewNodeSla(e.target.value)} className="focus-visible:ring-emerald-500" /></div>
            <div className="flex items-center pt-6 space-x-2">
              <input type="checkbox" id="conf" checked={newRequiresConfidential} onChange={e=>setNewRequiresConfidential(e.target.checked)} className="rounded border-border text-emerald-600 focus:ring-emerald-500"/>
              <Label htmlFor="conf">Validação Sigilosa LGPD</Label>
            </div>
          </div>
        </div>
        <DialogFooter><Button onClick={handleAddNode} className="bg-emerald-600 hover:bg-emerald-700 text-white">Adicionar ao Canvas</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={isEdgeDialogOpen} onOpenChange={setIsEdgeDialogOpen}>
      <DialogContent className="border-border">
        <DialogHeader><DialogTitle>Conectar Etapas (Transição)</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Etapa de Origem</Label>
            <Select value={newEdgeFrom} onValueChange={setNewEdgeFrom}>
              <SelectTrigger className="focus:ring-emerald-500"><SelectValue placeholder="Selecione..."/></SelectTrigger>
              <SelectContent>{nodes.map(n=><SelectItem key={n.id} value={n.id}>{n.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Condição de Saída</Label>
            <Select value={newEdgeCondition} onValueChange={(v) => setNewEdgeCondition(v as ChecklistFlowEdge["condition"])}>
              <SelectTrigger className="focus:ring-emerald-500"><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="on_approved">Aprovado (Verde SADA)</SelectItem>
                <SelectItem value="on_restrictions">Com Restrições (Âmbar)</SelectItem>
                <SelectItem value="on_critical_nc">Reprovado / NC Crítica (Vermelho)</SelectItem>
                <SelectItem value="on_confidential_flag">Campo Sigiloso / Auditoria (Carbono)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Etapa de Destino</Label>
            <Select value={newEdgeTo} onValueChange={setNewEdgeTo}>
              <SelectTrigger className="focus:ring-emerald-500"><SelectValue placeholder="Selecione..."/></SelectTrigger>
              <SelectContent>{nodes.map(n=><SelectItem key={n.id} value={n.id}>{n.title}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5"><Label>Rótulo Visível (Opcional)</Label><Input value={newEdgeLabel} onChange={e=>setNewEdgeLabel(e.target.value)} placeholder="Ex: Bloqueia e envia para oficina" className="focus-visible:ring-emerald-500" /></div>
        </div>
        <DialogFooter><Button onClick={handleAddEdge} className="bg-emerald-600 hover:bg-emerald-700 text-white">Criar Conexão</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}
