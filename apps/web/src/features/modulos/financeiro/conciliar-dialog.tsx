import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileText, Loader2, Paperclip, X } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { financeApi, type ConciliateNf, type NfKind, type PendingOrder, type PendingWorkshop } from "../../../lib/ops/finance-api";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import { fileProblem, lotBlock, LOT_BLOCK_TEXT, lotSummary, newClientId, NF_LABEL, nfRequirements, parseMoney, sha256Hex } from "./finance-logic";

interface NfFile { key: string; name: string; state: "sending" | "done" | "error"; id?: string; problem?: string }

const PURPOSE: Record<NfKind, "nf_parts" | "nf_services"> = { parts: "nf_parts", services: "nf_services" };

/** Envia o arquivo direto ao armazenamento pela URL assinada e devolve o id do arquivo. */
async function uploadNf(workshopId: string, kind: NfKind, file: File): Promise<string> {
  const sha256 = await sha256Hex(await file.arrayBuffer());
  const { files } = await financeApi.presign(workshopId, [{ purpose: PURPOSE[kind], content_type: file.type, bytes: file.size, sha256, name: file.name.slice(0, 120) }]);
  const target = files[0];
  if (!target) throw new Error("Não foi possível preparar o envio da nota.");
  const response = await fetch(target.upload_url, { method: "PUT", headers: target.headers, body: file });
  if (!response.ok) throw new Error("O envio da nota não terminou. Tente de novo.");
  return target.upload_id;
}

