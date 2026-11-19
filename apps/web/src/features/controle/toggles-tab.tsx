import { useMemo, useState } from "react";
import { SearchX, Search } from "lucide-react";
import { Button, EmptyState, Input, Label } from "ui";
import { ToggleCard } from "./toggle-card";
import {
  blockedByParent, effectiveValues, EMPTY_FILTER, filterToggles, groupToggles, parentToggle,
  type Toggle, type ToggleFilter,
} from "./policy";
import type { DraftEditor } from "./use-draft-editor";

interface TogglesTabProps {
  catalog: readonly Toggle[];
  /** Grupos desta aba (ex.: módulos, IA, automações, saídas). */
  groups: readonly string[];
  editor: DraftEditor;
  idPrefix: string;
}

function FilterBar({ filter, onChange, idPrefix }: { filter: ToggleFilter; onChange(next: ToggleFilter): void; idPrefix: string }) {
  const searchId = `${idPrefix}-busca`;
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <div className="relative flex-1 sm:max-w-sm">
        <Label htmlFor={searchId} className="mb-1.5 block text-sm font-medium">Buscar</Label>
        <Search aria-hidden="true" className="pointer-events-none absolute bottom-2.5 left-3 size-4 text-muted-foreground" />
        <Input id={searchId} className="pl-9" placeholder="Nome ou descrição" value={filter.query} onChange={(event) => onChange({ ...filter, query: event.target.value })} />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtros">
        <Button type="button" size="sm" variant={filter.onlyOff ? "default" : "outline"} aria-pressed={filter.onlyOff} onClick={() => onChange({ ...filter, onlyOff: !filter.onlyOff })}>Só desligadas</Button>
        <Button type="button" size="sm" variant={filter.onlyNew ? "default" : "outline"} aria-pressed={filter.onlyNew} onClick={() => onChange({ ...filter, onlyNew: !filter.onlyNew })}>Só novas no HyperFleet</Button>
      </div>
    </div>
  );
}

/** Lista as chaves dos grupos informados, com busca e filtros. */
export function TogglesTab({ catalog, groups, editor, idPrefix }: TogglesTabProps) {
  const [filter, setFilter] = useState<ToggleFilter>(EMPTY_FILTER);
  const effective = useMemo(() => effectiveValues(catalog, editor.doc), [catalog, editor.doc]);
  const changedIds = useMemo(() => new Set(editor.changes.map((change) => change.toggle_id)), [editor.changes]);
  const scoped = useMemo(() => catalog.filter((toggle) => groups.includes(toggle.group)), [catalog, groups]);
  const visible = useMemo(() => groupToggles(filterToggles(scoped, filter, effective)), [scoped, filter, effective]);

  if (scoped.length === 0) {
    return <EmptyState title="Nada para configurar aqui" description="Esta seção ainda não tem funções que possam ser ligadas ou desligadas." />;
  }
  return (
    <div className="space-y-6">
      <FilterBar filter={filter} onChange={setFilter} idPrefix={idPrefix} />
      {visible.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="Nenhuma função encontrada"
          description="Tente outro nome ou limpe os filtros."
          action={<Button variant="outline" onClick={() => setFilter(EMPTY_FILTER)}>Limpar filtros</Button>}
        />
      ) : visible.map((section) => (
        <section key={section.group} aria-labelledby={`${idPrefix}-${section.group}`} className="space-y-3">
          <h2 id={`${idPrefix}-${section.group}`} className="text-sm font-semibold tracking-wide text-muted-foreground">{section.label}</h2>
          <ul className="space-y-3">
            {section.items.map((toggle) => (
              <ToggleCard
                key={toggle.id}
                toggle={toggle}
                enabled={effective[toggle.id] ?? true}
                changed={changedIds.has(toggle.id)}
                parent={parentToggle(toggle, catalog)}
                blockedBy={blockedByParent(toggle, catalog, effective)}
                onChange={(value) => editor.setToggle(toggle, value)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
