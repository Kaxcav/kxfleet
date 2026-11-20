import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from "ui";
import { api } from "../../lib/api";
import { unwrap } from "../shared/api";
import { friendlyError } from "../shared/errors";
import { BUCKET_LABELS, buildSeriesQuery, seriesFilterNotice, seriesLabel, type ListFilters, type Period, type SeriesBucket } from "./checklist-list";

interface SeriesChartProps {
  tenantId: string;
  filters: ListFilters;
  period: Period;
  timeZone: string;
  bucket: SeriesBucket;
  /** Quando o usuário escolhe o agrupamento (Diário/Semanal/Mensal). */
  onBucketChange(bucket: SeriesBucket): void;
}

/**
 * Gráfico de linha "Checklists realizados". Se a série falhar ou vier vazia, mostra um aviso curto aqui
 * dentro e a tabela da página continua funcionando.
 */
export function ChecklistSeriesChart({ tenantId, filters, period, timeZone, bucket, onBucketChange }: SeriesChartProps) {
  const params = buildSeriesQuery(filters, period, timeZone, bucket);
  const notice = seriesFilterNotice(filters);
  const query = useQuery({
    queryKey: ["checklists-series", tenantId, params],
    queryFn: () => unwrap(api.GET("/checklists/series", { params: { query: params } })),
    retry: false,
  });
  const data = useMemo(
    () => (query.data?.points ?? []).map((point) => ({ label: seriesLabel(point.bucket_start, bucket, timeZone), total: point.count, problems: point.nok_count ?? 0 })),
    [query.data, bucket, timeZone],
  );
  return (
    <section aria-label="Gráfico de checklists realizados" className="rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Checklists realizados</h2>
          <p className="text-xs text-muted-foreground">Quantidade realizada</p>
        </div>
        <div className="w-40">
          <Label htmlFor="series-bucket" className="sr-only">Agrupar por</Label>
          <Select value={bucket} onValueChange={(next) => onBucketChange(next as SeriesBucket)}>
            <SelectTrigger id="series-bucket" aria-label="Agrupar por"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(BUCKET_LABELS) as SeriesBucket[]).map((key) => <SelectItem key={key} value={key}>{BUCKET_LABELS[key]}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      {notice ? (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {notice}
        </p>
      ) : null}
      <div className="mt-3 h-64">
        {query.isPending ? <Skeleton className="h-full w-full" /> : query.error ? (
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Não foi possível montar o gráfico agora. {friendlyError(query.error, { keepDetail: true })} A tabela abaixo continua disponível.</p>
        ) : data.length === 0 ? (
          <p className="flex h-full items-center justify-center text-sm text-muted-foreground">Sem registros neste período. Quando houver checklists realizados, o gráfico aparece aqui.</p>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} width={56} tickFormatter={(value: number) => value.toLocaleString("pt-BR")} />
              <Tooltip formatter={(value) => Number(value).toLocaleString("pt-BR")} contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, color: "var(--popover-foreground)" }} labelStyle={{ color: "var(--popover-foreground)" }} itemStyle={{ color: "var(--popover-foreground)" }} />
              <Line type="linear" dataKey="total" name="Checklists realizados" stroke="var(--primary)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              <Line type="linear" dataKey="problems" name="Com problemas apontados" stroke="var(--status-fail)" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />
              <Legend />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
    </section>
  );
}
