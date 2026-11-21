import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, BrainCircuit, Cpu, Play, Plus, PowerOff, ScanSearch, ShieldAlert } from "lucide-react";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Dialog,
  DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState,
  Input, KpiTile, Label, Progress, Select, SelectContent, SelectItem, SelectTrigger,
  SelectValue, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { useAccess } from "../../lib/access-projection";
import { opsApi, type ModelAnalysisReport, type NCCategoryOption, type NlqResponse, type VisualAiModel } from "../../lib/ops-api";
import { useBusinessContext } from "../shared/api";
import { friendlyError, isModuleDisabledError } from "../shared/errors";
import { humanizeCode } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, formatNumber, PageSkeleton } from "../shared/states";
import { ModuleHeader } from "./module-page";
import { formatPercent } from "./module-utils";

interface ModelsData { items: VisualAiModel[]; categories: NCCategoryOption[] }

const VISUAL_MODELS_DISABLED_TEXT =
  "Os modelos de IA estão desligados na Central de controle. Os dados ficam guardados e voltam quando a função for religada.";

const emptyForm = { name: "", category: "", version: "", provider: "", precisionPct: "", recallPct: "", ncCategoryId: "", autoBlock: false, status: "active" as VisualAiModel["status"] };
const statusLabels: Record<VisualAiModel["status"], string> = { active: "Ativo", training: "Em treinamento", disabled: "Desativado" };

