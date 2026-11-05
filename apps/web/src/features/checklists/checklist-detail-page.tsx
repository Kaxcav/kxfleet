import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, FileDown, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, CardHeader, CardTitle, ChecklistItemRow, PhotoLightbox, Separator, StatusBadge } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { unwrap, useBusinessContext, type ChecklistDetail } from "../shared/api";
import { downloadFile } from "../shared/download";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../shared/states";
import { ChecklistMap } from "./checklist-map";

const sectionLabels: Record<string, string> = { cabine: "Cabine", seguranca: "Segurança", exterior: "Exterior", documentos: "Documentos", pneus: "Pneus e rodas" };
export function ChecklistDetailPage() {
  const { id } = useParams({ from: "/_authenticated/checklists/$id" });
  const [photoIndex, setPhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["checklist", tenantId, id], queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id } } })) });
  const pdf = useMutation({ mutationFn: () => downloadFile(`${apiBaseUrl()}/checklists/${id}/pdf`, `vistoria-${id}.pdf`), onError: (error) => toast.error(error.message) });
  const sections = useMemo(() => {
    const grouped = new Map<string, ChecklistDetail["items"]>();
    for (const item of query.data?.items ?? []) grouped.set(item.section_code, [...grouped.get(item.section_code) ?? [], item]);
    return grouped;
  }, [query.data]);
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <><PageHeader title="Detalhe da vistoria" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  const data = query.data;
  const checklist = data.checklist;
  const openPhoto = (photoId: string) => { const index = data.photos.findIndex((photo) => photo.id === photoId); if (index >= 0) { setPhotoIndex(index); setLightboxOpen(true); } };
  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/checklists"><ArrowLeft aria-hidden="true" />Voltar para vistorias</Link></Button>
      <PageHeader title={`Vistoria ${checklist.vehicle_plate ?? id}`} description={`${checklist.unit_name ?? "Unidade não identificada"} · ${formatDateTime(checklist.completed_at)}`} actions={<><StatusBadge status={checklist.result} /><Button variant="outline" disabled={pdf.isPending} onClick={() => pdf.mutate()}><FileDown aria-hidden="true" />{pdf.isPending ? "Gerando PDF…" : "Baixar PDF"}</Button></>} />
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card><CardHeader><CardTitle>Resumo</CardTitle></CardHeader><CardContent><dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">Inspetor</dt><dd className="mt-1 text-sm">{checklist.inspector_name ?? "Não identificado"}</dd></div><div><dt className="text-xs text-muted-foreground">Odômetro</dt><dd className="mt-1 font-mono text-sm tabular-nums">{checklist.odometer_km !== undefined && checklist.odometer_km !== null ? `${new Intl.NumberFormat("pt-BR").format(checklist.odometer_km)} km` : "—"}</dd></div><div><dt className="text-xs text-muted-foreground">Início</dt><dd className="mt-1 text-sm">{formatDateTime(checklist.started_at)}</dd></div><div><dt className="text-xs text-muted-foreground">Envio</dt><dd className="mt-1 text-sm">{formatDateTime(checklist.submitted_at)}</dd></div></dl><Separator className="my-4" /><div className="flex flex-wrap gap-2">{data.vehicles.map((vehicle) => <Link key={vehicle.vehicle_id} to="/veiculos/$id" params={{ id: vehicle.vehicle_id }} className="rounded-md border px-3 py-2 font-mono text-sm font-semibold hover:bg-accent"><span className="mr-2 font-sans text-xs font-normal text-muted-foreground">{vehicle.role === "primary" ? "Cavalo" : "Carreta"}</span>{vehicle.plate ?? vehicle.vehicle_id}</Link>)}</div></CardContent></Card>
          <Card><CardHeader><CardTitle>Itens da vistoria</CardTitle></CardHeader><CardContent>{[...sections.entries()].map(([section, items]) => <section key={section} className="mb-6 last:mb-0"><h3 className="border-b pb-2 text-sm font-semibold">{sectionLabels[section] ?? section.replaceAll("_", " ")}</h3><div className="divide-y">{items.map((item) => <ChecklistItemRow key={`${item.section_code}-${item.item_code}`} item={item} photos={data.photos.filter((photo) => photo.item_code === item.item_code)} onPhotoClick={openPhoto} />)}</div></section>)}</CardContent></Card>
          <Card><CardHeader><CardTitle>Não conformidades</CardTitle></CardHeader><CardContent>{data.nonconformities.length === 0 ? <p className="text-sm text-muted-foreground">Nenhuma NC foi aberta nesta vistoria.</p> : <ul className="divide-y">{data.nonconformities.map((nc) => <li key={nc.id} className="flex flex-wrap items-center gap-2 py-3 first:pt-0 last:pb-0"><span className="font-medium">{nc.item_code.replaceAll("_", " ")}</span><StatusBadge status={nc.severity} /><StatusBadge status={nc.status} /><span className="ml-auto text-xs text-muted-foreground">{nc.nc_category_code ?? "Sem categoria"}</span></li>)}</ul>}</CardContent></Card>
        </div>
        <aside className="space-y-6">
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><MapPin className="size-5" aria-hidden="true" />Geolocalização</CardTitle></CardHeader><CardContent><ChecklistMap start={checklist.geo_start} end={checklist.geo_end} /><div className="mt-3 flex gap-4 text-xs text-muted-foreground"><span><i className="mr-1 inline-block size-2 rounded-full bg-status-ok" />Início</span><span><i className="mr-1 inline-block size-2 rounded-full bg-primary" />Fim</span></div></CardContent></Card>
          {checklist.signature_url ? <Card><CardHeader><CardTitle>Assinatura</CardTitle></CardHeader><CardContent><img src={checklist.signature_url} alt="Assinatura do responsável pela vistoria" className="max-h-40 w-full rounded-md border bg-card object-contain" /></CardContent></Card> : null}
          <Card><CardHeader><CardTitle>Integridade</CardTitle></CardHeader><CardContent><p className="text-xs text-muted-foreground">SHA-256 do payload canônico</p><code className="mt-2 block break-all rounded-md bg-muted p-3 font-mono text-xs">{checklist.payload_hash ?? "Hash não disponibilizado pela API."}</code></CardContent></Card>
        </aside>
      </div>
      <PhotoLightbox photos={data.photos} index={photoIndex} open={lightboxOpen} onOpenChange={setLightboxOpen} onIndexChange={setPhotoIndex} />
    </div>
  );
}
