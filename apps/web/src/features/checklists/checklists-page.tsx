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
import { dateTimeEnd, dateTimeStart, periodDates, unwrap, useBusinessContext, type Schema } from "../shared/api";
import { downloadFile } from "../shared/download";
import { FilterSelect } from "../shared/filters";
import { buildFormOptions } from "../shared/form-options";
import { CHECKLIST_RESULT_LABELS, MISSING_VALUE, plural } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader } from "../shared/states";
import { PAGE_SIZES, EMPTY_TABLE_TEXT } from "../shared/table-format";
import { TOUR } from "../treinamento/tour-ids";
import { ChecklistDetailView } from "./checklist-detail";
import {
  bucketForPeriod, buildChecklistSearch, buildListQuery, buildResponsibleOptions, buildSeriesQuery,
  canUseSeriesTotal, checklistPaginationInfo, clearChecklistSearch, isContradictoryChecklistFilter,
  isPageSize, isQuestionFilterActive, matchesLinkResponder, ORIGIN_OPTIONS, orMissing,
  parseChecklistSearch, parseResponsibleFilter, shortCode, sumSeriesTotal,
  type ChecklistOrigin, type ChecklistUrlState, type ListFilters, type SeriesBucket,
} from "./checklist-list";
import { ResponsibleCell } from "./responsible";
import { ChecklistSeriesChart } from "./checklist-series-chart";
import { QuestionFilterDialog, type QuestionFilterValue } from "./question-filter-dialog";

const MAX_AUTO_SKIPS = 10;
const resultOptions = Object.entries(CHECKLIST_RESULT_LABELS).map(([value, label]) => ({ value, label }));

