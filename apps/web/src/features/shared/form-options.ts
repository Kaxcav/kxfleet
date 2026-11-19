/**
 * Opções de formulários para seletores (Checklists, Orquestrador e Usuários):
 * oculta rascunhos nunca publicados, rotula arquivados quando incluídos e diferencia nomes repetidos.
 */

export interface FormOptionInput {
  id: string;
  name: string;
  status?: string | null;
  current_version?: number | null;
  created_at?: string | null;
}

export interface FormOption {
  value: string;
  label: string;
}

export interface FormOptionsConfig {
  /** Inclui formulários arquivados que já foram publicados (útil para consultar checklists antigos). */
  includeArchived?: boolean;
  /** Fuso horário usado para formatar `created_at` ao diferenciar nomes iguais. */
  timeZone?: string;
}

const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

interface FormattedCreatedAt {
  date: string;
  dateTime?: string;
}

function formatCreatedAt(raw: string | null | undefined, timeZone: string): FormattedCreatedAt | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { date: `${trimmed.slice(8, 10)}/${trimmed.slice(5, 7)}/${trimmed.slice(0, 4)}` };
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return undefined;
  const parts = formatParts(parsed, timeZone);
  const day = parts.day;
  const month = parts.month;
  const year = parts.year;
  if (!day || !month || !year) return undefined;
  const date = `${day}/${month}/${year}`;
  const hour = parts.hour;
  const minute = parts.minute;
  return {
    date,
    dateTime: hour && minute ? `${date} às ${hour}:${minute}` : undefined,
  };
}

function formatParts(date: Date, timeZone: string): Record<string, string> {
  const resolve = (zone: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(date);
  let rawParts: Intl.DateTimeFormatPart[];
  try {
    rawParts = resolve(timeZone);
  } catch {
    rawParts = resolve(DEFAULT_TIME_ZONE);
  }
  const out: Record<string, string> = {};
  for (const part of rawParts) {
    if (part.type !== "literal") out[part.type] = part.value;
  }
  return out;
}

function normalizeSearchKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeLabelKey(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLocaleLowerCase("pt-BR");
}

function allDistinct(values: readonly (string | undefined)[]): boolean {
  const seen = new Set<string>();
  for (const value of values) {
    if (!value || seen.has(value)) return false;
    seen.add(value);
  }
  return true;
}

interface CandidateItem {
  id: string;
  baseLabel: string;
  version: number;
  created?: FormattedCreatedAt;
}

function disambiguateGroup(group: readonly CandidateItem[]): Map<string, string> {
  const result = new Map<string, string>();
  const first = group[0];
  if (group.length === 1 && first) {
    result.set(first.id, first.baseLabel);
    return result;
  }

  const byDate = group.map((item) => (item.created ? `${item.baseLabel} · criado em ${item.created.date}` : undefined));
  if (allDistinct(byDate)) {
    group.forEach((item, index) => {
      const label = byDate[index];
      if (label) result.set(item.id, label);
    });
    return result;
  }

  const byVersion = group.map((item) =>
    item.created ? `${item.baseLabel} · v${item.version} · criado em ${item.created.date}` : `${item.baseLabel} · v${item.version}`,
  );
  if (allDistinct(byVersion)) {
    group.forEach((item, index) => {
      const label = byVersion[index];
      if (label) result.set(item.id, label);
    });
    return result;
  }

  const sameVersion = new Set(group.map((item) => item.version)).size === 1;
  const detailed = group.map((item) => {
    const versionPart = sameVersion ? "" : ` · v${item.version}`;
    const timePart = item.created?.dateTime ?? item.created?.date;
    if (timePart) return `${item.baseLabel}${versionPart} · criado em ${timePart}`;
    return `${item.baseLabel} · v${item.version}`;
  });
  if (allDistinct(detailed)) {
    group.forEach((item, index) => {
      const label = detailed[index];
      if (label) result.set(item.id, label);
    });
    return result;
  }

  const counts = new Map<string, number>();
  for (const label of detailed) counts.set(label, (counts.get(label) ?? 0) + 1);
  const occurrence = new Map<string, number>();
  group.forEach((item, index) => {
    const label = detailed[index] ?? `${item.baseLabel} · v${item.version}`;
    if ((counts.get(label) ?? 0) > 1) {
      const next = (occurrence.get(label) ?? 0) + 1;
      occurrence.set(label, next);
      result.set(item.id, `${label} (${next})`);
    } else {
      result.set(item.id, label);
    }
  });
  return result;
}

/**
 * Monta as opções (valor + texto) a partir da lista de formulários da empresa.
 * Formulário nunca publicado (`current_version` <= 0) nunca entra; arquivado só entra com `includeArchived: true`.
 */
export function buildFormOptions(forms: readonly FormOptionInput[], config: FormOptionsConfig = {}): FormOption[] {
  const includeArchived = config.includeArchived === true;
  const timeZone = config.timeZone ?? DEFAULT_TIME_ZONE;
  const seenIds = new Set<string>();
  const candidates: CandidateItem[] = [];

  for (const form of forms) {
    const version = form.current_version ?? 0;
    if (version <= 0 || seenIds.has(form.id)) continue;
    const status = form.status ?? "active";
    if (status === "archived" && !includeArchived) continue;
    if (status !== "active" && status !== "archived") continue;
    seenIds.add(form.id);
    const trimmedName = form.name.trim() || "Formulário sem nome";
    const baseLabel = status === "archived" ? `${trimmedName} (arquivado)` : trimmedName;
    candidates.push({
      id: form.id,
      baseLabel,
      version,
      created: formatCreatedAt(form.created_at, timeZone),
    });
  }

  const groups = new Map<string, CandidateItem[]>();
  for (const item of candidates) {
    const key = normalizeLabelKey(item.baseLabel);
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  }

  const labelsById = new Map<string, string>();
  for (const group of groups.values()) {
    for (const [id, label] of disambiguateGroup(group)) {
      labelsById.set(id, label);
    }
  }

  return candidates.map((item) => ({
    value: item.id,
    label: labelsById.get(item.id) ?? item.baseLabel,
  }));
}

/** Filtra opções de formulário pelo texto visível, ignorando maiúsculas e acentos. */
export function filterFormOptions(options: readonly FormOption[], term: string): FormOption[] {
  const needle = normalizeSearchKey(term);
  if (!needle) return [...options];
  return options.filter((option) => normalizeSearchKey(option.label).includes(needle));
}

/**
 * Filtra e renomeia formulários de catálogos auxiliares (ex.: catálogo de robôs do Orquestrador)
 * aplicando exatamente as mesmas opções publicadas e desambiguadas de `buildFormOptions`.
 */
export function filterCatalogForms<T extends { id: string; name: string }>(
  forms: readonly T[],
  options: readonly FormOption[],
): T[] {
  const labelById = new Map(options.map((option) => [option.value, option.label]));
  const out: T[] = [];
  for (const form of forms) {
    const label = labelById.get(form.id);
    if (label !== undefined) {
      out.push(label === form.name ? form : { ...form, name: label });
    }
  }
  return out;
}
