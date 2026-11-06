import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Skeleton } from "ui";
import { Building2, Lock, Network, ShieldCheck, WifiOff } from "lucide-react";
import { GuidedTourBanner } from "../../features/apresentacao/executive-carousel";
import { bootstrapQueryOptions } from "../../lib/auth";
import { logout, setActiveTenant } from "../../lib/api";
import { useEnterpriseStore } from "../../lib/enterprise-lgpd";
import { useStream } from "../../lib/sse";
import { DesktopSidebar, MobileSidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function Shell() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { state: enterpriseState, update } = useEnterpriseStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const { data: bootstrap, isPending, error, refetch } = useQuery(bootstrapQueryOptions(search.tenant));
  const tenantId = bootstrap?.active_tenant.id ?? "";
  const stream = useStream(tenantId, queryClient);

  const collapsed =
    enterpriseState.layout.sidebarStyle === "compact" ||
    enterpriseState.layout.sidebarStyle === "floating";

  useEffect(() => {
    const onStatus = () => setOnline(navigator.onLine);
    window.addEventListener("online", onStatus);
    window.addEventListener("offline", onStatus);
    return () => {
      window.removeEventListener("online", onStatus);
      window.removeEventListener("offline", onStatus);
    };
  }, []);

  const doLogout = () => {
    void logout().finally(() => {
      queryClient.clear();
      setActiveTenant(undefined);
      void navigate({ to: "/login", replace: true });
    });
  };

  if (error) {
    return (
      <div className="p-6">
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar o shell</AlertTitle>
          <AlertDescription>{error.message}</AlertDescription>
        </Alert>
        <Button className="mt-4" onClick={() => void refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  }
  if (isPending || !bootstrap) {
    return (
      <div className="p-6" aria-label="Carregando shell">
        <Skeleton className="h-16 w-full" />
        <div className="mt-6 grid grid-cols-4 gap-4">
          <Skeleton className="h-64" />
          <Skeleton className="col-span-3 h-64" />
        </div>
      </div>
    );
  }

  const activeCompany = enterpriseState.companies[0];

  return (
    <div className="min-h-screen bg-background" data-density={enterpriseState.layout.density}>
      <a
        href="#conteudo"
        className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:translate-y-0"
      >
        Ir para o conteúdo
      </a>
      <DesktopSidebar
        bootstrap={bootstrap}
        collapsed={collapsed}
        onCollapse={() =>
          update((prev) => ({
            ...prev,
            layout: {
              ...prev.layout,
              sidebarStyle: collapsed ? "expanded" : "compact",
            },
          }))
        }
        onLogout={doLogout}
      />
      <MobileSidebar bootstrap={bootstrap} open={mobileOpen} onOpenChange={setMobileOpen} onLogout={doLogout} />
      <div className={collapsed ? "lg:pl-16" : "lg:pl-60"}>
        <Topbar bootstrap={bootstrap} search={search} stream={stream} onOpenMenu={() => setMobileOpen(true)} />
        <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/35 px-4 py-1.5 text-[11px] text-muted-foreground md:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Building2 className="size-3.5 text-primary" />
              {activeCompany
                ? `${activeCompany.tradeName} • ${bootstrap.active_tenant.name} (${activeCompany.cnpj})`
                : bootstrap.active_tenant.name}
            </span>
            <span>•</span>
            <Badge variant="outline" className="h-5 gap-1 text-[10px]">
              <Network className="size-3 text-sky-600" />
              SSO O365 / Entra ID: {enterpriseState.o365Profile.email}
            </Badge>
            <Badge
              variant="outline"
              className="h-5 gap-1 border-emerald-500/40 bg-emerald-500/10 text-[10px] text-emerald-700 dark:text-emerald-300"
            >
              <ShieldCheck className="size-3" />
              DLP LGPD Ativo ({enterpriseState.confidentialVault.length} campos sigilosos AES-256-GCM protegidos)
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void navigate({ to: "/orquestrador", search: (prev) => prev })}
              className="font-medium text-primary hover:underline"
            >
              Fluxo Conectável ({enterpriseState.checklistFlows.nodes.length} nós)
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => void navigate({ to: "/indicadores", search: (prev) => prev })}
              className="font-medium text-primary hover:underline"
            >
              BI Inteligente ({enterpriseState.customBiWidgets.length} widgets)
            </button>
            <span>•</span>
            <button
              type="button"
              onClick={() => void navigate({ to: "/configuracoes/auditoria", search: (prev) => prev })}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <Lock className="size-3" />
              Testes de Segurança (10/10)
            </button>
          </div>
        </div>
        {(!online || stream.status === "reconnecting") && (
          <Alert className="rounded-none border-x-0 border-t-0" role="status">
            <WifiOff aria-hidden="true" />
            <AlertTitle>{online ? "Conexão ao vivo interrompida" : "Você está offline"}</AlertTitle>
            <AlertDescription>
              A navegação continua disponível. A reconexão e a retomada dos eventos acontecem automaticamente.
            </AlertDescription>
          </Alert>
        )}
        <main
          id="conteudo"
          className={`mx-auto max-w-[1600px] ${
            enterpriseState.layout.density === "compact"
              ? "p-2.5 md:p-4"
              : enterpriseState.layout.density === "comfortable"
                ? "p-5 md:p-8"
                : "p-4 md:p-6"
          }`}
          tabIndex={-1}
        >
          <GuidedTourBanner tourStep={search.tour} />
          <div key={location.pathname} className="animate-route-enter">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
