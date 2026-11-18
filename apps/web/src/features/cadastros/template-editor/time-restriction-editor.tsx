import { Plus, Trash2 } from "lucide-react";
import { Button, Input, Switch } from "ui";
import { DEFAULT_RANGE, WEEK_DAYS, periodFor, toggleDay, updateRanges, type TimePeriodDef, type TimeRange } from "./settings";

interface TimeRestrictionEditorProps {
  idPrefix: string;
  enabled: boolean;
  periods: TimePeriodDef[];
  disabled: boolean;
  onEnabled(enabled: boolean): void;
  onPeriods(periods: TimePeriodDef[]): void;
}

/** Restrição de horário: liga/desliga e, por dia da semana, uma ou mais faixas HH:MM–HH:MM. */
export function TimeRestrictionEditor({ idPrefix, enabled, periods, disabled, onEnabled, onPeriods }: TimeRestrictionEditorProps) {
  const unknownDays = periods.filter((period) => !WEEK_DAYS.some((day) => day.value === period.week_day));
  const setRange = (day: string, index: number, patch: Partial<TimeRange>) => onPeriods(updateRanges(periods, day, (hours) => hours.map((range, i) => (i === index ? { ...range, ...patch } : range))));
  return <fieldset className="rounded-md border p-3">
    <legend className="px-1 text-sm font-medium">Restrição de horário</legend>
    <label className="flex items-center gap-2 text-sm"><Switch checked={enabled} disabled={disabled} onCheckedChange={onEnabled} />Só permitir o preenchimento nos horários abaixo (hora local do aparelho)</label>
    {enabled ? <div className="mt-3 space-y-2">
      {WEEK_DAYS.map((day) => {
        const period = periodFor(periods, day.value);
        const base = `${idPrefix}-${day.value}`;
        return <div key={day.value} className="flex flex-wrap items-start gap-3 rounded-md border bg-muted/30 p-2">
          <label className="flex w-44 items-center gap-2 pt-1.5 text-sm"><Switch checked={Boolean(period)} disabled={disabled} onCheckedChange={(on) => onPeriods(toggleDay(periods, day.value, on))} />{day.label}</label>
          {period ? <div className="flex flex-1 flex-col gap-2">
            {period.hours.map((range, index) => <div key={index} className="flex flex-wrap items-center gap-2">
              <label htmlFor={`${base}-from-${index}`} className="text-xs text-muted-foreground">Das</label>
              <Input id={`${base}-from-${index}`} type="time" className="h-8 w-28" disabled={disabled} value={range.from} onChange={(event) => setRange(day.value, index, { from: event.target.value })} />
              <label htmlFor={`${base}-to-${index}`} className="text-xs text-muted-foreground">às</label>
              <Input id={`${base}-to-${index}`} type="time" className="h-8 w-28" disabled={disabled} value={range.to} onChange={(event) => setRange(day.value, index, { to: event.target.value })} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Remover faixa ${index + 1} de ${day.label}`} disabled={disabled || period.hours.length === 1} onClick={() => onPeriods(updateRanges(periods, day.value, (hours) => hours.filter((_, i) => i !== index)))}><Trash2 aria-hidden="true" /></Button>
            </div>)}
            <div><Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => onPeriods(updateRanges(periods, day.value, (hours) => [...hours, { ...DEFAULT_RANGE }]))}><Plus aria-hidden="true" />Adicionar faixa</Button></div>
          </div> : <span className="pt-1.5 text-xs text-muted-foreground">Sem permissão neste dia</span>}
        </div>;
      })}
      {unknownDays.map((period) => <div key={period.week_day} className="flex items-center gap-3 rounded-md border border-status-fail/40 p-2 text-sm">
        <span>Dia inválido: “{period.week_day}”</span>
        <Button type="button" variant="ghost" size="icon" aria-label={`Remover dia inválido ${period.week_day}`} disabled={disabled} onClick={() => onPeriods(periods.filter((entry) => entry !== period))}><Trash2 aria-hidden="true" /></Button>
      </div>)}
    </div> : null}
  </fieldset>;
}
