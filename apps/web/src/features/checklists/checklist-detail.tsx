/**
 * Conteúdo do detalhe do checklist realizado. Usado em dois lugares com o mesmo conteúdo:
 *  - painel lateral aberto a partir da lista (`layout="panel"`);
 *  - página /checklists/$id, para link direto (`layout="page"`).
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { AlertTriangle, Eye, ExternalLink, Lock, MapPin, UserRoundX, Wrench } from "lucide-react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Label, PhotoLightbox, Skeleton, StatusBadge } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { bootstrapQueryOptions } from "../../lib/auth";
import { PROTECTED_MARK } from "../../lib/enterprise-lgpd";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { unwrap, useBusinessContext, type ChecklistDetail } from "../shared/api";
import { ConfirmDialog } from "../shared/confirm-dialog";
import { humanizeCode, MISSING_VALUE } from "../shared/labels";
import { isTenantAdmin, lgpdAnonymizeApi, LINK_RESPONDER_ANONYMIZE_DESCRIPTION } from "../shared/lgpd-anonymize";
import { notify } from "../shared/notify";
import { ErrorState, formatDateTime } from "../shared/states";
import { ANSWER_LABELS, checklistTitle, isProblem, itemLabel, orderItems, visibleItems } from "./checklist-answers";
import { answerNumber, canAnonymizeChecklistResponder, orMissing, shortCode } from "./checklist-list";
import { ChecklistMap } from "./checklist-map";
import { revealButtonsVisibility } from "./reveal-visibility";
import { hiddenCount, hiddenCountLabel, hiddenOnlyGroups } from "./hidden-media";
import { ItemMedia } from "./item-media";
import { describeItemValue, partItemRows } from "./item-value";
import { openPdfInNewTab } from "./open-pdf";
import { PartItemsTable } from "./part-items-table";
import { PhotoCarousel } from "./photo-carousel";
import { RevealedFiles } from "./revealed-files";
import { headerEntries, itemDefsFrom, mediaKind, mediaOnlyGroups } from "./template-labels";
import { ResponsibleCell } from "./responsible";
import { ChecklistOrdersList } from "../modulos/os/os-links";

const MASK_PLACEHOLDER = PROTECTED_MARK;
type RevealedPhoto = ChecklistDetail["photos"][number];
/** Pedido de revelação: o dado e os arquivos da questão saem numa chamada só. */
interface RevealTarget { itemCode: string; kind: "dado" | "arquivos" }

interface DetailViewProps {
  id: string;
  layout: "panel" | "page";
  /** Navegação pelos checklists da lista (só no painel). */
  onPrevious?: () => void;
  onNext?: () => void;
}

/** Título do checklist (nome do formulário) para o cabeçalho da página; usa a mesma consulta do detalhe. */
export function useChecklistTitle(id: string): string {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["checklist", tenantId, id], queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id } } })) });
  return query.data ? checklistTitle(query.data.checklist, shortCode(id)) : "Checklist";
}

