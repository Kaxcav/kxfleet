import {
  createRootRouteWithContext, createRoute, createRouter, lazyRouteComponent,
  notFound, Outlet, redirect, useParams,
} from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { Skeleton } from "ui";
import { ApiError } from "../lib/api";
import { bootstrapQueryOptions } from "../lib/auth";
import { Shell } from "./shell/shell";
import { NotFoundPage, RouteErrorPage } from "./error-pages";
import { ModuleGate } from "../features/controle/module-gate";
import type { AppSearch } from "../features/shared/search";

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
const UnidadesPage = lazyRouteComponent(() => import("../features/cadastros/unidades-page"), "UnidadesPage");
const UsuariosPage = lazyRouteComponent(() => import("../features/cadastros/usuarios-page"), "UsuariosPage");
const TemplatesPage = lazyRouteComponent(() => import("../features/cadastros/templates-page"), "TemplatesPage");
const TemplateEditorPage = lazyRouteComponent(() => import("../features/cadastros/template-editor-page"), "TemplateEditorPage");
const MarcaPage = lazyRouteComponent(() => import("../features/configuracoes/marca-page"), "MarcaPage");
const SsoPage = lazyRouteComponent(() => import("../features/configuracoes/sso-page"), "SsoPage");
const Budget2faPage = lazyRouteComponent(() => import("../features/configuracoes/budget-2fa-page"), "Budget2faPage");
const IntegracoesPage = lazyRouteComponent(() => import("../features/configuracoes/integracoes/integracoes-page"), "IntegracoesPage");
const OsSetupPage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/os-setup-page"), "OsSetupPage");
const ServiceListPage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/service-list-page"), "ServiceListPage");
const PaymentTermsPage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/payment-terms-page"), "PaymentTermsPage");
const AcquisitionSetupPage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/acquisition-setup-page"), "AcquisitionSetupPage");
const ExternalMaintenancePage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/external-maintenance-page"), "ExternalMaintenancePage");
const StockSetupPage = lazyRouteComponent(() => import("../features/configuracoes/manutencao/stock-setup-page"), "StockSetupPage");
const NotificacoesPage = lazyRouteComponent(() => import("../features/configuracoes/notificacoes-page"), "NotificacoesPage");
const RetencaoPage = lazyRouteComponent(() => import("../features/configuracoes/retencao-page"), "RetencaoPage");
const AuditoriaPage = lazyRouteComponent(() => import("../features/configuracoes/auditoria-page"), "AuditoriaPage");
const GestaoDiariaPage = lazyRouteComponent(() => import("../features/modulos/gestao-diaria-page"), "GestaoDiariaPage");
const PecasPage = lazyRouteComponent(() => import("../features/modulos/pecas-page"), "PecasPage");
const DadosOperacaoPage = lazyRouteComponent(() => import("../features/modulos/dados-operacao-page"), "DadosOperacaoPage");
const VisaoHistoricaPage = lazyRouteComponent(() => import("../features/modulos/visao-historica-page"), "VisaoHistoricaPage");
const ServicosPage = lazyRouteComponent(() => import("../features/modulos/servicos-page"), "ServicosPage");
const AlmoxarifadoPage = lazyRouteComponent(() => import("../features/modulos/almoxarifado-page"), "AlmoxarifadoPage");
const PreventivaPage = lazyRouteComponent(() => import("../features/modulos/preventiva-page"), "PreventivaPage");
const PortalDistribuidorPage = lazyRouteComponent(() => import("../features/modulos/portal-distribuidor-page"), "PortalDistribuidorPage");
const FinanceiroPage = lazyRouteComponent(() => import("../features/modulos/financeiro-page"), "FinanceiroPage");
const ControlePage = lazyRouteComponent(() => import("../features/controle/controle-page"), "ControlePage");
const IaInspecaoPage = lazyRouteComponent(() => import("../features/modulos/ia-inspecao-page"), "IaInspecaoPage");
const AquisicoesPage = lazyRouteComponent(() => import("../features/modulos/aquisicoes-page"), "AquisicoesPage");
const OrquestradorPage = lazyRouteComponent(() => import("../features/modulos/orquestrador-page"), "OrquestradorPage");
const CadastrosAvancadosPage = lazyRouteComponent(() => import("../features/modulos/cadastros-avancados-page"), "CadastrosAvancadosPage");
const ConfiguracoesPage = lazyRouteComponent(() => import("../features/configuracoes/configuracoes-page"), "ConfiguracoesPage");
const AjudaPage = lazyRouteComponent(() => import("../features/ajuda/ajuda-page"), "AjudaPage");
const ExtPortalPage = lazyRouteComponent(() => import("../features/public/ext-portal-page"), "ExtPortalPage");
const PublicFormPage = lazyRouteComponent(() => import("../features/public/form-fill/public-form-page"), "PublicFormPage");

