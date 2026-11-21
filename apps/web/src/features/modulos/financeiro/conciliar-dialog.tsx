import { useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileText, Loader2, Paperclip, X } from "lucide-react";
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label,
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import { financeApi, type ConciliateNf, type NfKind, type PendingOrder, type PendingWorkshop } from "../../../lib/ops/finance-api";
import { ConfirmDialog } from "../../shared/confirm-dialog";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { formatCurrency } from "../module-utils";
import {
  fileProblem,
  lotBlock,
  LOT_BLOCK_TEXT,
  lotSummary,
  newClientId,
  NF_LABEL,
  nfAmountDivergences,
  nfAmountFieldError,
  nfRequirements,
  parseMoney,
  sha256Hex,
} from "./finance-logic";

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
  const [confirmDivergenceOpen, setConfirmDivergenceOpen] = useState(false);

  const lot = useMemo(() => lotIds.map((id) => workshop.items.find((item) => item.service_order_id === id)).filter((row): row is PendingOrder => Boolean(row)), [lotIds, workshop.items]);
  const available = workshop.items.filter((item) => !lotIds.includes(item.service_order_id));
  const summary = lotSummary(lot);
  const attached: Record<NfKind, number> = { parts: files.parts.filter((f) => f.state === "done").length, services: files.services.filter((f) => f.state === "done").length };
  const uploading = files.parts.concat(files.services).some((f) => f.state === "sending");
  const needs = nfRequirements(lot, attached);
  const block = lotBlock(lot, attached, uploading);

  const fieldErrors: Record<NfKind, string | null> = {
    parts: nfAmountFieldError(amounts.parts),
    services: nfAmountFieldError(amounts.services),
  };
  const amountInvalid = fieldErrors.parts !== null || fieldErrors.services !== null;
  const parsedAmounts: Record<NfKind, number | undefined> = {
    parts: fieldErrors.parts === null ? parseMoney(amounts.parts) : undefined,
    services: fieldErrors.services === null ? parseMoney(amounts.services) : undefined,
  };
  const divergences = nfAmountDivergences(lot, parsedAmounts);

  const missingNfForAmount = (["parts", "services"] as const).find(
    (kind) => parsedAmounts[kind] !== undefined && attached[kind] === 0 && !(needs[kind].required && needs[kind].satisfied),
  );
  const disableReason = block
    ? LOT_BLOCK_TEXT[block]
    : fieldErrors.parts ?? fieldErrors.services ?? (missingNfForAmount ? `Para informar o valor da ${NF_LABEL[missingNfForAmount]}, anexe a nota.` : null);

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
      setConfirmDivergenceOpen(false);
      notify.success(result.message);
      for (const key of ["financeiro-pending", "financeiro-conciliated", "financeiro-bills"]) void queryClient.invalidateQueries({ queryKey: [key] });
      onClose();
    },
    onError: (error) => {
      setConfirmDivergenceOpen(false);
      notify.error(error, "Não foi possível conciliar.");
    },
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

  const handleConfirmClick = () => {
    if (disableReason || conciliate.isPending) return;
    if (divergences.length > 0) {
      setConfirmDivergenceOpen(true);
      return;
    }
    conciliate.mutate();
  };

  const nfBlock = (kind: NfKind) => {
    const need = needs[kind];
    const covered = need.required && attached[kind] === 0 && need.satisfied;
    const inputId = `nf-${kind}`;
    const fieldError = fieldErrors[kind];
    const divergence = divergences.find((item) => item.kind === kind);
    return <div className="rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId}>{NF_LABEL[kind]}{need.required ? <span className="ml-1 text-destructive" aria-label="obrigatória">*</span> : null}</Label>
        <Button asChild size="sm" variant="outline"><label className="cursor-pointer"><Paperclip aria-hidden="true" />Anexar NF<input id={inputId} type="file" multiple accept="application/pdf,image/jpeg,image/png,.xml" className="sr-only" onChange={(event) => { addFiles(kind, event.target.files); event.target.value = ""; }} /></label></Button>
      </div>
      {covered ? <p className="mt-2 text-xs text-muted-foreground">A oficina já anexou esta nota em cada O.S. do lote. Você pode anexar outra, se quiser.</p> : null}
      {!need.required ? <p className="mt-2 text-xs text-muted-foreground">O lote não tem {kind === "parts" ? "peças" : "serviços"} com valor: a nota não é obrigatória.</p> : null}
      <ul className="mt-2 space-y-1">{files[kind].map((file) => <li key={file.key} className="flex items-center gap-2 text-sm">
        {file.state === "sending" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : file.state === "done" ? <CheckCircle2 className="size-4 text-status-ok" aria-hidden="true" /> : <X className="size-4 text-destructive" aria-hidden="true" />}
        <FileText className="size-4 text-muted-foreground" aria-hidden="true" /><span className="truncate">{file.name}</span>
        {file.state === "error" ? <span className="text-xs text-destructive">{file.problem}</span> : null}
        <Button type="button" size="icon" variant="ghost" className="ml-auto size-6" aria-label={`Remover ${file.name}`} onClick={() => setFiles((prev) => ({ ...prev, [kind]: prev[kind].filter((f) => f.key !== file.key) }))}><X aria-hidden="true" /></Button>
      </li>)}</ul>
      <div className="mt-3 max-w-64">
        <Label htmlFor={`${inputId}-amount`} className="text-xs">Valor da nota (R$), opcional</Label>
        <Input
          id={`${inputId}-amount`}
          inputMode="decimal"
          className="mt-1 font-mono"
          placeholder="0,00"
          value={amounts[kind]}
          onChange={(event) => setAmounts((prev) => ({ ...prev, [kind]: event.target.value }))}
          aria-invalid={fieldError !== null}
          aria-describedby={fieldError ? `${inputId}-amount-err` : undefined}
        />
        {fieldError ? <p id={`${inputId}-amount-err`} role="alert" className="mt-1 text-xs text-destructive">{fieldError}</p> : null}
        {!fieldError && divergence ? <p role="status" className="mt-1 text-xs font-medium text-status-warn-foreground dark:text-status-warn">{divergence.message} (aprovado: {formatCurrency(divergence.approved)}).</p> : null}
      </div>
    </div>;
  };

  return <>
    <Dialog open onOpenChange={(open) => { if (!open && !conciliate.isPending && !confirmDivergenceOpen) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader><DialogTitle>Conciliar · {workshop.workshop_name}</DialogTitle><DialogDescription>Reúna as O.S. desta oficina em um lote. Uma fatura é gerada para o lote inteiro. Os valores são calculados pelo sistema a partir do que foi aprovado e executado.</DialogDescription></DialogHeader>

        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <Label htmlFor="lot-add">Adicionar OS</Label>
            <select
              id="lot-add"
              value=""
              disabled={available.length === 0}
              onChange={(event) => {
                const value = event.target.value;
                if (value) setLotIds((prev) => (prev.includes(value) ? prev : [...prev, value]));
              }}
              className="mt-2 h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"
            >
              <option value="">{available.length === 0 ? "Nenhuma outra O.S. pendente desta oficina" : "Escolha uma O.S."}</option>
              {available.map((item) => (
                <option key={item.service_order_id} value={item.service_order_id}>
                  {item.code} · {item.plate || "sem placa"} · {formatCurrency(item.workshop_total)}
                </option>
              ))}
            </select>
          </div>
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

        {divergences.length > 0 && !amountInvalid ? (
          <div role="alert" className="rounded-lg border border-status-warn/50 bg-status-warn/10 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <AlertTriangle className="size-4 shrink-0 text-status-warn" aria-hidden="true" />
              Valor da nota diferente do aprovado — revise antes de confirmar:
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {divergences.map((item) => (
                <li key={item.kind}>
                  <strong>{NF_LABEL[item.kind]}:</strong> {item.message} (nota: {formatCurrency(item.nfAmount)} · aprovado: {formatCurrency(item.approved)}).
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {block ? <p role="status" className="text-sm text-muted-foreground">{LOT_BLOCK_TEXT[block]}</p> : null}
        {!block && missingNfForAmount ? <p role="status" className="text-sm text-muted-foreground">Para informar o valor da {NF_LABEL[missingNfForAmount]}, anexe a nota.</p> : null}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={conciliate.isPending}>Cancelar</Button>
          <Button disabled={Boolean(disableReason) || conciliate.isPending} title={disableReason ?? undefined} onClick={handleConfirmClick}>
            <CheckCircle2 aria-hidden="true" />{conciliate.isPending ? "Conciliando..." : "Conciliar selecionadas"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {confirmDivergenceOpen ? (
      <ConfirmDialog
        open
        onOpenChange={setConfirmDivergenceOpen}
        tone="default"
        title="Confirmar conciliação com diferença de valor?"
        description={
          <span className="block space-y-1">
            {divergences.map((item) => (
              <span key={item.kind} className="block">
                {NF_LABEL[item.kind]}: {item.message} (nota {formatCurrency(item.nfAmount)} × aprovado {formatCurrency(item.approved)}).
              </span>
            ))}
            <span className="block pt-1">
              A fatura será gerada com o valor executado ({formatCurrency(summary.total)}) e a diferença ficará registrada na fatura.
            </span>
          </span>
        }
        confirmLabel="Confirmar e conciliar"
        cancelLabel="Voltar e revisar"
        pending={conciliate.isPending}
        onConfirm={() => conciliate.mutate()}
      />
    ) : null}
  </>;
}
