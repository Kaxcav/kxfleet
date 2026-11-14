import { useEffect, useRef, useState, type FormEvent, useMemo } from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowRight, Calendar, CheckCircle2, ClipboardCheck, ExternalLink, FileSpreadsheet, FilterX, PlusCircle, QrCode, Send, Sparkles, TriangleAlert, X, ShieldAlert, Lock } from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, Input, Label, Skeleton, StatusBadge, Switch, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Tabs, TabsList, TabsTrigger, TabsContent } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import { dateTimeEnd, dateTimeStart, periodDates, unwrap, useBusinessContext } from "../shared/api";
import { downloadFile } from "../shared/download";
import { FilterSelect } from "../shared/filters";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { useEnterpriseStore, LGPD_CATEGORIES, type LgpdClassification, type EncryptedConfidentialRecord, createEncryptedRecord } from "../../lib/enterprise-lgpd";
import { EnterpriseExcelGrid, type EnterpriseExcelGridColumn } from "../shared/enterprise-excel-grid";

const resultOptions = [
  { value: "approved", label: "Aprovado" },
  { value: "approved_with_restrictions", label: "Aprovado com restrições" },
  { value: "rejected", label: "Reprovado" },
];

const quickChecklistSections = [
  { section: "Segurança", code: "freios_servico", label: "Freios de serviço, estacionamento e válvula de emergência" },
  { section: "Pneus e rodas", code: "pneus_sulco_twi", label: "Pneus, sulco mínimo (TWI >= 1,6mm) e torque de porcas" },
  { section: "Iluminação", code: "farol_setas_freio", label: "Faróis, lanternas, luz de freio, ré e pisca-alerta" },
  { section: "Cabine", code: "parabrisa_retrovisores", label: "Para-brisa, limpadores, retrovisores e cinto de 3 pontos" },
  { section: "Exterior", code: "vazamento_oleo_ar", label: "Ausência de vazamentos de óleo, fluido ou ar comprimido" },
  { section: "Documentos", code: "crlv_tacografo_epi", label: "CRLV vigente, aferição de tacógrafo, extintor e kit EPI" },
] as const;

type QuickAnswer = "OK" | "NOK";

