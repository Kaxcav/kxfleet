/** Barra de filtros e ordenação do quadro. Cada escolha vira parâmetro do GET. */
import { Info } from "lucide-react";
import { Button, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";
import type { BoardLabel, BoardMember, BoardStage, DeadlineRule } from "../../../lib/ops/boards-api";
import {
  ALL, CRITICALITY_FILTER_OPTIONS, DEADLINE_OPTIONS, deadlineRuleText, DEFAULT_FILTERS, hasActiveFilters, KIND_FILTER_OPTIONS,
  ORDER_OPTIONS, SLA_OPTIONS, type BoardFilters,
} from "./quadro-logic";

const NO_ORDER = "default";

interface Option { value: string; label: string }

function Field({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange(value: string): void }) {
  return <div className="min-w-40">
    <Label className="mb-1 block text-xs text-muted-foreground">{label}</Label>
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

interface Props {
  filters: BoardFilters;
  onChange(next: BoardFilters): void;
  stages: BoardStage[];
  labels: BoardLabel[];
  members: BoardMember[];
  units: { id: string; name: string }[];
  rule: DeadlineRule | undefined;
}

export function QuadroFiltros({ filters, onChange, stages, labels, members, units, rule }: Props) {
  const set = <K extends keyof BoardFilters>(key: K, value: BoardFilters[K]) => onChange({ ...filters, [key]: value });
  const people = [{ value: ALL, label: "Todos" }, ...members.map((member) => ({ value: member.id, label: member.name }))];
  return <section aria-label="Filtros e ordenação" className="rounded-lg border p-3">
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Etapa" value={filters.stage} onChange={(value) => set("stage", value)} options={[{ value: ALL, label: "Todas etapas" }, ...stages.map((stage) => ({ value: stage.id, label: stage.title }))]} />
      <Field label="Ordenar por" value={filters.order || NO_ORDER} onChange={(value) => set("order", value === NO_ORDER ? "" : (value as BoardFilters["order"]))} options={[{ value: NO_ORDER, label: "Ordem padrão" }, ...ORDER_OPTIONS]} />
      <Field label="Prazo" value={filters.deadline} onChange={(value) => set("deadline", value as BoardFilters["deadline"])} options={DEADLINE_OPTIONS} />
      <Field label="SLA" value={filters.sla} onChange={(value) => set("sla", value as BoardFilters["sla"])} options={SLA_OPTIONS} />
      <Field label="Etiqueta" value={filters.label} onChange={(value) => set("label", value)} options={[{ value: ALL, label: "Todas as etiquetas" }, { value: "none", label: "Sem etiquetas" }, ...labels.map((label) => ({ value: label.id, label: label.name }))]} />
      <Field label="Responsável" value={filters.responsible} onChange={(value) => set("responsible", value)} options={people} />
      <Field label="Executor" value={filters.executor} onChange={(value) => set("executor", value)} options={people} />
      <Field label="Filial" value={filters.unit} onChange={(value) => set("unit", value)} options={[{ value: ALL, label: "Todas" }, ...units.map((unit) => ({ value: unit.id, label: unit.name }))]} />
      <Field label="Criticidade" value={filters.criticality} onChange={(value) => set("criticality", value as BoardFilters["criticality"])} options={CRITICALITY_FILTER_OPTIONS} />
      <Field label="Tipo" value={filters.kind} onChange={(value) => set("kind", value as BoardFilters["kind"])} options={KIND_FILTER_OPTIONS} />
      <Button type="button" variant="outline" size="sm" disabled={!hasActiveFilters(filters)} onClick={() => onChange(DEFAULT_FILTERS)}>Limpar filtros</Button>
    </div>
    {rule ? <p className="mt-3 flex items-start gap-2 text-xs text-muted-foreground"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />{deadlineRuleText(rule)}</p> : null}
  </section>;
}
