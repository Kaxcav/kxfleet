import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Bell,
  Building2,
  CalendarDays,
  Lock,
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

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur">
      {/* Tier 1: SADA Industrial Telemetry Micro-Bar */}
      <div className="hidden border-b border-white/[0.08] bg-[#06100B] px-4 py-1 text-[11px] text-zinc-300 md:flex md:items-center md:justify-between md:px-6">
        <div className="flex items-center gap-3 font-mono">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-400">
            <span className="size-1.5 rounded-full bg-emerald-400" />
            GRUPO SADA · CENTRAL DE TELEMETRIA E VISTORIAS (CCE)
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-zinc-400">
            POLOS: BETIM FIASA · SÃO BERNARDO · IGARAPÉ · GOIANA
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono">
          <Link
            to="/configuracoes/auditoria"
            className="inline-flex items-center gap-1.5 text-zinc-300 hover:text-emerald-300 transition-colors"
          >
            <ShieldCheck className="size-3.5 text-emerald-400" />
            <span>ENTRA ID (O365): {entState.o365Profile.email}</span>
          </Link>
          <span className="text-zinc-600">|</span>
          <Link
            to="/configuracoes/auditoria"
            className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
          >
            <Lock className="size-3" />
            <span>DLP LGPD ART. 46 · AES-256-GCM ATIVO</span>
          </Link>
        </div>
      </div>

      {/* Tier 2: Precision Operational Controls */}
      <div className="flex min-h-13 flex-wrap items-center gap-2 px-3 py-1.5 md:px-6">
        <Button
          variant="ghost"
          size="icon"
          className="lg:hidden"
          onClick={onOpenMenu}
          aria-label="Abrir navegação"
        >
          <Menu aria-hidden="true" />
        </Button>

        {bootstrap.tenants.length > 1 && (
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
                className="h-8 max-w-48 text-xs font-medium"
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
        )}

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
              className="h-8 max-w-44 text-xs"
            >
              <MapPin className="size-3.5 text-primary" aria-hidden="true" />
              <SelectValue placeholder="Todos os pátios" />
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

        <div className="hidden lg:flex items-center gap-1.5 border-l border-border pl-2.5">
          <Label htmlFor="dept-selector" className="sr-only">
            Departamento
          </Label>
          <Select
            value={entState.activeDepartmentId}
            onValueChange={(dept) =>
              updateEnt((prev) => ({ ...prev, activeDepartmentId: dept, activeSectorId: "all" }))
            }
          >
            <SelectTrigger id="dept-selector" className="h-8 max-w-44 text-xs">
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

          <Select
            value={entState.activeSectorId}
            onValueChange={(sec) => updateEnt((prev) => ({ ...prev, activeSectorId: sec }))}
          >
            <SelectTrigger className="h-8 max-w-44 text-xs">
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

        <div className="desktop-only border-l border-border pl-2.5">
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
              className="h-8 text-xs"
            >
              <CalendarDays className="size-3.5 text-muted-foreground" aria-hidden="true" />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="today">Turno de Hoje</SelectItem>
              <SelectItem value="7d">Últimos 7 dias</SelectItem>
              <SelectItem value="30d">Últimos 30 dias</SelectItem>
              <SelectItem value="month">Mês vigente</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button
          variant="outline"
          size="sm"
          className="hidden h-8 min-w-52 justify-start text-xs text-muted-foreground xl:flex"
          onClick={() => setCommandOpen(true)}
        >
          <Search className="size-3.5" aria-hidden="true" />
          <span>Placa, chassi ou motorista</span>
          <kbd className="ml-auto rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px]">
            Ctrl K
          </kbd>
        </Button>

        <div className="ml-auto flex items-center gap-1.5">
          <Button
            size="sm"
            variant="default"
            className="hidden h-8 text-xs font-semibold sm:inline-flex"
            onClick={() =>
              void navigate({ to: "/apresentacao", search: (previous: AppSearch) => previous })
            }
          >
            <Presentation className="size-3.5" aria-hidden="true" />
            <span>Dossiê SADA · KxFleet vs. Power BI</span>
          </Button>
          <div className="desktop-only px-1">
            <LiveIndicator
              updatedAt={stream.updatedAt}
              connected={stream.status === "connected"}
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 xl:hidden"
            onClick={() => setCommandOpen(true)}
            aria-label="Abrir busca"
          >
            <Search className="size-4" aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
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
            className="size-8"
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
      </div>

      <CommandDialog
        open={commandOpen}
        onOpenChange={setCommandOpen}
        title="Terminal de Comando SADA"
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
