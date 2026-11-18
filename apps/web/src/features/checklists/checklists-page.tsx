import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AlertTriangle, ChevronLeft, ChevronRight, ClipboardCheck, FileSpreadsheet, FilterX, ListFilter } from "lucide-react";
import {
  Badge, Button, Checkbox, EmptyState, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Sheet, SheetContent, SheetDescription,
  SheetHeader, SheetTitle, Skeleton, StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { dateTimeEnd, dateTimeStart, periodDates, unwrap, useBusinessContext } from "../shared/api";
import { downloadFile } from "../shared/download";
import { FilterSelect } from "../shared/filters";
import { CHECKLIST_RESULT_LABELS, MISSING_VALUE, plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { PAGE_SIZES, EMPTY_TABLE_TEXT, cursorRangeLabel, type PageSize } from "../shared/table-format";
import { TOUR } from "../treinamento/tour-ids";
import { ChecklistDetailView } from "./checklist-detail";
import {
  bucketForPeriod, buildListQuery, isPageSize, orMissing, shortCode, isQuestionFilterActive, ORIGIN_OPTIONS, type ChecklistOrigin, type ListFilters, type SeriesBucket,
} from "./checklist-list";
import { ResponsibleCell } from "./responsible";
import { ChecklistSeriesChart } from "./checklist-series-chart";
import { QuestionFilterDialog, type QuestionFilterValue } from "./question-filter-dialog";

const MAX_AUTO_SKIPS = 10;
const resultOptions = Object.entries(CHECKLIST_RESULT_LABELS).map(([value, label]) => ({ value, label }));

export function ChecklistsPage() {
  const canExport = useAccess().isEnabled(ACCESS_KEYS.exportarPlanilha);
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const { tenantId, timeZone } = useBusinessContext();

  // Período padrão: últimos 30 dias. Grava na URL para o seletor do topo mostrar o mesmo valor.
  const hasPeriod = Boolean(search.period ?? (search.from && search.to));
  useEffect(() => {
    if (!hasPeriod) void navigate({ to: "/checklists", search: (previous) => ({ ...previous, period: "30d" as const }), replace: true });
  }, [hasPeriod, navigate]);
  const dates = periodDates(search.period ?? "30d", search.from, search.to, timeZone);
  const unitId = search.unit_id ?? search.unit;

  const [templateId, setTemplateId] = useState<string>();
  const [attention, setAttention] = useState(false);
  const [origin, setOrigin] = useState<ChecklistOrigin>();
  const [question, setQuestion] = useState<QuestionFilterValue>();
  const [questionOpen, setQuestionOpen] = useState(false);
  const [pageSize, setPageSize] = useState<PageSize>(20);
  // Pilha de páginas por cursor; `before` = linhas que vieram nas páginas anteriores (o servidor pode devolver páginas curtas).
  const [paging, setPaging] = useState<{ key: string; stack: { cursor?: string; before: number }[] }>({ key: "", stack: [{ before: 0 }] });
  const [bucketChoice, setBucketChoice] = useState<SeriesBucket>();
  const [showChart, setShowChart] = useState(true);
  const [openId, setOpenId] = useState<string>();

  const filters: ListFilters = useMemo(() => ({
    unitId, vehicleId: search.vehicle_id, inspectorUserId: search.inspector_user_id, result: search.result,
    templateId, attention, question: question?.question, origin,
  }), [unitId, search.vehicle_id, search.inspector_user_id, search.result, templateId, attention, question, origin]);

  const filterKey = JSON.stringify([tenantId, filters, dates, pageSize]);
  const fresh = paging.key === filterKey;
  const stack = fresh ? paging.stack : [{ before: 0 }];
  const page = stack.length;
  const current = stack[stack.length - 1] ?? { before: 0 };
  const cursor = current.cursor;

  const query = useQuery({
    queryKey: ["checklists", tenantId, filters, dates.from, dates.to, pageSize, cursor],
    // Com filtro por questão o servidor limita a varredura e pode devolver página vazia com `next_cursor`:
    // busca a seguinte sozinho, até um limite de tentativas ("Procurando…").
    queryFn: async () => {
      let at = cursor;
      let result = await unwrap(api.GET("/checklists", { params: { query: buildListQuery(filters, dates, timeZone, pageSize, at) } }));
      for (let attempt = 0; attempt < MAX_AUTO_SKIPS && result.items.length === 0 && result.next_cursor; attempt += 1) {
        at = result.next_cursor;
        result = await unwrap(api.GET("/checklists", { params: { query: buildListQuery(filters, dates, timeZone, pageSize, at) } }));
      }
      return result;
    },
    placeholderData: (previous) => previous,
  });
  const templates = useQuery({
    queryKey: ["templates", tenantId, "filter"],
    queryFn: () => unwrap(api.GET("/templates", { params: { query: { limit: 100 } } })),
    retry: false,
  });
  const users = useQuery({
    queryKey: ["users", tenantId, "filter"],
    queryFn: () => unwrap(api.GET("/users", { params: { query: { limit: 200 } } })),
    retry: false,
  });

  const items = query.data?.items ?? [];
  const nextCursor = query.data?.next_cursor ?? undefined;
  const bucket = bucketChoice ?? bucketForPeriod(dates.from, dates.to);
  const templateOptions = (templates.data?.items ?? []).map((template) => ({ id: template.id, name: template.name }));
  const userOptions = (users.data?.items ?? []).map((entry) => ({ value: entry.user.id, label: entry.user.name }));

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
    onSuccess: () => notify.success("Planilha baixada."),
    onError: (error) => notify.error(error, "Não foi possível baixar a planilha."),
  });

  const goNext = () => { if (nextCursor) setPaging({ key: filterKey, stack: [...stack, { cursor: nextCursor, before: current.before + items.length }] }); };
  const goPrevious = () => { if (stack.length > 1) setPaging({ key: filterKey, stack: stack.slice(0, -1) }); };



  const hasFilters = Boolean(search.result || search.vehicle_id || search.inspector_user_id || search.unit_id || templateId || attention || origin || isQuestionFilterActive(question?.question));
  const clearFilters = () => {
    setTemplateId(undefined); setOrigin(undefined); setAttention(false); setQuestion(undefined);
    void navigate({ to: "/checklists", search: (previous) => ({ tenant: previous.tenant, unit: previous.unit, period: previous.period, from: previous.from, to: previous.to }) });
  };

  const openIndex = openId ? items.findIndex((item) => item.id === openId) : -1;
  const openItem = openIndex >= 0 ? items[openIndex] : undefined;
  const neighbor = (delta: number) => { const target = items[openIndex + delta]; return target ? () => setOpenId(target.id) : undefined; };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Checklists realizados"
        description="Checklists feitos no aplicativo, com fotos, local e assinatura. Clique em um para ver o resultado completo."
        actions={canExport ? (
          <Button variant="outline" disabled={exportExcel.isPending} onClick={() => exportExcel.mutate()}>
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            {exportExcel.isPending ? "Exportando…" : "Exportar planilha"}
          </Button>
        ) : undefined}
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtros" data-tour={TOUR.checklistsFiltros}>
        <div className="min-w-48">
          <Label htmlFor="checklist-template" className="sr-only">Formulário</Label>
          <Select value={templateId ?? "all"} onValueChange={(next) => { setTemplateId(next === "all" ? undefined : next); setQuestion(undefined); }}>
            <SelectTrigger id="checklist-template" aria-label="Formulário" className="bg-card"><SelectValue placeholder="Formulários" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos os formulários</SelectItem>{templateOptions.map((template) => <SelectItem key={template.id} value={template.id}>{template.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {userOptions.length > 0 ? (
          <FilterSelect
            id="checklist-inspector"
            label="Filtrar por responsável"
            value={search.inspector_user_id}
            allLabel="Todos os responsáveis"
            options={userOptions}
            onChange={(inspector) => void navigate({ to: "/checklists", search: (previous) => ({ ...previous, inspector_user_id: inspector }) })}
          />
        ) : null}
        <FilterSelect
          id="checklist-result"
          label="Filtrar por resultado"
          value={search.result}
          allLabel="Todos os resultados"
          options={resultOptions}
          onChange={(result) => void navigate({ to: "/checklists", search: (previous) => ({ ...previous, result: result as typeof previous.result }) })}
        />
        <span className="text-sm text-muted-foreground">Origem</span>
        <FilterSelect id="checklist-origin" label="Filtrar por origem" value={origin} allLabel="Todos" options={ORIGIN_OPTIONS.map((option) => ({ value: option.value, label: option.label }))} onChange={(next) => setOrigin(next as ChecklistOrigin | undefined)} />
        <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2">
          <Checkbox id="checklist-attention" checked={attention} onCheckedChange={(checked) => setAttention(checked === true)} />
          <Label htmlFor="checklist-attention" className="text-sm">Só com problemas apontados</Label>
        </div>
        <Button type="button" variant="outline" onClick={() => setQuestionOpen(true)}>
          <ListFilter aria-hidden="true" />
          {question ? "Questão filtrada" : "Filtrar por questão"}
        </Button>
        {search.vehicle_id ? <Badge variant="secondary">Ativo filtrado</Badge> : null}
        {hasFilters ? <Button variant="ghost" size="sm" onClick={clearFilters}><FilterX aria-hidden="true" />Limpar filtros</Button> : null}
      </div>

      {showChart ? (
        <ChecklistSeriesChart tenantId={tenantId} filters={filters} period={dates} timeZone={timeZone} bucket={bucket} onBucketChange={setBucketChoice} />
      ) : null}

      <div className="rounded-lg border bg-card" data-tour={TOUR.checklistsTabela}>
        {query.isPending ? (
          <div className="space-y-2 p-4" aria-label="Carregando checklists">{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-10 w-full" />)}</div>
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : query.isFetching && items.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground" role="status">Procurando…</p>
        ) : items.length === 0 && page === 1 && !nextCursor ? (
          <EmptyState
            icon={ClipboardCheck}
            title="Nenhum checklist neste período"
            description="Os checklists chegam aqui quando o motorista envia pelo aplicativo. Tente um período maior ou limpe os filtros."
            action={hasFilters ? <Button variant="outline" onClick={clearFilters}>Limpar filtros</Button> : undefined}
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Formulário</TableHead>
                  <TableHead>Data de finalização</TableHead>
                  <TableHead>Data de sincronização</TableHead>
                  <TableHead>Endereço</TableHead>
                  <TableHead>Filial</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead>Ativo</TableHead>
                  <TableHead>Resultado</TableHead>
                  <TableHead className="text-right" title="Respostas não conformes">Problemas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 ? <TableRow><TableCell colSpan={10} className="py-8 text-center text-muted-foreground">{EMPTY_TABLE_TEXT}</TableCell></TableRow> : null}
                {items.map((item) => (
                  <TableRow key={item.id} data-state={item.id === openId ? "selected" : undefined} className="cursor-pointer" onClick={() => setOpenId(item.id)}>
                    <TableCell className="font-mono text-xs">
                      <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-ring" title={`Código completo: ${item.id}`} onClick={(event) => { event.stopPropagation(); setOpenId(item.id); }}>
                        {shortCode(item.id)}
                      </button>
                    </TableCell>
                    <TableCell className="font-medium">{orMissing(item.template_name)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDateTime(item.completed_at)}</TableCell>
                    <TableCell className="whitespace-nowrap">{item.synced_at ? formatDateTime(item.synced_at) : MISSING_VALUE}</TableCell>
                    <TableCell className="max-w-56 truncate" title={item.address}>{orMissing(item.address)}</TableCell>
                    <TableCell>{orMissing(item.unit_name)}</TableCell>
                    <TableCell><ResponsibleCell item={item} /></TableCell>
                    <TableCell className="font-mono">{orMissing(item.vehicle_plate)}</TableCell>
                    <TableCell><StatusBadge status={item.result} /></TableCell>
                    <TableCell className="text-right tabular-nums">
                      {item.nok_count === undefined ? MISSING_VALUE : item.nok_count > 0
                        ? <span className="inline-flex items-center justify-end gap-1" title={plural(item.nok_count, "problema apontado", "problemas apontados")}><AlertTriangle className="size-3.5 text-status-warn" aria-hidden="true" />{item.nok_count}</span>
                        : 0}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm">
              <span aria-live="polite">{cursorRangeLabel(current.before, items.length)}{nextCursor ? " (há mais)" : ""}</span>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowChart((value) => !value)}>{showChart ? "Ocultar gráfico" : "Mostrar gráfico"}</Button>
                <div className="flex items-center gap-2">
                  <Label htmlFor="checklist-page-size" className="text-xs text-muted-foreground">Linhas</Label>
                  <Select value={String(pageSize)} onValueChange={(next) => { const size = Number(next); if (isPageSize(size)) setPageSize(size); }}>
                    <SelectTrigger id="checklist-page-size" className="h-8 w-20"><SelectValue /></SelectTrigger>
                    <SelectContent>{PAGE_SIZES.map((size) => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex gap-1">
                  <Button type="button" variant="outline" size="icon" aria-label="Página anterior" disabled={page === 1} onClick={goPrevious}><ChevronLeft aria-hidden="true" /></Button>
                  <Button type="button" variant="outline" size="icon" aria-label="Próxima página" disabled={!nextCursor} onClick={goNext}><ChevronRight aria-hidden="true" /></Button>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <QuestionFilterDialog
        open={questionOpen}
        onOpenChange={setQuestionOpen}
        templates={templateOptions}
        value={question}
        initialTemplateId={templateId}
        onApply={(value) => { setTemplateId(value.templateId); setQuestion(value); }}
        onClear={() => setQuestion(undefined)}
      />

      <Sheet open={Boolean(openId)} onOpenChange={(open) => { if (!open) setOpenId(undefined); }}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-2xl">
          <SheetHeader>
            <SheetTitle>{openItem?.template_name ?? "Checklist"}</SheetTitle>
            <SheetDescription>{openItem ? `${openItem.vehicle_plate ?? "Ativo sem placa"} · ID ${shortCode(openItem.id)}` : "Resultado completo do checklist."}</SheetDescription>
          </SheetHeader>
          <div className="px-4 pb-6">
            {openId ? <ChecklistDetailView key={openId} id={openId} layout="panel" onPrevious={neighbor(-1)} onNext={neighbor(1)} /> : null}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
