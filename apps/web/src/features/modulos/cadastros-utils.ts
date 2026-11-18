/** Funções puras da tela de Condutores e cadastros (abas por `?tab=`, rótulos). */
import { EVENT_TYPE_LABELS, humanizeCode } from "../shared/labels";

export type CadastrosTab = "drivers" | "fields" | "templates" | "uploads" | "links";

export const CADASTROS_TABS: readonly CadastrosTab[] = ["drivers", "fields", "templates", "uploads", "links"];

/** Título e descrição da tela para cada aba (o Hub de Configurações abre a aba pelo `?tab=`). */
export const CADASTROS_TAB_INFO: Record<CadastrosTab, { title: string; description: string }> = {
  drivers: { title: "Condutores", description: "Habilitação (CNH) e checklists realizados de cada condutor." },
  fields: { title: "Campos customizados", description: "Campos extras para cadastrar em ativos, checklists, O.S. e condutores." },
  templates: { title: "Templates", description: "Modelos de e-mail e de mensagens que o sistema envia." },
  uploads: { title: "Uploads", description: "Importe ativos e condutores em massa e veja o histórico das importações." },
  links: { title: "Links externos", description: "Como pessoas de fora da empresa acessam o sistema por link, sem senha." },
};

/** Aba pedida na URL; qualquer valor desconhecido abre Condutores. */
export function tabFromSearch(value: string | undefined): CadastrosTab {
  return CADASTROS_TABS.find((tab) => tab === value) ?? "drivers";
}

export const CNH_CATEGORIES = ["A", "B", "C", "D", "E", "AB", "AC", "AD", "AE"] as const;

export const FIELD_TYPE_LABELS: Record<string, string> = {
  TEXT: "Texto",
  NUMERIC: "Número inteiro",
  DECIMAL: "Número com decimais",
  CURRENCY: "Moeda",
  DATETIME: "Data e hora",
  SINGLE_CHOICE: "Escolha única",
  MULTIPLE_CHOICE: "Múltipla escolha",
  BOOLEAN: "Sim ou não",
};

export const IMPORT_ENTITY_LABELS: Record<string, string> = { vehicles: "Ativos", drivers: "Condutores" };

/** "Quando enviar" do template: nome do evento em português (evento desconhecido vira texto legível). */
export function triggerLabel(trigger: string | undefined): string {
  if (!trigger) return "Envio manual";
  const known = (EVENT_TYPE_LABELS as Record<string, string>)[trigger];
  return known ?? humanizeCode(trigger);
}

/** Eventos que o usuário pode escolher como "Quando enviar". */
export const TRIGGER_OPTIONS: { value: string; label: string }[] = Object.entries(EVENT_TYPE_LABELS).map(([value, label]) => ({ value, label }));