export function IaInspecaoPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const { isEnabled, isAdmin } = useAccess();
  const nlqEnabled = isEnabled("ia.consulta");
  const visualEnabled = isEnabled("ia.inspecao_visual");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [report, setReport] = useState<ModelAnalysisReport | undefined>();
  const [nlqQuestion, setNlqQuestion] = useState("");
  const [nlqResult, setNlqResult] = useState<NlqResponse | undefined>();
  const [nlqError, setNlqError] = useState("");

  const query = useQuery<ModelsData>({
    queryKey: ["ia-inspecao", tenantId],
    queryFn: () => opsApi.listMLModels(),
    enabled: visualEnabled,
    retry: (attempt, error) => !isModuleDisabledError(error) && attempt < 1,
  });

  const modelsDisabled = !visualEnabled || isModuleDisabledError(query.error);

  const create = useMutation({
    mutationFn: (payload: Partial<VisualAiModel>) => opsApi.createMLModel(payload),
    onSuccess: (model) => {
      queryClient.setQueryData<ModelsData>(["ia-inspecao", tenantId], (current) => current ? { ...current, items: [...current.items, model].sort((a, b) => a.name.localeCompare(b.name)) } : current);
      setDialogOpen(false);
      setForm(emptyForm);
      notify.success(`Modelo ${model.name} cadastrado.`);
    },
    onError: (error) => notify.error(error, "Não foi possível cadastrar o modelo."),
  });

  const analyze = useMutation({
    mutationFn: (modelId: string) => opsApi.runModelAnalysis(modelId),
    onSuccess: (result) => {
      setReport(result);
      void queryClient.invalidateQueries({ queryKey: ["ia-inspecao", tenantId] });
    },
    onError: (error) => notify.error(error, "Não foi possível fazer a análise."),
  });

  const askNlq = useMutation({
    mutationFn: (question: string) => opsApi.answerNlq(question),
    onMutate: () => setNlqError(""),
    onSuccess: setNlqResult,
    // erro perto do campo e sem deixar na tela a resposta da pergunta anterior
    onError: (error) => { setNlqResult(undefined); setNlqError(friendlyError(error, { fallback: "Não foi possível responder a pergunta." })); },
  });

  const hasModelsData = !modelsDisabled && Boolean(query.data);
  const header = (
    <ModuleHeader
      slug="ia-inspecao"
      title="Assistente de dados"
      description="Pergunte em português sobre os seus checklists e acompanhe os modelos de inteligência artificial que sua operação usa."
      actions={hasModelsData ? <Button size="sm" onClick={() => { setForm(emptyForm); setDialogOpen(true); }}><Plus aria-hidden="true" />Cadastrar modelo</Button> : undefined}
    />
  );

  const models = query.data?.items ?? [];
  const categories = query.data?.categories ?? [];
  const inspections = models.reduce((total, model) => total + model.inspections_analyzed, 0);
  const anomalies = models.reduce((total, model) => total + model.anomalies_detected, 0);
  const averagePrecision = models.length > 0 ? models.reduce((total, model) => total + model.precision_pct, 0) / models.length : 0;
  const autoBlockModels = models.filter((model) => model.auto_block_on_critical).length;

  const precision = Number(form.precisionPct.replace(",", "."));
  const recall = Number(form.recallPct.replace(",", "."));
  // sem categoria ligada o modelo não tem números nem análise, e não há como ligar depois
  const canCreate = form.name.trim().length > 0 && form.ncCategoryId !== "";
  const submit = () => {
    if (!canCreate) {
      notify.errorText("Informe o nome do modelo.");
      return;
    }
    create.mutate({
      name: form.name.trim(),
      category: form.category.trim(),
      version: form.version.trim(),
      provider: form.provider.trim(),
      precision_pct: Number.isFinite(precision) ? precision : 0,
      recall_pct: Number.isFinite(recall) ? recall : 0,
      nc_category_id: form.ncCategoryId,
      auto_block_on_critical: form.autoBlock,
      status: form.status,
    });
  };

  return <div>
    {header}
    {hasModelsData ? <>
      <section aria-label="Resumo do assistente de dados" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile label="Checklists com não conformidade na categoria" value={formatNumber(inspections)} intent="neutral" />
        <KpiTile label="Não conformidades na área dos modelos" value={formatNumber(anomalies)} intent={anomalies > 0 ? "warn" : "ok"} />
        <KpiTile label="Precisão média informada" value={models.length > 0 ? formatPercent(averagePrecision) : "--"} intent={averagePrecision >= 95 ? "ok" : "warn"} />
        <KpiTile label="Modelos com bloqueio automático" value={autoBlockModels} intent={autoBlockModels > 0 ? "neutral" : "ok"} />
      </section>
      <p className="mt-3 text-xs leading-5 text-muted-foreground">Os números de checklists e não conformidades vêm dos registros reais da categoria ligada a cada modelo. Precisão e cobertura são os valores informados no cadastro do modelo.</p>
    </> : null}

    {nlqEnabled ? <Card className={hasModelsData ? "mt-4" : ""}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><ScanSearch aria-hidden="true" className="size-4" />Pergunte aos seus dados</CardTitle>
        <CardDescription className="leading-6">Pergunte em português, por exemplo: "quantas reprovações tivemos esta semana?". O assistente só responde com os dados do seu sistema.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => { event.preventDefault(); const question = nlqQuestion.trim(); if (question) askNlq.mutate(question); }}>
          <input value={nlqQuestion} onChange={(event) => setNlqQuestion(event.target.value)} placeholder="Ex.: taxa de reprovação por filial nos últimos 30 dias" aria-label="Pergunta sobre os dados" aria-invalid={nlqError ? true : undefined} aria-describedby={nlqError ? "nlq-erro" : undefined} className="flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm" />
          <Button type="submit" disabled={askNlq.isPending || nlqQuestion.trim().length === 0}>{askNlq.isPending ? "Consultando…" : "Perguntar"}</Button>
        </form>
        {nlqError ? <p id="nlq-erro" role="alert" className="text-sm text-destructive">{nlqError}</p> : null}
        {nlqResult ? <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Interpretado como <span className="font-medium text-foreground">{nlqResult.interpretation.metricLabel} {nlqResult.interpretation.dimensionLabel} ({nlqResult.interpretation.windowLabel})</span></p>
          <p className="text-sm">{nlqResult.answer}</p>
          {nlqResult.dataPoints.length > 0 ? <ul className="divide-y rounded-md border text-sm">{nlqResult.dataPoints.slice(0, 8).map((point) => <li key={point.label} className="flex items-center justify-between gap-3 px-3 py-2"><span className="truncate">{point.label}</span><span className="flex items-center gap-2 font-medium tabular-nums">{nlqResult.interpretation.metric === "rejection_rate" ? formatPercent(point.value) : formatNumber(point.value)}{point.anomaly ? <span className="rounded bg-warning/15 px-1.5 py-0.5 text-xs text-warning">fora do normal</span> : null}</span></li>)}</ul> : null}
        </div> : null}
      </CardContent>
    </Card> : null}

    {modelsDisabled ? (
      <div className="mt-6">
        <EmptyState
          icon={PowerOff}
          title="Modelos de IA desligados"
          description={VISUAL_MODELS_DISABLED_TEXT}
          action={isAdmin ? <Button asChild variant="outline"><Link to="/configuracoes/controle">Abrir a Central de controle</Link></Button> : undefined}
        />
      </div>
    ) : query.isPending ? (
      <div className="mt-6"><PageSkeleton cards={4} /></div>
    ) : query.error ? (
      <div className="mt-6"><ErrorState error={query.error} onRetry={() => void query.refetch()} /></div>
    ) : models.length === 0 ? (
      <div className="mt-6"><EmptyState icon={BrainCircuit} title="Nenhum modelo cadastrado" description="Cadastre um modelo de inteligência artificial e ligue-o a uma categoria de não conformidade para acompanhar os números da frota." action={<Button onClick={() => { setForm(emptyForm); setDialogOpen(true); }}><Plus aria-hidden="true" />Cadastrar modelo</Button>} /></div>
    ) : <section className="mt-6" aria-labelledby="models-title">
      <div className="mb-4"><h2 id="models-title" className="flex items-center gap-2 text-lg font-semibold"><Cpu className="size-5" aria-hidden="true" />Modelos cadastrados</h2><p className="mt-1 text-sm text-muted-foreground">Desempenho informado, categoria de não conformidade ligada e regra de bloqueio de cada modelo.</p></div>
      <div className="grid gap-4 lg:grid-cols-3">{models.map((model) => <Card key={model.id}>
        <CardHeader>
          <div className="flex items-start justify-between gap-3"><Cpu className="size-7 text-muted-foreground" aria-hidden="true" /><div className="flex flex-wrap justify-end gap-2">{model.provider ? <Badge variant="secondary">{model.provider}</Badge> : null}<Badge variant={model.status === "active" ? "outline" : "secondary"}>{statusLabels[model.status]}</Badge></div></div>
          <CardTitle className="mt-2 text-base">{model.name}</CardTitle>
          <CardDescription className="leading-6">{model.category || "Sem categoria"}{model.version ? ` · ${model.version}` : ""}</CardDescription>
        </CardHeader>
        <CardContent>
          <div><div className="flex justify-between gap-3 text-sm"><span>Precisão (informada)</span><strong className="font-mono">{formatPercent(model.precision_pct)}</strong></div><Progress className="mt-2" value={model.precision_pct} aria-label={`Precisão de ${model.name}`} /></div>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Cobertura</dt><dd className="mt-1 font-mono font-medium">{formatPercent(model.recall_pct)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Bloqueio em caso crítico</dt><dd className="mt-1">{model.auto_block_on_critical ? <Badge variant="destructive"><ShieldAlert aria-hidden="true" />Automático</Badge> : <Badge variant="outline">Revisão humana</Badge>}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Checklists com problema</dt><dd className="mt-1 font-mono font-medium">{formatNumber(model.inspections_analyzed)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Não conformidades</dt><dd className="mt-1 font-mono font-medium">{formatNumber(model.anomalies_detected)}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-muted-foreground">Categoria de não conformidade: {model.nc_category_label ? <span className="font-medium text-foreground">{model.nc_category_label}</span> : "não ligada"}{model.last_run_at ? ` · última análise ${formatDateTime(model.last_run_at)}` : ""}</p>
          <Button className="mt-4 w-full" variant="outline" disabled={!model.nc_category_id || (analyze.isPending && analyze.variables === model.id)} onClick={() => analyze.mutate(model.id)}><Play aria-hidden="true" />{!model.nc_category_id ? "Ligue uma categoria primeiro" : analyze.isPending && analyze.variables === model.id ? "Analisando…" : "Analisar a frota"}</Button>
        </CardContent>
      </Card>)}</div>
    </section>}

    <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) setForm(emptyForm); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>Cadastrar modelo de inteligência artificial</DialogTitle><DialogDescription>Cadastre o modelo que sua operação usa. Ligue-o a uma categoria de não conformidade para os números e a análise saírem dos registros da frota.</DialogDescription></DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Label htmlFor="ml-name">Nome do modelo</Label><Input id="ml-name" value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="Ex.: Detector de sulco TWI de pneus" className="mt-2" /></div>
          <div><Label htmlFor="ml-category">Categoria funcional</Label><Input id="ml-category" value={form.category} onChange={(event) => setForm((prev) => ({ ...prev, category: event.target.value }))} placeholder="Ex.: Pneus" className="mt-2" /></div>
          <div><Label htmlFor="ml-version">Versão</Label><Input id="ml-version" value={form.version} onChange={(event) => setForm((prev) => ({ ...prev, version: event.target.value }))} placeholder="Ex.: v3.4-onnx" className="mt-2" /></div>
          <div><Label htmlFor="ml-provider">Fornecedor do modelo</Label><Input id="ml-provider" value={form.provider} onChange={(event) => setForm((prev) => ({ ...prev, provider: event.target.value }))} placeholder="Quem fornece ou mantém o modelo" className="mt-2" /></div>
          <div><Label htmlFor="ml-nccat">Categoria de não conformidade ligada</Label><Select value={form.ncCategoryId} onValueChange={(value) => setForm((prev) => ({ ...prev, ncCategoryId: value }))}><SelectTrigger id="ml-nccat" className="mt-2 w-full"><SelectValue placeholder="Selecione a categoria" /></SelectTrigger><SelectContent>{categories.map((category) => <SelectItem key={category.id} value={category.id}>{category.label}</SelectItem>)}</SelectContent></Select><p className="mt-1 text-xs text-muted-foreground">{categories.length === 0 ? "Ainda não há categoria de não conformidade na empresa." : "Obrigatória: os números e a análise do modelo saem dela."}</p></div>
          <div><Label htmlFor="ml-precision">Precisão informada (%)</Label><Input id="ml-precision" inputMode="decimal" value={form.precisionPct} onChange={(event) => setForm((prev) => ({ ...prev, precisionPct: event.target.value }))} placeholder="Ex.: 96,5" className="mt-2 font-mono" /></div>
          <div><Label htmlFor="ml-recall">Cobertura informada (%)</Label><Input id="ml-recall" inputMode="decimal" value={form.recallPct} onChange={(event) => setForm((prev) => ({ ...prev, recallPct: event.target.value }))} placeholder="Ex.: 94,0" className="mt-2 font-mono" /></div>
          <div><Label htmlFor="ml-status">Situação</Label><Select value={form.status} onValueChange={(value) => setForm((prev) => ({ ...prev, status: value as VisualAiModel["status"] }))}><SelectTrigger id="ml-status" className="mt-2 w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="active">Ativo</SelectItem><SelectItem value="training">Em treinamento</SelectItem><SelectItem value="disabled">Desativado</SelectItem></SelectContent></Select></div>
          <div className="sm:col-span-2 flex items-center justify-between rounded-lg border p-3"><div><Label htmlFor="ml-autoblock">Bloqueio automático em caso crítico</Label><p className="text-xs text-muted-foreground">Indica que um problema crítico encontrado por este modelo bloqueia o ativo por precaução.</p></div><Switch id="ml-autoblock" checked={form.autoBlock} onCheckedChange={(checked) => setForm((prev) => ({ ...prev, autoBlock: checked }))} /></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={() => setDialogOpen(false)}>Cancelar</Button><Button disabled={!canCreate || create.isPending} onClick={submit}>{create.isPending ? "Cadastrando…" : "Cadastrar modelo"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={Boolean(report)} onOpenChange={(open) => { if (!open) setReport(undefined); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        {report ? <>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><ScanSearch className="size-5" aria-hidden="true" />Resultado da análise ({report.model_name})</DialogTitle><DialogDescription>Calculado com as não conformidades abertas da categoria <strong>{report.category_label}</strong> em {formatDateTime(report.evaluated_at)}. Todos os números vêm dos registros da sua frota.</DialogDescription></DialogHeader>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <KpiTile label="Não conformidades abertas" value={formatNumber(report.total_open)} intent={report.total_open > 0 ? "warn" : "ok"} />
            <KpiTile label="Críticas" value={formatNumber(report.critical)} intent={report.critical > 0 ? "fail" : "ok"} />
            <KpiTile label="Ativos afetados" value={formatNumber(report.affected_vehicles)} intent={report.affected_vehicles > 0 ? "warn" : "ok"} />
            <KpiTile label="Bloqueio automático" value={report.auto_block ? "Sim" : "Revisão"} intent={report.auto_block && report.critical > 0 ? "fail" : "neutral"} />
          </section>
          <div className="mt-2 flex flex-wrap gap-2 text-xs"><Badge variant="destructive">Críticas {report.critical}</Badge><Badge variant="secondary">Altas {report.high}</Badge><Badge variant="outline">Médias {report.medium}</Badge><Badge variant="outline">Baixas {report.low}</Badge></div>
          {report.total_open === 0 ? <div className="mt-4"><EmptyState icon={BrainCircuit} title="Nenhuma não conformidade aberta nesta categoria" description="Não há não conformidades abertas na categoria ligada a este modelo." /></div> : <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div><h3 className="mb-2 text-sm font-semibold">Ativos mais afetados</h3><Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead className="text-right">Não conformidades abertas</TableHead></TableRow></TableHeader><TableBody>{report.top_vehicles.map((vehicle, index) => <TableRow key={`${vehicle.plate}-${index}`}><TableCell className="font-mono">{vehicle.plate || "--"}</TableCell><TableCell className="text-right font-mono tabular-nums">{vehicle.count}</TableCell></TableRow>)}</TableBody></Table></div>
            <div><h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="size-4 text-status-fail" aria-hidden="true" />Não conformidades críticas abertas</h3>{report.criticals.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma não conformidade crítica aberta nesta categoria.</p> : <Table><TableHeader><TableRow><TableHead>Ativo</TableHead><TableHead>Item</TableHead></TableRow></TableHeader><TableBody>{report.criticals.map((nc, index) => <TableRow key={`${nc.plate}-${index}`}><TableCell className="font-mono">{nc.plate || "--"}</TableCell><TableCell className="whitespace-normal">{humanizeCode(nc.item_code)}</TableCell></TableRow>)}</TableBody></Table>}</div>
          </div>}
        </> : null}
      </DialogContent>
    </Dialog>
  </div>;
}
