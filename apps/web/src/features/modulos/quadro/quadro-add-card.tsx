/** "Adicionar card": busca um ativo que ainda não está neste processo e inclui o cartão de ativo na primeira etapa. */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Label } from "ui";
import { boardsApi, type AssetOption } from "../../../lib/ops/boards-api";
import { notify } from "../../shared/notify";
import { useDebouncedValue } from "../os/os-data";
import { osErrorMessage } from "../os/os-logic";
import type { QuadroActions } from "./quadro-data";
import { ADD_CARD_EMPTY_MESSAGE, ADD_CARD_SUCCESS_MESSAGE } from "./quadro-logic";

export const ASSET_SEARCH_MIN = 2;

export function AddCardDialog({
  open,
  onOpenChange,
  boardId,
  firstStageName,
  actions,
  tenantId,
}: {
  open: boolean;
  onOpenChange(open: boolean): void;
  boardId: string;
  firstStageName: string;
  actions: QuadroActions;
  tenantId: string;
}) {
  const [text, setText] = useState("");
  const [selected, setSelected] = useState<AssetOption | null>(null);
  const term = useDebouncedValue(text.trim(), 350);
  const enabled = open && term.length >= ASSET_SEARCH_MIN;
  const search = useQuery({
    queryKey: ["ops-boards-assets", tenantId, boardId, term],
    enabled,
    queryFn: () => boardsApi.searchAssets(term, boardId),
    staleTime: 10_000,
  });
  const close = (next: boolean) => { if (!next) { setText(""); setSelected(null); } onOpenChange(next); };
  const typing = text.trim() !== term;
  const items = search.data?.items ?? [];
  const confirm = () => {
    if (!selected) return;
    actions.createCard.mutate(selected.id, { onSuccess: () => { notify.success(ADD_CARD_SUCCESS_MESSAGE); close(false); } });
  };
  return <Dialog open={open} onOpenChange={close}>
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>Adicionar card</DialogTitle>
        <DialogDescription>Procure o ativo pela placa, modelo, número de frota ou chassi.</DialogDescription>
      </DialogHeader>
      <div>
        <Label htmlFor="asset-search">Modelo ou ID do ativo (placa, chassi)</Label>
        <Input id="asset-search" className="mt-2" autoComplete="off" value={text} onChange={(event) => { setText(event.target.value); setSelected(null); }} aria-describedby="asset-search-help" />
        <p id="asset-search-help" className="mt-1 text-xs text-muted-foreground">Digite pelo menos {ASSET_SEARCH_MIN} caracteres.</p>
      </div>
      <div aria-live="polite" className="min-h-16">
        {enabled && (search.isFetching || typing) ? <p className="text-sm text-muted-foreground" role="status">Buscando...</p> : null}
        {enabled && search.error && !typing ? <p className="text-sm text-status-fail" role="alert">{osErrorMessage(search.error, "Não foi possível buscar os ativos.")} <Button variant="link" className="h-auto p-0" onClick={() => void search.refetch()}>Tentar novamente</Button></p> : null}
        {enabled && !typing && !search.isFetching && !search.error && items.length === 0 ? <p className="text-sm text-muted-foreground">{ADD_CARD_EMPTY_MESSAGE}</p> : null}
        {items.length > 0 && !typing ? <ul className="max-h-60 space-y-1 overflow-y-auto" aria-label="Ativos encontrados">
          {items.map((asset) => <li key={asset.id}>
            <button type="button" aria-pressed={selected?.id === asset.id} onClick={() => setSelected(asset)} className={`w-full rounded-md border p-2 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${selected?.id === asset.id ? "border-primary bg-accent" : "hover:bg-accent/50"}`}>
              <span className="font-mono font-medium">{asset.plate}</span> <span>{asset.description}</span>
              {asset.unit_name ? <span className="block text-xs text-muted-foreground">{asset.unit_name}</span> : null}
            </button>
          </li>)}
        </ul> : null}
      </div>
      <p className="text-sm">O ativo será incluído na etapa <strong>{firstStageName}</strong>.</p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => close(false)}>Cancelar</Button>
        <Button type="button" disabled={!selected || actions.createCard.isPending} onClick={confirm}>Adicionar card</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
