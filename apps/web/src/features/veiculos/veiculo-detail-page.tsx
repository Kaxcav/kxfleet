import { useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { AlertTriangle, ArrowLeft, Ban, LockOpen, Pencil, Printer, RefreshCw, Wrench } from "lucide-react";
import { Button, Card, CardContent, CardHeader, CardTitle, HealthScore, Separator, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger, VehicleChip, VehicleQr } from "ui";
import { api } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { shortCode } from "../checklists/checklist-list";
import { invalidateBusiness, unwrap, useBusinessContext } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { EVENT_TYPE_LABELS, humanizeCode, plural, spellOutNc } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton, WidgetSkeleton } from "../shared/states";
import { VehicleOrdersList } from "../modulos/os/os-links";
import { VehicleDocuments } from "./vehicle-documents";
import { VehicleFormDialog } from "./vehicle-form-dialog";
import { VehicleQrDialog } from "./vehicle-qr-dialog";
import {
  applyRotatedVehicleToCache,
  canManageVehicle,
  QR_ROTATE_BUTTON_LABEL,
  QR_ROTATE_CONFIRM_DESCRIPTION,
  qrRotateConfirmTitle,
  qrRotateErrorMessage,
  qrRotateSuccessMessage,
  rotateVehicleQr,
} from "./vehicle-qr-rotate";

const TABS = { formularios: "Formulários", "gestao-diaria": "Gestão diária", atividades: "Atividades" } as const;
type TabKey = keyof typeof TABS;
const isTab = (value: string | undefined): value is TabKey => value !== undefined && value in TABS;
const eventLabel = (type: string): string => (EVENT_TYPE_LABELS as Record<string, string>)[type] ?? humanizeCode(type);

