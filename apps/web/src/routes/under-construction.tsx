import { Construction } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Button, EmptyState } from "ui";

export function UnderConstruction({ title }: { title: string }) {
  return (
    <div className="animate-route-enter">
      <div className="mb-6">
        <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Fundação de navegação</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
      </div>
      <EmptyState
        icon={Construction}
        title="Em construção"
        description={`A área ${title} já está registrada na navegação e preserva os filtros da URL. Os dados e as ações desta tela serão conectados em sua etapa específica.`}
        action={<Button asChild><Link to="/">Voltar para Hoje</Link></Button>}
      />
    </div>
  );
}
