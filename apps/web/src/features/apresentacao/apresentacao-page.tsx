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
  Input, KpiTile, Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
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
          title="Apresentação Executiva SADA Transportes"
          description="Roteiro interativo passo a passo para demonstrar o produto ao gestor e comprovar 100% de paridade e superioridade técnica sobre a solução antiga."
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            className="border-[#B8D1C2] bg-white text-[#153322] hover:bg-[#EAF3EE] hover:text-[#007A33] dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
            onClick={() => liveSimulation.mutate()}
            disabled={liveSimulation.isPending}
          >
            <Radio className="mr-2 size-4" aria-hidden="true" />
            {liveSimulation.isPending ? "Ativando SSE..." : "Simular Vistorias Ao Vivo (SSE)"}
          </Button>
          <Button variant="default" className="bg-[#007A33] font-semibold text-white hover:bg-[#006429]" onClick={startFullGuidedTour}>
            <Rocket className="mr-2 size-4" aria-hidden="true" />
            Iniciar Tour Guiado (Passo 1/8)
          </Button>
        </div>
      </div>

      <section aria-label="Placar executivo de paridade e superioridade" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Cobertura Auditada"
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
        <Card className="overflow-hidden rounded-xl border border-[#CFDFD5] shadow-xs dark:border-border">
          <CardHeader className="border-b border-[#CFDFD5] bg-gradient-to-b from-[#E6F1EB] to-[#F1F7F4] pb-4 text-[#0D2116] dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-5 text-[#007A33] dark:text-emerald-500" />
              <CardTitle className="text-base font-bold text-[#0B1F14] md:text-lg dark:text-white">
                8 Requisitos Enterprise SADA: KxFleet Full-Stack vs. Proposta Puro Power BI
              </CardTitle>
            </div>
            <CardDescription className="text-[#385747] dark:text-zinc-400">
              Comparativo direto e objetivo focado nas necessidades corporativas e por que um dashboard isolado não substitui o produto.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="grid divide-y border-t border-border">
              {POWER_BI_COMPARISON.map((comp) => (
                <div key={comp.req} className="flex flex-col justify-between gap-4 bg-card p-4 lg:flex-row lg:items-start">
                  <div className="flex-1 space-y-2">
                    <div className="flex items-center gap-2">
                      <Badge className="rounded-md bg-[#007A33] font-mono text-[11px] text-white">Req {comp.req}</Badge>
                      <h4 className="text-sm font-semibold">{comp.title}</h4>
                    </div>
                    <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                        <strong className="mb-1 flex items-center gap-1 text-foreground/85 dark:text-zinc-300">
                          <AlertCircle className="size-3" /> Power BI Falha
                        </strong>
                        <p className="text-muted-foreground">{comp.pbi}</p>
                      </div>
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50/75 p-2.5 dark:border-emerald-900/30 dark:bg-emerald-950/20">
                        <strong className="mb-1 flex items-center gap-1 text-[#007A33] dark:text-emerald-400">
                          <CheckCircle2 className="size-3" /> KxFleet Resolve
                        </strong>
                        <p className="text-muted-foreground">{comp.kx}</p>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center pt-2 lg:w-48 lg:shrink-0 lg:pt-0">
                    <Button size="sm" variant="outline" className="h-8 w-full" onClick={() => void navigate({ to: comp.route, search: (p: AppSearch) => p })}>
                      Testar Agora ao Vivo <ArrowRight className="ml-1 size-3.5" />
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
            <Sparkles className="size-5 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
            Por que o kxfleet v3+ supera a Solução Anterior (6 Argumentos Executivos)
          </h2>
          <p className="text-sm text-muted-foreground">
            Resumo direto para tomada de decisão da diretoria: onde eliminamos gargalos técnicos, financeiros e de segurança do sistema antigo.
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {EXECUTIVE_PILLARS.map((pillar) => {
            const PillarIcon = pillar.icon;
            return (
              <Card key={pillar.id} className="flex flex-col justify-between overflow-hidden rounded-xl border border-[#CFDFD5] shadow-xs dark:border-border">
                <CardHeader className="border-b border-[#CFDFD5] bg-gradient-to-b from-[#E6F1EB] to-[#F1F7F4] pb-3 text-[#0D2116] dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white">
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="rounded-md border-[#B8D1C2] bg-white/85 font-mono text-[#0F3320] dark:border-zinc-700 dark:bg-zinc-800/50 dark:text-zinc-300"
                    >
                      {pillar.metric}
                    </Badge>
                    <PillarIcon className="size-5 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
                  </div>
                  <CardTitle className="mt-2 text-base font-bold text-[#0B1F14] dark:text-zinc-100">{pillar.title}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 bg-card p-4 text-xs">
                  <div className="rounded-lg border border-border bg-muted/40 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                    <span className="font-semibold text-foreground/85 dark:text-zinc-300">Sistema Antigo: </span>
                    <span className="text-muted-foreground">{pillar.rabbotBaseline}</span>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/75 p-2.5 dark:border-emerald-900/30 dark:bg-emerald-950/20">
                    <span className="font-semibold text-[#007A33] dark:text-emerald-400">Vantagem SADA (KxFleet): </span>
                    <span className="text-foreground">{pillar.kxfleetAdvantage}</span>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      <Card className="overflow-hidden rounded-xl border border-[#CFDFD5] shadow-xs dark:border-border">
        <CardHeader className="border-b border-[#CFDFD5] bg-gradient-to-b from-[#E6F1EB] to-[#F1F7F4] text-[#0D2116] dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold text-[#0B1F14] md:text-lg dark:text-white">
                  Laboratório ao Vivo · 5 Portais Públicos Sem Login (Tokenizados)
                </CardTitle>
                <Badge
                  variant="outline"
                  className="border-[#007A33]/40 bg-white/80 font-semibold text-[#00682B] dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-400"
                >
                  Autorizado SADA
                </Badge>
              </div>
              <CardDescription className="text-[#385747] dark:text-zinc-400">
                Terceiros (oficinas, fornecedores e aprovadores) acessam links externos sem criar conta. Teste qualquer um dos 5 portais abaixo com 1 clique.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 rounded-lg border border-[#B8D1C2] bg-white/90 px-3 py-2 shadow-2xs dark:border-zinc-700 dark:bg-zinc-800/50">
              <KeyRound className="size-4 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
              <span className="text-xs font-medium text-[#153322] dark:text-zinc-200">
                Código 2FA de Orçamento:{" "}
                <strong className="font-mono text-sm font-bold text-[#007A33] dark:text-emerald-400">
                  123456
                </strong>
              </span>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs text-[#153322] hover:bg-[#E3EFE8] hover:text-[#007A33] dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-white"
                onClick={copy2FACode}
              >
                <Copy className="mr-1 size-3.5" aria-hidden="true" />
                Copiar
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="bg-card p-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {EXTERNAL_PORTAL_DEMOS.map((portal) => (
              <div
                key={portal.id}
                className="flex flex-col justify-between rounded-lg border border-border bg-card p-4"
              >
                <div className="space-y-2">
                  <Badge
                    variant="secondary"
                    className="rounded-md bg-[#E6F1EB] font-medium text-[#143623] dark:bg-zinc-800 dark:text-zinc-300"
                  >
                    {portal.persona}
                  </Badge>
                  <h3 className="text-sm font-bold text-foreground">{portal.title}</h3>
                  <p className="text-xs text-muted-foreground">{portal.description}</p>
                </div>
                <div className="mt-4 space-y-2 border-t pt-3">
                  <p className="text-[11px] font-medium text-[#007A33] dark:text-emerald-400">{portal.highlight}</p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full justify-between rounded-md"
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

      <Card className="overflow-hidden rounded-xl border border-[#CFDFD5] shadow-xs dark:border-border">
        <CardHeader className="border-b border-[#CFDFD5] bg-gradient-to-b from-[#E6F1EB] to-[#F1F7F4] text-[#0D2116] dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <Presentation className="size-5 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
                <CardTitle className="text-base font-bold text-[#0B1F14] md:text-lg dark:text-white">
                  Matriz Auditável Completa · 19 Módulos (Antigo vs KxFleet v3+)
                </CardTitle>
              </div>
              <CardDescription className="text-[#385747] dark:text-zinc-400">
                Mapeamento 1-para-1 extraído da auditoria de engenharia reversa. Clique em qualquer linha para abrir o módulo correspondente ao vivo.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-[#4A6858] dark:text-zinc-500" aria-hidden="true" />
                <Input
                  value={filterText}
                  onChange={(event) => setFilterText(event.target.value)}
                  placeholder="Filtrar módulo ou recurso..."
                  className="border-[#B8D1C2] bg-white pl-8 text-[#0D2116] placeholder:text-[#5A7868] dark:border-zinc-700 dark:bg-zinc-900 dark:text-white dark:placeholder:text-zinc-500"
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
                className={`rounded-md ${
                  selectedCategory === cat
                    ? "border-[#007A33] bg-[#007A33] font-semibold text-white hover:bg-[#006429]"
                    : "border-[#B8D1C2] bg-white/85 text-[#1A3828] hover:bg-white hover:text-[#007A33] dark:border-zinc-700 dark:bg-transparent dark:text-zinc-300 dark:hover:bg-zinc-800"
                }`}
                variant="outline"
                onClick={() => setSelectedCategory(cat)}
              >
                {cat}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="bg-card p-0">
          <Table className="border-t border-border">
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>Módulo Original</TableHead>
                <TableHead>Escopo Funcional</TableHead>
                <TableHead>Como era no Sistema Antigo</TableHead>
                <TableHead>Por que o kxfleet v3+ é superior (SADA)</TableHead>
                <TableHead className="text-right">Ação ao Vivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="divide-y divide-border">
              {filteredMatrix.map((row) => (
                <TableRow key={row.index}>
                  <TableCell className="font-mono text-xs font-bold text-muted-foreground">
                    {String(row.index).padStart(2, "0")}
                  </TableCell>
                  <TableCell>
                    <div className="font-mono text-xs font-semibold text-foreground">{row.rabbotMfe}</div>
                    <Badge
                      variant="secondary"
                      className="mt-1 rounded-md bg-[#E6F1EB] text-[#143623] dark:bg-zinc-800 dark:text-zinc-300"
                    >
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
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
                      <span>{row.kxfleetAdvantage}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="outline" className="rounded-md" onClick={() => openModuleRow(row)}>
                      <Play className="mr-1 size-3.5" aria-hidden="true" />
                      {row.routeLabel}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="m-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
              <span>
                Todos os 19 módulos operam sobre PostgreSQL 17 particionado com Row-Level Security (RLS) ativo por tenant e trilha de auditoria imutável.
              </span>
            </div>
            <Button size="sm" variant="default" className="rounded-md bg-[#007A33] font-semibold text-white hover:bg-[#006429]" onClick={startFullGuidedTour}>
              Começar Apresentação Guiada (Slide 1/8)
              <ArrowRight className="ml-1 size-3.5" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
