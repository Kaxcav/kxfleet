/**
 * Esquema dos parâmetros de busca (query string) compartilhado por todo o app.
 *
 * Módulo folha (não importa nada): define o contrato `AppSearch` consumido tanto
 * pelo roteador (`app/router.tsx`, que o valida) quanto pela camada de
 * apresentação (`features/shared/links.ts`, shell). Extraí-lo para cá quebra o
 * ciclo de dependência roteador <-> features/shell (Tarjan SCC = 0) sem violar o
 * firewall de camadas do ADR-001.
 */
export interface AppSearch {
  tenant?: string;
  unit?: string;
  period?: "today" | "7d" | "30d" | "month";
  from?: string;
  to?: string;
  q?: string;
  redirect?: string;
  token?: string;
  tab?: string;
  result?: "approved" | "approved_with_restrictions" | "rejected";
  status?: "open" | "in_progress" | "resolved" | "dismissed" | "active" | "blocked" | "maintenance" | "inactive" | "triggered" | "acknowledged";
  severity?: "low" | "medium" | "high" | "critical";
  vehicle_id?: string;
  inspector_user_id?: string;
  unit_id?: string;
  nc_category_id?: string;
  attention?: string;
  tour?: string;
  /** Filtros da tela de Checklists (formulário, origem, filtro por questão e linhas por página). */
  formulario?: string;
  origem?: "app" | "link";
  questao?: string;
  modo?: "contains" | "not_contains";
  texto?: string;
  linhas?: "20" | "50" | "100";
}
