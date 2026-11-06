import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, FileDown, MapPin, ShieldAlert, Lock, EyeOff, Eye, Send, FileSpreadsheet, FileText, Download } from "lucide-react";
import { toast } from "sonner";
import { Button, Card, CardContent, CardHeader, CardTitle, ChecklistItemRow, PhotoLightbox, Separator, StatusBadge, Badge, Label, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Input } from "ui";
import { api, apiBaseUrl } from "../../lib/api";
import { unwrap, useBusinessContext, type ChecklistDetail } from "../shared/api";
import { downloadFile } from "../shared/download";
import { ErrorState, formatDateTime, PageHeader, PageSkeleton } from "../shared/states";
import { ChecklistMap } from "./checklist-map";
import { useEnterpriseStore, createEncryptedRecord, exportSanitizedToPdf, exportSanitizedToExcelXlsx, exportSanitizedToCsv, LGPD_CATEGORIES, type LgpdClassification, type EncryptedConfidentialRecord, type ExportColumnSpec } from "../../lib/enterprise-lgpd";

const sectionLabels: Record<string, string> = { cabine: "Cabine", seguranca: "Segurança", exterior: "Exterior", documentos: "Documentos", pneus: "Pneus e rodas" };

export function ChecklistDetailPage() {
  const { id } = useParams({ from: "/_authenticated/checklists/$id" });
  const [photoIndex, setPhotoIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const { tenantId } = useBusinessContext();
  const { state, update, registerConfidentialReveal } = useEnterpriseStore();
  
  const [newConfidentialEnabled, setNewConfidentialEnabled] = useState(false);
  const [newConfidential, setNewConfidential] = useState({
    label: "",
    value: "",
    classification: "SENSITIVE_ART11" as LgpdClassification
  });
  
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [breakGlassTarget, setBreakGlassTarget] = useState<EncryptedConfidentialRecord | null>(null);
  const [breakGlassReason, setBreakGlassReason] = useState("");

  const query = useQuery({ queryKey: ["checklist", tenantId, id], queryFn: () => unwrap(api.GET("/checklists/{id}", { params: { path: { id } } })) });
  const pdf = useMutation({ mutationFn: () => downloadFile(`${apiBaseUrl()}/checklists/${id}/pdf`, `vistoria-${id}.pdf`), onError: (error) => toast.error(error.message) });
  
  const sections = useMemo(() => {
    const grouped = new Map<string, ChecklistDetail["items"]>();
    for (const item of query.data?.items ?? []) grouped.set(item.section_code, [...grouped.get(item.section_code) ?? [], item]);
    return grouped;
  }, [query.data]);

  const vaultItems = state.confidentialVault.filter(c => c.entityId === "all" || c.entityId === id || c.entityId === "live-demo");

  const handleReveal = () => {
    if (!breakGlassTarget) return;
    update(prev => ({
      ...prev,
      breakGlassAuditLog: [
        {
          id: `bg-${Date.now()}`,
          recordId: breakGlassTarget.id,
          entityId: breakGlassTarget.entityId,
          itemCode: breakGlassTarget.itemCode,
          itemLabel: breakGlassTarget.itemLabel,
          classification: breakGlassTarget.classification,
          actorName: prev.o365Profile.displayName,
          actorEmail: prev.o365Profile.email,
          actorDepartment: "Operações",
          actorRole: "viewer",
          justification: breakGlassReason || "Revisão justificada",
          ipAddress: "10.0.0.1",
          occurredAt: new Date().toISOString(),
          action: "confidential_field.revealed",
          details: "Break-Glass Audit"
        },
        ...prev.breakGlassAuditLog
      ]
    }));
    setRevealedIds(prev => ({ ...prev, [breakGlassTarget.id]: true }));
    setBreakGlassTarget(null);
  };

  const handleAddNewConfidential = () => {
    if (!newConfidential.label || !newConfidential.value) {
      toast.error("Preencha rótulo e valor sigiloso.");
      return;
    }
    const rec = createEncryptedRecord({
      entityType: "checklist",
      entityId: id,
      itemCode: `conf_${Date.now()}`,
      itemLabel: newConfidential.label,
      plainValue: newConfidential.value,
      classification: newConfidential.classification,
    });
    update(prev => ({
      ...prev,
      confidentialVault: [rec, ...prev.confidentialVault]
    }));
    setNewConfidentialEnabled(false);
    setNewConfidential({ label: "", value: "", classification: "SENSITIVE_ART11" });
    toast.success("Dado sigiloso salvo no cofre!");
  };

  const handleExportSanitized = (format: "pdf" | "xlsx" | "csv") => {
    const itemsList = query.data?.items ?? [];
    type DetailItem = ChecklistDetail["items"][number];
    const cols: ExportColumnSpec<DetailItem>[] = [
      { key: "section", label: "Seção", getValue: (row) => sectionLabels[row.section_code] || row.section_code },
      { key: "item", label: "Item", getValue: (row) => row.item_code },
      { key: "answer", label: "Resposta", getValue: (row) => row.answer },
      { key: "notes", label: "Observações", getValue: (row) => row.value_text ?? "" },
      { key: "sigiloso_demo", label: "Dado Confidencial Embutido", getValue: () => "Dado protegido", confidential: true, lgpdClassification: "SENSITIVE_ART11" }
    ];

    if (format === "csv") {
      exportSanitizedToCsv(itemsList, cols, `checklist-${id}-nao-sigiloso`);
      toast.success("Exportação CSV (Não Sigilosa) concluída via Motor DLP.");
    } else if (format === "xlsx") {
      exportSanitizedToExcelXlsx(itemsList, cols, "Vistoria Sanitizada", `checklist-${id}-nao-sigiloso`);
      toast.success("Exportação Excel (Não Sigilosa) concluída via Motor DLP.");
    } else {
      exportSanitizedToPdf(itemsList, cols, "Laudo de Vistoria Sanitizado", `checklist-${id}-nao-sigiloso`);
      toast.success("Exportação PDF (Não Sigilosa) concluída via Motor DLP.");
    }
  };

  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <><PageHeader title="Detalhe da vistoria" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  
  const data = query.data;
  const checklist = data.checklist;
  const openPhoto = (photoId: string) => { const index = data.photos.findIndex((photo) => photo.id === photoId); if (index >= 0) { setPhotoIndex(index); setLightboxOpen(true); } };
  
  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3" asChild><Link to="/checklists"><ArrowLeft aria-hidden="true" />Voltar para vistorias</Link></Button>
      <PageHeader 
        title={`Vistoria ${checklist.vehicle_plate ?? id}`} 
        description={`${checklist.unit_name ?? "Unidade não identificada"} · ${formatDateTime(checklist.completed_at)}`} 
        actions={
          <div className="flex flex-wrap gap-2 items-center">
            <StatusBadge status={checklist.result} />
            <Button variant="outline" onClick={() => handleExportSanitized("pdf")} title="Exportar PDF (Não Sigiloso) usando Enterprise DLP">
              <FileText className="size-4 mr-1 text-rose-600" /> PDF (DLP)
            </Button>
            <Button variant="outline" onClick={() => handleExportSanitized("xlsx")} title="Exportar Excel (Não Sigiloso) usando Enterprise DLP">
              <FileSpreadsheet className="size-4 mr-1 text-emerald-600" /> Excel (DLP)
            </Button>
            <Button variant="outline" onClick={() => handleExportSanitized("csv")} title="Exportar CSV (Não Sigiloso) usando Enterprise DLP">
              <Download className="size-4 mr-1 text-sky-600" /> CSV (DLP)
            </Button>
          </div>
        } 
      />
      
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          
          <Card className="border-rose-500/30 bg-rose-50/50 dark:bg-rose-950/20">
            <CardHeader className="pb-3 border-b border-rose-500/20 bg-rose-100/50 dark:bg-rose-900/30">
              <CardTitle className="flex items-center gap-2 text-rose-800 dark:text-rose-300">
                <ShieldAlert className="size-5" /> Cofre de Campos Sigilosos desta Vistoria (LGPD Art. 46 — AES-256-GCM)
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-4">
              {vaultItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum campo sigiloso registrado para esta vistoria.</p>
              ) : (
                <div className="space-y-3">
                  {vaultItems.map(item => (
                    <div key={item.id} className="rounded-md border border-rose-200 bg-background p-3 shadow-sm dark:border-rose-800">
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div>
                          <Badge variant="outline" className="mb-1 text-[10px]">{LGPD_CATEGORIES[item.classification].shortLabel}</Badge>
                          <p className="text-sm font-semibold">{item.itemLabel}</p>
                          <div className="mt-1 flex items-center gap-2">
                            <Lock className="size-3.5 text-rose-600" />
                            <span className="font-mono text-xs font-medium text-rose-700 dark:text-rose-400">
                              {revealedIds[item.id] ? item.plainValueProtected : item.maskedPreview}
                            </span>
                          </div>
                        </div>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-8 text-xs shrink-0"
                          onClick={() => {
                            if (revealedIds[item.id]) {
                              setRevealedIds(prev => ({ ...prev, [item.id]: false }));
                            } else {
                              setBreakGlassTarget(item);
                            }
                          }}
                        >
                          {revealedIds[item.id] ? <><EyeOff className="size-3.5 mr-1" /> Ocultar</> : <><Eye className="size-3.5 mr-1" /> Revelar (Break-Glass)</>}
                        </Button>
                      </div>
                      <div className="mt-2 text-[10px] text-muted-foreground font-mono break-all bg-muted/50 p-1.5 rounded">
                        Envelope: enc:v1:k1:{item.algorithm.toLowerCase().replace(/-/g, '')}:{item.ivHex}:{item.ciphertextHex.slice(0, 16)}...
                      </div>
                    </div>
                  ))}
                </div>
              )}
              
              {!newConfidentialEnabled ? (
                <Button variant="outline" size="sm" onClick={() => setNewConfidentialEnabled(true)} className="w-full border-dashed">
                  + Informar Novo Campo Sigiloso neste Checklist
                </Button>
              ) : (
                <div className="rounded-md border p-4 bg-background">
                  <h4 className="text-sm font-semibold mb-3">Novo Dado Sigiloso</h4>
                  <div className="space-y-3">
                    <div>
                      <Label className="text-xs">Classificação LGPD</Label>
                      <Select value={newConfidential.classification} onValueChange={(val) => setNewConfidential(prev => ({ ...prev, classification: val as LgpdClassification }))}>
                        <SelectTrigger className="mt-1 h-8"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(LGPD_CATEGORIES).map(([key, cat]) => (
                            <SelectItem key={key} value={key} className="text-xs">{cat.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">Título / Descrição do Campo (ex: CNH do condutor)</Label>
                      <Input className="mt-1 h-8 text-sm" value={newConfidential.label} onChange={(e) => setNewConfidential(prev => ({ ...prev, label: e.target.value }))} />
                    </div>
                    <div>
                      <Label className="text-xs">Valor Confidencial</Label>
                      <Input className="mt-1 h-8 text-sm font-mono" value={newConfidential.value} onChange={(e) => setNewConfidential(prev => ({ ...prev, value: e.target.value }))} />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-2">
                      <Button variant="ghost" size="sm" onClick={() => setNewConfidentialEnabled(false)}>Cancelar</Button>
                      <Button size="sm" onClick={handleAddNewConfidential}><Lock className="size-3.5 mr-1" /> Cifrar e Salvar</Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {breakGlassTarget && (
            <Card className="border-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20">
              <CardContent className="p-4">
                <h4 className="font-semibold text-amber-800 dark:text-amber-300">Justificativa Break-Glass</h4>
                <p className="text-xs mt-1 mb-3 text-muted-foreground">O acesso ao campo "{breakGlassTarget.itemLabel}" será registrado na trilha de auditoria.</p>
                <Input 
                  value={breakGlassReason} 
                  onChange={(e) => setBreakGlassReason(e.target.value)} 
                  placeholder="Motivo da quebra de sigilo (ex: auditoria de sinistro)" 
                  className="mb-3 text-sm" 
                />
                <div className="flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setBreakGlassTarget(null)}>Cancelar</Button>
                  <Button variant="default" size="sm" className="bg-amber-600 hover:bg-amber-700" onClick={handleReveal}>Confirmar Acesso</Button>
                </div>
              </CardContent>
            </Card>
          )}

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