import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle, Button, Skeleton } from "ui";
import { WifiOff } from "lucide-react";
import { cn } from "cn";
import { bootstrapQueryOptions } from "../../lib/auth";
import { logout, setActiveTenant } from "../../lib/api";
import { useEnterpriseStore } from "../../lib/enterprise-lgpd";
import { useStream } from "../../lib/sse";
import { friendlyError } from "../../features/shared/errors";
import { DesktopSidebar, MobileSidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { TrainingProvider } from "../../features/treinamento/training-provider";

export function Shell() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const { state: enterpriseState, update } = useEnterpriseStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const { data: bootstrap, isPending, error, refetch } = useQuery(
    bootstrapQueryOptions(search.tenant)
  );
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
          <AlertTitle>Não foi possível abrir o sistema</AlertTitle>
          <AlertDescription>{friendlyError(error)}</AlertDescription>
        </Alert>
        <Button className="mt-4" onClick={() => void refetch()}>
          Tentar de novo
        </Button>
      </div>
    );
  }
  if (isPending || !bootstrap) {
    return (
      <div className="p-6" aria-label="Carregando">
        <Skeleton className="h-16 w-full" />
        <div className="mt-6 grid grid-cols-4 gap-4">
          <Skeleton className="h-64" />
          <Skeleton className="col-span-3 h-64" />
        </div>
      </div>
    );
  }

  return (
    <TrainingProvider key={`${bootstrap.user.id}:${bootstrap.active_tenant.id}`} userId={bootstrap.user.id} tenantId={bootstrap.active_tenant.id}>
    <div
      className="min-h-screen bg-sidebar text-foreground transition-colors duration-200"
      data-density={enterpriseState.layout.density}
    >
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
      <MobileSidebar
        bootstrap={bootstrap}
        open={mobileOpen}
        onOpenChange={setMobileOpen}
        onLogout={doLogout}
      />

      {/* Folha flutuante com o conteúdo da tela */}
      <div
        className={cn(
          "min-h-screen transition-[padding] duration-200 lg:py-2.5 lg:pr-2.5",
          collapsed ? "lg:pl-16" : "lg:pl-60"
        )}
      >
        <div className="flex min-h-screen flex-col overflow-hidden bg-background shadow-[0_10px_36px_-10px_rgba(12,48,28,0.09)] dark:shadow-[0_12px_48px_-12px_rgba(0,0,0,0.45)] lg:min-h-[calc(100vh-1.25rem)] lg:rounded-2xl lg:border lg:border-sidebar-border">
          <Topbar
            bootstrap={bootstrap}
            search={search}
            stream={stream}
            onOpenMenu={() => setMobileOpen(true)}
          />
          {(!online || stream.status === "reconnecting") && (
            <Alert className="rounded-none border-x-0 border-t-0" role="status">
              <WifiOff aria-hidden="true" />
              <AlertTitle>
                {!online ? "Você está sem internet" : "Conexão instável"}
              </AlertTitle>
              <AlertDescription>
                {!online
                  ? "O que você vê pode estar desatualizado. Volte a conectar para atualizar."
                  : "Estamos tentando reconectar. Os números na tela podem estar atrasados."}
              </AlertDescription>
            </Alert>
          )}
          <main
            id="conteudo"
            key={location.pathname}
            className={`animate-route-enter mx-auto w-full max-w-[1600px] flex-1 ${
              enterpriseState.layout.density === "compact"
                ? "p-3 md:p-4 text-xs"
                : enterpriseState.layout.density === "comfortable"
                  ? "p-6 md:p-8 text-base"
                  : "p-5 md:p-7"
            }`}
          >
            <Outlet />
          </main>
        </div>
      </div>
    </div>
    </TrainingProvider>
  );
}
