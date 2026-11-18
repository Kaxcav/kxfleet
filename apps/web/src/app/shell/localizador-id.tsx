import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, Search } from "lucide-react";
import { Button, Input, Label } from "ui";
import { cn } from "cn";
import { api } from "../../lib/api";
import { unwrap } from "../../features/shared/api";
import { friendlyError } from "../../features/shared/errors";
import type { AppSearch } from "../../features/shared/search";
import {
  buildVehicleQuery, LOCALIZADOR_DEBOUNCE_MS, targetForEnter, toSuggestions,
} from "./localizador";

interface LocalizadorIdProps {
  tenantId: string;
  collapsed?: boolean;
  /** Chamado depois de abrir um ativo (fecha o menu no celular). */
  onNavigate?: () => void;
  /** Menu recolhido: o botão de lupa expande o menu. */
  onExpand?: () => void;
}

function useDebounced(value: string, delay: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** Busca de ativo por placa/ID com sugestões; ao escolher abre a ficha do ativo. */
export function LocalizadorId({ tenantId, collapsed = false, onNavigate, onExpand }: LocalizadorIdProps) {
  const navigate = useNavigate();
  const inputId = useId();
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(-1);
  const debounced = useDebounced(text, LOCALIZADOR_DEBOUNCE_MS);
  const request = buildVehicleQuery(debounced);
  const query = useQuery({
    queryKey: ["localizador", tenantId, request.q],
    enabled: request.enabled,
    queryFn: () => unwrap(api.GET("/vehicles", { params: { query: { q: request.q, limit: request.limit } } })),
    staleTime: 30_000,
  });
  const suggestions = query.data ? toSuggestions(query.data.items, debounced) : [];
  const waiting = request.enabled && (query.isPending || debounced !== text);
  const showPanel = open && buildVehicleQuery(text).enabled;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const openVehicle = (id: string) => {
    setOpen(false);
    setText("");
    setHighlighted(-1);
    onNavigate?.();
    void navigate({ to: "/veiculos/$id", params: { id }, search: (previous: AppSearch) => previous });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setOpen(true);
      setHighlighted((current) => Math.min(current + 1, suggestions.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlighted((current) => Math.max(current - 1, -1));
    } else if (event.key === "Escape") {
      setOpen(false);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const target = targetForEnter(suggestions, text, highlighted);
      if (target.type === "vehicle") openVehicle(target.id);
      else if (target.type === "list") {
        setOpen(false);
        onNavigate?.();
        void navigate({ to: "/veiculos", search: (previous: AppSearch) => ({ ...previous, q: target.q }) });
      }
    }
  };

  if (collapsed) {
    return (
      <div className="px-2 pb-2" data-tour="localizador-id">
        <Button variant="ghost" size="icon" className="w-full text-sidebar-foreground/80 hover:bg-sidebar-accent" onClick={onExpand} aria-label="Abrir o Localizador ID" title="Localizador ID">
          <Search className="size-4" aria-hidden="true" />
        </Button>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative px-3 pb-2" data-tour="localizador-id">
      <Label htmlFor={inputId} className="sr-only">Localizador ID</Label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-sidebar-foreground/60" aria-hidden="true" />
        <Input
          id={inputId}
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={highlighted >= 0 ? `${listId}-${highlighted}` : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="Localizador ID"
          value={text}
          onChange={(event) => { setText(event.target.value); setHighlighted(-1); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-8 border-sidebar-border bg-sidebar-accent/40 pl-8 text-[13px] text-sidebar-foreground placeholder:text-sidebar-foreground/60"
        />
        {waiting ? <Loader2 className="absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-sidebar-foreground/60" aria-hidden="true" /> : null}
      </div>
      {showPanel ? (
        <div className="absolute inset-x-3 top-full z-40 mt-1 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
          {query.isError ? (
            <p role="alert" className="p-3 text-xs text-destructive">{friendlyError(query.error)}</p>
          ) : waiting ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">Buscando…</p>
          ) : suggestions.length === 0 ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">Nenhum ativo encontrado para “{text.trim()}”. Confira a placa ou o ID.</p>
          ) : (
            <ul id={listId} role="listbox" aria-label="Ativos encontrados" className="max-h-72 overflow-y-auto py-1">
              {suggestions.map((item, index) => (
                <li
                  key={item.id}
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={index === highlighted}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => openVehicle(item.id)}
                  onMouseEnter={() => setHighlighted(index)}
                  className={cn("cursor-pointer px-3 py-2", index === highlighted && "bg-accent text-accent-foreground")}
                >
                  <span className="block font-mono text-sm font-semibold tabular-nums">{item.plate}</span>
                  <span className="block truncate text-xs text-muted-foreground">{item.subtitle}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
