import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Bell, CalendarDays, MapPin, Menu, Moon, Presentation, Search, Sun, ShieldCheck, Building2 } from "lucide-react";
import {
  Button, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem,
  CommandList, Label, LiveIndicator, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Badge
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
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur md:px-6">
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label="Abrir navegação"><Menu aria-hidden="true" /></Button>
      {bootstrap.tenants.length > 1 && (
        <div>
          <Label htmlFor="tenant-selector" className="sr-only">Tenant ativo</Label>
          <Select
            value={bootstrap.active_tenant.id}
            onValueChange={(tenant) => {
              const selected = bootstrap.tenants.find((item) => item.id === tenant);
              const businessQuery = (query: { queryKey: readonly unknown[] }) => !["bootstrap", "invite"].includes(String(query.queryKey[0]));
              void queryClient.cancelQueries({ predicate: businessQuery });
              queryClient.removeQueries({ predicate: businessQuery });
              applyBranding(selected?.branding, document.documentElement);
              updateSearch({ tenant, unit: undefined });
            }}
          >
            <SelectTrigger id="tenant-selector" aria-label="Selecionar tenant" className="max-w-44"><SelectValue placeholder="Tenant" /></SelectTrigger>
            <SelectContent>{bootstrap.tenants.map((tenant) => <SelectItem key={tenant.id} value={tenant.id}>{tenant.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      )}
      <div>
        <Label htmlFor="unit-selector" className="sr-only">Unidade</Label>
        <Select value={search.unit ?? "all"} onValueChange={(unit) => updateSearch({ unit: unit === "all" ? undefined : unit })}>
          <SelectTrigger id="unit-selector" aria-label="Selecionar unidade" className="max-w-44"><MapPin aria-hidden="true" /><SelectValue placeholder="Todas as unidades" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas as unidades</SelectItem>
            {bootstrap.units.map((unit) => <SelectItem key={unit.id} value={unit.id}>{unit.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="hidden lg:flex items-center gap-2 border-l pl-3 ml-1">
        <Label htmlFor="dept-selector" className="sr-only">Departamento</Label>
        <Select 
          value={entState.activeDepartmentId} 
          onValueChange={(dept) => updateEnt((prev) => ({ ...prev, activeDepartmentId: dept, activeSectorId: "all" }))}
        >
          <SelectTrigger id="dept-selector" className="max-w-44 h-9 text-xs"><Building2 className="size-3.5 mr-1" /><SelectValue placeholder="Departamento" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os Departamentos</SelectItem>
            {entState.departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select 
          value={entState.activeSectorId} 
          onValueChange={(sec) => updateEnt((prev) => ({ ...prev, activeSectorId: sec }))}
        >
          <SelectTrigger className="max-w-44 h-9 text-xs"><SelectValue placeholder="Setor Ativo" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os Setores</SelectItem>
            {entState.sectors.filter(s => entState.activeDepartmentId === "all" || s.departmentId === entState.activeDepartmentId).map(s => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="desktop-only border-l pl-3 ml-1">
        <Label htmlFor="period-selector" className="sr-only">Período</Label>
        <Select value={search.period ?? "today"} onValueChange={(period) => updateSearch({ period: period as AppSearch["period"], from: undefined, to: undefined })}>
          <SelectTrigger id="period-selector" aria-label="Selecionar período"><CalendarDays aria-hidden="true" /><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Hoje</SelectItem><SelectItem value="7d">Últimos 7 dias</SelectItem>
            <SelectItem value="30d">Últimos 30 dias</SelectItem><SelectItem value="month">Mês atual</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button variant="outline" className="hidden min-w-56 justify-start text-muted-foreground xl:flex ml-2" onClick={() => setCommandOpen(true)}>
        <Search aria-hidden="true" />Buscar placa, frota ou motorista<kbd className="ml-auto text-xs">Ctrl K</kbd>
      </Button>
      
      <div className="ml-auto flex items-center gap-2">
        <Link to="/configuracoes/auditoria" className="hidden 2xl:flex">
          <Badge variant="outline" className="gap-1.5 border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300 py-1 hover:bg-blue-500/20 cursor-pointer">
            <ShieldCheck className="size-3.5" />
            <span className="text-[11px] font-medium leading-none">SSO Office 365 / Entra ID + DLP LGPD Ativo</span>
          </Badge>
        </Link>
        <Button
          size="sm"
          variant="default"
          className="hidden sm:inline-flex"
          onClick={() => void navigate({ to: "/apresentacao", search: (previous: AppSearch) => previous })}
        >
          <Presentation className="size-4" aria-hidden="true" />
          Demo Executiva (vs. Rabbot)
        </Button>
        <div className="desktop-only mr-1"><LiveIndicator updatedAt={stream.updatedAt} connected={stream.status === "connected"} /></div>
        <Button variant="ghost" size="icon" className="xl:hidden" onClick={() => setCommandOpen(true)} aria-label="Abrir busca"><Search aria-hidden="true" /></Button>
        <Button variant="ghost" size="icon" onClick={() => void navigate({ to: "/alertas", search: (previous: AppSearch) => previous })} aria-label="Abrir alertas e notificações"><Bell aria-hidden="true" /></Button>
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}>
          {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
      </div>
      <CommandDialog open={commandOpen} onOpenChange={setCommandOpen} title="Busca e navegação" description="Busque por placa, frota ou motorista, ou navegue para uma área.">
        <CommandInput value={query} onValueChange={setQuery} onKeyDown={(event) => { if (event.key === "Enter") runSearch(); }} placeholder="Placa, frota ou motorista" aria-label="Buscar placa, frota ou motorista" />
        <CommandList>
          <CommandEmpty>Digite um termo e pressione Enter para buscar veículos.</CommandEmpty>
          <CommandGroup heading="Navegação">
            {navigation.flatMap((group) => group.items).map((item) => (
              <CommandItem key={item.to} value={`${item.label} ${item.to}`} onSelect={() => { setCommandOpen(false); void navigate({ to: item.to, search: (previous: AppSearch) => previous }); }}>
                <item.icon aria-hidden="true" />{item.label}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </CommandDialog>
    </header>
  );
}
