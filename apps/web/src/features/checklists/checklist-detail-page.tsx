import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, FileDown, MapPin, Wrench, ShieldAlert, Lock, Eye } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, CardHeader, CardTitle, ChecklistItemRow, PhotoLightbox, Separator, StatusBadge, Badge, Input } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { unwrap, useBusinessContext, type ChecklistDetail } from "../shared/api";
import { downloadFile } from "../shared/download";
import { ACCESS_KEYS, useAccess } from "../../lib/access-projection";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../shared/states";
import { ChecklistMap } from "./checklist-map";
import { LGPD_CATEGORIES } from "../../lib/enterprise-lgpd";
import { describeItemValue, partItemRows } from "./item-value";
import { PartItemsTable } from "./part-items-table";
import { ItemMedia } from "./item-media";
import { headerEntries, itemDefsFrom, mediaKind } from "./template-labels";

const sectionLabels: Record<string, string> = { cabine: "Cabine", seguranca: "Segurança", exterior: "Exterior", documentos: "Documentos", pneus: "Pneus e rodas" };
const MASK_PLACEHOLDER = "•••••••••••• [SIGILOSO LGPD]";

type DetailItem = ChecklistDetail["items"][number];

export function ChecklistDetailPage() {
  const canPdf = useAccess().isEnabled(ACCESS_KEYS.laudoPdf);
  const { id } = useParams({ from: "/_authenticated/checklists/$id" });
  const [photoIndex, setPhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const { tenantId } = useBusinessContext();

  // Valores sigilosos revelados nesta sessão (por item_code) e alvo do break-glass.
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [breakGlassTarget, setBreakGlassTarget] = useState<DetailItem | null>(null);
  const [breakGlassReason, setBreakGlassReason] = useState("");

  const query = useQuery({ queryKey: ["checklist", tenantId, id], queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id } } })) });
  // Rótulos pelo schema que o próprio detalhe devolve. Só se ele vier ausente, cai para o schema da
  // versão em /sync/reference (versões recentes); sem nenhum dos dois, aparecem os códigos.
  const embedded = query.data?.template_schema;
  const reference = useQuery({ queryKey: ["reference", tenantId], queryFn: () => unwrap(api.GET("/sync/reference", { params: { query: {} } })), retry: false, enabled: query.data !== undefined && embedded === undefined });
  const templateSchema = useMemo(() => {
    if (embedded) return embedded;
    const versionId = query.data?.checklist.template_version_id;
    return reference.data?.templates.flatMap((entry) => entry.versions).find((candidate) => candidate.id === versionId)?.schema;
  }, [embedded, query.data, reference.data]);
  const itemDefs = useMemo(() => itemDefsFrom(templateSchema), [templateSchema]);
  const headers = useMemo(() => headerEntries(templateSchema, query.data?.checklist.header_values), [templateSchema, query.data]);
  const pdf = useMutation({ mutationFn: () => downloadFile(`${apiBaseUrl()}/checklists/${id}/pdf`, `vistoria-${id}.pdf`), onError: (error) => toast.error(error.message) });

  const reveal = useMutation({
    mutationFn: async ({ itemCode, justification }: { itemCode: string; justification: string }) =>
      unwrap(api.POST("/checklists/{id}/items/{itemCode}/reveal", { params: { path: { id, itemCode } }, body: { justification } })),
    onSuccess: (result, variables) => {
      const value = result.value_text ?? (result.value_number != null ? String(result.value_number) : "");
      setRevealed((prev) => ({ ...prev, [variables.itemCode]: value }));
      setBreakGlassTarget(null);
      setBreakGlassReason("");
      toast.success("Dado revelado — o acesso foi registrado na trilha de auditoria (LGPD).");
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível revelar o dado."),
  });

  const sections = useMemo(() => {
    const grouped = new Map<string, ChecklistDetail["items"]>();
    for (const item of query.data?.items ?? []) grouped.set(item.section_code, [...grouped.get(item.section_code) ?? [], item]);
    return grouped;
  }, [query.data]);

  const confidentialItems = useMemo(() => (query.data?.items ?? []).filter((i) => i.confidential), [query.data]);

  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <><PageHeader title="Detalhe da vistoria" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;

  const data = query.data;
  const checklist = data.checklist;
  // Só fotos (jpeg/webp) vão para as miniaturas e o visualizador; vídeo, PDF e assinatura têm exibição própria.
  const imagePhotos = data.photos.filter((photo) => mediaKind(photo.content_type) === "image");
  const openPhoto = (photoId: string) => { const index = imagePhotos.findIndex((photo) => photo.id === photoId); if (index >= 0) { setPhotoIndex(index); setLightboxOpen(true); } };
  const serviceOrders = checklist.service_order_codes ?? [];

  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/checklists"><ArrowLeft aria-hidden="true" />Voltar para vistorias</Link></Button>
      <PageHeader
        title={`Vistoria ${checklist.vehicle_plate ?? id}`}
        description={`${checklist.unit_name ?? "Unidade não identificada"} · ${formatDateTime(checklist.completed_at)}`}
        actions={
          <div className="flex flex-wrap gap-2 items-center">
            <StatusBadge status={checklist.result} />
            {canPdf ? (
              <Button variant="outline" onClick={() => pdf.mutate()} disabled={pdf.isPending} title="Baixar o laudo em PDF (dados sigilosos omitidos pelo Hard Gate DLP no servidor)">
                <FileDown className="size-4 mr-1" /> {pdf.isPending ? "Gerando…" : "Baixar PDF"}
              </Button>
            ) : null}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">

          {confidentialItems.length > 0 && (
            <Card className="border-status-fail/30 bg-status-fail/10">
              <CardHeader className="pb-3 border-b border-status-fail/20 bg-status-fail/10">
                <CardTitle className="flex items-center gap-2 text-status-fail">
                  <ShieldAlert className="size-5" /> Campos sigilosos (LGPD — AES-256-GCM, revelação auditada)
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-4 space-y-3">
                {confidentialItems.map((item) => {
                  const cat = item.classification ? LGPD_CATEGORIES[item.classification] : undefined;
                  const value = revealed[item.item_code];
                  return (
                    <div key={item.item_code} className="rounded-md border border-status-fail/30 bg-background p-3 shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="min-w-0">
                          {cat && <Badge variant="outline" className="mb-1 text-[10px]">{cat.shortLabel}</Badge>}
                          <p className="text-sm font-semibold">{sectionLabels[item.section_code] ?? item.section_code} · {item.item_code}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <Lock className="size-3.5 text-status-fail shrink-0" />
                            <span className="font-mono text-xs font-medium text-status-fail break-all">
                              {value ?? MASK_PLACEHOLDER}
                            </span>
                          </div>
                          {item.value_sha256 && <p className="mt-1 text-[10px] text-muted-foreground font-mono break-all">SHA-256: {item.value_sha256.slice(0, 32)}…</p>}
                        </div>
                        {value === undefined && (
                          <Button size="sm" variant="outline" className="h-8 text-xs shrink-0" onClick={() => { setBreakGlassTarget(item); setBreakGlassReason(""); }}>
                            <Eye className="size-3.5 mr-1" /> Revelar (Break-Glass)
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {breakGlassTarget && (
            <Card className="border-status-warn/50 bg-status-warn/10">
              <CardContent className="p-4">
                <h4 className="font-semibold text-status-warn">Justificativa obrigatória (Break-Glass)</h4>
                <p className="text-xs mt-1 mb-3 text-muted-foreground">O acesso ao campo sigiloso "{breakGlassTarget.section_code} · {breakGlassTarget.item_code}" será registrado de forma imutável na trilha de auditoria LGPD, com seu usuário.</p>
                <Input
                  value={breakGlassReason}
                  onChange={(e) => setBreakGlassReason(e.target.value)}
                  placeholder="Motivo do acesso (mín. 10 caracteres, ex.: auditoria de sinistro nº 123)"
                  className="mb-3 text-sm"
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setBreakGlassTarget(null)}>Cancelar</Button>
                  <Button
                    variant="default"
                    size="sm"
                    className="bg-status-warn hover:bg-status-warn/90"
                    disabled={breakGlassReason.trim().length < 10 || reveal.isPending}
                    onClick={() => reveal.mutate({ itemCode: breakGlassTarget.item_code, justification: breakGlassReason.trim() })}
                  >
                    {reveal.isPending ? "Revelando…" : "Confirmar acesso"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card><CardHeader><CardTitle>Resumo</CardTitle></CardHeader><CardContent><dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Inspetor</dt><dd className="mt-1 text-sm">{checklist.inspector_name ?? "Não identificado"}</dd></div><div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono text-sm tabular-nums">{checklist.odometer_km !== undefined && checklist.odometer_km !== null ? `${new Intl.NumberFormat("pt-BR").format(checklist.odometer_km)} km` : "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Início</dt><dd className="mt-1 text-sm">{formatDateTime(checklist.started_at)}</dd></div><div><dt className="text-xs text-muted-foreground">Envio</dt><dd className="mt-1 text-sm">{formatDateTime(checklist.submitted_at)}</dd></div></dl><Separator className="my-4" /><div className="flex flex-wrap gap-2">{data.vehicles.map((vehicle) => <Link key={vehicle.vehicle_id} to="/veiculos/$id" params={{ id: vehicle.vehicle_id }} className="rounded-md border px-3 py-2 font-mono text-sm font-semibold hover:bg-accent"><span className="mr-2 font-sans text-xs font-normal text-muted-foreground">{vehicle.role === "primary" ? "Cavalo" : "Carreta"}</span>{vehicle.plate ?? vehicle.vehicle_id}</Link>)}</div></CardContent></Card>
          {headers.length > 0 ? <Card><CardHeader><CardTitle>Dados do cabeçalho</CardTitle></CardHeader><CardContent><dl className="grid gap-4 sm:grid-cols-2">{headers.map((entry) => <div key={entry.code}><dt className="text-xs text-muted-foreground">{entry.label}</dt><dd className="mt-1 text-sm">{entry.value}</dd></div>)}</dl></CardContent></Card> : null}
          {serviceOrders.length > 0 ? <Card><CardHeader><CardTitle className="flex items-center gap-2"><Wrench className="size-5" aria-hidden="true" />O.S. abertas automaticamente</CardTitle></CardHeader><CardContent><ul className="flex flex-wrap gap-2">{serviceOrders.map((code) => <li key={code}><Link to="/modulos/servicos" className="inline-block rounded-md border px-3 py-2 font-mono text-sm font-semibold hover:bg-accent" title="Abrir a tela de Serviços (ordens de serviço)">{code}</Link></li>)}</ul></CardContent></Card> : null}
          <Card><CardHeader><CardTitle>Itens da vistoria</CardTitle></CardHeader><CardContent>{[...sections.entries()].map(([section, items]) => <section key={section} className="mb-6 last:mb-0"><h3 className="border-b pb-2 text-sm font-semibold">{sectionLabels[section] ?? section.replaceAll("_", " ")}</h3><div className="divide-y">{items.map((item) => { const def = itemDefs.get(`${item.section_code}/${item.item_code}`); const itemPhotos = data.photos.filter((photo) => photo.item_code === item.item_code); const partRows = item.masked ? undefined : partItemRows(item.value_json); const showTable = partRows !== undefined && partRows.length > 0 && !item.value_options?.length && item.value_number == null && !item.value_text; return <div key={`${item.section_code}-${item.item_code}`}><ChecklistItemRow item={{ ...item, label: def?.label, value_text: showTable ? undefined : describeItemValue(item, def), value_number: null }} photos={itemPhotos.filter((photo) => mediaKind(photo.content_type) === "image")} onPhotoClick={openPhoto} />{showTable ? <PartItemsTable rows={partRows} label={def?.label ?? item.item_code} /> : null}<ItemMedia itemCode={item.item_code} photos={itemPhotos} /></div>; })}</div></section>)}</CardContent></Card>
          <Card><CardHeader><CardTitle>Não conformidades</CardTitle></CardHeader><CardContent>{data.nonconformities.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma NC foi aberta nesta vistoria.</p> : <ul className="divide-y">{data.nonconformities.map((nc) => <li key={nc.id} className="flex flex-wrap items-center gap-2 py-3 first:pt-0 last:pb-0"><span className="font-medium">{nc.item_code.replaceAll("_", " ")}</span><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /><span className="ml-auto text-xs text-muted-foreground">{nc.nc_category_code ?? "Sem categoria"}</span></li>)}</ul>}</CardContent></Card>
        </div>
        <aside className="space-y-6">
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="size-5" aria-hidden="true" />Geolocalização</CardTitle></CardHeader><CardContent><ChecklistMap start={checklist.geo_start} end={checklist.geo_end} /><div className="mt-3 flex gap-4 text-xs text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-full bg-status-ok" />Início</span><span><i className="mr-1 inline-block size-2 rounded-full bg-primary" />Fim</span></div></CardContent></Card>
          {checklist.signature_url ? <Card><CardHeader><CardTitle>Assinatura</CardTitle></CardHeader><CardContent><img src={checklist.signature_url} alt="Assinatura do responsável pela vistoria" className="max-h-40 w-full rounded-md border bg-card object-contain" /></CardContent></Card> : null}
          <Card><CardHeader><CardTitle>Integridade</CardTitle></CardHeader><CardContent><p className="text-xs text-muted-foreground">SHA-256 do payload canônico</p><code className="mt-2 block break-all rounded-md bg-muted p-3 font-mono text-xs">{checklist.payload_hash ?? "Hash não disponibilizado pela API."}</code></CardContent></Card>
        </aside>
      </div>
      <PhotoLightbox photos={imagePhotos} index={photoIndex} open={lightboxOpen} onOpenChange={setLightboxOpen} onIndexChange={setPhotoIndex} />
    </div>
  );
}
