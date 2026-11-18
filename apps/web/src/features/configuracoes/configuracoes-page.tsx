import { Link } from "@tanstack/react-router";
import { ChevronRight, Settings } from "lucide-react";
import { EmptyState, Skeleton } from "ui";
import { useAccess } from "../../lib/access-projection";
import type { AppSearch } from "../shared/search";
import { PageHeader } from "../shared/states";
import { visibleHubSections, type HubCard } from "./hub-cards";

function HubCardLink({ card }: { card: HubCard }) {
  const Icon = card.icon;
  return (
    <Link
      to={card.to}
      search={(previous: AppSearch) => (card.tab ? { ...previous, tab: card.tab } : previous)}
      className="group flex h-full items-start gap-3 rounded-xl border border-border/80 bg-card p-4 transition-colors hover:border-primary/50 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="size-4.5" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{card.title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{card.description}</span>
      </span>
      <ChevronRight className="mt-1 size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Link>
  );
}

/** Hub de Configurações: grade de cartões em quatro seções; cada cartão só aparece para quem pode abrir a tela. */
export function ConfiguracoesPage() {
  const access = useAccess();
  const sections = visibleHubSections({ modules: access.modules, isAdmin: access.isAdmin });
  return (
    <div className="space-y-8">
      <PageHeader title="Configurações" description="Ajuste pessoas, dados, manutenção e a aparência do sistema para a sua empresa." />
      {access.loading ? (
        <div aria-label="Carregando" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-20" />)}
        </div>
      ) : sections.length === 0 ? (
        <EmptyState icon={Settings} title="Nenhuma configuração disponível" description="Seu perfil não abre nenhuma configuração. Peça a um administrador da sua empresa." />
      ) : (
        <div className="space-y-8" data-tour="configuracoes-grade">
        {sections.map((section) => (
          <section key={section.id} aria-labelledby={`hub-${section.id}`}>
            <h2 id={`hub-${section.id}`} className="mb-3 text-xs font-semibold tracking-[0.08em] text-muted-foreground">{section.title}</h2>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {section.cards.map((card) => <li key={card.id}><HubCardLink card={card} /></li>)}
            </ul>
          </section>
        ))}
        </div>
      )}
    </div>
  );
}
