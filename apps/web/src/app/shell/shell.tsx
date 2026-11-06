import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate, useSearch } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle, Button, Skeleton } from "ui";
import { WifiOff } from "lucide-react";
import { GuidedTourBanner } from "../../features/apresentacao/executive-carousel";
import { bootstrapQueryOptions } from "../../lib/auth";
import { logout, setActiveTenant } from "../../lib/api";
import { useStream } from "../../lib/sse";
import { DesktopSidebar, MobileSidebar } from "./sidebar";
import { Topbar } from "./topbar";

export function Shell() {
  const search = useSearch({ strict: false });
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const { data: bootstrap, isPending, error, refetch } = useQuery(bootstrapQueryOptions(search.tenant));
  const tenantId = bootstrap?.active_tenant.id ?? "";
  const stream = useStream(tenantId, queryClient);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);

  const doLogout = () => {
    void logout().finally(() => {
      queryClient.clear();
      setActiveTenant(undefined);
      void navigate({ to: "/login", replace: true });
    });
  };

  if (error) return <div className="p-6"><Alert variant="destructive"><AlertTitle>Não foi possível carregar o shell</AlertTitle><AlertDescription>{error.message}</AlertDescription></Alert><Button className="mt-4" onClick={() => void refetch()}>Tentar novamente</Button></div>;
  if (isPending || !bootstrap) {
    return <div className="p-6" aria-label="Carregando shell"><Skeleton className="h-16 w-full" /><div className="mt-6 grid grid-cols-4 gap-4"><Skeleton className="h-64" /><Skeleton className="col-span-3 h-64" /></div></div>;
  }

  return (
    <div className="min-h-screen bg-background">
      <a href="#conteudo" className="fixed top-2 left-2 z-50 -translate-y-20 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:translate-y-0">Ir para o conteúdo</a>
      <DesktopSidebar bootstrap={bootstrap} collapsed={collapsed} onCollapse={() => setCollapsed((value) => !value)} onLogout={doLogout} />
      <MobileSidebar bootstrap={bootstrap} open={mobileOpen} onOpenChange={setMobileOpen} onLogout={doLogout} />
      <div className={collapsed ? "lg:pl-16" : "lg:pl-60"}>
        <Topbar bootstrap={bootstrap} search={search} stream={stream} onOpenMenu={() => setMobileOpen(true)} />
        {(!online || stream.status === "reconnecting") && (
          <Alert className="rounded-none border-x-0 border-t-0" role="status">
            <WifiOff aria-hidden="true" /><AlertTitle>{online ? "Conexão ao vivo interrompida" : "Você está offline"}</AlertTitle>
            <AlertDescription>A navegação continua disponível. A reconexão e a retomada dos eventos acontecem automaticamente.</AlertDescription>
          </Alert>
        )}
        <main id="conteudo" className="mx-auto max-w-[1600px] p-4 md:p-6" tabIndex={-1}>
          <GuidedTourBanner tourStep={search.tour} />
          <div key={location.pathname} className="animate-route-enter"><Outlet /></div>
        </main>
      </div>
    </div>
  );
}
