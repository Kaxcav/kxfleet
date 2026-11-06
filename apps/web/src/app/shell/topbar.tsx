import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Building2,
  CalendarDays,
  ChevronRight,
  MapPin,
  Menu,
  Moon,
  Presentation,
  Search,
  ShieldCheck,
  Sun,
} from "lucide-react";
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
import type { Bootstrap } from "../../lib/api";
import { applyBranding } from "../../lib/branding";
import { useTheme } from "../theme";
import type { StreamStatus } from "../../lib/sse";
import { navigation } from "./navigation";
import type { AppSearch } from "../router";
import { useEnterpriseStore } from "../../lib/enterprise-lgpd";

interface TopbarProps {
  bootstrap: Bootstrap;
  search: AppSearch;
  stream: { status: StreamStatus; updatedAt: Date | null };
  onOpenMenu(): void;
}

export function Topbar({ bootstrap, search, stream, onOpenMenu }: TopbarProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const [commandOpen, setCommandOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { state: entState, update: updateEnt } = useEnterpriseStore();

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
  const runSearch = () => {
    const value = query.trim();
    if (!value) return;
    setCommandOpen(false);
    void navigate({ to: "/veiculos", search: (previous: AppSearch) => ({ ...previous, q: value }) });
  };

  const allNavItems = navigation.flatMap((g) => g.items);
  const currentNav =
    allNavItems.find((item) =>
      item.to === "/" ? location.pathname === "/" : location.pathname.startsWith(item.to)
    ) ?? { label: "Operação" };

  return (
    <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-background/90 px-4 py-2 backdrop-blur-md md:px-6">
      {/* Left: Contextual Breadcrumb & Tenant Switcher */}
      <div className="flex items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className="size-8 lg:hidden"
          onClick={onOpenMenu}
          aria-label="Abrir navegação"
        >
          <Menu className="size-4" aria-hidden="true" />
        </Button>

        {bootstrap.tenants.length > 1 ? (
          <div>
            <Label htmlFor="tenant-selector" className="sr-only">
              Empresa SADA ativa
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
                aria-label="Selecionar tenant"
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
            SADA Transportes
          </span>
        )}

        <ChevronRight className="size-3.5 text-muted-foreground/60" aria-hidden="true" />
        <span className="text-[13px] font-semibold tracking-[-0.015em] text-foreground">
          {currentNav.label}
        </span>
      </div>

      {/* Center: Unified Segmented Filter Bar (Linear / Attio Style) */}
      <div className="flex flex-wrap items-center gap-1 rounded-xl border border-border/80 bg-muted/35 p-1">
        <div>
          <Label htmlFor="unit-selector" className="sr-only">
            Unidade Operacional
          </Label>
          <Select
            value={search.unit ?? "all"}
            onValueChange={(unit) => updateSearch({ unit: unit === "all" ? undefined : unit })}
          >
            <SelectTrigger
              id="unit-selector"
              aria-label="Selecionar unidade"
              className="h-7 max-w-40 border-0 bg-transparent px-2.5 text-xs font-medium shadow-none hover:bg-background/80"
            >
              <MapPin className="size-3.5 text-primary" aria-hidden="true" />
              <SelectValue placeholder="Todos os polos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os polos SADA</SelectItem>
              {bootstrap.units.map((unit) => (
                <SelectItem key={unit.id} value={unit.id}>
                  {unit.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <span className="hidden h-4 w-px bg-border lg:block" />

        <div className="hidden lg:flex items-center gap-1">
          <Label htmlFor="dept-selector" className="sr-only">
            Departamento
          </Label>
          <Select
            value={entState.activeDepartmentId}
            onValueChange={(dept) =>
              updateEnt((prev) => ({ ...prev, activeDepartmentId: dept, activeSectorId: "all" }))
            }
          >
            <SelectTrigger
              id="dept-selector"
              className="h-7 max-w-40 border-0 bg-transparent px-2.5 text-xs font-medium shadow-none hover:bg-background/80"
            >
              <Building2 className="mr-1 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="Departamento" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Departamentos</SelectItem>
              {entState.departments.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <span className="h-4 w-px bg-border" />

          <Select
            value={entState.activeSectorId}
            onValueChange={(sec) => updateEnt((prev) => ({ ...prev, activeSectorId: sec }))}
          >
            <SelectTrigger className="h-7 max-w-38 border-0 bg-transparent px-2.5 text-xs font-medium shadow-none hover:bg-background/80">
              <SelectValue placeholder="Setor Ativo" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Setores</SelectItem>
              {entState.sectors
                .filter(
                  (s) =>
                    entState.activeDepartmentId === "all" ||
                    s.departmentId === entState.activeDepartmentId
                )
                .map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>

        <span className="desktop-only h-4 w-px bg-border" />

        <div className="desktop-only">
          <Label htmlFor="period-selector" className="sr-only">
            Período
          </Label>
          <Select
            value={search.period ?? "today"}
            onValueChange={(period) =>
              updateSearch({
                period: period as AppSearch["period"],
                from: undefined,
                to: undefined,
              })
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
              <SelectItem value="today">Hoje</SelectItem>
              <SelectItem value="7d">Últimos 7 dias</SelectItem>
              <SelectItem value="30d">Últimos 30 dias</SelectItem>
              <SelectItem value="month">Mês vigente</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Right: Spotlight Search, Governance Status & Executive Pitch */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setCommandOpen(true)}
          className="hidden h-8 items-center gap-2.5 rounded-lg border border-border/80 bg-muted/25 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground xl:inline-flex"
        >
          <Search className="size-3.5" aria-hidden="true" />
          <span>Buscar frota ou módulo</span>
          <kbd className="rounded bg-background px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground shadow-2xs border border-border/60">
            Ctrl K
          </kbd>
        </button>

        <Link
          to="/configuracoes/auditoria"
          className="hidden items-center gap-1.5 rounded-lg border border-emerald-500/25 bg-emerald-500/[0.06] px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/12 dark:text-emerald-300 2xl:inline-flex"
          title="Autenticação Microsoft 365 e Proteção DLP LGPD Ativas"
        >
          <ShieldCheck className="size-3.5 text-primary" />
          <span>O365 · LGPD Ativo</span>
        </Link>

        <Button
          size="sm"
          variant="default"
          className="hidden h-8 rounded-lg px-3 text-xs font-semibold shadow-xs sm:inline-flex"
          onClick={() =>
            void navigate({ to: "/apresentacao", search: (previous: AppSearch) => previous })
          }
        >
          <Presentation className="size-3.5" aria-hidden="true" />
          <span>Dossiê SADA</span>
        </Button>

        <div className="desktop-only px-0.5">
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
          aria-label="Abrir busca"
        >
          <Search className="size-4" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 rounded-lg"
          onClick={() =>
            void navigate({ to: "/alertas", search: (previous: AppSearch) => previous })
          }
          aria-label="Abrir alertas e notificações"
        >
          <Bell className="size-4" aria-hidden="true" />
        </Button>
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
        onOpenChange={setCommandOpen}
        title="Navegação Rápida SADA"
        description="Busque por placa cegonheira, chassi ou operador, ou salte para qualquer módulo."
      >
        <CommandInput
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === "Enter") runSearch();
          }}
          placeholder="Placa, frota ou motorista"
          aria-label="Buscar placa, frota ou motorista"
        />
        <CommandList>
          <CommandEmpty>Pressione Enter para localizar veículos na frota SADA.</CommandEmpty>
          <CommandGroup heading="Módulos Operacionais SADA">
            {navigation
              .flatMap((group) => group.items)
              .map((item) => (
                <CommandItem
                  key={item.to}
                  value={`${item.label} ${item.to}`}
                  onSelect={() => {
                    setCommandOpen(false);
                    void navigate({ to: item.to, search: (previous: AppSearch) => previous });
                  }}
                >
                  <item.icon aria-hidden="true" />
                  {item.label}
                </CommandItem>
              ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </header>
  );
}