export function ChecklistDetailView({ id, layout, onPrevious, onNext }: DetailViewProps) {
  const queryClient = useQueryClient();
  const search = useSearch({ strict: false });
  const { data: bootstrap } = useQuery(bootstrapQueryOptions(search.tenant));
  const isAdmin = isTenantAdmin(bootstrap);
  const access = useAccess();
  const canPdf = access.isEnabled(ACCESS_KEYS.laudoPdf);
  const canReveal = access.canRevealConfidential;
  const { tenantId } = useBusinessContext();
  const [photoIndex, setPhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [revealedFiles, setRevealedFiles] = useState<Record<string, RevealedPhoto[]>>({});
  const [revealTarget, setRevealTarget] = useState<RevealTarget | null>(null);
  const [anonymizeOpen, setAnonymizeOpen] = useState(false);

  const query = useQuery({ queryKey: ["checklist", tenantId, id], queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id } } })) });
  // Rótulos pelo schema que o próprio detalhe devolve; se vier ausente, tenta o da versão em /sync/reference.
  const embedded = query.data?.template_schema;
  const reference = useQuery({ queryKey: ["reference", tenantId], queryFn: () => unwrap(api.GET("/sync/reference", { params: { query: {} } })), retry: false, enabled: query.data !== undefined && embedded === undefined });
  const templateSchema = useMemo(() => {
    if (embedded) return embedded;
    const versionId = query.data?.checklist.template_version_id;
    return reference.data?.templates.flatMap((entry) => entry.versions).find((candidate) => candidate.id === versionId)?.schema;
  }, [embedded, query.data, reference.data]);
  const itemDefs = useMemo(() => itemDefsFrom(templateSchema), [templateSchema]);
  const headers = useMemo(() => headerEntries(templateSchema, query.data?.checklist.header_values), [templateSchema, query.data]);
  const ordered = useMemo(() => orderItems(query.data?.items ?? [], templateSchema as Parameters<typeof orderItems>[1]), [query.data, templateSchema]);
  const shown = useMemo(() => visibleItems(ordered, onlyProblems), [ordered, onlyProblems]);
  const problemCount = useMemo(() => ordered.filter(isProblem).length, [ordered]);

  const pdf = useMutation({
    mutationFn: () => openPdfInNewTab(`${apiBaseUrl()}/checklists/${id}/pdf`, `checklist-${shortCode(id)}.pdf`),
    onError: (error) => notify.error(error, "Não foi possível abrir o PDF do checklist."),
  });
  const reveal = useMutation({
    mutationFn: ({ itemCode, justification }: { itemCode: string; kind: RevealTarget["kind"]; justification: string }) =>
      unwrap(api.POST("/checklists/{id}/items/{itemCode}/reveal", { params: { path: { id, itemCode } }, body: { justification } })),
    onSuccess: (result, variables) => {
      const hasValue = result.value_text != null || result.value_number != null;
      if (hasValue) setRevealed((previous) => ({ ...previous, [variables.itemCode]: result.value_text ?? String(result.value_number) }));
      const files = result.photos ?? [];
      if (files.length > 0) {
        setRevealedFiles((previous) => ({ ...previous, [variables.itemCode]: files }));
        // o endereço dos arquivos vale 5 minutos: depois disso volta o botão para mostrar de novo
        const wait = Math.max(0, new Date(result.expires_at).getTime() - Date.now());
        window.setTimeout(() => setRevealedFiles((previous) => Object.fromEntries(Object.entries(previous).filter(([code]) => code !== variables.itemCode))), wait);
      }
      setRevealTarget(null);
      notify.success(variables.kind === "arquivos" ? "Arquivos mostrados. O acesso foi registrado com o seu nome e a data." : "Dado mostrado. O acesso foi registrado com o seu nome e a data.");
    },
    onError: (error, variables) => notify.error(error, variables.kind === "arquivos" ? "Não foi possível mostrar os arquivos." : "Não foi possível mostrar o dado."),
  });  const anonymizeResponder = useMutation({
    mutationFn: (confirmName: string) => lgpdAnonymizeApi.anonymizeChecklistResponder(id, confirmName),
    onSuccess: (result) => {
      setAnonymizeOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["checklist", tenantId, id] });
      void queryClient.invalidateQueries({ queryKey: ["checklists"] });
      notify.success(`Quem respondeu por link foi anonimizado como ${result.anonymized_name}.`);
    },
    onError: (error) => notify.error(error, "Não foi possível anonimizar quem respondeu este checklist."),
  });


  if (query.isPending) return <div className="space-y-4" aria-label="Carregando checklist"><Skeleton className="h-16 w-full" /><Skeleton className="h-56 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (query.error) return <ErrorState title="Não foi possível abrir o checklist" error={query.error} onRetry={() => void query.refetch()} />;

  const data = query.data;
  const checklist = data.checklist;
  const imagePhotos = data.photos.filter((photo) => mediaKind(photo.content_type) === "image");
  const mediaGroups = mediaOnlyGroups(data.photos, new Set(data.items.map((item) => item.item_code)), templateSchema);
  const hiddenGroups = hiddenOnlyGroups(data.hidden_media, new Set(data.items.map((item) => item.item_code)), templateSchema);
  const serviceOrders = checklist.service_order_codes ?? [];
  const syncedAt = checklist.synced_at ?? checklist.submitted_at;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={checklist.result} />
        {problemCount > 0 ? <Badge variant="outline" className="gap-1"><AlertTriangle className="size-3.5 text-status-warn" aria-hidden="true" />{problemCount === 1 ? "1 problema apontado" : `${problemCount} problemas apontados`}</Badge> : null}
        <span className="font-mono text-xs text-muted-foreground" title={`Código completo: ${id}`}>ID {shortCode(id)}</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {layout === "panel" && (onPrevious || onNext) ? <>
            <Button type="button" size="sm" variant="outline" disabled={!onPrevious} onClick={onPrevious}>Anterior</Button>
            <Button type="button" size="sm" variant="outline" disabled={!onNext} onClick={onNext}>Próximo</Button>
          </> : null}
          {canPdf ? <Button type="button" size="sm" variant="outline" disabled={pdf.isPending} onClick={() => pdf.mutate()} title="Abrir o PDF do checklist (sem os dados protegidos)"><ExternalLink aria-hidden="true" />{pdf.isPending ? "Abrindo…" : "Ver checklist"}</Button> : null}
          {layout === "panel" ? <Button type="button" size="sm" variant="ghost" asChild><Link to="/checklists/$id" params={{ id }}>Abrir em página</Link></Button> : null}
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <dl className="grid gap-4 sm:grid-cols-2">
            <Field label="Data de finalização" value={formatDateTime(checklist.completed_at)} />
            <Field label="Data de sincronização" value={formatDateTime(syncedAt)} />
            <div>
              <dt className="text-xs text-muted-foreground">Responsável</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                <ResponsibleCell item={checklist} />
                {canAnonymizeChecklistResponder({
                  isAdmin,
                  origin: checklist.origin,
                  responderName: checklist.responder_name,
                }) ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => setAnonymizeOpen(true)}>
                    <UserRoundX className="size-3.5 mr-1" aria-hidden="true" />
                    Anonimizar quem respondeu
                  </Button>
                ) : null}
              </dd>
            </div>
            <Field label="Filial" value={checklist.unit_name ?? MISSING_VALUE} />
            <Field label="Odômetro" value={checklist.odometer_km !== undefined && checklist.odometer_km !== null ? `${new Intl.NumberFormat("pt-BR").format(checklist.odometer_km)} km` : MISSING_VALUE} />
            <Field label="Início do preenchimento" value={formatDateTime(checklist.started_at)} />
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Ativo</dt>
              <dd className="mt-1 flex flex-wrap gap-2">
                {data.vehicles.length === 0 ? <span className="text-sm">{checklist.vehicle_plate ?? MISSING_VALUE}</span> : data.vehicles.map((vehicle) => (
                  <Link key={vehicle.vehicle_id} to="/veiculos/$id" params={{ id: vehicle.vehicle_id }} className="rounded-md border px-3 py-1.5 font-mono text-sm font-semibold hover:bg-accent">
                    <span className="mr-2 font-sans text-xs font-normal text-muted-foreground">{vehicle.role === "primary" ? "Cavalo" : "Carreta"}</span>{vehicle.plate ?? vehicle.vehicle_id}
                  </Link>
                ))}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {headers.length > 0 ? <Card><CardHeader><CardTitle>Dados do cabeçalho</CardTitle></CardHeader><CardContent><dl className="grid gap-4 sm:grid-cols-2">{headers.map((entry) => <Field key={entry.code} label={entry.label} value={entry.value} />)}</dl></CardContent></Card> : null}

      <Card>
        <CardHeader><CardTitle>Fotos</CardTitle></CardHeader>
        <CardContent><PhotoCarousel photos={imagePhotos} onZoom={(index) => { setPhotoIndex(index); setLightboxOpen(true); }} /></CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="size-5" aria-hidden="true" />Local</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm">{orMissing(checklist.address)}</p>
          <ChecklistMap start={checklist.geo_start} end={checklist.geo_end} />
          <div className="flex gap-4 text-xs text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-full bg-status-ok" />Início</span><span><i className="mr-1 inline-block size-2 rounded-full bg-primary" />Fim</span></div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Respostas</CardTitle>
          <div className="mt-2 flex items-center gap-2">
            <Checkbox id={`only-problems-${layout}`} checked={onlyProblems} onCheckedChange={(checked) => setOnlyProblems(checked === true)} />
            <Label htmlFor={`only-problems-${layout}`}>Filtrar problemas apontados</Label>
          </div>
        </CardHeader>
        <CardContent>
          {shown.length === 0 ? <p className="text-sm text-muted-foreground">{onlyProblems ? "Nenhum problema apontado neste checklist." : "Nenhuma resposta registrada."}</p> : (
            <ol className="divide-y">
              {shown.map((item) => {
                const position = ordered.indexOf(item);
                const def = itemDefs.get(`${item.section_code}/${item.item_code}`);
                const itemPhotos = data.photos.filter((photo) => photo.item_code === item.item_code);
                const partRows = item.masked ? undefined : partItemRows(item.value_json);
                const showTable = partRows !== undefined && partRows.length > 0 && !item.value_options?.length && item.value_number == null && !item.value_text;
                const text = showTable ? undefined : describeItemValue({ ...item }, def);
                const protectedValue = item.confidential ? (revealed[item.item_code] ?? MASK_PLACEHOLDER) : undefined;
                const thumbs = itemPhotos.filter((photo) => mediaKind(photo.content_type) === "image");
                const hiddenFiles = hiddenCount(data.hidden_media, item.item_code);
                const filesRevealed = revealedFiles[item.item_code];
                const { showRevealData, showRevealFiles } = revealButtonsVisibility({
                  canReveal,
                  confidential: Boolean(item.confidential),
                  valueRevealed: revealed[item.item_code] !== undefined,
                  hiddenFilesCount: hiddenFiles,
                  filesRevealed: Boolean(filesRevealed),
                });
                return (
                  <li key={`${item.section_code}/${item.item_code}`} className={`py-3 ${isProblem(item) ? "bg-status-fail/5" : ""}`}>
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 font-mono text-sm text-muted-foreground tabular-nums">{answerNumber(position)}</span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-medium">{itemLabel(item, def)}</p>
                          {isProblem(item) ? <AlertTriangle className="size-4 text-status-warn" aria-label="Problema apontado" /> : null}
                          <Badge variant="outline" className={item.answer === "nok" ? "border-status-fail/40 text-status-fail" : item.answer === "ok" ? "border-status-ok/40 text-status-ok" : ""}>{ANSWER_LABELS[item.answer]}</Badge>
                          {item.severity ? <StatusBadge status={item.severity} /> : null}
                        </div>
                        {item.confidential ? (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            <span className="break-all font-mono text-xs">{protectedValue}</span>
                            {showRevealData ? <Button type="button" size="sm" variant="outline" onClick={() => setRevealTarget({ itemCode: item.item_code, kind: "dado" })}><Eye aria-hidden="true" />Mostrar dado</Button> : null}
                            {hiddenFiles > 0 && !filesRevealed ? <span className="text-xs text-muted-foreground">{hiddenCountLabel(hiddenFiles)}</span> : null}
                          </div>
                        ) : text ? <p className="mt-1 text-sm text-muted-foreground">{text}</p> : null}
                        {!item.confidential && hiddenFiles > 0 && !filesRevealed ? (
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            <span className="text-xs text-muted-foreground">{hiddenCountLabel(hiddenFiles)}</span>
                            {showRevealFiles ? <Button type="button" size="sm" variant="outline" onClick={() => setRevealTarget({ itemCode: item.item_code, kind: "arquivos" })}><Eye aria-hidden="true" />Mostrar arquivos</Button> : null}
                          </div>
                        ) : null}
                        {filesRevealed ? <RevealedFiles files={filesRevealed} label={itemLabel(item, def)} /> : null}
                        {thumbs.length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {thumbs.map((photo) => (
                              <button key={photo.id} type="button" className="size-16 overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring" aria-label="Ampliar foto desta resposta" onClick={() => { const index = imagePhotos.findIndex((candidate) => candidate.id === photo.id); if (index >= 0) { setPhotoIndex(index); setLightboxOpen(true); } }}>
                                {photo.url && photo.status === "uploaded" ? <img src={photo.url} alt="" className="size-full object-cover" /> : null}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {showTable ? <div className="mt-2"><PartItemsTable rows={partRows} label={itemLabel(item, def)} /></div> : null}
                        <ItemMedia itemCode={item.item_code} photos={itemPhotos} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      {mediaGroups.length > 0 || hiddenGroups.length > 0 ? (
        <Card>
          <CardHeader><CardTitle>Vídeos, arquivos e assinaturas</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y">
              {mediaGroups.map((group) => (
                <li key={group.code} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-medium">{group.label}</p>
                  <div className="mt-2"><ItemMedia itemCode={group.label} photos={group.files} /></div>
                </li>
              ))}
              {hiddenGroups.map((group) => (
                <li key={`sigiloso-${group.code}`} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-medium">{group.label}</p>
                  {revealedFiles[group.code] ? <RevealedFiles files={revealedFiles[group.code] ?? []} label={group.label} /> : (
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <Lock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                      <span className="text-xs text-muted-foreground">{hiddenCountLabel(group.count)}</span>
                      {revealButtonsVisibility({
                        canReveal,
                        confidential: false,
                        valueRevealed: false,
                        hiddenFilesCount: group.count,
                        filesRevealed: false,
                      }).showRevealFiles ? <Button type="button" size="sm" variant="outline" onClick={() => setRevealTarget({ itemCode: group.code, kind: "arquivos" })}><Eye aria-hidden="true" />Mostrar arquivos</Button> : null}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {serviceOrders.length > 0 ? (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />Ordens de serviço criadas por este checklist</CardTitle></CardHeader>
          <CardContent><ChecklistOrdersList checklistId={checklist.id} vehicleIds={data.vehicles.map((vehicle) => vehicle.vehicle_id)} codes={serviceOrders} /></CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader><CardTitle>Não conformidades</CardTitle></CardHeader>
        <CardContent>
          {data.nonconformities.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma não conformidade neste checklist.</p> : (
            <ul className="divide-y">
              {data.nonconformities.map((nc) => {
                const sectionCode = data.items.find((candidate) => candidate.item_code === nc.item_code)?.section_code ?? "";
                return (
                  <li key={nc.id} className="flex flex-wrap items-center gap-2 py-3 first:pt-0 last:pb-0">
                    <span className="font-medium">{itemLabel(nc, itemDefs.get(`${sectionCode}/${nc.item_code}`))}</span>
                    <StatusBadge status={nc.severity} />
                    <StatusBadge status={nc.status} />
                    <span className="ml-auto text-xs text-muted-foreground">{nc.nc_category_code ? humanizeCode(nc.nc_category_code) : "Sem categoria"}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {checklist.signature_url ? <Card><CardHeader><CardTitle>Assinatura</CardTitle></CardHeader><CardContent><img src={checklist.signature_url} alt="Assinatura de quem preencheu o checklist" className="max-h-40 w-full rounded-md border bg-card object-contain" /></CardContent></Card> : null}

      <Card>
        <CardHeader><CardTitle>Selo de autenticidade</CardTitle></CardHeader>
        <CardContent>
          <p className="text-xs text-muted-foreground">Prova de que este checklist não foi alterado depois do envio.</p>
          {checklist.payload_hash ? <code className="mt-2 block break-all rounded-md bg-muted p-3 font-mono text-xs">{checklist.payload_hash}</code> : <p className="mt-2 text-sm">Ainda não disponível.</p>}
        </CardContent>
      </Card>

      <PhotoLightbox photos={imagePhotos} index={photoIndex} open={lightboxOpen} onOpenChange={setLightboxOpen} onIndexChange={setPhotoIndex} />
      <ConfirmDialog
        open={revealTarget !== null}
        onOpenChange={(open) => { if (!open) setRevealTarget(null); }}
        variant="reason"
        tone="default"
        title={revealTarget?.kind === "arquivos" ? "Por que você precisa ver estes arquivos?" : "Por que você precisa ver este dado?"}
        description="O acesso será registrado com o seu nome e a data."
        reasonLabel="Motivo"
        reasonPlaceholder="Pelo menos 10 letras. Ex.: conferência de sinistro 123."
        minReasonLength={10}
        confirmLabel={revealTarget?.kind === "arquivos" ? "Mostrar arquivos" : "Mostrar dado"}
        pending={reveal.isPending}
        onConfirm={(reason) => { if (revealTarget) reveal.mutate({ itemCode: revealTarget.itemCode, kind: revealTarget.kind, justification: reason }); }}
      />
      <ConfirmDialog
        open={anonymizeOpen}
        onOpenChange={setAnonymizeOpen}
        variant="typed"
        confirmWord={checklist.responder_name ?? ""}
        title={checklist.responder_name ? `Anonimizar ${checklist.responder_name}?` : "Anonimizar quem respondeu?"}
        description={LINK_RESPONDER_ANONYMIZE_DESCRIPTION}
        confirmLabel="Anonimizar quem respondeu"
        pending={anonymizeResponder.isPending}
        onConfirm={() => {
          if (checklist.responder_name) {
            anonymizeResponder.mutate(checklist.responder_name);
          }
        }}
      />
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm">{value}</dd></div>;
}
