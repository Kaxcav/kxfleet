/** Regras puras das telas de configuração de manutenção e suprimentos (testadas em setup-logic.test.ts). */
import { OpsHttpError } from "../../../lib/ops-api";
import type {
  ApprovalContact, ApprovalLevel, CategoryRuleInput, DetailOwnerType, ExecutorMode, PartListType, SetupCategory,
} from "../../../lib/ops/setup-api";

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const FALLBACK_COLOR = "#e3e3e3"; // color-literal-ok: cor padrão de categoria gravada no cadastro

export function isHexColor(value: string): boolean {
  return HEX_COLOR.test(value.trim());
}

/** Aceita "dc3545" ou "#DC3545" e devolve "#dc3545"; texto que não é cor volta como veio (para o aviso de erro). color-literal-ok */
export function normalizeHex(value: string): string {
  const text = value.trim();
  const withHash = text.startsWith("#") ? text : `#${text}`;
  return HEX_COLOR.test(withHash) ? withHash.toLowerCase() : text;
}

/** Frase do servidor quando é erro de regra (400, já em português simples); nos demais erros, null. */
export function ruleErrorText(error: unknown): string | null {
  return error instanceof OpsHttpError && error.status === 400 && error.message ? error.message : null;
}

// ---------- regra da categoria ----------

export interface RuleDraft {
  enabled: boolean;
  executorMode: ExecutorMode;
  executorIds: string[];
  firstAccept: boolean;
  detailOwnerType: DetailOwnerType;
  responsibleId: string;
  partListType: PartListType;
}

export const EMPTY_RULE: RuleDraft = {
  enabled: false, executorMode: "trigger", executorIds: [], firstAccept: false, detailOwnerType: "responsible", responsibleId: "", partListType: "",
};

export function draftFromCategory(category: SetupCategory): RuleDraft {
  const rule = category.rule;
  if (!rule) return { ...EMPTY_RULE };
  return {
    enabled: true,
    executorMode: rule.executor_mode,
    executorIds: rule.executors.map((user) => user.id),
    firstAccept: rule.first_accept,
    detailOwnerType: rule.detail_owner_type,
    responsibleId: rule.responsible?.id ?? "",
    partListType: rule.part_list_type,
  };
}

/** null = pode aplicar; texto = o que falta. */
export function validateRuleDraft(draft: RuleDraft): string | null {
  if (!draft.enabled) return null;
  if (draft.executorMode === "specific" && draft.executorIds.length !== 1) return "Selecione o executor.";
  if (draft.executorMode === "group" && draft.executorIds.length === 0) return "Selecione os executores.";
  return null;
}

export function ruleInputFromDraft(draft: RuleDraft): CategoryRuleInput {
  if (!draft.enabled) {
    return { enabled: false, part_list_type: "", executor_mode: "trigger", executor_user_ids: [], first_accept: false, detail_owner_type: "responsible", responsible_id: "" };
  }
  const usesUsers = draft.executorMode !== "trigger";
  return {
    enabled: true,
    part_list_type: draft.partListType,
    executor_mode: draft.executorMode,
    executor_user_ids: usesUsers ? draft.executorIds : [],
    first_accept: draft.executorMode === "group" && draft.firstAccept,
    detail_owner_type: draft.detailOwnerType,
    responsible_id: draft.detailOwnerType === "responsible" ? draft.responsibleId : "",
  };
}

/** Quando o modo muda, o que não vale mais é limpo (um executor só no modo específico). */
export function changeExecutorMode(draft: RuleDraft, mode: ExecutorMode): RuleDraft {
  return {
    ...draft,
    executorMode: mode,
    executorIds: mode === "specific" ? draft.executorIds.slice(0, 1) : mode === "group" ? draft.executorIds : [],
    firstAccept: mode === "group" ? draft.firstAccept : false,
  };
}

export const EXECUTOR_MODE_LABELS: Record<ExecutorMode, string> = {
  trigger: "A partir do gatilho", specific: "Usuário específico", group: "Grupo de Usuários",
};

// ---------- níveis de aprovação ----------

export const MAX_APPROVAL_LEVELS = 6;

export const blankContact = (): ApprovalContact => ({ name: "", email: "", whatsapp: "", notify: true });

/** Renumera 1..n e descarta a aprovação direta do último nível (não há para onde subir). */
export function normalizeLevels(levels: ApprovalLevel[]): ApprovalLevel[] {
  return levels.map((level, index) => ({
    ...level,
    level: index + 1,
    direct_limit: index === levels.length - 1 ? null : level.direct_limit,
  }));
}

export function addLevel(levels: ApprovalLevel[]): ApprovalLevel[] {
  if (levels.length >= MAX_APPROVAL_LEVELS) return levels;
  return normalizeLevels([...levels, { level: levels.length + 1, direct_limit: null, contacts: [blankContact()] }]);
}

export function removeLevel(levels: ApprovalLevel[], index: number): ApprovalLevel[] {
  return normalizeLevels(levels.filter((_, i) => i !== index));
}

/** "1.500,50" e "1500.5" viram número; vazio vira null; inválido ou ≤ 0 vira NaN. */
export function parseMoney(text: string): number | null {
  const raw = text.trim().replace(/^R\$\s*/, "");
  if (raw === "") return null;
  const normalized = raw.includes(",") ? raw.replace(/\./g, "").replace(",", ".") : raw;
  const value = Number(normalized);
  return Number.isFinite(value) && value > 0 ? value : Number.NaN;
}

export function moneyToText(value: number | null): string {
  return value === null ? "" : new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

export function validateApprovalLevels(levels: ApprovalLevel[]): string | null {
  for (const level of levels) {
    if (level.contacts.length === 0) return `Nível ${level.level}: adicione ao menos um contato.`;
    for (const contact of level.contacts) {
      if (contact.name.trim() === "") return `Nível ${level.level}: informe o nome de cada contato.`;
      if (contact.notify && contact.email.trim() === "" && contact.whatsapp.trim() === "") {
        return `Nível ${level.level}: para notificar ${contact.name.trim()}, informe o e-mail ou o WhatsApp.`;
      }
    }
  }
  return null;
}

// ---------- informações do ativo ----------

/** Liga ou desliga uma informação; no máximo `max`. `blocked` = tentou passar do limite. */
export function toggleAssetField(selected: string[], key: string, max: number): { selected: string[]; blocked: boolean } {
  if (selected.includes(key)) return { selected: selected.filter((item) => item !== key), blocked: false };
  if (selected.length >= max) return { selected, blocked: true };
  return { selected: [...selected, key], blocked: false };
}