export interface RouterContext { queryClient: QueryClient }
// AppSearch foi extraído para o módulo folha features/shared/search.ts para
// quebrar o ciclo roteador <-> features/shell (ADR-001). Reexportado aqui para
// preservar a superfície pública histórica do roteador.
export type { AppSearch } from "../features/shared/search";

function text(value: unknown): string | undefined { return typeof value === "string" && value.length > 0 ? value : undefined; }
function choice<const T extends string>(value: unknown, values: readonly T[]): T | undefined { return values.includes(value as T) ? value as T : undefined; }
const rootRoute = createRootRouteWithContext<RouterContext>()({
  validateSearch: (search: Record<string, unknown>): AppSearch => ({
    tenant: text(search.tenant), unit: text(search.unit), period: choice(search.period, ["today", "7d", "30d", "month"] as const),
    from: text(search.from), to: text(search.to), q: text(search.q), redirect: text(search.redirect), token: text(search.token), tab: text(search.tab),
    result: choice(search.result, ["approved", "approved_with_restrictions", "rejected"] as const),
    status: choice(search.status, ["open", "in_progress", "resolved", "dismissed", "active", "blocked", "maintenance", "inactive", "triggered", "acknowledged"] as const),
    severity: choice(search.severity, ["low", "medium", "high", "critical"] as const),
    vehicle_id: text(search.vehicle_id), inspector_user_id: text(search.inspector_user_id), unit_id: text(search.unit_id), nc_category_id: text(search.nc_category_id), attention: text(search.attention), tour: text(search.tour),
    formulario: text(search.formulario), origem: choice(search.origem, ["app", "link"] as const), questao: text(search.questao),
    modo: choice(search.modo, ["contains", "not_contains"] as const), texto: text(search.texto), linhas: choice(search.linhas, ["20", "50", "100"] as const),
  }),
  component: Outlet,
  errorComponent: ({ error }) => <RouteErrorPage error={error} />,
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

type LazyPage = ReturnType<typeof lazyRouteComponent>;
/** Envolve a página no portão da Central de controle, preservando o preload da rota. */
function guarded(path: string, component: LazyPage): LazyPage {
  const Page = component as unknown as (props: object) => ReactNode;
  const Guarded = (props: object) => <ModuleGate path={path}><Page {...props} /></ModuleGate>;
  return Object.assign(Guarded, { preload: component.preload }) as unknown as LazyPage;
}

function feature<const Path extends string>(path: Path, component: LazyPage) {
  return createRoute({ getParentRoute: () => protectedRoute, path, component: guarded(path, component) });
}

const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", component: LoginPage });
const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/esqueci-senha", component: ForgotPage });
function InviteRoute() { const { token } = useParams({ from: "/convite/$token" }); return <InvitePage token={token} />; }
const inviteRoute = createRoute({ getParentRoute: () => rootRoute, path: "/convite/$token", component: InviteRoute });
function ChecklistOpenExtRoute() { const { token } = useParams({ from: "/checklist/aberto/$token" }); return <PublicFormPage token={token} />; }
function OsExtRoute() { const { token } = useParams({ from: "/os-externa/$token" }); return <ExtPortalPage scope="os_external" token={token} />; }
function QuoteExtRoute() { const { token } = useParams({ from: "/cotacao-externa/$token" }); return <ExtPortalPage scope="quote_supplier" token={token} />; }
function BudgetExtRoute() { const { token } = useParams({ from: "/orcamento-aprovacao/$token" }); return <ExtPortalPage scope="budget_approval_2fa" token={token} />; }
function TimelineExtRoute() { const { token } = useParams({ from: "/timeline-publica/$token" }); return <ExtPortalPage scope="timeline_preview" token={token} />; }
const checklistOpenExtRoute = createRoute({ getParentRoute: () => rootRoute, path: "/checklist/aberto/$token", component: ChecklistOpenExtRoute });
const osExtRoute = createRoute({ getParentRoute: () => rootRoute, path: "/os-externa/$token", component: OsExtRoute });
const quoteExtRoute = createRoute({ getParentRoute: () => rootRoute, path: "/cotacao-externa/$token", component: QuoteExtRoute });
const budgetExtRoute = createRoute({ getParentRoute: () => rootRoute, path: "/orcamento-aprovacao/$token", component: BudgetExtRoute });
const timelineExtRoute = createRoute({ getParentRoute: () => rootRoute, path: "/timeline-publica/$token", component: TimelineExtRoute });
const devRoute = createRoute({ getParentRoute: () => protectedRoute, path: "/dev/ui", beforeLoad: () => { if (!import.meta.env.DEV) throw notFound(); }, component: lazyRouteComponent(() => import("../routes/dev-ui"), "DevUiPage") });
const notFoundRoute = createRoute({ getParentRoute: () => rootRoute, path: "$", component: NotFoundPage });
const hiddenRoutes = [
  createRoute({ getParentRoute: () => protectedRoute, path: "/apresentacao", beforeLoad: () => { throw notFound(); } }),
];

const featureRoutes = [
  feature("/", HojePage), feature("/indicadores", IndicadoresPage), feature("/checklists", ChecklistsPage), feature("/checklists/$id", ChecklistDetailPage),
  feature("/veiculos", VeiculosPage), feature("/veiculos/$id", VeiculoDetailPage), feature("/nao-conformidades", NcPage),
  feature("/alertas", AlertasPage), feature("/alertas/regras", AlertRulesPage),
  feature("/cadastros/unidades", UnidadesPage), feature("/cadastros/usuarios", UsuariosPage),
  feature("/cadastros/templates", TemplatesPage), feature("/cadastros/templates/$id", TemplateEditorPage),
  feature("/configuracoes", ConfiguracoesPage), feature("/ajuda", AjudaPage),
  feature("/configuracoes/marca", MarcaPage), feature("/configuracoes/sso", SsoPage), feature("/configuracoes/budget-2fa", Budget2faPage), feature("/configuracoes/notificacoes", NotificacoesPage),
  feature("/configuracoes/retencao", RetencaoPage), feature("/configuracoes/auditoria", AuditoriaPage),
  feature("/configuracoes/controle", ControlePage), feature("/brainstorming", ControlePage),
  feature("/configuracoes/integracoes", IntegracoesPage),
  feature("/configuracoes/ordem-de-servico", OsSetupPage), feature("/configuracoes/lista-de-servicos", ServiceListPage),
  feature("/configuracoes/condicoes-de-pagamento", PaymentTermsPage), feature("/configuracoes/aquisicao", AcquisitionSetupPage),
  feature("/configuracoes/manutencao-externa", ExternalMaintenancePage), feature("/configuracoes/almoxarifado", StockSetupPage),
  feature("/modulos/gestao-diaria", GestaoDiariaPage), feature("/modulos/pecas", PecasPage),
  feature("/modulos/almoxarifado", AlmoxarifadoPage),
  feature("/modulos/preventiva", PreventivaPage),
  feature("/modulos/portal-distribuidor", PortalDistribuidorPage),
  feature("/modulos/financeiro", FinanceiroPage),
  feature("/modulos/ia-inspecao", IaInspecaoPage),
  feature("/modulos/aquisicoes", AquisicoesPage),
  feature("/modulos/orquestrador", OrquestradorPage),
  feature("/modulos/cadastros-avancados", CadastrosAvancadosPage),
  feature("/modulos/dados-operacao", DadosOperacaoPage),
  feature("/modulos/visao-historica", VisaoHistoricaPage),
  feature("/modulos/servicos", ServicosPage),
];
const routeTree = rootRoute.addChildren([
  loginRoute, forgotRoute, inviteRoute,
  checklistOpenExtRoute, osExtRoute, quoteExtRoute, budgetExtRoute, timelineExtRoute,
  protectedRoute.addChildren([...featureRoutes, devRoute, ...hiddenRoutes]), notFoundRoute,
]);
export const router = createRouter({ routeTree, context: { queryClient: undefined as unknown as QueryClient }, defaultPreload: "intent", defaultPreloadStaleTime: 30_000 });
declare module "@tanstack/react-router" { interface Register { router: typeof router } }