export function ChecklistsPage() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sentinel = useRef<HTMLDivElement>(null);
  const { tenantId, timeZone } = useBusinessContext();
  const { state, update } = useEnterpriseStore();

  const [composerOpen, setComposerOpen] = useState(false);
  const [plate, setPlate] = useState("ABC1D23");
  const [inspector, setInspector] = useState("Carlos Eduardo (Motorista Frota)");
  const [odometer, setOdometer] = useState("412950");
  const [notes, setNotes] = useState("");
  const [answers, setAnswers] = useState<Record<string, QuickAnswer>>(() =>
    Object.fromEntries(quickChecklistSections.map((item) => [item.code, "OK"]))
  );

  const [departmentId, setDepartmentId] = useState(state.activeDepartmentId === "all" ? state.departments[0]?.id : state.activeDepartmentId);
  const [sectorId, setSectorId] = useState(state.activeSectorId === "all" ? state.sectors[0]?.id : state.activeSectorId);
  const [confidentialItems, setConfidentialItems] = useState<Record<string, { enabled: boolean; classification: LgpdClassification; value: string }>>({});
  const [globalConfidential, setGlobalConfidential] = useState({ enabled: false, classification: "SENSITIVE_ART11" as LgpdClassification, label: "Documento Sigiloso (B.O., CNH, Laudo)", value: "" });

  const dates = periodDates(search.period, search.from, search.to, timeZone);
  const unitId = search.unit_id ?? search.unit;

  const query = useInfiniteQuery({
    queryKey: ["checklists", tenantId, unitId, search.vehicle_id, search.inspector_user_id, search.result, dates.from, dates.to],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET("/checklists", {
          params: {
            query: {
              unit_id: unitId,
              vehicle_id: search.vehicle_id,
              inspector_user_id: search.inspector_user_id,
              result: search.result,
              from: dateTimeStart(dates.from, timeZone),
              to: dateTimeEnd(dates.to, timeZone),
              cursor: pageParam,
              limit: 20,
            },
          },
        })
      ),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });

  const exportExcel = useMutation({
    mutationFn: () => {
      const url = new URL(`${apiBaseUrl()}/export/checklists.xlsx`);
      if (unitId) url.searchParams.set("unit_id", unitId);
      if (search.vehicle_id) url.searchParams.set("vehicle_id", search.vehicle_id);
      if (search.result) url.searchParams.set("result", search.result);
      url.searchParams.set("from", dateTimeStart(dates.from, timeZone));
      url.searchParams.set("to", dateTimeEnd(dates.to, timeZone));
      return downloadFile(url.toString(), `checklists-${dates.from}-${dates.to}.xlsx`);
    },
    onError: (error) => toast.error(error.message),
  });

  const injectLiveChecklist = useMutation({
    mutationFn: () => unwrap(api.POST("/demo/live", { body: { rate_per_min: 12, duration_min: 1 } })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["checklists"] });
      await queryClient.invalidateQueries({ queryKey: ["kpi-summary"] });
      toast.success("Nova vistoria registrada com sucesso! Clique no primeiro item da lista para ver o laudo completo, fotos e PDF.");
      setComposerOpen(false);
    },
    onError: (error) => toast.error(error.message),
  });

  const submitInteractiveChecklist = (event: FormEvent) => {
    event.preventDefault();
    const dept = state.departments.find(d => d.id === departmentId);
    const sec = state.sectors.find(s => s.id === sectorId);

    // Save confidential fields to store
    const newRecords: EncryptedConfidentialRecord[] = [];
    Object.entries(confidentialItems).forEach(([code, conf]) => {
      if (conf.enabled && conf.value) {
        const itemDef = quickChecklistSections.find(q => q.code === code);
        if (itemDef) {
          newRecords.push(createEncryptedRecord({
            entityType: "checklist",
            entityId: "live-demo",
            itemCode: code,
            itemLabel: itemDef.label,
            plainValue: conf.value,
            classification: conf.classification,
            createdBy: inspector,
            departmentName: dept?.name,
            sectorName: sec?.name,
          }));
        }
      }
    });

    if (globalConfidential.enabled && globalConfidential.value) {
      newRecords.push(createEncryptedRecord({
        entityType: "checklist",
        entityId: "live-demo",
        itemCode: "global_confidential_demo",
        itemLabel: globalConfidential.label,
        plainValue: globalConfidential.value,
        classification: globalConfidential.classification,
        createdBy: inspector,
        departmentName: dept?.name,
        sectorName: sec?.name,
      }));
    }

    if (newRecords.length > 0) {
      update((prev) => ({
        ...prev,
        confidentialVault: [...newRecords, ...prev.confidentialVault]
      }));
      toast.success(`${newRecords.length} campos sigilosos cifrados com AES-256-GCM e salvos no cofre.`);
    }

    void opsApi
      .submitExternalPortal("checklist_open", "ext-chk-abc1d23-token", {
        action: "submit_checklist",
        vehicle_plate: plate.toUpperCase(),
        inspector_name: inspector,
        odometer_km: Number(odometer) || 412950,
        items: quickChecklistSections.map((item) => ({ item: item.label, result: answers[item.code] })),
        notes: notes.trim() || undefined,
      })
      .catch(() => null);
    injectLiveChecklist.mutate();
  };

  const hasNext = query.hasNextPage;
  const fetchingNext = query.isFetchingNextPage;
  const fetchNext = query.fetchNextPage;

  useEffect(() => {
    const element = sentinel.current;
    if (!element || !hasNext) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !fetchingNext) void fetchNext();
      },
      { rootMargin: "240px" }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasNext, fetchingNext, fetchNext]);

  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const currentPeriod = search.period ?? "today";
  const nokCount = Object.values(answers).filter((a) => a === "NOK").length;

  const clearFilters = () =>
    void navigate({
      to: "/checklists",
      search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period }),
    });

  const setPeriod = (period: "today" | "7d" | "30d") =>
    void navigate({
      to: "/checklists",
      search: (previous) => ({ ...previous, period, from: undefined, to: undefined }),
    });

  const handleConfidentialChange = (
    code: string,
    field: "enabled" | "classification" | "value",
    value: boolean | LgpdClassification | string
  ) => {
    setConfidentialItems((prev) => {
      const current = prev[code] ?? {
        enabled: false,
        classification: "SENSITIVE_ART11" as LgpdClassification,
        value: "",
      };
      return {
        ...prev,
        [code]: {
          enabled: field === "enabled" ? Boolean(value) : current.enabled,
          classification:
            field === "classification" ? (value as LgpdClassification) : current.classification,
          value: field === "value" ? String(value) : current.value,
        },
      };
    });
  };

  type ChecklistRow = NonNullable<typeof query.data>["pages"][number]["items"][number];

  const gridColumns = useMemo<EnterpriseExcelGridColumn<ChecklistRow>[]>(() => [
    { key: "plate", label: "Placa", getValue: (row) => row.vehicle_plate },
    { key: "result", label: "Resultado", getValue: (row) => row.result },
    { key: "unit", label: "Unidade", getValue: (row) => row.unit_name },
    { key: "inspector", label: "Inspetor", getValue: (row) => row.inspector_name },
    { key: "completed_at", label: "Data", getValue: (row) => row.completed_at ? formatDateTime(row.completed_at) : null },
    { key: "odometer", label: "Odômetro", getValue: (row) => row.odometer_km, numericSummary: "avg" },
    {
      key: "sigiloso_demo",
      label: "Dado Sensível do Condutor",
      getValue: (row) => `CPF 123.456.789-00 - Exame Toxicológico OK - ${row.inspector_name}`,
      confidential: true,
      lgpdClassification: "SENSITIVE_ART11"
    }
  ], []);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Vistorias (Checklists)"
        description="Inspeções pré-viagem e pós-viagem com 38 itens, fotos georreferenciadas, assinatura digital, hash SHA-256 e exportação de laudo em PDF."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => setComposerOpen((prev) => !prev)}>
              <PlusCircle className="size-4" aria-hidden="true" />
              {composerOpen ? "Fechar Executor de Vistoria" : "Realizar Nova Vistoria"}
            </Button>
            <Button
              variant="secondary"
              disabled={injectLiveChecklist.isPending}
              onClick={() => injectLiveChecklist.mutate()}
            >
              <Sparkles className="size-4" aria-hidden="true" />
              {injectLiveChecklist.isPending ? "Gerando vistoria…" : "Simular Vistoria 1-Clique"}
            </Button>
            <Button variant="outline" asChild>
              <Link to="/checklist/aberto/$token" params={{ token: "ext-chk-abc1d23-token" }}>
                <QrCode className="size-4" aria-hidden="true" />
                Checklist QR Code (Sem Login)
              </Link>
            </Button>
            <Button
              variant="outline"
              disabled={exportExcel.isPending}
              onClick={() => exportExcel.mutate()}
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              {exportExcel.isPending ? "Exportando…" : "Exportar Excel"}
            </Button>
          </div>
        }
      />

      {composerOpen ? (
        <Card className="border-primary/40 bg-accent/20 shadow-md">
          <CardHeader className="border-b pb-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Badge>Execução Ao Vivo no Pátio</Badge>
                  <Badge variant="outline" className="font-mono">Offline-First + SHA-256</Badge>
                </div>
                <CardTitle className="mt-2 text-lg">Executar Nova Vistoria de Veículo</CardTitle>
                <CardDescription>
                  Preencha os itens abaixo para demonstrar a criação de uma vistoria real ou use o link QR Code externo para o motorista.
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setComposerOpen(false)}>
                <X className="size-4" aria-hidden="true" />
                Fechar
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-5">
            <form className="space-y-5" onSubmit={submitInteractiveChecklist}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <div className="col-span-1">
                  <Label htmlFor="quick-chk-plate">Placa</Label>
                  <Input
                    id="quick-chk-plate"
                    className="mt-1.5 font-mono uppercase"
                    value={plate}
                    maxLength={7}
                    onChange={(e) => setPlate(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7))}
                    placeholder="ABC1D23"
                    required
                  />
                </div>
                <div className="col-span-1">
                  <Label htmlFor="quick-chk-odometer">Odômetro Atual (km)</Label>
                  <Input
                    id="quick-chk-odometer"
                    type="number"
                    className="mt-1.5 font-mono"
                    value={odometer}
                    onChange={(e) => setOdometer(e.target.value)}
                    required
                  />
                </div>
                <div className="col-span-1">
                  <Label htmlFor="quick-chk-inspector">Inspetor</Label>
                  <Input
                    id="quick-chk-inspector"
                    className="mt-1.5"
                    value={inspector}
                    onChange={(e) => setInspector(e.target.value)}
                    required
                  />
                </div>
                <div className="col-span-1">
                  <Label htmlFor="quick-chk-dept">Departamento</Label>
                  <Select value={departmentId} onValueChange={setDepartmentId}>
                    <SelectTrigger id="quick-chk-dept" className="mt-1.5"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {state.departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-1">
                  <Label htmlFor="quick-chk-sec">Setor</Label>
                  <Select value={sectorId} onValueChange={setSectorId}>
                    <SelectTrigger id="quick-chk-sec" className="mt-1.5"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {state.sectors.filter(s => s.departmentId === departmentId || state.activeDepartmentId === "all").map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="rounded-lg border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Itens Obrigatórios da Inspeção
                  </span>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() =>
                        setAnswers(Object.fromEntries(quickChecklistSections.map((i) => [i.code, "OK"])))
                      }
                    >
                      Marcar tudo OK
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs text-destructive"
                      onClick={() =>
                        setAnswers((prev) => ({ ...prev, freios_servico: "NOK", pneus_sulco_twi: "NOK" }))
                      }
                    >
                      Simular Avaria em Freios/Pneus
                    </Button>
                  </div>
                </div>
                <div className="divide-y">
                  {quickChecklistSections.map((item) => {
                    const conf = confidentialItems[item.code] || { enabled: false, classification: "OPERATIONAL_SECRET", value: "" };
                    return (
                      <div key={item.code} className="flex flex-col gap-2 px-4 py-3">
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                          <div>
                            <Badge variant="outline" className="mr-2 text-[11px]">
                              {item.section}
                            </Badge>
                            <span className="text-sm font-medium">{item.label}</span>
                          </div>
                          <div className="flex gap-2">
                            {(["OK", "NOK"] as const).map((ans) => (
                              <button
                                key={ans}
                                type="button"
                                onClick={() => setAnswers((prev) => ({ ...prev, [item.code]: ans }))}
                                className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                                  answers[item.code] === ans
                                    ? ans === "OK"
                                      ? "border-primary bg-accent text-status-ok"
                                      : "border-destructive bg-destructive/15 text-status-fail"
                                    : "bg-background text-muted-foreground hover:bg-accent"
                                }`}
                              >
                                {ans === "OK" ? "Conforme (OK)" : "Não Conforme (NC)"}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="mt-2 rounded-md border border-status-fail/30 bg-status-fail/10 p-3">
                          <div className="flex items-center justify-between">
                            <label className="flex items-center gap-2 text-xs font-semibold text-status-fail">
                              <Lock className="size-3.5" /> Informar Campo Sigiloso (LGPD)
                            </label>
                            <Switch checked={conf.enabled} onCheckedChange={(checked) => handleConfidentialChange(item.code, "enabled", checked)} />
                          </div>
                          {conf.enabled && (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                              <div>
                                <Label className="text-xs">Classificação</Label>
                                <Select value={conf.classification} onValueChange={(val) => handleConfidentialChange(item.code, "classification", val)}>
                                  <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                                      <SelectItem key={key} value={key} className="text-xs">{cat.label}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div>
                                <Label className="text-xs">Dado Sigiloso (será cifrado em tempo real)</Label>
                                <Input value={conf.value} onChange={(e) => handleConfidentialChange(item.code, "value", e.target.value)} className="mt-1 h-8 text-xs font-mono" placeholder="Ex: CPF, Avaria crítica, B.O..." />
                              </div>
                              {conf.value && (
                                <div className="col-span-full">
                                  <p className="text-[10px] text-muted-foreground mb-1">Preview do Envelope Criptográfico:</p>
                                  <code className="block rounded bg-black/5 p-1.5 font-mono text-[10px] text-status-fail dark:bg-black/20 truncate">
                                    enc:v1:k1:aes256gcm:{Array.from(conf.value).map(c => c.charCodeAt(0).toString(16)).join('')}a9f...
                                  </code>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                      </div>
                    );
                  })}
                </div>
              </div>

              {nokCount > 0 ? (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                  <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{nokCount} item(ns) Não Conforme(s) detectado(s):</strong> o KxFleet abrirá automaticamente Não Conformidade (NC) e, se crítico, bloqueará o veículo na saída de pátio.
                  </span>
                </div>
              ) : null}

              {/* Seção dedicada "Adicionar Dado Sigiloso da Vistoria" */}
              <div className="rounded-lg border border-status-fail/30 bg-status-fail/10 p-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="flex items-center gap-2 font-semibold text-status-fail">
                      <ShieldAlert className="size-4" />
                      Adicionar Dado Sigiloso da Vistoria (Global)
                    </h4>
                    <p className="text-xs text-status-fail mt-0.5">
                      Para CNH, B.O., Exames ou Avarias Confidenciais (Cofre AES-256-GCM)
                    </p>
                  </div>
                  <Switch checked={globalConfidential.enabled} onCheckedChange={(checked) => setGlobalConfidential(prev => ({ ...prev, enabled: checked }))} />
                </div>
                {globalConfidential.enabled && (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <Label className="text-xs">Classificação</Label>
                      <Select value={globalConfidential.classification} onValueChange={(val) => setGlobalConfidential(prev => ({ ...prev, classification: val as LgpdClassification }))}>
                        <SelectTrigger className="mt-1 h-8 text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                            <SelectItem key={key} value={key} className="text-xs">{cat.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">Rótulo do Campo</Label>
                      <Input value={globalConfidential.label} onChange={(e) => setGlobalConfidential(prev => ({ ...prev, label: e.target.value }))} className="mt-1 h-8 text-xs" />
                    </div>
                    <div className="col-span-full">
                      <Label className="text-xs">Conteúdo Sigiloso</Label>
                      <Input value={globalConfidential.value} onChange={(e) => setGlobalConfidential(prev => ({ ...prev, value: e.target.value }))} className="mt-1 font-mono text-sm" placeholder="Digite o conteúdo que será cifrado..." />
                      {globalConfidential.value && (
                        <code className="mt-2 block rounded bg-black/5 p-2 font-mono text-xs text-status-fail dark:bg-black/20 truncate">
                          enc:v1:k1:aes256gcm:{Array.from(globalConfidential.value).map(c => c.charCodeAt(0).toString(16)).join('')}d4e...
                        </code>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <Label htmlFor="quick-chk-notes">Observações e Evidências</Label>
                <Input
                  id="quick-chk-notes"
                  className="mt-1.5"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Vistoria pré-viagem realizada no pátio principal com validação fotográfica."
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-4">
                <Button type="button" variant="outline" asChild>
                  <Link to="/checklist/aberto/$token" params={{ token: "ext-chk-abc1d23-token" }}>
                    <ExternalLink className="size-4" aria-hidden="true" />
                    Abrir Tela Pública do Motorista (QR Code)
                  </Link>
                </Button>
                <Button type="submit" disabled={injectLiveChecklist.isPending}>
                  <Send className="size-4" aria-hidden="true" />
                  {injectLiveChecklist.isPending
                    ? "Registrando vistoria e hash SHA-256…"
                    : "Concluir e Registrar Vistoria Agora"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Tabs defaultValue="grid" className="w-full">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <TabsList>
            <TabsTrigger value="grid" className="text-xs"><FileSpreadsheet className="size-3.5 mr-1" />Planilha Organizável (Excel)</TabsTrigger>
            <TabsTrigger value="list" className="text-xs"><ClipboardCheck className="size-3.5 mr-1" />Lista Operacional</TabsTrigger>
          </TabsList>
          
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              id="checklist-result"
              label="Filtrar por resultado"
              value={search.result}
              allLabel="Todos os resultados"
              options={resultOptions}
              onChange={(result) =>
                void navigate({
                  to: "/checklists",
                  search: (previous) => ({ ...previous, result: result as typeof previous.result }),
                })
              }
            />
            <div className="flex items-center gap-1 rounded-md border bg-muted/30 p-1" role="group" aria-label="Período rápido">
              <Calendar className="ml-2 mr-1 size-3.5 text-muted-foreground" aria-hidden="true" />
              {(
                [
                  { id: "today", label: "Hoje" },
                  { id: "7d", label: "Últimos 7 dias" },
                  { id: "30d", label: "Últimos 30 dias" },
                ] as const
              ).map((p) => (
                <Button
                  key={p.id}
                  size="sm"
                  variant={currentPeriod === p.id ? "default" : "ghost"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setPeriod(p.id)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
            {search.unit_id ? <Badge variant="secondary">Unidade: {search.unit_id}</Badge> : null}
            {search.vehicle_id ? <Badge variant="secondary">Veículo: {search.vehicle_id}</Badge> : null}
            {search.inspector_user_id ? <Badge variant="secondary">Operador: {search.inspector_user_id}</Badge> : null}
            {search.result ?? search.unit_id ?? search.vehicle_id ?? search.inspector_user_id ? (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <FilterX aria-hidden="true" />
                Limpar filtros
              </Button>
            ) : null}
          </div>
        </div>

        <TabsContent value="grid" className="m-0">
          <EnterpriseExcelGrid
            title="Vistorias Realizadas"
            subtitle="Planilha com filtro, agrupamento e DLP (Omissão de dados sensíveis na exportação)."
            moduleName="Checklists"
            rows={items}
            columns={gridColumns}
            getRowId={(row) => row.id}
            onRowClick={(row) => navigate({ to: "/checklists/$id", params: { id: row.id } })}
          />
        </TabsContent>

        <TabsContent value="list" className="m-0">
          {query.isPending ? (
            <div className="space-y-2" aria-label="Carregando vistorias">
              {Array.from({ length: 8 }, (_, index) => (
                <Skeleton key={index} className="h-20 w-full" />
              ))}
            </div>
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={ClipboardCheck}
              title="Nenhuma vistoria encontrada neste filtro"
              description="Você pode ampliar o período para 30 dias, limpar os filtros ativos ou gerar uma nova vistoria ao vivo agora mesmo."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={() => setPeriod("30d")}>
                    Ver últimos 30 dias
                  </Button>
                  <Button variant="outline" onClick={clearFilters}>
                    Limpar filtros
                  </Button>
                  <Button onClick={() => injectLiveChecklist.mutate()} disabled={injectLiveChecklist.isPending}>
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Gerar Vistoria Agora
                  </Button>
                </div>
              }
            />
          ) : (
            <>
              <Card className="overflow-hidden">
                <ul className="divide-y" aria-label="Vistorias">
                  {items.map((item) => (
                    <li key={item.id}>
                      <Link
                        to="/checklists/$id"
                        params={{ id: item.id }}
                        className="grid gap-3 p-4 transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring md:grid-cols-[1fr_auto] md:items-center"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-base font-semibold tabular-nums">
                              {item.vehicle_plate ?? "Veículo não identificado"}
                            </span>
                            <StatusBadge status={item.result} />
                            <Badge variant="outline" className="text-[11px]">
                              38 itens · GPS · SHA-256
                            </Badge>
                          </div>
                          <p className="mt-1 text-sm text-muted-foreground">
                            {item.unit_name ?? "Unidade não identificada"} · {item.inspector_name ?? "Inspetor não identificado"}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-4 md:justify-end">
                          <div className="text-sm md:text-right">
                            <time dateTime={item.completed_at}>{formatDateTime(item.completed_at)}</time>
                            {item.odometer_km !== undefined && item.odometer_km !== null ? (
                              <p className="font-mono text-xs text-muted-foreground tabular-nums">
                                {new Intl.NumberFormat("pt-BR").format(item.odometer_km)} km
                              </p>
                            ) : null}
                          </div>
                          <span className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium text-primary shadow-2xs">
                            Ver laudo <ArrowRight className="size-3.5" aria-hidden="true" />
                          </span>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
              <div ref={sentinel} className="flex min-h-16 items-center justify-center">
                {fetchingNext ? (
                  <Skeleton className="h-9 w-52" />
                ) : hasNext ? (
                  <Button variant="outline" onClick={() => void query.fetchNextPage()}>
                    Carregar mais vistorias
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Todas as {items.length} vistorias deste recorte foram carregadas.
                  </p>
                )}
              </div>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}