interface ChecklistListQueryData {
  items: Schema["ChecklistSummary"][];
  next_cursor?: string | null;
  exactTotal?: number;
}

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

  const urlState = useMemo(() => parseChecklistSearch(search), [search]);
  const { responsible, result: selectedResult, templateId, attention, origin, question: urlQuestion, pageSize } = urlState;
  const parsedResponsible = useMemo(() => parseResponsibleFilter(responsible), [responsible]);
  const questionValue: QuestionFilterValue | undefined = useMemo(
    () => (templateId && urlQuestion ? { templateId, question: urlQuestion } : undefined),
    [templateId, urlQuestion],
  );

  const updateUrlFilters = (patch: Partial<ChecklistUrlState>) => {
    const next: ChecklistUrlState = { ...urlState, ...patch };
    void navigate({
      to: "/checklists",
      search: (previous) => buildChecklistSearch(previous, next),
    });
  };

  const [questionOpen, setQuestionOpen] = useState(false);
  // Pilha de páginas por cursor; `before` = linhas que vieram nas páginas anteriores (o servidor pode devolver páginas curtas).
  const [paging, setPaging] = useState<{ key: string; stack: { cursor?: string; before: number }[] }>({ key: "", stack: [{ before: 0 }] });
  const [bucketChoice, setBucketChoice] = useState<SeriesBucket>();
  const [showChart, setShowChart] = useState(true);
  const [openId, setOpenId] = useState<string>();

  const filters: ListFilters = useMemo(() => ({
    unitId,
    vehicleId: search.vehicle_id,
    inspectorUserId: parsedResponsible.inspectorUserId,
    linkResponder: parsedResponsible.linkResponder,
    result: selectedResult,
    templateId,
    attention,
    question: urlQuestion,
    origin,
  }), [unitId, search.vehicle_id, parsedResponsible.inspectorUserId, parsedResponsible.linkResponder, selectedResult, templateId, attention, urlQuestion, origin]);

  const filterKey = JSON.stringify([tenantId, filters, dates, pageSize]);
  const fresh = paging.key === filterKey;
  const stack = fresh ? paging.stack : [{ before: 0 }];
  const page = stack.length;
  const current = stack[stack.length - 1] ?? { before: 0 };
  const cursor = current.cursor;

  const query = useQuery<ChecklistListQueryData>({
    queryKey: ["checklists", tenantId, filters, dates.from, dates.to, pageSize, cursor],
    // Com filtro por questão o servidor limita a varredura e pode devolver página vazia com `next_cursor`:
    // busca a seguinte sozinho, até um limite de tentativas ("Procurando…").
    // Quando o filtro é por quem respondeu pelo link, `GET /checklists` (no contrato OpenAPI) filtra `origin=link`
    // e a tela recorta o nome do respondente mantendo paginação e total exato.
    queryFn: async () => {
      if (isContradictoryChecklistFilter(filters)) {
        return { items: [], next_cursor: undefined, exactTotal: 0 };
      }
      if (filters.linkResponder) {
        const parsedOffset = cursor?.startsWith("offset:") ? Number(cursor.slice("offset:".length)) : 0;
        const safeOffset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? parsedOffset : 0;
        const matched: Schema["ChecklistSummary"][] = [];
        let scanCursor: string | undefined;
        let trailingCursor: string | undefined;
        for (let batch = 0; batch < MAX_AUTO_SKIPS; batch += 1) {
          const batchData = await unwrap(api.GET("/checklists", { params: { query: buildListQuery(filters, dates, timeZone, 200, scanCursor) } }));
          for (const item of batchData.items) {
            if (matchesLinkResponder(item, filters.linkResponder)) matched.push(item);
          }
          if (!batchData.next_cursor) {
            trailingCursor = undefined;
            break;
          }
          scanCursor = batchData.next_cursor;
          trailingCursor = batchData.next_cursor;
        }
        const slice = matched.slice(safeOffset, safeOffset + pageSize);
        const hasMoreMatched = matched.length > safeOffset + pageSize;
        return {
          items: slice,
          next_cursor: hasMoreMatched ? `offset:${safeOffset + pageSize}` : trailingCursor,
          exactTotal: trailingCursor ? undefined : matched.length,
        };
      }
      let at = cursor;
      let result = await unwrap(api.GET("/checklists", { params: { query: buildListQuery(filters, dates, timeZone, pageSize, at) } }));
      for (let attempt = 0; attempt < MAX_AUTO_SKIPS && result.items.length === 0 && result.next_cursor; attempt += 1) {
        at = result.next_cursor;
        result = await unwrap(api.GET("/checklists", { params: { query: buildListQuery(filters, dates, timeZone, pageSize, at) } }));
      }
      return { items: result.items, next_cursor: result.next_cursor };
    },
    placeholderData: (previous) => previous,
  });

  const templates = useQuery({
    queryKey: ["templates", tenantId, "filter"],
    queryFn: async () => {
      const all: Schema["Template"][] = [];
      let cur: string | undefined;
      for (let pageIndex = 0; pageIndex < 20; pageIndex += 1) {
        const pageData = await unwrap(api.GET("/templates", { params: { query: { cursor: cur, limit: 100 } } }));
        all.push(...pageData.items);
        if (!pageData.next_cursor) break;
        cur = pageData.next_cursor;
      }
      return all;
    },
    retry: false,
  });

  const users = useQuery({
    queryKey: ["users", tenantId, "filter"],
    queryFn: () => unwrap(api.GET("/users", { params: { query: { limit: 200 } } })),
    retry: false,
  });

  const linkChecklists = useQuery({
    queryKey: ["checklists", tenantId, "link-responders", unitId, dates.from, dates.to],
    queryFn: async () => {
      const collected: Pick<Schema["ChecklistSummary"], "origin" | "responder_name">[] = [];
      let cur: string | undefined;
      for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
        const pageData = await unwrap(
          api.GET("/checklists", {
            params: {
              query: {
                unit_id: unitId,
                origin: "link",
                from: dateTimeStart(dates.from, timeZone),
                to: dateTimeEnd(dates.to, timeZone),
                cursor: cur,
                limit: 200,
              },
            },
          }),
        );
        collected.push(...pageData.items);
        if (!pageData.next_cursor) break;
        cur = pageData.next_cursor;
      }
      return collected;
    },
    staleTime: 30_000,
    retry: false,
  });

  const items = query.data?.items ?? [];
  const nextCursor = query.data?.next_cursor ?? undefined;
  const bucket = bucketChoice ?? bucketForPeriod(dates.from, dates.to);
  // a chave da consulta é comparada por valor; não precisa de useMemo
  const seriesParams = buildSeriesQuery(filters, dates, timeZone, bucket);
  const useSeriesTotal = canUseSeriesTotal(filters);
  const seriesQuery = useQuery({
    queryKey: ["checklists-series", tenantId, seriesParams],
    queryFn: () => unwrap(api.GET("/checklists/series", { params: { query: seriesParams } })),
    enabled: useSeriesTotal,
    retry: false,
  });

  const templateOptions = useMemo(() => {
    const built = buildFormOptions(templates.data ?? [], { includeArchived: true, timeZone });
    if (templateId && !built.some((option) => option.value === templateId)) {
      const found = (templates.data ?? []).find((item) => item.id === templateId);
      if (found) {
        return [...built, { value: found.id, label: found.status === "archived" ? `${found.name} (arquivado)` : found.name }];
      }
    }
    return built;
  }, [templateId, templates.data, timeZone]);

  const responsibleOptions = useMemo(() => {
    const appUsers = (users.data?.items ?? []).map((entry) => ({ id: entry.user.id, name: entry.user.name }));
    const linkSources = [...(linkChecklists.data ?? []), ...(query.data?.items ?? [])];
    return buildResponsibleOptions(appUsers, linkSources, responsible);
  }, [linkChecklists.data, query.data?.items, responsible, users.data]);

  const exactTotal = query.data?.exactTotal ?? (useSeriesTotal ? sumSeriesTotal(seriesQuery.data?.points, attention) : undefined);
  const pagination = checklistPaginationInfo({
    page,
    pageSize,
    before: current.before,
    shown: items.length,
    hasNext: Boolean(nextCursor),
    exactTotal,
  });

  const exportExcel = useMutation({
    mutationFn: () => {
      const url = new URL(`${apiBaseUrl()}/export/checklists.xlsx`);
      if (unitId) url.searchParams.set("unit_id", unitId);
      if (search.vehicle_id) url.searchParams.set("vehicle_id", search.vehicle_id);
      if (selectedResult) url.searchParams.set("result", selectedResult);
      url.searchParams.set("from", dateTimeStart(dates.from, timeZone));
      url.searchParams.set("to", dateTimeEnd(dates.to, timeZone));
      return downloadFile(url.toString(), `checklists-${dates.from}-${dates.to}.xlsx`);
    },
    onSuccess: () => notify.success("Planilha baixada."),
    onError: (error) => notify.error(error, "Não foi possível baixar a planilha."),
  });

  const goNext = () => { if (nextCursor) setPaging({ key: filterKey, stack: [...stack, { cursor: nextCursor, before: current.before + items.length }] }); };
  const goPrevious = () => { if (stack.length > 1) setPaging({ key: filterKey, stack: stack.slice(0, -1) }); };

  const hasFilters = Boolean(
    selectedResult ||
    search.vehicle_id ||
    responsible ||
    search.unit_id ||
    templateId ||
    attention ||
    origin ||
    isQuestionFilterActive(urlQuestion),
  );
  const clearFilters = () => {
    void navigate({
      to: "/checklists",
      search: (previous) => clearChecklistSearch(previous, pageSize),
    });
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
          <Select value={templateId ?? "all"} onValueChange={(next) => updateUrlFilters({ templateId: next === "all" ? undefined : next, question: undefined })}>
            <SelectTrigger id="checklist-template" aria-label="Formulário" className="bg-card"><SelectValue placeholder="Formulários" /></SelectTrigger>
            <SelectContent><SelectItem value="all">Todos os formulários</SelectItem>{templateOptions.map((template) => <SelectItem key={template.value} value={template.value}>{template.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {responsibleOptions.length > 0 ? (
          <FilterSelect
            id="checklist-inspector"
            label="Filtrar por responsável"
            value={responsible}
            allLabel="Todos os responsáveis"
            options={responsibleOptions}
            onChange={(nextResponsible) => updateUrlFilters({ responsible: nextResponsible })}
          />
        ) : null}
        <FilterSelect
          id="checklist-result"
          label="Filtrar por resultado"
          value={selectedResult}
          allLabel="Todos os resultados"
          options={resultOptions}
          onChange={(nextResult) => updateUrlFilters({ result: nextResult as ChecklistUrlState["result"] })}
        />
        <span className="text-sm text-muted-foreground">Origem</span>
        <FilterSelect
          id="checklist-origin"
          label="Filtrar por origem"
          value={origin}
          allLabel="Todos"
          options={ORIGIN_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          onChange={(next) => updateUrlFilters({ origin: next as ChecklistOrigin | undefined })}
        />
        <div className="flex items-center gap-2 rounded-md border bg-card px-3 py-2">
          <Checkbox id="checklist-attention" checked={attention} onCheckedChange={(checked) => updateUrlFilters({ attention: checked === true })} />
          <Label htmlFor="checklist-attention" className="text-sm">Só com problemas apontados</Label>
        </div>
        <Button type="button" variant="outline" onClick={() => setQuestionOpen(true)}>
          <ListFilter aria-hidden="true" />
          {questionValue ? "Questão filtrada" : "Filtrar por questão"}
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
                    <TableCell className="font-medium">
                      <span className="block max-w-48 truncate 2xl:max-w-64" title={item.template_name}>{orMissing(item.template_name)}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{formatDateTime(item.completed_at)}</TableCell>
                    <TableCell className="whitespace-nowrap">{item.synced_at ? formatDateTime(item.synced_at) : MISSING_VALUE}</TableCell>
                    <TableCell>
                      <span className="block max-w-44 truncate 2xl:max-w-56" title={item.address}>{orMissing(item.address)}</span>
                    </TableCell>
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
              <span aria-live="polite">{pagination.rangeText}</span>
              <div className="flex flex-wrap items-center gap-3">
                <Button type="button" variant="outline" size="sm" onClick={() => setShowChart((value) => !value)}>{showChart ? "Ocultar gráfico" : "Mostrar gráfico"}</Button>
                <div className="flex items-center gap-2">
                  <Label htmlFor="checklist-page-size" className="text-xs text-muted-foreground">Linhas</Label>
                  <Select value={String(pageSize)} onValueChange={(next) => { const size = Number(next); if (isPageSize(size)) updateUrlFilters({ pageSize: size }); }}>
                    <SelectTrigger id="checklist-page-size" className="h-8 w-20"><SelectValue /></SelectTrigger>
                    <SelectContent>{PAGE_SIZES.map((size) => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums" aria-live="polite">{pagination.pageText}</span>
                <div className="flex gap-1">
                  <span title={page === 1 ? "Você já está na primeira página" : undefined}>
                    <Button type="button" variant="outline" size="icon" aria-label="Página anterior" title="Página anterior" disabled={page === 1} onClick={goPrevious}><ChevronLeft aria-hidden="true" /></Button>
                  </span>
                  <span title={!nextCursor ? "Você já está na última página" : undefined}>
                    <Button type="button" variant="outline" size="icon" aria-label="Próxima página" title="Próxima página" disabled={!nextCursor} onClick={goNext}><ChevronRight aria-hidden="true" /></Button>
                  </span>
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
        value={questionValue}
        initialTemplateId={templateId}
        onApply={(value) => updateUrlFilters({ templateId: value.templateId, question: value.question })}
        onClear={() => updateUrlFilters({ question: undefined })}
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
