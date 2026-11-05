import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "ui";

interface FilterSelectProps {
  id: string;
  label: string;
  value?: string;
  allLabel: string;
  options: { value: string; label: string }[];
  onChange(value: string | undefined): void;
}
export function FilterSelect({ id, label, value, allLabel, options, onChange }: FilterSelectProps) {
  return <div className="min-w-40"><Label htmlFor={id} className="sr-only">{label}</Label><Select value={value ?? "all"} onValueChange={(next) => onChange(next === "all" ? undefined : next)}><SelectTrigger id={id} aria-label={label} className="bg-card"><SelectValue placeholder={allLabel} /></SelectTrigger><SelectContent><SelectItem value="all">{allLabel}</SelectItem>{options.map((option) => <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>)}</SelectContent></Select></div>;
}
