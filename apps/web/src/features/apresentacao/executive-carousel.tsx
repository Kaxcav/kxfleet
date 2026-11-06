import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft, ArrowRight, CheckCircle2, ChevronDown, ChevronUp, Compass,
  Copy, ExternalLink, Pause, Play, Presentation, Rocket, ShieldAlert, Sparkles, X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from "ui";
import type { AppSearch } from "../../app/router";
import { EXECUTIVE_DEMO_STEPS, type DemoSlide } from "./executive-demo-data";

interface ExecutiveDemoCarouselProps {
  compact?: boolean;
  initialStep?: number;
}

function getSlideByStep(stepNumber: number): DemoSlide {
  const found = EXECUTIVE_DEMO_STEPS.find((item) => item.step === stepNumber);
  if (found) return found;
  const first = EXECUTIVE_DEMO_STEPS[0];
  if (!first) throw new Error("EXECUTIVE_DEMO_STEPS vazio");
  return first;
}

export function ExecutiveDemoCarousel({ compact = false, initialStep = 1 }: ExecutiveDemoCarouselProps) {
  const navigate = useNavigate();
  const [activeStep, setActiveStep] = useState<number>(initialStep);
  const [autoPlay, setAutoPlay] = useState<boolean>(false);
  const [collapsed, setCollapsed] = useState<boolean>(false);

  const slide = getSlideByStep(activeStep);
  const totalSteps = EXECUTIVE_DEMO_STEPS.length;
  const progressPercent = Math.round((slide.step / totalSteps) * 100);
  const SlideIcon = slide.icon;

  useEffect(() => {
    if (!autoPlay || collapsed) return undefined;
    const timer = window.setInterval(() => {
      setActiveStep((current) => (current >= totalSteps ? 1 : current + 1));
    }, 12000);
    return () => window.clearInterval(timer);
  }, [autoPlay, collapsed, totalSteps]);

  const goPrev = () => setActiveStep((current) => (current <= 1 ? totalSteps : current - 1));
  const goNext = () => setActiveStep((current) => (current >= totalSteps ? 1 : current + 1));

  const openSlideRoute = (target: DemoSlide) => {
    void navigate({
      to: target.targetRoute,
      search: (previous: AppSearch) => ({
        ...previous,
        ...(target.targetSearch ?? {}),
        tour: String(target.step),
      }),
    });
  };

  const openSecondaryRoute = (target: DemoSlide) => {
    if (!target.secondaryRoute) return;
    const to = target.secondaryRoute.to;
    if (
      to.startsWith("/orcamento-aprovacao/") ||
      to.startsWith("/os-externa/") ||
      to.startsWith("/cotacao-externa/") ||
      to.startsWith("/checklist/aberto/") ||
      to.startsWith("/timeline-publica/")
    ) {
      window.open(to, "_blank", "noopener,noreferrer");
      return;
    }
    void navigate({
      to,
      search: (previous: AppSearch) => ({
        ...previous,
        ...(target.secondaryRoute?.search ?? {}),
      }),
    });
  };

  const copyPitch = () => {
    void navigator.clipboard.writeText(slide.bossPitch).then(() => {
      toast.success("Roteiro de fala copiado para a área de transferência.");
    });
  };

  return (
    <Card className="mb-6 overflow-hidden rounded-xl border border-[#CFDFD5] bg-card shadow-xs dark:border-border">
      <CardHeader className="border-b border-[#CFDFD5] bg-gradient-to-b from-[#E6F1EB] to-[#F1F7F4] pb-4 text-[#0D2116] dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className="gap-1.5 rounded-md border-[#B8D1C2] bg-white/80 text-[#0F3320] dark:border-zinc-700 dark:bg-zinc-800/50 dark:text-zinc-300"
              >
                <Presentation className="size-3.5 text-[#007A33] dark:text-emerald-400" aria-hidden="true" />
                DEMO EXECUTIVA GUIADA · KXFLEET SADA
              </Badge>
              <StatusBadge status="approved" />
              <Badge
                variant="secondary"
                className="rounded-md bg-[#D6E8DD] font-semibold text-[#0D2E1C] dark:bg-zinc-800 dark:text-zinc-300"
              >
                19/19 Módulos + Superação
              </Badge>
              <span className="text-xs font-semibold text-[#3C5C4B] dark:text-zinc-400">
                Passo {slide.step} de {totalSteps} ({progressPercent}%)
              </span>
            </div>
            <CardTitle className="mt-2 text-lg font-bold tracking-tight text-[#0B1F14] md:text-xl dark:text-zinc-100">
              Guia Passo a Passo de Demonstração Executiva
            </CardTitle>
            <CardDescription className="text-[#385747] dark:text-zinc-400">
              Navegue pelos 8 slides abaixo ou clique em{" "}
              <strong className="font-semibold text-[#00682B] dark:text-white">
                Testar Este Passo Ao Vivo
              </strong>{" "}
              para abrir cada módulo com o guia flutuante ativo no topo da tela.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              className={
                autoPlay
                  ? "border-emerald-600 bg-emerald-500/15 font-semibold text-emerald-800 hover:bg-emerald-500/25 dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-400"
                  : "border-[#B8D1C2] bg-white/90 font-medium text-[#153322] shadow-2xs hover:bg-white hover:text-[#007A33] dark:border-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-white"
              }
              onClick={() => setAutoPlay((value) => !value)}
            >
              {autoPlay ? <Pause className="mr-1 size-4" aria-hidden="true" /> : <Play className="mr-1 size-4" aria-hidden="true" />}
              {autoPlay ? "Pausar Carrossel" : "Auto-Play (12s)"}
            </Button>
            {compact && (
              <Button
                size="sm"
                variant="outline"
                className="border-[#B8D1C2] bg-white/90 font-medium text-[#153322] shadow-2xs hover:bg-white hover:text-[#007A33] dark:border-zinc-700 dark:bg-zinc-900/80 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-white"
                onClick={() => void navigate({ to: "/apresentacao", search: (previous: AppSearch) => previous })}
              >
                <Compass className="mr-1 size-4" aria-hidden="true" />
                Ver Matriz 19 Módulos
              </Button>
            )}
            <Button
              size="sm"
              variant="default"
              className="bg-[#007A33] font-semibold text-white shadow-xs hover:bg-[#006429]"
              onClick={() => openSlideRoute(slide)}
            >
              <Rocket className="mr-1 size-4" aria-hidden="true" />
              Iniciar Tour Guiado (Passo {slide.step}/{totalSteps})
            </Button>
            {compact && (
              <Button
                size="sm"
                variant="ghost"
                className="text-[#355444] hover:bg-[#D8E8DF] hover:text-[#0B1F14] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
                onClick={() => setCollapsed((value) => !value)}
                aria-label={collapsed ? "Expandir guia de demonstração" : "Recolher guia de demonstração"}
              >
                {collapsed ? <ChevronDown className="mr-1 size-4" aria-hidden="true" /> : <ChevronUp className="mr-1 size-4" aria-hidden="true" />}
                {collapsed ? "Expandir" : "Minimizar"}
              </Button>
            )}
          </div>
        </div>

        {!collapsed && (
          <div className="mt-4 space-y-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#CBE0D3] dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-[#007A33] transition-all duration-300 dark:bg-emerald-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <div
              className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[#C2D8CC] bg-[#C2D8CC] sm:grid-cols-4 xl:grid-cols-8 dark:border-zinc-800 dark:bg-zinc-800"
              role="tablist"
              aria-label="Passos da demonstração"
            >
              {EXECUTIVE_DEMO_STEPS.map((item) => {
                const ItemIcon = item.icon;
                const isCurrent = item.step === slide.step;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={isCurrent}
                    onClick={() => {
                      setAutoPlay(false);
                      setActiveStep(item.step);
                    }}
                    className={`flex items-center gap-2 px-2.5 py-2 text-left text-xs transition-colors ${
                      isCurrent
                        ? "bg-[#007A33] font-semibold text-white dark:bg-[#08150E] dark:text-emerald-400"
                        : "bg-white/90 text-[#2E4B3B] hover:bg-[#E3EFE8] hover:text-[#0B1F14] dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    }`}
                  >
                    <ItemIcon className="size-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {item.step}. {item.title.split("+")[0]?.trim()}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </CardHeader>

      {!collapsed && (
        <CardContent className="bg-card pt-6">
          <div className="grid gap-6 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant="secondary"
                      className="rounded-md bg-[#E6F1EB] font-medium text-[#143623] dark:bg-zinc-800 dark:text-zinc-300"
                    >
                      {slide.badge}
                    </Badge>
                    <span className="text-xs font-medium text-muted-foreground">{slide.durationLabel}</span>
                  </div>
                  <h3 className="mt-2 flex items-center gap-2 text-xl font-bold tracking-tight text-foreground">
                    <SlideIcon className="size-5 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
                    {slide.title}
                  </h3>
                  <p className="text-sm text-muted-foreground">{slide.subtitle}</p>
                </div>
              </div>

              <div className="rounded-lg border border-[#CFE0D6] bg-[#F4F9F6] p-4 dark:border-border dark:bg-zinc-900/50">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#007A33] dark:text-emerald-400">
                    Roteiro pronto: O que falar neste slide
                  </span>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={copyPitch}>
                    <Copy className="mr-1 size-3.5" aria-hidden="true" />
                    Copiar fala
                  </Button>
                </div>
                <p className="text-sm font-medium leading-relaxed text-[#14291E] dark:text-zinc-300">
                  &ldquo;{slide.bossPitch}&rdquo;
                </p>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Passo a Passo Didático (3 cliques)
                </h4>
                <ol className="grid gap-px overflow-hidden rounded-lg border border-border bg-border">
                  {slide.howToSteps.map((howTo) => (
                    <li
                      key={howTo.stepNumber}
                      className="flex items-start gap-3 bg-card p-3"
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-[#E3EFE8] text-xs font-bold text-[#0F3320] dark:bg-zinc-800 dark:text-zinc-300">
                        {howTo.stepNumber}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-medium text-foreground">{howTo.action}</p>
                        <p className="text-xs text-muted-foreground">
                          <strong>Resultado:</strong> {howTo.expectedResult}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" className="rounded-md" onClick={goPrev}>
                    <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
                    Passo Anterior
                  </Button>
                  <Button variant="outline" size="sm" className="rounded-md" onClick={goNext}>
                    Próximo Passo
                    <ArrowRight className="ml-1 size-4" aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {slide.secondaryRoute && (
                    <Button
                      variant="secondary"
                      size="sm"
                      className="rounded-md bg-[#E6F1EB] text-[#143623] hover:bg-[#D5E6DD] dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                      onClick={() => openSecondaryRoute(slide)}
                    >
                      <ExternalLink className="mr-1 size-4" aria-hidden="true" />
                      {slide.secondaryRoute.label}
                    </Button>
                  )}
                  <Button
                    variant="default"
                    size="sm"
                    className="rounded-md bg-[#007A33] font-semibold text-white hover:bg-[#006429]"
                    onClick={() => openSlideRoute(slide)}
                  >
                    Testar Este Passo Ao Vivo
                    <ArrowRight className="ml-1 size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>

            <div className="space-y-4 xl:col-span-5">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 p-4 dark:border-emerald-900/30 dark:bg-emerald-950/15">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-400">
                    Impacto Auditável · Prova Executiva
                  </span>
                  <Badge variant="default" className="rounded-md bg-[#007A33] text-white hover:bg-[#007A33]">
                    Ganho Comprovado
                  </Badge>
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className="font-mono text-3xl font-extrabold tracking-tight text-foreground">
                    {slide.kxfleetSuperiority.kpiValue}
                  </span>
                  <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-400">
                    {slide.kxfleetSuperiority.kpiComparison}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {slide.kxfleetSuperiority.kpiLabel}
                </p>
              </div>

              <div className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                  <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>Solução Anterior ({slide.rabbotOriginal.moduleName})</span>
                </div>
                <p className="mt-1 text-xs font-medium text-muted-foreground">
                  {slide.rabbotOriginal.limitationTitle}
                </p>
                <ul className="mt-2.5 space-y-1.5 text-xs text-muted-foreground">
                  {slide.rabbotOriginal.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-2">
                      <span className="mt-0.5 text-muted-foreground" aria-hidden="true">•</span>
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-emerald-200 bg-card p-4 dark:border-emerald-900/40">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#007A33] dark:text-emerald-400">
                  <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                  <span>KxFleet SADA Transportes ({slide.kxfleetSuperiority.upgradeTitle})</span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs text-foreground">
                  {slide.kxfleetSuperiority.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-[#007A33] dark:text-emerald-500" aria-hidden="true" />
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

export function GuidedTourBanner({ tourStep }: { tourStep: string | undefined }) {
  const navigate = useNavigate();
  const parsed = Number(tourStep);
  if (!tourStep || !Number.isFinite(parsed) || parsed < 1 || parsed > EXECUTIVE_DEMO_STEPS.length) {
    return null;
  }

  const slide = getSlideByStep(parsed);
  const totalSteps = EXECUTIVE_DEMO_STEPS.length;
  const prevStep = getSlideByStep(parsed <= 1 ? totalSteps : parsed - 1);
  const nextStep = getSlideByStep(parsed >= totalSteps ? 1 : parsed + 1);

  const navigateToStep = (target: DemoSlide) => {
    void navigate({
      to: target.targetRoute,
      search: (previous: AppSearch) => ({
        ...previous,
        ...(target.targetSearch ?? {}),
        tour: String(target.step),
      }),
    });
  };

  const closeTour = () => {
    void navigate({
      to: ".",
      search: (previous: AppSearch) => ({
        ...previous,
        tour: undefined,
      }),
    });
  };

  return (
    <aside
      aria-label="Guia de Apresentação Executiva"
      className="mb-6 rounded-xl border border-[#C5D8CD] bg-gradient-to-b from-[#E6F1EB] to-[#F2F8F4] p-4 text-[#0D2116] shadow-xs dark:border-border dark:from-[#08150E] dark:to-[#08150E] dark:bg-[#08150E] dark:text-white"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="rounded-md border-[#007A33]/35 bg-white/80 font-semibold text-[#00682B] dark:border-emerald-500/50 dark:bg-emerald-950/30 dark:text-emerald-400"
            >
              MODO APRESENTAÇÃO AO CHEFE · PASSO {slide.step} DE {totalSteps}
            </Badge>
            <Badge
              variant="secondary"
              className="rounded-md border-0 bg-[#D5E7DC] font-medium text-[#123321] dark:bg-zinc-800 dark:text-zinc-300"
            >
              Vantagem KxFleet: {slide.kxfleetSuperiority.kpiValue} ({slide.kxfleetSuperiority.kpiComparison})
            </Badge>
          </div>
          <h2 className="mt-2 text-base font-bold text-[#0B1F14] dark:text-zinc-100">
            {slide.title}
          </h2>
          <p className="text-xs text-[#355444] dark:text-zinc-400">
            <strong className="font-semibold text-[#0F291C] dark:text-zinc-200">
              O que falar nesta tela:
            </strong>{" "}
            &ldquo;{slide.bossPitch}&rdquo;
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            className="rounded-md border-[#B8D1C2] bg-white/90 text-[#153322] hover:bg-white hover:text-[#007A33] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
            onClick={() => navigateToStep(prevStep)}
          >
            <ArrowLeft className="mr-1 size-4" aria-hidden="true" />
            Passo {prevStep.step}
          </Button>
          <Button
            size="sm"
            variant="default"
            className="rounded-md bg-[#007A33] font-semibold text-white hover:bg-[#006429]"
            onClick={() => navigateToStep(nextStep)}
          >
            Próximo: Passo {nextStep.step}/{totalSteps}
            <ArrowRight className="ml-1 size-4" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="rounded-md border-0 bg-[#D5E7DC] text-[#123321] hover:bg-[#C5DDD0] dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-white"
            onClick={() =>
              void navigate({
                to: "/apresentacao",
                search: (previous: AppSearch) => ({ ...previous, tour: undefined }),
              })
            }
          >
            <Presentation className="mr-1 size-4" aria-hidden="true" />
            Ver Todos os 8 Passos
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-[#355444] hover:bg-[#D5E7DC] hover:text-[#0B1F14] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white"
            onClick={closeTour}
            aria-label="Encerrar modo apresentação"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="mt-3 grid gap-px overflow-hidden rounded-lg border border-[#C2D8CC] bg-[#C2D8CC] md:grid-cols-3 dark:border-zinc-800 dark:bg-zinc-800">
        {slide.howToSteps.map((stepItem) => (
          <div
            key={stepItem.stepNumber}
            className="flex items-start gap-2 bg-white/95 p-2.5 text-xs dark:bg-[#08150E]"
          >
            <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-[#E3EFE8] font-bold text-[#0F3320] dark:bg-zinc-800 dark:text-zinc-300">
              {stepItem.stepNumber}
            </span>
            <div>
              <p className="font-semibold text-[#0F291C] dark:text-zinc-200">{stepItem.action}</p>
              <p className="mt-0.5 text-[#466655] dark:text-zinc-500">{stepItem.expectedResult}</p>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
