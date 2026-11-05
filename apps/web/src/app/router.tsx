import {
  createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent,
  Link, notFound, Outlet, redirect, useParams,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { Button, EmptyState, Skeleton } from "ui";
import { CircleX } from "lucide-react";
import { ApiError } from "../lib/api";
import { bootstrapQueryOptions } from "../lib/auth";
import { Shell } from "./shell/shell";
import { UnderConstruction } from "../routes/under-construction";

const LoginPage = lazyRouteComponent(() => import("../routes/login"), "LoginPage");
const ForgotPage = lazyRouteComponent(() => import("../routes/forgot"), "ForgotPage");
const InvitePage = lazyRouteComponent(() => import("../routes/invite"), "InvitePage");
const HojePage = lazyRouteComponent(() => import("../features/hoje/hoje-page"), "HojePage");
const IndicadoresPage = lazyRouteComponent(() => import("../features/indicadores/indicadores-page"), "IndicadoresPage");
const ChecklistsPage = lazyRouteComponent(() => import("../features/checklists/checklists-page"), "ChecklistsPage");
const ChecklistDetailPage = lazyRouteComponent(() => import("../features/checklists/checklist-detail-page"), "ChecklistDetailPage");
const VeiculosPage = lazyRouteComponent(() => import("../features/veiculos/veiculos-page"), "VeiculosPage");
const VeiculoDetailPage = lazyRouteComponent(() => import("../features/veiculos/veiculo-detail-page"), "VeiculoDetailPage");
const NcPage = lazyRouteComponent(() => import("../features/nc/nc-page"), "NcPage");
const AlertasPage = lazyRouteComponent(() => import("../features/alertas/alertas-page"), "AlertasPage");
const AlertRulesPage = lazyRouteComponent(() => import("../features/alertas/alert-rules-page"), "AlertRulesPage");

export interface RouterContext { queryClient: QueryClient }
export interface AppSearch {
  tenant?: string;
  unit?: string;
  period?: "today" | "7d" | "30d" | "month";
  from?: string;
  to?: string;
  q?: string;
  redirect?: string;
  token?: string;
  tab?: string;
  result?: "approved" | "approved_with_restrictions" | "rejected";
  status?: "open" | "in_progress" | "resolved" | "dismissed" | "active" | "blocked" | "maintenance" | "inactive" | "triggered" | "acknowledged";
  severity?: "low" | "medium" | "high" | "critical";
  vehicle_id?: string;
  inspector_user_id?: string;
  unit_id?: string;
  nc_category_id?: string;
  attention?: string;
}

function text(value: unknown): string | undefined { return typeof value === "string" && value.length > 0 ? value : undefined; }
function choice<const T extends string>(value: unknown, values: readonly T[]): T | undefined { return values.includes(value as T) ? value as T : undefined; }
const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: (search: Record<string, unknown>): AppSearch => ({
    tenant: text(search.tenant), unit: text(search.unit), period: choice(search.period, ["today", "7d", "30d", "month"] as const),
    from: text(search.from), to: text(search.to), q: text(search.q), redirect: text(search.redirect), token: text(search.token), tab: text(search.tab),
    result: choice(search.result, ["approved", "approved_with_restrictions", "rejected"] as const),
    status: choice(search.status, ["open", "in_progress", "resolved", "dismissed", "active", "blocked", "maintenance", "inactive", "triggered", "acknowledged"] as const),
    severity: choice(search.severity, ["low", "medium", "high", "critical"] as const),
    vehicle_id: text(search.vehicle_id), inspector_user_id: text(search.inspector_user_id), unit_id: text(search.unit_id), nc_category_id: text(search.nc_category_id), attention: text(search.attention),
  }),
  component: Outlet,
  errorComponent: ({ error }) => <div className="mx-auto flex min-h-screen max-w-xl items-center p-6"><EmptyState icon={CircleX} title="Não foi possível abrir esta página" description={error instanceof Error ? error.message : "Ocorreu um erro inesperado."} action={<Button asChild><Link to="/">Voltar para Hoje</Link></Button>} /></div>,
  pendingComponent: () => <div className="p-6"><Skeleton className="h-64 w-full" /></div>,
});

const protectedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "_authenticated",
  beforeLoad: async ({ context, search, location }) => {
    try {
      await context.queryClient.ensureQueryData(bootstrapQueryOptions(search.tenant));
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw redirect({ to: "/login", search: { redirect: location.href }, replace: true });
      throw error;
    }
  },
  component: Shell,
});

function business<const Path extends string>(path: Path, title: string) {
  return createRoute({ getParentRoute: () => protectedRoute, path, component: () => <UnderConstruction title={title} /> });
}
function feature<const Path extends string>(path: Path, component: ReturnType<typeof lazyRouteComponent>) {
  return createRoute({ getParentRoute: () => protectedRoute, path, component });
}

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", component: LoginPage });
const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/esqueci-senha", component: ForgotPage });
function InviteRoute() { const { token } = useParams({ from: "/convite/$token" }); return <InvitePage token={token} />; }
const inviteRoute = createRoute({ getParentRoute: () => rootRoute, path: "/convite/$token", component: InviteRoute });
const devRoute = createRoute({ getParentRoute: () => protectedRoute, path: "/dev/ui", beforeLoad: () => { if (!import.meta.env.DEV) throw notFound(); }, component: lazyRouteComponent(() => import("../routes/dev-ui"), "DevUiPage") });
const notFoundRoute = createRoute({ getParentRoute: () => rootRoute, path: "$", component: () => <div className="mx-auto flex min-h-screen max-w-xl items-center p-6"><EmptyState title="Página não encontrada" description="O endereço não existe ou não está disponível neste ambiente." action={<Button asChild><Link to="/">Ir para Hoje</Link></Button>} /></div> });

const featureRoutes = [
  feature("/", HojePage), feature("/indicadores", IndicadoresPage), feature("/checklists", ChecklistsPage), feature("/checklists/$id", ChecklistDetailPage),
  feature("/veiculos", VeiculosPage), feature("/veiculos/$id", VeiculoDetailPage), feature("/nao-conformidades", NcPage),
  feature("/alertas", AlertasPage), feature("/alertas/regras", AlertRulesPage),
];
const businessRoutes = [
  business("/cadastros/unidades", "Unidades"), business("/cadastros/usuarios", "Usuários"), business("/cadastros/templates", "Templates de vistoria"), business("/cadastros/templates/$id", "Editor de template"),
  business("/configuracoes/marca", "Marca"), business("/configuracoes/notificacoes", "Notificações"), business("/configuracoes/retencao", "Retenção de dados"), business("/configuracoes/auditoria", "Auditoria"),
  business("/modulos/gestao-diaria", "Gestão diária"), business("/modulos/pecas", "Peças"), business("/modulos/almoxarifado", "Almoxarifado"), business("/modulos/dados-operacao", "Dados da operação"), business("/modulos/visao-historica", "Visão histórica"), business("/modulos/portal-distribuidor", "Portal do distribuidor"), business("/modulos/servicos", "Serviços"),
];
const routeTree = rootRoute.addChildren([loginRoute, forgotRoute, inviteRoute, protectedRoute.addChildren([...featureRoutes, ...businessRoutes, devRoute]), notFoundRoute]);
export const router = createRouter({ routeTree, context: { queryClient: undefined as unknown as QueryClient }, defaultPreload: "intent", defaultPreloadStaleTime: 30_000 });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }
