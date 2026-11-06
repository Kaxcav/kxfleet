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
    <Card className="mb-6 border-2 border-primary/30 bg-card shadow-sm">
      <CardHeader className="border-b bg-muted/40 pb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default" className="gap-1.5">
                <Presentation className="size-3.5" aria-hidden="true" />
                DEMO EXECUTIVA GUIADA · KXFLEET v3+ vs. RABBOT v3
              </Badge>
              <StatusBadge status="approved" />
              <Badge variant="secondary">19/19 Módulos + Superação</Badge>
              <span className="text-xs font-medium text-muted-foreground">
                Passo {slide.step} de {totalSteps} ({progressPercent}%)
              </span>
            </div>
            <CardTitle className="text-lg md:text-xl">
              Guia Passo a Passo de Demonstração Executiva (Como Usar & Provar Superioridade)
            </CardTitle>
            <CardDescription>
              Navegue pelos 8 slides abaixo ou clique em <strong>Testar Este Passo Ao Vivo</strong> para abrir cada módulo com o guia flutuante ativo no topo da tela.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={autoPlay ? "default" : "outline"}
              onClick={() => setAutoPlay((value) => !value)}
            >
              {autoPlay ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {autoPlay ? "Pausar Carrossel" : "Auto-Play (12s)"}
            </Button>
            {compact && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void navigate({ to: "/apresentacao", search: (previous: AppSearch) => previous })}
              >
                <Compass className="size-4" aria-hidden="true" />
                Ver Matriz 19 Módulos
              </Button>
            )}
            <Button
              size="sm"
              variant="default"
              onClick={() => openSlideRoute(slide)}
            >
              <Rocket className="size-4" aria-hidden="true" />
              Iniciar Tour Guiado (Passo {slide.step}/{totalSteps})
            </Button>
            {compact && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setCollapsed((value) => !value)}
                aria-label={collapsed ? "Expandir guia de demonstração" : "Recolher guia de demonstração"}
              >
                {collapsed ? <ChevronDown className="size-4" aria-hidden="true" /> : <ChevronUp className="size-4" aria-hidden="true" />}
                {collapsed ? "Expandir" : "Minimizar"}
              </Button>
            )}
          </div>
        </div>

        {!collapsed && (
          <div className="mt-4 space-y-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-8" role="tablist" aria-label="Passos da demonstração">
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
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors ${
                      isCurrent
                        ? "border-primary bg-primary text-primary-foreground font-semibold shadow-xs"
                        : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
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
        <CardContent className="pt-6">
          <div className="grid gap-6 xl:grid-cols-12">
            <div className="space-y-5 xl:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">{slide.badge}</Badge>
                    <span className="text-xs text-muted-foreground">{slide.durationLabel}</span>
                  </div>
                  <h3 className="flex items-center gap-2 text-xl font-bold tracking-tight">
                    <SlideIcon className="size-5 text-primary" aria-hidden="true" />
                    {slide.title}
                  </h3>
                  <p className="text-sm text-muted-foreground">{slide.subtitle}</p>
                </div>
              </div>

              <div className="rounded-lg border bg-muted/30 p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Roteiro pronto — O que falar para o seu chefe neste slide:
                  </span>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={copyPitch}>
                    <Copy className="size-3.5" aria-hidden="true" />
                    Copiar fala
                  </Button>
                </div>
                <p className="text-sm leading-relaxed text-foreground">
                  &ldquo;{slide.bossPitch}&rdquo;
                </p>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Passo a Passo Didático — Como usar e testar na frente dele (3 cliques):
                </h4>
                <ol className="grid gap-2.5">
                  {slide.howToSteps.map((howTo) => (
                    <li
                      key={howTo.stepNumber}
                      className="flex items-start gap-3 rounded-lg border bg-background p-3"
                    >
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                        {howTo.stepNumber}
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-sm font-medium text-foreground">{howTo.action}</p>
                        <p className="text-xs text-muted-foreground">
                          <strong>Resultado na tela:</strong> {howTo.expectedResult}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={goPrev}>
                    <ArrowLeft className="size-4" aria-hidden="true" />
                    Passo Anterior
                  </Button>
                  <Button variant="outline" size="sm" onClick={goNext}>
                    Próximo Passo
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {slide.secondaryRoute && (
                    <Button variant="secondary" size="sm" onClick={() => openSecondaryRoute(slide)}>
                      <ExternalLink className="size-4" aria-hidden="true" />
                      {slide.secondaryRoute.label}
                    </Button>
                  )}
                  <Button variant="default" size="sm" onClick={() => openSlideRoute(slide)}>
                    Testar Este Passo Ao Vivo
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>

            <div className="space-y-4 xl:col-span-5">
              <div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                    Impacto Auditável · Prova Executiva
                  </span>
                  <Badge variant="default">Ganho Comprovado</Badge>
                </div>
                <div className="mt-2 flex items-baseline gap-3">
                  <span className=" font-mono text-3xl font-extrabold tracking-tight text-foreground">
                    {slide.kxfleetSuperiority.kpiValue}
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">
                    {slide.kxfleetSuperiority.kpiComparison}
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-foreground">
                  {slide.kxfleetSuperiority.kpiLabel}
                </p>
              </div>

              <div className="rounded-lg border bg-background p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-destructive">
                  <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
                  <span>Como é no Rabbot v3 Original ({slide.rabbotOriginal.moduleName})</span>
                </div>
                <p className="mt-1 text-xs font-medium text-muted-foreground">
                  {slide.rabbotOriginal.limitationTitle}
                </p>
                <ul className="mt-2.5 space-y-1.5 text-xs text-muted-foreground">
                  {slide.rabbotOriginal.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-2">
                      <span className="mt-0.5 text-destructive" aria-hidden="true">•</span>
                      <span>{detail}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-lg border border-primary/30 bg-background p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-primary">
                  <Sparkles className="size-4 shrink-0" aria-hidden="true" />
                  <span>Como ficou no kxfleet v3+ ({slide.kxfleetSuperiority.upgradeTitle})</span>
                </div>
                <ul className="mt-2.5 space-y-1.5 text-xs text-foreground">
                  {slide.kxfleetSuperiority.details.map((detail) => (
                    <li key={detail} className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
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
      className="mb-6 rounded-xl border-2 border-primary bg-card p-4 shadow-sm"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">
              MODO APRESENTAÇÃO AO CHEFE · PASSO {slide.step} DE {totalSteps}
            </Badge>
            <Badge variant="secondary">
              Diferencial vs. Rabbot: {slide.kxfleetSuperiority.kpiValue} ({slide.kxfleetSuperiority.kpiComparison})
            </Badge>
          </div>
          <h2 className="text-base font-bold text-foreground">
            {slide.title}
          </h2>
          <p className="text-xs text-muted-foreground">
            <strong>O que falar nesta tela:</strong> &ldquo;{slide.bossPitch}&rdquo;
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button size="sm" variant="outline" onClick={() => navigateToStep(prevStep)}>
            <ArrowLeft className="size-4" aria-hidden="true" />
            Passo {prevStep.step}
          </Button>
          <Button size="sm" variant="default" onClick={() => navigateToStep(nextStep)}>
            Próximo: Passo {nextStep.step}/{totalSteps}
            <ArrowRight className="size-4" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void navigate({ to: "/apresentacao", search: (previous: AppSearch) => ({ ...previous, tour: undefined }) })}
          >
            <Presentation className="size-4" aria-hidden="true" />
            Ver Todos os 8 Passos
          </Button>
          <Button size="sm" variant="ghost" onClick={closeTour} aria-label="Encerrar modo apresentação">
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="mt-3 grid gap-2 border-t pt-3 md:grid-cols-3">
        {slide.howToSteps.map((stepItem) => (
          <div key={stepItem.stepNumber} className="flex items-start gap-2 rounded-md bg-muted/40 p-2.5 text-xs">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
              {stepItem.stepNumber}
            </span>
            <div>
              <p className="font-semibold text-foreground">{stepItem.action}</p>
              <p className="mt-0.5 text-muted-foreground">{stepItem.expectedResult}</p>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}
