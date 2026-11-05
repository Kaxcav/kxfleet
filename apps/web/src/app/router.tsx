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
}

function text(value: unknown): string | undefined { return typeof value === "string" && value.length > 0 ? value : undefined; }
const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: (search: Record<string, unknown>): AppSearch => {
    const period = ["today", "7d", "30d", "month"].includes(String(search.period)) ? search.period as AppSearch["period"] : undefined;
    return { tenant: text(search.tenant), unit: text(search.unit), period, from: text(search.from), to: text(search.to), q: text(search.q), redirect: text(search.redirect), token: text(search.token) };
  },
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

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", component: LoginPage });
const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/esqueci-senha", component: ForgotPage });
function InviteRoute() { const { token } = useParams({ from: "/convite/$token" }); return <InvitePage token={token} />; }
const inviteRoute = createRoute({ getParentRoute: () => rootRoute, path: "/convite/$token", component: InviteRoute });
const devRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/dev/ui",
  beforeLoad: () => { if (!import.meta.env.DEV) throw notFound(); },
  component: lazyRouteComponent(() => import("../routes/dev-ui"), "DevUiPage"),
});
const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  component: () => <div className="mx-auto flex min-h-screen max-w-xl items-center p-6"><EmptyState title="Página não encontrada" description="O endereço não existe ou não está disponível neste ambiente." action={<Button asChild><Link to="/">Ir para Hoje</Link></Button>} /></div>,
});

const businessRoutes = [
  business("/", "Hoje"),
  business("/indicadores", "Indicadores"),
  business("/checklists", "Vistorias"),
  business("/checklists/$id", "Detalhe da vistoria"),
  business("/veiculos", "Veículos"),
  business("/veiculos/$id", "Detalhe do veículo"),
  business("/nao-conformidades", "Não conformidades"),
  business("/alertas", "Alertas"),
  business("/alertas/regras", "Regras de alertas"),
  business("/cadastros/unidades", "Unidades"),
  business("/cadastros/usuarios", "Usuários"),
  business("/cadastros/templates", "Templates de vistoria"),
  business("/cadastros/templates/$id", "Editor de template"),
  business("/configuracoes/marca", "Marca"),
  business("/configuracoes/notificacoes", "Notificações"),
  business("/configuracoes/retencao", "Retenção de dados"),
  business("/configuracoes/auditoria", "Auditoria"),
  business("/modulos/gestao-diaria", "Gestão diária"),
  business("/modulos/pecas", "Peças"),
  business("/modulos/almoxarifado", "Almoxarifado"),
  business("/modulos/dados-operacao", "Dados da operação"),
  business("/modulos/visao-historica", "Visão histórica"),
  business("/modulos/portal-distribuidor", "Portal do distribuidor"),
  business("/modulos/servicos", "Serviços"),
];

const routeTree = rootRoute.addChildren([
  loginRoute, forgotRoute, inviteRoute,
  protectedRoute.addChildren([...businessRoutes, devRoute]),
  notFoundRoute,
]);

export const router = createRouter({ routeTree, context: { queryClient: undefined as unknown as QueryClient }, defaultPreload: "intent", defaultPreloadStaleTime: 30_000 });

declare module "@tanstack/react-router" { interface Register { router: typeof router } }
