import { useEffect, useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Button, Input, Label } from "ui";
import { api } from "../../../lib/api";
import { unwrap, useBusinessContext, type Vehicle } from "../../shared/api";
import { friendlyError } from "../../shared/errors";

interface Props {
  selected: Vehicle | undefined;
  onSelect(vehicle: Vehicle | undefined): void;
  invalid?: boolean;
  describedBy?: string;
}

const MIN_CHARS = 2;

/** Placa digitada com hífen ou espaço ("abc-1d23") vira "ABC1D23". */
export function normalizePlateQuery(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, "").toUpperCase();
}

/** Busca de ativo por placa (obrigatória para gerar o link). */
export function VehiclePicker({ selected, onSelect, invalid, describedBy }: Props) {
  const inputId = useId();
  const { tenantId } = useBusinessContext();
  const [text, setText] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(normalizePlateQuery(text)), 250);
    return () => window.clearTimeout(timer);
  }, [text]);
  const enabled = debounced.length >= MIN_CHARS && !selected;
  const query = useQuery({
    queryKey: ["form-link-vehicles", tenantId, debounced],
    enabled,
    queryFn: () => unwrap(api.GET("/vehicles", { params: { query: { q: debounced, limit: 8 } } })),
    staleTime: 30_000,
  });

  if (selected) {
    return <div className="mt-2 flex items-center justify-between gap-3 rounded-md border bg-muted/30 p-3">
      <div><p className="font-mono text-base font-semibold">{selected.plate}</p>
        <p className="text-sm text-muted-foreground">{[selected.brand, selected.model].filter(Boolean).join(" ") || "Sem marca e modelo informados"}</p></div>
      <Button type="button" variant="outline" size="sm" onClick={() => { onSelect(undefined); setText(""); }}>Trocar ativo</Button>
    </div>;
  }
  return <div>
    <Label htmlFor={inputId}>Ativo (placa)</Label>
    <div className="relative mt-2">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input id={inputId} className="pl-9" placeholder="Digite a placa" autoComplete="off" value={text} aria-invalid={invalid || undefined} aria-describedby={describedBy} onChange={(event) => setText(event.target.value)} />
    </div>
    {enabled && query.isPending ? <p role="status" className="mt-2 text-sm text-muted-foreground">Procurando…</p> : null}
    {query.error ? <p role="alert" className="mt-2 text-sm text-destructive">{friendlyError(query.error, { fallback: "Não foi possível buscar os ativos." })}</p> : null}
    {enabled && query.data && query.data.items.length === 0 ? <p role="status" className="mt-2 text-sm text-muted-foreground">Nenhum ativo encontrado com essa placa.</p> : null}
    {enabled && query.data && query.data.items.length > 0 ? <ul className="mt-2 max-h-48 divide-y overflow-y-auto rounded-md border" aria-label="Ativos encontrados">
      {query.data.items.map((vehicle) => <li key={vehicle.id}>
        <button type="button" className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" onClick={() => onSelect(vehicle)}>
          <span className="font-mono font-semibold">{vehicle.plate}</span>
          <span className="truncate text-sm text-muted-foreground">{[vehicle.brand, vehicle.model].filter(Boolean).join(" ")}</span>
        </button>
      </li>)}
    </ul> : null}
  </div>;
}
