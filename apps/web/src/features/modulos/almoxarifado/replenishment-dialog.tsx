import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Alert, AlertDescription, Badge, Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, EmptyState, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "ui";
import { stockApi, type ReplenishmentRow, type StockLookups } from "../../../lib/ops/stock-api";
import { notify } from "../../shared/notify";
import { ErrorState } from "../../shared/states";
import { plural } from "../../shared/labels";
import { parseQuantity, replenishmentPayload } from "./stock-logic";
import { useStockKeys } from "./stock-queries";

interface Row extends ReplenishmentRow { quantity: string; added?: boolean }

/** Solicitar compra para reposição: revisa a lista sugerida e só ao Confirmar cria a aquisição. */
export function ReplenishmentDialog({ lookups, defaultUnitId, onClose }: { lookups: StockLookups; defaultUnitId?: string; onClose(): void }) {
  const keys = useStockKeys();
  const [unitId, setUnitId] = useState(defaultUnitId ?? lookups.units[0]?.id ?? "");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<ReplenishmentRow[]>([]);
  const [extraPart, setExtraPart] = useState("");
  const suggestions = useQuery({ queryKey: [...keys.inventory, "replenishment", unitId], enabled: Boolean(unitId), queryFn: () => stockApi.replenishmentSuggestions(unitId) });

  const base = suggestions.data?.items ?? [];
  const rows: Row[] = [
    ...base.map((row) => ({ ...row, quantity: quantities[row.part_id] ?? String(row.suggestion) })),
    ...extras.filter((e) => !base.some((b) => b.part_id === e.part_id)).map((row) => ({ ...row, quantity: quantities[row.part_id] ?? String(row.suggestion), added: true })),
  ];

  const confirm = useMutation({
    mutationFn: () => stockApi.confirmReplenishment(unitId, replenishmentPayload(rows.map((r) => ({ part_id: r.part_id, quantity: parseQuantity(r.quantity) })))),
    onSuccess: (acquisition) => { notify.success(`Compra ${acquisition.code} criada e enviada para cotação.`); void keys.refreshAll(); onClose(); },
    onError: (error) => notify.error(error, "Não foi possível criar a compra de reposição."),
  });

  const addPart = () => {
    const part = lookups.parts.find((p) => p.id === extraPart);
    if (!part || rows.some((r) => r.part_id === part.id)) { setExtraPart(""); return; }
    setExtras((cur) => [...cur, { stock_item_id: "", part_id: part.id, sku: part.sku, client_code: "", location: "", name: part.name, curve: "C", minimum: 0, balance: 0, suggestion: 1, unit_cost: 0 }]);
    setExtraPart("");
  };
  const payload = replenishmentPayload(rows.map((r) => ({ part_id: r.part_id, quantity: parseQuantity(r.quantity) })));

  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
      <DialogHeader><DialogTitle>Solicitar compra para reposição</DialogTitle><DialogDescription>Sugeridas pelo estoque mínimo. Confira as quantidades: nada é comprado até você confirmar.</DialogDescription></DialogHeader>
      <div className="max-w-sm">
        <Label htmlFor="rep-unit">UNIDADE QUE PRECISA DE REPOSIÇÃO</Label>
        <Select value={unitId} onValueChange={(v) => { setUnitId(v); setQuantities({}); setExtras([]); }}>
          <SelectTrigger id="rep-unit" className="mt-2 w-full"><SelectValue placeholder="Escolha a unidade" /></SelectTrigger>
          <SelectContent>{lookups.units.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {suggestions.data ? <Alert><AlertDescription><strong>Como a sugestão é calculada:</strong> {suggestions.data.rule}</AlertDescription></Alert> : null}
      {!unitId ? <EmptyState title="Escolha a unidade" description="A lista sugerida depende da unidade." /> : suggestions.isPending ? <p className="text-sm text-muted-foreground">Carregando a lista sugerida...</p> : suggestions.error ? <ErrorState error={suggestions.error} onRetry={() => void suggestions.refetch()} /> : <>
        {rows.length === 0 ? <EmptyState title="Nenhum item no mínimo ou abaixo" description="Os itens desta unidade estão acima do estoque mínimo. Você ainda pode adicionar uma peça." /> : <Table>
          <TableHeader><TableRow><TableHead>SKU</TableHead><TableHead>COD.CLIENTE</TableHead><TableHead>LOCALIZAÇÃO</TableHead><TableHead>PEÇA</TableHead><TableHead>CURVA</TableHead><TableHead>MÍNIMO</TableHead><TableHead>SALDO</TableHead><TableHead>SUGESTÃO</TableHead></TableRow></TableHeader>
          <TableBody>{rows.map((row) => <TableRow key={row.part_id}>
            <TableCell className="font-mono text-xs">{row.sku}</TableCell>
            <TableCell>{row.client_code || "--"}</TableCell>
            <TableCell>{row.location || "--"}</TableCell>
            <TableCell>{row.name}{row.added ? <Badge variant="outline" className="ml-2">Adicionada</Badge> : null}</TableCell>
            <TableCell><Badge variant="outline">{row.curve}</Badge></TableCell>
            <TableCell className="font-mono tabular-nums">{row.minimum}</TableCell>
            <TableCell className="font-mono tabular-nums">{row.balance}</TableCell>
            <TableCell><Label htmlFor={`rep-q-${row.part_id}`} className="sr-only">Quantidade a comprar de {row.name}</Label><Input id={`rep-q-${row.part_id}`} type="number" min={0} className="w-24" value={row.quantity} onChange={(e) => setQuantities((cur) => ({ ...cur, [row.part_id]: e.target.value }))} /></TableCell>
          </TableRow>)}</TableBody>
        </Table>}
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-64 flex-1"><Label htmlFor="rep-add" className="sr-only">Peça a adicionar</Label>
            <Select value={extraPart} onValueChange={setExtraPart}><SelectTrigger id="rep-add" className="w-full"><SelectValue placeholder="Escolha uma peça para adicionar" /></SelectTrigger>
              <SelectContent>{lookups.parts.filter((p) => !rows.some((r) => r.part_id === p.id)).map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.sku})</SelectItem>)}</SelectContent></Select></div>
          <Button type="button" variant="outline" disabled={!extraPart} onClick={addPart}><Plus aria-hidden="true" />Adicionar peça</Button>
        </div>
      </>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancelar</Button>
        <Button disabled={payload.length === 0 || confirm.isPending} onClick={() => confirm.mutate()}>{confirm.isPending ? "Criando compra..." : `Confirmar (${plural(payload.length, "peça", "peças")})`}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
