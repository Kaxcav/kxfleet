/**
 * Regras puras, textos e atualização de cache da troca do código QR do ativo (`POST /vehicles/{id}/qr/rotate`).
 */
import type { QueryClient } from "@tanstack/react-query";
import { api, type Bootstrap } from "../../lib/api";
import { invalidateBusiness, unwrap, type Schema } from "../shared/api";
import { friendlyError } from "../shared/errors";

type Vehicle = Schema["Vehicle"];
type VehiclePage = Schema["VehiclePage"];

export interface VehicleAccessMembership {
  role: string;
  scope_type: string;
  scope_id: string;
  tenant_id?: string | null;
}

export interface VehicleAccessContext {
  active_tenant?: Pick<Bootstrap["active_tenant"], "id"> | null;
  permissions?: readonly string[];
  memberships?: readonly VehicleAccessMembership[];
}

export interface InfiniteVehiclePages {
  pages: VehiclePage[];
  pageParams: unknown[];
}

export const QR_ROTATE_BUTTON_LABEL = "Trocar código QR";

export const QR_ROTATE_CONFIRM_DESCRIPTION =
  "O código QR atual deixa de funcionar na hora. A etiqueta colada no ativo precisará ser trocada pela nova, e o aplicativo receberá o código novo automaticamente na próxima sincronização.";

export const QR_ROTATE_ERROR_FALLBACK = "Não foi possível trocar o código QR do ativo.";

export const QR_ROTATED_ALERT_TITLE = "Etiqueta nova pronta para impressão";

export function qrRotateConfirmTitle(plate: string): string {
  return `Trocar o código QR de ${plate}?`;
}

export function qrRotateSuccessMessage(plate: string): string {
  return `Código QR do ativo ${plate} trocado. Imprima a etiqueta nova.`;
}

export function qrRotatedAlertDescription(plate: string): string {
  return `O código anterior de ${plate} deixou de funcionar. Imprima a etiqueta nova abaixo e substitua o adesivo colado no ativo.`;
}

/** Traduz qualquer falha da troca do código QR para uma mensagem clara em português. */
export function qrRotateErrorMessage(error: unknown): string {
  return friendlyError(error, { fallback: QR_ROTATE_ERROR_FALLBACK, keepDetail: true });
}

/**
 * Mesma regra do servidor para bloquear/liberar e trocar código QR (`vehicles.go`):
 * administrador (da empresa ou do parceiro) ou gestor com escopo sobre a filial do ativo.
 */
export function canManageVehicle(
  context: VehicleAccessContext | undefined,
  vehicle?: Pick<Vehicle, "unit_id">,
): boolean {
  if (!context) return false;
  const tenantId = context.active_tenant?.id;
  if (context.memberships !== undefined) {
    const inActiveTenant = (membership: VehicleAccessMembership): boolean =>
      !tenantId || membership.tenant_id === tenantId;

    const isAdmin = context.memberships.some(
      (membership) =>
        (membership.scope_type === "partner" && membership.role === "partner_admin") ||
        (membership.role === "tenant_admin" && inActiveTenant(membership)),
    );
    if (isAdmin) return true;

    const isManager = context.memberships.some(
      (membership) => membership.role === "manager" && inActiveTenant(membership),
    );
    if (!isManager) return false;

    const isTenantWide = context.memberships.some(
      (membership) => membership.scope_type === "tenant" && inActiveTenant(membership),
    );
    if (isTenantWide || !vehicle) return true;
    if (!vehicle.unit_id) return false;

    return context.memberships.some(
      (membership) =>
        membership.scope_type === "unit" &&
        inActiveTenant(membership) &&
        membership.scope_id === vehicle.unit_id,
    );
  }

  const permissions = context.permissions ?? [];
  return permissions.includes("*") || permissions.includes("vehicles:block");
}

export const canRotateVehicleQr = canManageVehicle;

/** Substitui o ativo atualizado nas páginas carregadas da listagem de ativos. */
export function replaceVehicleInInfinitePages(
  current: InfiniteVehiclePages | undefined,
  updated: Vehicle,
): InfiniteVehiclePages | undefined {
  if (!current) return undefined;
  let changed = false;
  const pages = current.pages.map((page) => {
    let pageChanged = false;
    const items = page.items.map((item) => {
      if (item.id !== updated.id) return item;
      pageChanged = true;
      changed = true;
      return updated;
    });
    return pageChanged ? { ...page, items } : page;
  });
  return changed ? { ...current, pages } : current;
}

/** Atualiza imediatamente os dados em cache do ativo (ficha e listagem) e invalida as consultas de negócio. */
export function applyRotatedVehicleToCache(
  queryClient: QueryClient,
  tenantId: string,
  updated: Vehicle,
): void {
  if (tenantId) {
    queryClient.setQueryData<Vehicle>(["vehicle", tenantId, updated.id], updated);
  }
  queryClient.setQueriesData<Vehicle>({ queryKey: ["vehicle"] }, (current) =>
    current?.id === updated.id ? updated : current,
  );
  queryClient.setQueriesData<InfiniteVehiclePages>({ queryKey: ["vehicles"] }, (current) =>
    replaceVehicleInInfinitePages(current, updated),
  );
  invalidateBusiness(queryClient);
}

/** Chama `POST /vehicles/{id}/qr/rotate` e devolve o ativo já com o `qr_code` novo. */
export async function rotateVehicleQr(vehicleId: string): Promise<Vehicle> {
  return unwrap(api.POST("/vehicles/{id}/qr/rotate", { params: { path: { id: vehicleId } } }));
}