export function VeiculoDetailPage() {
  const { id } = useParams({ from: "/_authenticated/veiculos/$id" });
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();
  const bootstrap = useQuery(bootstrapQueryOptions(search.tenant));
  const [editOpen, setEditOpen] = useState(false);
  const [qrState, setQrState] = useState<{ open: boolean; justRotated: boolean }>({ open: false, justRotated: false });
  const [confirmState, setConfirmState] = useState<"block" | "unblock" | "rotate-qr">();
  const rotatingQrRef = useRef(false);
  const tab: TabKey = isTab(search.tab) ? search.tab : "formularios";
  const vehicle = useQuery({ queryKey: ["vehicle", tenantId, id], queryFn: () => unwrap(api.GET("/vehicles/{id}", { params: { path: { id } } })) });
  const health = useQuery({ queryKey: ["vehicle-health", tenantId, id], queryFn: () => unwrap(api.GET("/vehicles/{id}/health", { params: { path: { id } } })) });
  const timeline = useInfiniteQuery({ queryKey: ["vehicle-timeline", tenantId, id], initialPageParam: undefined as string | undefined, queryFn: ({ pageParam }) => unwrap(api.GET("/vehicles/{id}/timeline", { params: { path: { id }, query: { cursor: pageParam, limit: 20 } } })), getNextPageParam: (last) => last.next_cursor ?? undefined });
  const ncs = useQuery({ queryKey: ["vehicle-ncs", tenantId, id], queryFn: () => unwrap(api.GET("/nonconformities", { params: { query: { vehicle_id: id, limit: 50 } } })) });
  const checklists = useInfiniteQuery({ queryKey: ["vehicle-checklists", tenantId, id], initialPageParam: undefined as string | undefined, queryFn: ({ pageParam }) => unwrap(api.GET("/checklists", { params: { query: { vehicle_id: id, cursor: pageParam, limit: 20 } } })), getNextPageParam: (last) => last.next_cursor ?? undefined });
  const stateMutation = useMutation({
    mutationFn: ({ blocked, reason }: { blocked: boolean; reason?: string }) => unwrap(blocked ? api.POST("/vehicles/{id}/unblock", { params: { path: { id } } }) : api.POST("/vehicles/{id}/block", { params: { path: { id } }, body: { reason: reason ?? "" } })),
    onSuccess: (_result, variables) => { notify.success(`Ativo ${vehicle.data?.plate} ${variables.blocked ? "liberado" : "bloqueado"}.`); setConfirmState(undefined); invalidateBusiness(queryClient); },
    onError: (error) => notify.error(error, "Não foi possível alterar a situação do ativo."),
  });
  const rotateQrMutation = useMutation({
    mutationFn: () => rotateVehicleQr(id),
    onSuccess: (updated) => {
      applyRotatedVehicleToCache(queryClient, tenantId, updated);
      notify.success(qrRotateSuccessMessage(updated.plate));
      setConfirmState(undefined);
      setQrState({ open: true, justRotated: true });
    },
    onError: (error) => notify.errorText(qrRotateErrorMessage(error)),
    onSettled: () => { rotatingQrRef.current = false; },
  });
  if (vehicle.isPending) return <PageSkeleton cards={2} />;
  if (vehicle.error) return <><PageHeader title="Detalhe do ativo" /><ErrorState error={vehicle.error} onRetry={() => void vehicle.refetch()} /></>;
  const data = vehicle.data;
  const canManage = canManageVehicle(bootstrap.data, data);
  const events = timeline.data?.pages.flatMap((page) => page.items) ?? [];
  const realized = checklists.data?.pages.flatMap((page) => page.items) ?? [];
  const setTab = (next: string) => void navigate({ to: "/veiculos/$id", params: { id }, search: (previous) => ({ ...previous, tab: next }), replace: true });
  return <div>
    <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/veiculos"><ArrowLeft aria-hidden="true" />Voltar para ativos</Link></Button>
    <PageHeader title={data.plate} description={`${[data.brand, data.model].filter(Boolean).join(" ") || "Modelo não informado"}${data.year ? ` · ${data.year}` : ""}`} actions={<><StatusBadge status={data.status} /><Button variant="outline" onClick={() => setEditOpen(true)}><Pencil aria-hidden="true" />Editar</Button><Button variant="outline" onClick={() => setQrState({ open: true, justRotated: false })}><Printer aria-hidden="true" />Imprimir QR</Button>{canManage ? <Button variant="outline" disabled={rotateQrMutation.isPending} onClick={() => setConfirmState("rotate-qr")}><RefreshCw aria-hidden="true" />{QR_ROTATE_BUTTON_LABEL}</Button> : null}{canManage && ["active", "blocked"].includes(data.status) ? <Button variant="outline" disabled={stateMutation.isPending} onClick={() => setConfirmState(data.status === "blocked" ? "unblock" : "block")}>{data.status === "blocked" ? <LockOpen aria-hidden="true" /> : <Ban aria-hidden="true" />}{data.status === "blocked" ? "Liberar" : "Bloquear"}</Button> : null}</>} />
    <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
      <div className="space-y-6">
        <Card><CardHeader><CardTitle>Saúde do ativo</CardTitle></CardHeader><CardContent>{health.isPending ? <WidgetSkeleton /> : health.error ? <ErrorState error={health.error} onRetry={() => void health.refetch()} /> : <><HealthScore score={health.data.health_score} components={health.data.components.map((component) => ({ ...component, label: spellOutNc(component.label) }))} /><Separator className="my-5" /><dl className="grid grid-cols-3 gap-3 text-sm"><div><dt className="text-xs text-muted-foreground">Não conformidades abertas</dt><dd className="mt-1 font-mono text-xl tabular-nums">{health.data.open_nc ?? 0}</dd></div><div><dt className="text-xs text-muted-foreground">Não conformidades críticas</dt><dd className="mt-1 font-mono text-xl tabular-nums">{health.data.open_nc_critical ?? 0}</dd></div><div><dt className="text-xs text-muted-foreground">Último checklist</dt><dd className="mt-1">{formatDateTime(health.data.last_checklist_at)}</dd></div></dl></>}</CardContent></Card>

        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>{(Object.keys(TABS) as TabKey[]).map((key) => <TabsTrigger key={key} value={key}>{TABS[key]}</TabsTrigger>)}</TabsList>

          <TabsContent value="formularios" className="mt-4">
            <Card><CardHeader><CardTitle>Checklists realizados</CardTitle></CardHeader><CardContent>
              {checklists.isPending ? <WidgetSkeleton /> : checklists.error ? <ErrorState error={checklists.error} onRetry={() => void checklists.refetch()} /> : realized.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum checklist realizado para este ativo. Eles aparecem aqui quando o motorista envia pelo aplicativo.</p> : <>
                <ul className="divide-y">{realized.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0">
                  <Link to="/checklists/$id" params={{ id: item.id }} className="font-medium hover:underline">{item.template_name ?? `Checklist ${shortCode(item.id)}`}</Link>
                  <StatusBadge status={item.result} />
                  {item.nok_count ? <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><AlertTriangle className="size-3.5 text-status-warn" aria-hidden="true" />{plural(item.nok_count, "problema apontado", "problemas apontados")}</span> : null}
                  <time className="ml-auto text-xs text-muted-foreground" dateTime={item.completed_at}>{formatDateTime(item.completed_at)}</time>
                </li>)}</ul>
                {checklists.hasNextPage ? <Button className="mt-4" variant="outline" disabled={checklists.isFetchingNextPage} onClick={() => void checklists.fetchNextPage()}>{checklists.isFetchingNextPage ? "Carregando…" : "Ver mais"}</Button> : null}
              </>}
            </CardContent></Card>
          </TabsContent>

          <TabsContent value="gestao-diaria" className="mt-4 space-y-6">
            <Card><CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Ordens de serviço (O.S.)</CardTitle></CardHeader><CardContent><VehicleOrdersList vehicleId={id} /></CardContent></Card>
            <Card><CardHeader><CardTitle>Não conformidades</CardTitle></CardHeader><CardContent>{ncs.isPending ? <WidgetSkeleton /> : ncs.error ? <ErrorState error={ncs.error} onRetry={() => void ncs.refetch()} /> : ncs.data.items.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma não conformidade registrada.</p> : <ul className="divide-y">{ncs.data.items.map((nc) => <li key={nc.id} className="py-3 first:pt-0 last:pb-0"><div className="flex flex-wrap items-center gap-2"><Link to="/checklists/$id" params={{ id: nc.checklist_id }} className="font-medium hover:underline">{humanizeCode(nc.item_code)}</Link><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /></div><p className="mt-1 text-xs text-muted-foreground">{formatDateTime(nc.created_at)}{nc.work_order_id ? ` · O.S. ${shortCode(nc.work_order_id)}` : ""}</p></li>)}</ul>}</CardContent></Card>
          </TabsContent>

          <TabsContent value="atividades" className="mt-4">
            <Card><CardHeader><CardTitle>Histórico</CardTitle></CardHeader><CardContent>{timeline.isPending ? <WidgetSkeleton /> : timeline.error ? <ErrorState error={timeline.error} onRetry={() => void timeline.refetch()} /> : events.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma atividade registrada para este ativo.</p> : <><ol className="relative ml-2 space-y-5 border-l pl-5">{events.map((event, index) => <li key={`${event.type}-${event.occurred_at}-${index}`} className="relative"><span className="absolute -left-[27px] top-1 size-3 rounded-full border-2 border-card bg-primary" /><div className="flex flex-wrap items-center gap-2"><strong className="text-sm">{eventLabel(event.type)}</strong>{event.result ? <StatusBadge status={event.result} /> : null}{event.severity ? <StatusBadge status={event.severity} /> : null}</div>{event.description ? <p className="mt-1 text-sm text-muted-foreground">{event.description}</p> : null}<time className="text-xs text-muted-foreground" dateTime={event.occurred_at}>{formatDateTime(event.occurred_at)}</time>{event.checklist_id ? <Link to="/checklists/$id" params={{ id: event.checklist_id }} className="ml-3 text-xs text-primary underline">Abrir checklist</Link> : null}</li>)}</ol>{timeline.hasNextPage ? <Button className="mt-4" variant="outline" disabled={timeline.isFetchingNextPage} onClick={() => void timeline.fetchNextPage()}>Carregar atividades anteriores</Button> : null}</>}</CardContent></Card>
          </TabsContent>
        </Tabs>

        <VehicleDocuments vehicleId={id} canEdit={canManage} />
      </div>
      <aside className="space-y-6"><Card><CardHeader><CardTitle>Identificação</CardTitle></CardHeader><CardContent><VehicleChip plate={data.plate} fleetNumber={data.fleet_number} kind={data.kind} /><VehicleQr className="mt-4" qrCode={data.qr_code} plate={data.plate} fleetNumber={data.fleet_number} kind={data.kind} /><p className="mt-3 text-xs text-muted-foreground">Código da etiqueta: <span className="font-mono">{data.qr_code}</span></p></CardContent></Card></aside>
    </div>
    <VehicleFormDialog open={editOpen} onOpenChange={setEditOpen} vehicle={data} />
    <VehicleQrDialog
      vehicle={data}
      open={qrState.open}
      justRotated={qrState.justRotated}
      onOpenChange={(open) => setQrState((previous) => ({ open, justRotated: open ? previous.justRotated : false }))}
    />
    <ConfirmDialog
      open={confirmState === "rotate-qr"}
      onOpenChange={(open) => { if (!open) setConfirmState(undefined); }}
      title={qrRotateConfirmTitle(data.plate)}
      description={QR_ROTATE_CONFIRM_DESCRIPTION}
      confirmLabel={QR_ROTATE_BUTTON_LABEL}
      pending={rotateQrMutation.isPending}
      onConfirm={() => {
        if (rotatingQrRef.current || rotateQrMutation.isPending) return;
        rotatingQrRef.current = true;
        rotateQrMutation.mutate();
      }}
    />
    <ConfirmDialog
      open={confirmState === "block"}
      onOpenChange={(open) => { if (!open) setConfirmState(undefined); }}
      variant="reason"
      title={`Bloquear ${data.plate}?`}
      description="O ativo não poderá sair até ser liberado. Digite o motivo: ele fica registrado no histórico."
      reasonLabel="Motivo (obrigatório)"
      confirmLabel="Bloquear ativo"
      pending={stateMutation.isPending}
      onConfirm={(reason) => stateMutation.mutate({ blocked: false, reason })}
    />
    <ConfirmDialog
      open={confirmState === "unblock"}
      onOpenChange={(open) => { if (!open) setConfirmState(undefined); }}
      title={`Liberar ${data.plate} para viagem?`}
      description="O ativo volta a poder sair."
      tone="default"
      confirmLabel="Liberar ativo"
      pending={stateMutation.isPending}
      onConfirm={() => stateMutation.mutate({ blocked: true })}
    />
  </div>;
}
