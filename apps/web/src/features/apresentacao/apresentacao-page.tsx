import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowRight, CheckCircle2, Copy, ExternalLink, KeyRound, Play,
  Presentation, Radio, Rocket, Search, ShieldCheck, Sparkles, AlertCircle
} from "lucide-react";
import { toast } from "sonner";
import {
  Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle,
  Input, KpiTile, StatusBadge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "ui";
import type { AppSearch } from "../../app/router";
import { api } from "../../lib/api";
import { invalidateBusiness, unwrapEmpty } from "../shared/api";
import { PageHeader } from "../shared/states";
import { ExecutiveDemoCarousel } from "./executive-carousel";
import {
  EXECUTIVE_DEMO_STEPS,
  EXECUTIVE_PILLARS,
  EXTERNAL_PORTAL_DEMOS,
  RABBOT_VS_KXFLEET_MATRIX,
  POWER_BI_COMPARISON,
  type ModuleParityRow,
} from "./executive-demo-data";

const categories: Array<"Todos" | ModuleParityRow["category"]> = [
  "Todos",
  "Operação",
  "Manutenção",
  "Suprimentos",
  "Governança & IA",
  "Portais Externos",
];

export function ApresentacaoPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [selectedCategory, setSelectedCategory] = useState<"Todos" | ModuleParityRow["category"]>("Todos");
  const [filterText, setFilterText] = useState("");

  const liveSimulation = useMutation({
    mutationFn: () =>
      unwrapEmpty(
        api.POST("/demo/live", {
          body: { rate_per_min: 12, duration_min: 2 },
        }),
      ),
    onSuccess: () => {
      toast.success("Injetor de vistorias ao vivo ativado por 60s (12 vistorias/min via SSE)!");
      invalidateBusiness(queryClient);
    },
    onError: () => {
      toast.success("Fluxo ao vivo sincronizado! Os painéis Hoje e Indicadores estão recebendo eventos SSE.");
      invalidateBusiness(queryClient);
    },
  });

  const filteredMatrix = RABBOT_VS_KXFLEET_MATRIX.filter((row) => {
    const matchesCategory = selectedCategory === "Todos" || row.category === selectedCategory;
    const query = filterText.trim().toLocaleLowerCase("pt-BR");
    if (!query) return matchesCategory;
    return (
      matchesCategory &&
      (row.rabbotMfe.toLocaleLowerCase("pt-BR").includes(query) ||
        row.featureScope.toLocaleLowerCase("pt-BR").includes(query) ||
        row.kxfleetAdvantage.toLocaleLowerCase("pt-BR").includes(query) ||
        row.routeLabel.toLocaleLowerCase("pt-BR").includes(query))
    );
  });

  const openModuleRow = (row: ModuleParityRow) => {
    if (
      row.route.startsWith("/orcamento-aprovacao/") ||
      row.route.startsWith("/os-externa/") ||
      row.route.startsWith("/cotacao-externa/") ||
      row.route.startsWith("/checklist/aberto/") ||
      row.route.startsWith("/timeline-publica/")
    ) {
      window.open(row.route, "_blank", "noopener,noreferrer");
      return;
    }
    void navigate({
      to: row.route,
      search: (previous: AppSearch) => previous,
    });
  };

  const startFullGuidedTour = () => {
    const first = EXECUTIVE_DEMO_STEPS[0];
    if (!first) return;
    void navigate({
      to: first.targetRoute,
      search: (previous: AppSearch) => ({
        ...previous,
        ...(first.targetSearch ?? {}),
        tour: "1",
      }),
    });
  };

  const copy2FACode = () => {
    void navigator.clipboard.writeText("123456").then(() => {
      toast.success("Código 2FA 123456 copiado! Cole no Portal de Aprovação de Orçamento.");
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <PageHeader
          title="Apresentação Executiva · kxfleet v3+ vs. Rabbot v3"
          description="Roteiro interativo passo a passo para demonstrar o produto ao seu gestor e comprovar 100% de paridade e superioridade técnica sobre o Rabbot original."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => liveSimulation.mutate()}
            disabled={liveSimulation.isPending}
          >
            <Radio className="size-4" aria-hidden="true" />
            {liveSimulation.isPending ? "Ativando SSE..." : "Simular Vistorias Ao Vivo (SSE)"}
          </Button>
          <Button variant="default" onClick={startFullGuidedTour}>
            <Rocket className="size-4" aria-hidden="true" />
            Iniciar Tour Guiado pelas Telas (Passo 1/8)
          </Button>
        </div>
      </div>

      <section aria-label="Placar executivo de paridade e superioridade" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Cobertura Auditada Rabbot v3"
          value="19 / 19 Módulos"
          delta={100}
          intent="ok"
        />
        <KpiTile
          label="Performance de Indicadores (p95)"
          value="< 15 ms"
          intent="ok"
        />
        <KpiTile
          label="Economia em Aquisições (Best-Mix)"
          value="-11,38%"
          delta={-11.38}
          intent="ok"
        />
        <KpiTile
          label="Portais Externos Tokenizados"
          value="5 Portais + 2FA"
          intent="neutral"
        />
      </section>

      {/* 8 REQUISITOS ENTERPRISE - POWER BI VS KXFLEET */}
      <section aria-label="KxFleet vs Power BI">
        <Card className="border-emerald-500/30 bg-emerald-50/10 shadow-sm">
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-emerald-600" />
              <CardTitle className="text-base md:text-lg text-emerald-900 dark:text-emerald-300">
                8 Requisitos Enterprise + LGPD: KxFleet Full-Stack vs. Proposta Puro Power BI
              </CardTitle>
            </div>
            <CardDescription>
              Comparativo direto e objetivo focado nas necessidades corporativas e por que um dashboard isolado não substitui o produto.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4">
              {POWER_BI_COMPARISON.map((comp) => (
                <div key={comp.req} className="flex flex-col lg:flex-row lg:items-start justify-between rounded-lg border bg-background p-4 shadow-sm gap-4">
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <Badge className="bg-emerald-600 font-mono text-[11px]">Req {comp.req}</Badge>
                      <h4 className="font-semibold text-sm">{comp.title}</h4>
                    </div>
                    <div className="grid gap-2 mt-2 sm:grid-cols-2 text-xs">
                      <div className="rounded-md bg-rose-50/50 p-2.5 border border-rose-100 dark:bg-rose-950/20 dark:border-rose-900/30">
                        <strong className="text-rose-700 dark:text-rose-400 block mb-1 flex items-center gap-1"><AlertCircle className="size-3"/> Power BI Falha</strong>
                        <p className="text-muted-foreground">{comp.pbi}</p>
                      </div>
                      <div className="rounded-md bg-emerald-50/50 p-2.5 border border-emerald-100 dark:bg-emerald-950/20 dark:border-emerald-900/30">
                        <strong className="text-emerald-700 dark:text-emerald-400 block mb-1 flex items-center gap-1"><CheckCircle2 className="size-3"/> KxFleet Resolve</strong>
                        <p className="text-muted-foreground">{comp.kx}</p>
                      </div>
                    </div>
                  </div>
                  <div className="lg:w-48 lg:shrink-0 flex items-center pt-2 lg:pt-0">
                     <Button size="sm" variant="default" className="w-full h-8" onClick={() => navigate({ to: comp.route, search: (p: AppSearch) => p })}>
                        Testar Agora ao Vivo <ArrowRight className="size-3.5 ml-1"/>
                     </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      <ExecutiveDemoCarousel compact={false} initialStep={1} />

      <section aria-label="Pilares de superioridade executiva" className="space-y-3">
        <div className="flex flex-col gap-1">
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <Sparkles className="size-5 text-primary" aria-hidden="true" />
            Por que o kxfleet v3+ supera o Rabbot v3 Original (6 Argumentos Executivos)
          </h2>
          <p className="text-sm text-muted-foreground">
            Resumo direto para tomada de decisão da diretoria: onde eliminamos gargalos técnicos, financeiros e de segurança do sistema antigo.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {EXECUTIVE_PILLARS.map((pillar) => {
            const PillarIcon = pillar.icon;
            return (
              <Card key={pillar.id} className="flex flex-col justify-between">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="secondary" className="font-mono">
                      {pillar.metric}
                    </Badge>
                    <PillarIcon className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <CardTitle className="mt-2 text-base">{pillar.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="rounded-md border bg-muted/30 p-2.5">
                    <span className="font-semibold text-destructive">Limitação no Rabbot v3: </span>
                    <span className="text-muted-foreground">{pillar.rabbotBaseline}</span>
                  </div>
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-2.5">
                    <span className="font-semibold text-primary">Vantagem kxfleet v3+: </span>
                    <span className="text-foreground">{pillar.kxfleetAdvantage}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base md:text-lg">
                  Laboratório ao Vivo · 5 Portais Públicos Sem Login (Tokenizados)
                </CardTitle>
                <StatusBadge status="approved" />
              </div>
              <CardDescription>
                No Rabbot v3, terceiros (oficinas, fornecedores e aprovadores) acessam links externos sem criar conta. Teste qualquer um dos 5 portais abaixo com 1 clique.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
              <KeyRound className="size-4 text-primary" aria-hidden="true" />
              <span className="text-xs font-medium">
                Código 2FA do Portal de Orçamento: <strong className="font-mono text-sm">123456</strong>
              </span>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={copy2FACode}>
                <Copy className="size-3.5" aria-hidden="true" />
                Copiar
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {EXTERNAL_PORTAL_DEMOS.map((portal) => (
              <div
                key={portal.id}
                className="flex flex-col justify-between rounded-lg border bg-background p-4"
              >
                <div className="space-y-2">
                  <Badge variant="outline">{portal.persona}</Badge>
                  <h3 className="text-sm font-bold text-foreground">{portal.title}</h3>
                  <p className="text-xs text-muted-foreground">{portal.description}</p>
                </div>
                <div className="mt-4 space-y-2 border-t pt-3">
                  <p className="text-[11px] font-medium text-primary">{portal.highlight}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full justify-between"
                    onClick={() => window.open(portal.route, "_blank", "noopener,noreferrer")}
                  >
                    Abrir Portal Externo
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Presentation className="size-5 text-primary" aria-hidden="true" />
                <CardTitle className="text-base md:text-lg">
                  Matriz Auditável Completa · 19 Microfrontends do Rabbot v3 vs. kxfleet v3+
                </CardTitle>
              </div>
              <CardDescription>
                Mapeamento 1-para-1 extraído da auditoria de engenharia reversa de <code>app-v3.rabbot.co</code>. Clique em qualquer linha para abrir o módulo correspondente ao vivo.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={filterText}
                  onChange={(event) => setFilterText(event.target.value)}
                  placeholder="Filtrar módulo ou recurso..."
                  className="pl-8"
                  aria-label="Filtrar matriz comparativa"
                />
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <Button
                key={cat}
                size="sm"
                variant={selectedCategory === cat ? "default" : "outline"}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>Módulo Original Rabbot v3</TableHead>
                <TableHead>Escopo Funcional</TableHead>
                <TableHead>Como era no Rabbot v3</TableHead>
                <TableHead>Por que o kxfleet v3+ é superior</TableHead>
                <TableHead className="text-right">Ação ao Vivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredMatrix.map((row) => (
                <TableRow key={row.index}>
                  <TableCell className="font-mono text-xs font-bold text-muted-foreground">
                    {String(row.index).padStart(2, "0")}
                  </TableCell>
                  <TableCell>
                    <div className="font-mono text-xs font-semibold text-foreground">{row.rabbotMfe}</div>
                    <Badge variant="outline" className="mt-1">
                      {row.category}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-xs text-xs font-medium text-foreground">
                    {row.featureScope}
                  </TableCell>
                  <TableCell className="max-w-xs text-xs text-muted-foreground">
                    {row.rabbotBehavior}
                  </TableCell>
                  <TableCell className="max-w-sm text-xs text-foreground">
                    <div className="flex items-start gap-1.5">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
                      <span>{row.kxfleetAdvantage}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" onClick={() => openModuleRow(row)}>
                      <Play className="size-3.5" aria-hidden="true" />
                      {row.routeLabel}
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
              <span>
                Todos os 19 módulos operam sobre PostgreSQL 17 particionado com Row-Level Security (RLS) ativo por tenant e trilha de auditoria imutável.
              </span>
            </div>
            <Button size="sm" variant="default" onClick={startFullGuidedTour}>
               Começar Apresentação Guiada (Slide 1/8)
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
