import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, AlertTriangle, BrainCircuit, Camera, CheckCircle2, CircleGauge, Cpu, Droplets, Eye, Play, ScanLine, ScanSearch, ShieldAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from "ui";
import { opsApi, type VisualAiModel } from "../../lib/ops-api";
import { ErrorState, formatDateTime, formatNumber, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatPercent } from "./module-utils";

const registriesQueryKey = ["ops", "registries"] as const;

const modelPresentation: Record<string, { title: string; description: string }> = {
  "ml-01": { title: "Pneus / Sulco TWI", description: "Medição visual de sulco, desgaste irregular e deformação da banda de rodagem." },
  "ml-02": { title: "Trinca em Para-brisa", description: "Detecção de fissuras, trincas por impacto e comprometimento do campo de visão." },
  "ml-03": { title: "Vazamento Pneumático/Óleo", description: "Classificação de manchas, umidade e evidências de fuga de fluidos ou ar." },
};

function presentationFor(model: VisualAiModel) {
  return modelPresentation[model.id] ?? { title: model.category, description: model.name };
}

export function IaInspecaoPage() {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: registriesQueryKey, queryFn: () => opsApi.listRegistries() });
  const [selectedId, setSelectedId] = useState("ml-01");
  const [vehiclePlate, setVehiclePlate] = useState("ABC1D23");
  const [validation, setValidation] = useState("");
  const simulation = useMutation({
    mutationFn: ({ modelId, vehiclePlate }: { modelId: string; vehiclePlate: string }) => opsApi.runVisualAiSimulation(modelId, vehiclePlate),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: registriesQueryKey });
    },
  });

  const header = <ModuleHeader slug="ia-inspecao" title="IA de inspeção visual" description="Modelos ONNX/Vision para analisar evidências, identificar anomalias e prevenir riscos operacionais." />;
  if (query.isPending) return <>{header}<PageSkeleton cards={4} /></>;
  if (query.error) return <>{header}<ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const models = query.data.ml_models;
  const selectedModel = models.find((model) => model.id === selectedId) ?? models[0];
  const inspections = models.reduce((total, model) => total + model.inspections_analyzed, 0);
  const anomalies = models.reduce((total, model) => total + model.anomalies_detected, 0);
  const averagePrecision = models.length > 0 ? models.reduce((total, model) => total + model.precision_pct, 0) / models.length : 0;
  const automaticBlocks = models.filter((model) => model.auto_block_on_critical).reduce((total, model) => total + model.anomalies_detected, 0);

  const selectModel = (modelId: string) => {
    setSelectedId(modelId);
    setValidation("");
    simulation.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!selectedModel) {
      setValidation("Nenhum modelo ativo está disponível para a simulação.");
      return;
    }
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(vehiclePlate)) {
      setValidation("Informe uma placa válida, como ABC1D23 ou ABC1234.");
      return;
    }
    setValidation("");
    simulation.mutate({ modelId: selectedModel.id, vehiclePlate });
  };

  return <div>
    {header}
    <section aria-label="KPIs de Visão Computacional" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile label="Inspeções analisadas por IA" value={inspections} intent="neutral" />
      <KpiTile label="Anomalias detectadas" value={anomalies} intent={anomalies > 0 ? "warn" : "ok"} />
      <KpiTile label="Precisão média" value={formatPercent(averagePrecision)} intent={averagePrecision >= 95 ? "ok" : "warn"} />
      <KpiTile label="Bloqueios preventivos automáticos" value={automaticBlocks} intent={automaticBlocks > 0 ? "fail" : "ok"} />
    </section>
    <p className="mt-3 text-xs leading-5 text-muted-foreground">O KPI de bloqueios representa as anomalias registradas nos modelos com bloqueio automático de severidade crítica habilitado. A precisão é a média simples entre os modelos exibidos.</p>

    {models.length === 0 ? <div className="mt-6"><EmptyState icon={BrainCircuit} title="Nenhum modelo de visão disponível" description="Quando um modelo ONNX/Vision for publicado, seus indicadores e o simulador aparecerão aqui." action={<Button onClick={() => void query.refetch()}>Atualizar modelos</Button>} /></div> : <>
      <section className="mt-6" aria-labelledby="vision-models-title">
        <div className="mb-4"><h2 id="vision-models-title" className="flex items-center gap-2 text-lg font-semibold"><Cpu className="size-5" aria-hidden="true" />Modelos ONNX/Vision</h2><p className="mt-1 text-sm text-muted-foreground">Versões, desempenho e política de bloqueio preventivo por especialidade.</p></div>
        <div className="grid gap-4 lg:grid-cols-3">{models.map((model) => {
          const presentation = presentationFor(model);
          const ModelIcon = model.id === "ml-01" ? CircleGauge : model.id === "ml-02" ? ScanLine : Droplets;
          return <Card key={model.id} className={model.id === selectedModel?.id ? "border-primary" : undefined}>
            <CardHeader>
              <div className="flex items-start justify-between gap-3"><ModelIcon className="size-7 text-muted-foreground" aria-hidden="true" /><div className="flex flex-wrap justify-end gap-2"><Badge variant="secondary">{model.version.includes("onnx") ? "ONNX" : "Vision"}</Badge><Badge variant={model.status === "active" ? "outline" : "secondary"}>{model.status === "active" ? "Ativo" : "Em treinamento"}</Badge></div></div>
              <CardTitle className="mt-2">{presentation.title}</CardTitle>
              <CardDescription className="leading-6">{presentation.description}</CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-5 text-muted-foreground">{model.name} · <code>{model.version}</code></p>
              <div className="mt-4"><div className="flex justify-between gap-3 text-sm"><span>Precisão</span><strong className="font-mono">{formatPercent(model.precision_pct)}</strong></div><Progress className="mt-2" value={model.precision_pct} aria-label={`Precisão de ${presentation.title}: ${formatPercent(model.precision_pct)}`} /></div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Recall</dt><dd className="mt-1 font-mono font-medium">{formatPercent(model.recall_pct)}</dd></div><div><dt className="text-xs text-muted-foreground">Inspeções</dt><dd className="mt-1 font-mono font-medium">{formatNumber(model.inspections_analyzed)}</dd></div><div><dt className="text-xs text-muted-foreground">Anomalias</dt><dd className="mt-1 font-mono font-medium">{formatNumber(model.anomalies_detected)}</dd></div><div><dt className="text-xs text-muted-foreground">Bloqueio crítico</dt><dd className="mt-1">{model.auto_block_on_critical ? <Badge variant="destructive"><ShieldAlert aria-hidden="true" />Automático</Badge> : <Badge variant="outline">Revisão humana</Badge>}</dd></div></dl>
              <Button className="mt-5 w-full" variant={model.id === selectedModel?.id ? "default" : "outline"} onClick={() => selectModel(model.id)}><Eye aria-hidden="true" />{model.id === selectedModel?.id ? "Modelo selecionado" : "Simular com este modelo"}</Button>
            </CardContent>
          </Card>;
        })}</div>
      </section>

      <Card className="mt-6">
        <CardHeader><CardTitle className="flex items-center gap-2"><ScanSearch className="size-5" aria-hidden="true" />Simulador Interativo de Inspeção por IA</CardTitle><CardDescription>Escolha o modelo e a placa para executar o laudo computacional ao vivo com as evidências disponíveis.</CardDescription></CardHeader>
        <CardContent className="grid items-start gap-6 xl:grid-cols-[380px_1fr]">
          <form className="space-y-4 rounded-lg border bg-muted/20 p-4" onSubmit={submit}>
            <div><Label htmlFor="ai-model">Modelo de visão computacional</Label><Select value={selectedModel?.id ?? ""} onValueChange={selectModel}><SelectTrigger id="ai-model" className="mt-2 w-full"><SelectValue placeholder="Selecione o modelo" /></SelectTrigger><SelectContent>{models.map((model) => <SelectItem key={model.id} value={model.id}>{presentationFor(model).title} · {model.version}</SelectItem>)}</SelectContent></Select></div>
            <div><Label htmlFor="ai-vehicle-plate">Placa do veículo</Label><Input id="ai-vehicle-plate" className="mt-2 font-mono uppercase" required minLength={7} maxLength={7} autoComplete="off" value={vehiclePlate} onChange={(event) => { setVehiclePlate(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7)); setValidation(""); simulation.reset(); }} placeholder="ABC1D23" /></div>
            {selectedModel ? <div className="rounded-lg border bg-card p-3 text-sm"><span className="text-xs text-muted-foreground">Política do modelo</span><p className="mt-1">{selectedModel.auto_block_on_critical ? "Anomalias críticas podem bloquear o veículo preventivamente." : "O laudo exige revisão humana antes de qualquer bloqueio."}</p></div> : null}
            {validation ? <p className="text-sm text-status-fail" role="alert">{validation}</p> : null}
            {simulation.error ? <Alert variant="destructive"><AlertTriangle aria-hidden="true" /><AlertTitle>Falha na análise</AlertTitle><AlertDescription>{simulation.error.message}</AlertDescription></Alert> : null}
            <Button className="w-full" type="submit" disabled={simulation.isPending || !selectedModel}><Play aria-hidden="true" />{simulation.isPending ? "Analisando evidências…" : "Executar laudo computacional ao vivo"}</Button>
          </form>

          <div className="min-h-80 rounded-lg border bg-muted/20 p-5" aria-live="polite" aria-busy={simulation.isPending}>
            {simulation.isPending ? <div><div className="flex items-center gap-3"><Camera className="size-8 text-muted-foreground" aria-hidden="true" /><div><h3 className="font-semibold">Processando visão computacional</h3><p className="mt-1 text-sm text-muted-foreground">Executando {selectedModel?.version} para {vehiclePlate}.</p></div></div><div className="mt-6 space-y-3"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-24 w-full" /><Skeleton className="h-16 w-full" /></div></div> : simulation.data ? <div>
              <div className="flex flex-wrap items-start justify-between gap-3"><div><Badge variant={simulation.data.anomaly_found ? "destructive" : "secondary"}>{simulation.data.anomaly_found ? <AlertTriangle aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}{simulation.data.anomaly_found ? "Anomalia detectada" : "Nenhuma anomalia"}</Badge><h3 className="mt-3 text-lg font-semibold">Laudo computacional · {simulation.data.vehicle_plate}</h3><p className="mt-1 text-sm text-muted-foreground">{simulation.data.model_name}</p></div><div className="text-right"><span className="block text-xs text-muted-foreground">Confiança</span><strong className="font-mono text-2xl">{formatPercent(simulation.data.confidence_pct)}</strong></div></div>
              <dl className="mt-5 grid gap-3 sm:grid-cols-2"><div className="rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Severidade</dt><dd className="mt-1"><Badge variant={simulation.data.severity === "critical" ? "destructive" : "secondary"}>{simulation.data.severity === "critical" ? "Crítica" : simulation.data.severity}</Badge></dd></div><div className="rounded-lg border bg-card p-3"><dt className="text-xs text-muted-foreground">Avaliado em</dt><dd className="mt-1 text-sm"><time dateTime={simulation.data.evaluated_at}>{formatDateTime(simulation.data.evaluated_at)}</time></dd></div></dl>
              <div className="mt-4 rounded-lg border bg-card p-4"><h4 className="flex items-center gap-2 text-sm font-semibold"><ScanLine className="size-4" aria-hidden="true" />Achado computacional</h4><p className="mt-2 text-sm leading-6">{simulation.data.finding}</p></div>
              <Alert className="mt-4" variant={simulation.data.anomaly_found ? "destructive" : "default"}><ShieldAlert aria-hidden="true" /><AlertTitle>Ação recomendada</AlertTitle><AlertDescription>{simulation.data.recommended_action}</AlertDescription></Alert>
            </div> : <div className="flex min-h-72 flex-col items-center justify-center text-center"><Activity className="size-10 text-muted-foreground" aria-hidden="true" /><h3 className="mt-4 font-semibold">Laudo pronto para análise</h3><p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">O resultado apresentará confiança, severidade, achado visual e ação recomendada para o veículo.</p></div>}
          </div>
        </CardContent>
      </Card>
    </>}
  </div>;
}
