import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { CalendarDays, ChevronRight, MapPin, Menu, Moon, Search, Sun } from "lucide-react";
import {
  Button,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  Label,
  LiveIndicator,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "ui";
import { useAccess } from "../../lib/access-projection";
import type { Bootstrap } from "../../lib/api";
import { applyBranding } from "../../lib/branding";
import { useTheme } from "../theme";
import type { StreamStatus } from "../../lib/sse";
import { pageTitleFor } from "./navigation";
import { QUICK_SEARCH_EMPTY_TEXT, buildQuickSearchItems, filterQuickSearchItems, type QuickSearchItem } from "./quick-search";
import { filtersForPath } from "./topbar-filters";
import { NotificationBell } from "./notification-bell";
import type { AppSearch } from "../../features/shared/search";

interface TopbarProps {
  bootstrap: Bootstrap;
  search: AppSearch;
  stream: { status: StreamStatus; updatedAt: Date | null };
  onOpenMenu(): void;
}

const PERIOD_OPTIONS: readonly { value: NonNullable<AppSearch["period"]>; label: string }[] = [
  { value: "today", label: "Hoje" },
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
  { value: "month", label: "Este mês" },
];

export function Topbar({ bootstrap, search, stream, onOpenMenu }: TopbarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { modules, isAdmin } = useAccess();
  const { theme, toggleTheme } = useTheme();
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");
  const filters = filtersForPath(location.pathname);
  const quickItems = useMemo(() => buildQuickSearchItems({ modules, isAdmin }), [modules, isAdmin]);
  const matchedItems = useMemo(() => filterQuickSearchItems(quickItems, query), [quickItems, query]);
  const menuMatches = useMemo(() => matchedItems.filter((item) => item.group === "menu"), [matchedItems]);
  const subMatches = useMemo(() => matchedItems.filter((item) => item.group === "subtelas"), [matchedItems]);
  const trimmedQuery = query.trim();

  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const updateSearch = (patch: Partial<AppSearch>) => {
    void navigate({ to: ".", search: (previous: AppSearch) => ({ ...previous, ...patch }) });
  };
  const selectScreen = (item: QuickSearchItem) => {
    setCommandOpen(false);
    setQuery("");
    void navigate({
      to: item.to,
      search: (previous: AppSearch) => (item.tab ? { ...previous, tab: item.tab } : { ...previous, tab: undefined }),
    });
  };
  const runSearch = () => {
    const value = query.trim();
    if (!value) return;
    setCommandOpen(false);
    setQuery("");
    void navigate({ to: "/veiculos", search: (previous: AppSearch) => ({ ...previous, q: value }) });
  };

  const pageTitle = pageTitleFor(location.pathname);
  const showFilters = filters.unit || filters.period;

  return (
    <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/90 px-4 py-2 backdrop-blur-md md:px-6">
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-8 lg:hidden"
          onClick={onOpenMenu}
          aria-label="Abrir menu"
        >
          <Menu className="size-4" aria-hidden="true" />
        </Button>

        {bootstrap.tenants.length > 1 ? (
          <div>
            <Label htmlFor="tenant-selector" className="sr-only">
              Empresa
            </Label>
            <Select
              value={bootstrap.active_tenant.id}
              onValueChange={(tenant) => {
                const selected = bootstrap.tenants.find((item) => item.id === tenant);
                const businessQuery = (q: { queryKey: readonly unknown[] }) =>
                  !["bootstrap", "invite"].includes(String(q.queryKey[0]));
                void queryClient.cancelQueries({ predicate: businessQuery });
                queryClient.removeQueries({ predicate: businessQuery });
                applyBranding(selected?.branding, document.documentElement);
                updateSearch({ tenant, unit: undefined });
              }}
            >
              <SelectTrigger
                id="tenant-selector"
                aria-label="Trocar de empresa"
                className="h-8 border-transparent bg-transparent px-2 text-[13px] font-semibold shadow-none hover:bg-muted/60"
              >
                <SelectValue placeholder="Empresa" />
              </SelectTrigger>
              <SelectContent>
                {bootstrap.tenants.map((tenant) => (
                  <SelectItem key={tenant.id} value={tenant.id}>
                    {tenant.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : (
          <span className="text-[13px] font-semibold text-muted-foreground">
            {bootstrap.active_tenant.branding?.name ?? bootstrap.active_tenant.name}
          </span>
        )}

        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden="true" />
        <span className="text-[13px] font-semibold tracking-[-0.015em] text-foreground">
          {pageTitle}
        </span>
      </div>

      {showFilters ? (
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-muted/35 p-1" data-tour="topo-filtros">
          {filters.unit ? (
            <div>
              <Label htmlFor="unit-selector" className="sr-only">
                Filial
              </Label>
              <Select
                value={search.unit ?? "all"}
                onValueChange={(unit) => updateSearch({ unit: unit === "all" ? undefined : unit })}
              >
                <SelectTrigger
                  id="unit-selector"
                  aria-label="Selecionar filial"
                  className="h-7 max-w-44 border-0 bg-transparent px-2.5 text-xs font-medium shadow-none hover:bg-background/80"
                >
                  <MapPin className="size-3.5 text-primary" aria-hidden="true" />
                  <SelectValue placeholder="Todas as filiais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todas as filiais</SelectItem>
                  {bootstrap.units.map((unit) => (
                    <SelectItem key={unit.id} value={unit.id}>
                      {unit.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {filters.unit && filters.period ? <span className="hidden h-4 w-px bg-border sm:block" aria-hidden="true" /> : null}

          {filters.period ? (
            <div>
              <Label htmlFor="period-selector" className="sr-only">
                Período
              </Label>
              <Select
                value={search.period ?? "today"}
                onValueChange={(period) =>
                  updateSearch({ period: period as AppSearch["period"], from: undefined, to: undefined })
                }
              >
                <SelectTrigger
                  id="period-selector"
                  aria-label="Selecionar período"
                  className="h-7 border-0 bg-transparent px-2.5 text-xs font-medium shadow-none hover:bg-background/80"
                >
                  <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIOD_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          title="Atalho: Ctrl K"
          data-tour="topo-buscar"
          className="hidden h-8 items-center gap-2.5 rounded-lg border border-border/80 bg-muted/25 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground xl:inline-flex"
        >
          <Search className="size-3.5" aria-hidden="true" />
          <span>Buscar placa ou tela</span>
        </button>

        <div className="desktop-only px-0.5" data-tour="ao-vivo">
          <LiveIndicator
            updatedAt={stream.updatedAt}
            connected={stream.status === "connected"}
          />
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-lg xl:hidden"
          onClick={() => setCommandOpen(true)}
          aria-label="Buscar placa ou tela"
        >
          <Search className="size-4" aria-hidden="true" />
        </Button>
        <span data-tour="sino" className="inline-flex"><NotificationBell tenantId={bootstrap.active_tenant.id} /></span>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-lg"
          onClick={toggleTheme}
          aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
        >
          {theme === "dark" ? (
            <Sun className="size-4" aria-hidden="true" />
          ) : (
            <Moon className="size-4" aria-hidden="true" />
          )}
        </Button>
      </div>

      <CommandDialog
        open={commandOpen}
        onOpenChange={(open) => {
          setCommandOpen(open);
          if (!open) setQuery("");
        }}
        title="Buscar"
        description="Digite a placa de um veículo ou o nome de uma tela."
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter" && matchedItems.length === 0) {
              event.preventDefault();
              runSearch();
            }
          }}
          placeholder="Placa ou nome da tela"
          aria-label="Buscar placa ou tela"
        />
        <CommandList>
          <CommandEmpty>{QUICK_SEARCH_EMPTY_TEXT}</CommandEmpty>
          {menuMatches.length > 0 ? (
            <CommandGroup heading="Ir para a tela">
              {menuMatches.map((item) => (
                <CommandItem
                  key={item.id}
                  value={trimmedQuery ? `${item.searchValue} ${trimmedQuery}` : item.searchValue}
                  onSelect={() => selectScreen(item)}
                >
                  <item.icon aria-hidden="true" />
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {subMatches.length > 0 ? (
            <CommandGroup heading="Configurações e cadastros">
              {subMatches.map((item) => (
                <CommandItem
                  key={item.id}
                  value={trimmedQuery ? `${item.searchValue} ${trimmedQuery}` : item.searchValue}
                  onSelect={() => selectScreen(item)}
                >
                  <item.icon aria-hidden="true" />
                  {item.label}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </header>
  );
}