export function ConciliarDialog({ workshop, initialIds, onClose }: { workshop: PendingWorkshop; initialIds: string[]; onClose(): void }) {
  const queryClient = useQueryClient();
  const clientId = useRef(newClientId());
  const [lotIds, setLotIds] = useState<string[]>(initialIds);
  const [orderNumber, setOrderNumber] = useState("");
  const [files, setFiles] = useState<Record<NfKind, NfFile[]>>({ parts: [], services: [] });
  const [amounts, setAmounts] = useState<Record<NfKind, string>>({ parts: "", services: "" });
  const [adding, setAdding] = useState("");

  const lot = useMemo(() => lotIds.map((id) => workshop.items.find((item) => item.service_order_id === id)).filter((row): row is PendingOrder => Boolean(row)), [lotIds, workshop.items]);
  const available = workshop.items.filter((item) => !lotIds.includes(item.service_order_id));
  const summary = lotSummary(lot);
  const attached: Record<NfKind, number> = { parts: files.parts.filter((f) => f.state === "done").length, services: files.services.filter((f) => f.state === "done").length };
  const uploading = files.parts.concat(files.services).some((f) => f.state === "sending");
  const needs = nfRequirements(lot, attached);
  const block = lotBlock(lot, attached, uploading);
  const parsedAmounts = { parts: parseMoney(amounts.parts), services: parseMoney(amounts.services) };
  const amountInvalid = Number.isNaN(parsedAmounts.parts) || Number.isNaN(parsedAmounts.services);

  const conciliate = useMutation({
    mutationFn: () => {
      const nfs: ConciliateNf[] = [];
      for (const kind of ["parts", "services"] as const) {
        const ids = files[kind].filter((f) => f.state === "done" && f.id).map((f) => f.id as string);
        const amount = parsedAmounts[kind];
        if (ids.length > 0 || amount !== undefined) nfs.push({ type: kind, file_ids: ids, ...(amount !== undefined ? { amount } : {}) });
      }
      return financeApi.conciliate({ client_id: clientId.current, service_order_ids: lotIds, order_number: orderNumber.trim() || undefined, nfs });
    },
    onSuccess: (result) => {
      notify.success(result.message);
      for (const key of ["financeiro-pending", "financeiro-conciliated", "financeiro-bills"]) void queryClient.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (error) => notify.error(error, "Não foi possível conciliar."),
  });

  const addFiles = (kind: NfKind, selected: FileList | null) => {
    if (!selected) return;
    for (const file of Array.from(selected)) {
      const key = newClientId();
      const problem = fileProblem(file);
      if (problem) {
        setFiles((prev) => ({ ...prev, [kind]: [...prev[kind], { key, name: file.name, state: "error", problem }] }));
        continue;
      }
      setFiles((prev) => ({ ...prev, [kind]: [...prev[kind], { key, name: file.name, state: "sending" }] }));
      uploadNf(workshop.workshop_id, kind, file).then(
        (id) => setFiles((prev) => ({ ...prev, [kind]: prev[kind].map((f) => f.key === key ? { ...f, state: "done", id } : f) })),
        (error: unknown) => setFiles((prev) => ({ ...prev, [kind]: prev[kind].map((f) => f.key === key ? { ...f, state: "error", problem: error instanceof Error ? error.message : "O envio falhou." } : f) })),
      );
    }
  };

  const nfBlock = (kind: NfKind) => {
    const need = needs[kind];
    const covered = need.required && attached[kind] === 0 && need.satisfied;
    const inputId = `nf-${kind}`;
    return <div className="rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId}>{NF_LABEL[kind]}{need.required ? <span className="ml-1 text-destructive" aria-label="obrigatória">*</span> : null}</Label>
        <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><Paperclip aria-hidden="true" />Anexar NF<input id={inputId} type="file" multiple accept="application/pdf,image/jpeg,image/png,.xml" className="sr-only" onChange={(event) => { addFiles(kind, event.target.files); event.target.value = ""; }} /></label></Button>
      </div>
      {covered ? <p className="mt-2 text-xs text-muted-foreground">A oficina já anexou esta nota em cada O.S. do lote. Você pode anexar outra, se quiser.</p> : null}
      {!need.required ? <p className="mt-2 text-xs text-muted-foreground">O lote não tem {kind === "parts" ? "peças" : "serviços"} com valor: a nota não é obrigatória.</p> : null}
      <ul className="mt-2 space-y-1">{files[kind].map((file) => <li key={file.key} className="flex items-center gap-2 text-sm">
        {file.state === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : file.state === "done" ? <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" /> : <X className="size-4 text-destructive" aria-hidden="true" />}
        <FileText className="size-4 text-muted-foreground" aria-hidden="true" /><span className="truncate">{file.name}</span>
        {file.state === "error" ? <span className="text-xs text-destructive">{file.problem}</span> : null}
        <Button type="button" size="icon" variant="ghost" className="ml-auto size-6" aria-label={`Remover ${file.name}`} onClick={() => setFiles((prev) => ({ ...prev, [kind]: prev[kind].filter((f) => f.key !== file.key) }))}><X aria-hidden="true" /></Button>
      </li>)}</ul>
      <div className="mt-3 max-w-48"><Label htmlFor={`${inputId}-amount`} className="text-xs">Valor da nota (R$), opcional</Label><Input id={`${inputId}-amount`} inputMode="decimal" className="mt-1 font-mono" placeholder="0,00" value={amounts[kind]} onChange={(event) => setAmounts((prev) => ({ ...prev, [kind]: event.target.value }))} aria-invalid={Number.isNaN(parsedAmounts[kind])} /></div>
    </div>;
  };

  return <Dialog open onOpenChange={(open) => { if (!open && !conciliate.isPending) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
      <DialogHeader><DialogTitle>Conciliar · {workshop.workshop_name}</DialogTitle><DialogDescription>Reúna as O.S. desta oficina em um lote. Uma fatura é gerada para o lote inteiro. Os valores são calculados pelo sistema a partir do que foi aprovado e executado.</DialogDescription></DialogHeader>

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1"><Label htmlFor="lot-add">Adicionar OS</Label>
          <Select value={adding} onValueChange={(value) => { setLotIds((prev) => [...prev, value]); setAdding(""); }} disabled={available.length === 0}>
            <SelectTrigger id="lot-add" className="mt-2 w-full"><SelectValue placeholder={available.length === 0 ? "Nenhuma outra O.S. pendente desta oficina" : "Escolha uma O.S."} /></SelectTrigger>
            <SelectContent>{available.map((item) => <SelectItem key={item.service_order_id} value={item.service_order_id}>{item.code} · {item.plate || "sem placa"} · {formatCurrency(item.workshop_total)}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="w-56"><Label htmlFor="lot-order-number">Nº de pedido (opcional)</Label><Input id="lot-order-number" className="mt-2" maxLength={60} value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} /></div>
      </div>

      {lot.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Lote vazio. Adicione ao menos uma O.S.</p> : <Table>
        <TableHeader><TableRow><TableHead>O.S.</TableHead><TableHead>ID/Placa</TableHead><TableHead>Finalizada em</TableHead><TableHead>Status NF</TableHead><TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Valor oficina</TableHead><TableHead><span className="sr-only">Remover</span></TableHead></TableRow></TableHeader>
        <TableBody>{lot.map((row) => <TableRow key={row.service_order_id}>
          <TableCell className="font-mono text-xs">{row.code}</TableCell><TableCell>{row.plate || "--"}</TableCell><TableCell>{row.finalized_at ? formatDateTime(row.finalized_at) : "--"}</TableCell><TableCell>{row.nf_status_label}</TableCell>
          <TableCell className="text-right font-mono tabular-nums">{formatCurrency(row.approved_total)}</TableCell><TableCell className="text-right font-mono tabular-nums">{formatCurrency(row.workshop_total)}</TableCell>
          <TableCell><Button type="button" size="icon" variant="ghost" aria-label={`Tirar ${row.code} do lote`} onClick={() => setLotIds((prev) => prev.filter((id) => id !== row.service_order_id))}><X aria-hidden="true" /></Button></TableCell>
        </TableRow>)}</TableBody></Table>}

      <div className="grid gap-3 sm:grid-cols-2">{nfBlock("parts")}{nfBlock("services")}</div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted p-3 text-sm">
        <span>Valor esperado: <strong className="font-mono tabular-nums">{formatCurrency(summary.expected)}</strong></span>
        <span>Serviços: <strong className="font-mono tabular-nums">{formatCurrency(summary.services)}</strong> · Peças: <strong className="font-mono tabular-nums">{formatCurrency(summary.parts)}</strong></span>
        <span>Total a conciliar: <strong className="font-mono text-base tabular-nums">{formatCurrency(summary.total)}</strong></span>
      </div>
      {block ? <p role="status" className="text-sm text-muted-foreground">{LOT_BLOCK_TEXT[block]}</p> : null}
      {amountInvalid ? <p role="alert" className="text-sm text-destructive">Valor da nota inválido. Use números, por exemplo 1.234,56.</p> : null}

      <DialogFooter><Button variant="outline" onClick={onClose} disabled={conciliate.isPending}>Cancelar</Button>
        <Button disabled={Boolean(block) || amountInvalid || conciliate.isPending} onClick={() => conciliate.mutate()}><CheckCircle2 aria-hidden="true" />{conciliate.isPending ? "Conciliando..." : "Conciliar selecionadas"}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}
