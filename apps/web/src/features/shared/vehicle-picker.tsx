/**
 * Seletor reaproveitável de ativo com busca no servidor (`GET /vehicles?q=...`).
 * Funciona com frota de qualquer tamanho, buscando por placa ou número de frota enquanto a pessoa digita.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, Search } from "lucide-react";
import { Button, Input } from "ui";
import { cn } from "cn";
import { api } from "../../lib/api";
import { unwrap, useBusinessContext, type Vehicle } from "./api";
import { friendlyError } from "./errors";
import {
  buildVehiclePickerQuery,
  formatVehiclePrimary,
  formatVehicleSecondary,
  mergeAndRankVehicles,
  nextHighlightedIndex,
  VEHICLE_PICKER_DEBOUNCE_MS,
  type VehiclePickerOption,
} from "./vehicle-picker-logic";

export interface VehiclePickerProps {
  id?: string;
  value: string;
  onChange(vehicleId: string, vehicle: Vehicle): void;
  /** Lista inicial já carregada pela tela (usada antes da primeira resposta do servidor). */
  initialVehicles?: readonly Vehicle[];
  /** Filtra ativos de uma filial específica quando informado. */
  unitId?: string;
  /** Dados mínimos do ativo já selecionado (ex.: vindo de O.S. pai) enquanto o servidor busca a ficha. */
  fallbackSelected?: VehiclePickerOption;
  /** Chamado quando o ativo pré-selecionado fora da lista inicial é carregado do servidor. */
  onVehicleResolved?(vehicle: Vehicle): void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

function useDebouncedText(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function VehiclePicker({
  id,
  value,
  onChange,
  initialVehicles = [],
  unitId,
  fallbackSelected,
  onVehicleResolved,
  placeholder = "Buscar ativo por placa ou número de frota…",
  disabled = false,
  className,
}: VehiclePickerProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = useId();
  const helpId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { tenantId } = useBusinessContext();

  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [pickedCache, setPickedCache] = useState<Vehicle | undefined>();
  const [highlighted, setHighlighted] = useState(-1);

  const debounced = useDebouncedText(text, VEHICLE_PICKER_DEBOUNCE_MS);
  const queryParams = buildVehiclePickerQuery(debounced, unitId);

  const searchQuery = useQuery({
    queryKey: ["vehicle-picker", tenantId, queryParams.unit_id ?? "", queryParams.q ?? ""],
    enabled: open && !disabled,
    queryFn: () => unwrap(api.GET("/vehicles", { params: { query: queryParams } })),
    staleTime: 30_000,
  });

  const fromLists =
    (pickedCache?.id === value ? pickedCache : undefined) ??
    initialVehicles.find((item) => item.id === value) ??
    searchQuery.data?.items.find((item) => item.id === value);

  const byIdQuery = useQuery({
    queryKey: ["vehicle-picker-item", tenantId, value],
    enabled: Boolean(value) && !fromLists,
    queryFn: () => unwrap(api.GET("/vehicles/{id}", { params: { path: { id: value } } })),
    staleTime: 60_000,
  });

  const resolvedVehicle = fromLists ?? byIdQuery.data;

  useEffect(() => {
    if (byIdQuery.data && byIdQuery.data.id === value) {
      onVehicleResolved?.(byIdQuery.data);
    }
  }, [byIdQuery.data, onVehicleResolved, value]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setText("");
        setHighlighted(-1);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const selectedOption: VehiclePickerOption | undefined =
    resolvedVehicle ?? (fallbackSelected?.id === value ? fallbackSelected : undefined);

  const options = mergeAndRankVehicles(
    searchQuery.data?.items,
    initialVehicles,
    debounced,
    resolvedVehicle,
  );

  const waiting = open && (searchQuery.isFetching || debounced !== text);

  const pickVehicle = (vehicle: Vehicle) => {
    setPickedCache(vehicle);
    setOpen(false);
    setText("");
    setHighlighted(-1);
    onChange(vehicle.id, vehicle);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlighted((current) => nextHighlightedIndex(current, options.length, "down"));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlighted((current) => nextHighlightedIndex(current, options.length, "up"));
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setText("");
      setHighlighted(-1);
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      const target =
        (highlighted >= 0 ? options[highlighted] : undefined) ??
        (options.length === 1 ? options[0] : undefined);
      if (target) pickVehicle(target);
    }
  };

  const displayValue = open ? text : selectedOption ? formatVehiclePrimary(selectedOption) : "";
  const activePlaceholder = open && selectedOption
    ? `Atual: ${formatVehiclePrimary(selectedOption)} — digite placa ou frota`
    : placeholder;

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          ref={inputRef}
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-describedby={helpId}
          aria-activedescendant={open && highlighted >= 0 && options[highlighted] ? `${listId}-${highlighted}` : undefined}
          autoComplete="off"
          autoCapitalize="characters"
          disabled={disabled}
          placeholder={activePlaceholder}
          value={displayValue}
          onFocus={() => {
            if (!disabled) {
              setOpen(true);
              setHighlighted(-1);
            }
          }}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setHighlighted(-1);
          }}
          onKeyDown={onKeyDown}
          className="pr-9 pl-9"
        />
        {waiting ? (
          <Loader2 className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={open ? "Fechar lista de ativos" : "Abrir lista de ativos"}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              if (disabled) return;
              if (open) {
                setOpen(false);
                setText("");
                setHighlighted(-1);
              } else {
                setOpen(true);
                inputRef.current?.focus();
              }
            }}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground disabled:pointer-events-none"
          >
            <ChevronsUpDown className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <p id={helpId} className="mt-1 text-xs text-muted-foreground">
        {selectedOption
          ? `Ativo escolhido: ${formatVehiclePrimary(selectedOption)}. Digite placa ou frota para buscar em toda a frota.`
          : "Digite a placa ou o número de frota para buscar no servidor."}
      </p>

      {open ? (
        <div className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg">
          {searchQuery.isError ? (
            <div role="alert" className="p-3 text-xs text-status-fail">
              {friendlyError(searchQuery.error, { fallback: "Não foi possível buscar os ativos." })}{" "}
              <Button type="button" variant="link" size="xs" onClick={() => void searchQuery.refetch()}>
                Tentar novamente
              </Button>
            </div>
          ) : waiting && options.length === 0 ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">Buscando ativos no servidor…</p>
          ) : options.length === 0 ? (
            <p role="status" className="p-3 text-xs text-muted-foreground">
              {text.trim()
                ? `Nenhum ativo encontrado para “${text.trim()}”. Confira a placa ou o número de frota.`
                : "Nenhum ativo cadastrado neste recorte."}
            </p>
          ) : (
            <ul id={listId} role="listbox" aria-label="Ativos encontrados" className="max-h-64 overflow-y-auto py-1">
              {options.map((vehicle, index) => {
                const isSelected = vehicle.id === value;
                const isHighlighted = index === highlighted;
                const secondary = formatVehicleSecondary(vehicle);
                return (
                  <li
                    key={vehicle.id}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={isSelected}
                    onPointerDown={(event) => event.preventDefault()}
                    onClick={() => pickVehicle(vehicle)}
                    onMouseEnter={() => setHighlighted(index)}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-sm",
                      (isHighlighted || isSelected) && "bg-accent text-accent-foreground",
                    )}
                  >
                    <div className="min-w-0">
                      <span className="block font-mono text-sm font-semibold tabular-nums">
                        {formatVehiclePrimary(vehicle)}
                      </span>
                      {secondary ? (
                        <span className="block truncate text-xs text-muted-foreground">{secondary}</span>
                      ) : null}
                    </div>
                    {isSelected ? <Check className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
