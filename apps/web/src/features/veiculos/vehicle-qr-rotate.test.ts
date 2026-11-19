import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { ApiError } from "../../lib/api";
import type { Schema } from "../shared/api";
import { ERROR_MESSAGES } from "../shared/errors";
import {
  applyRotatedVehicleToCache,
  canManageVehicle,
  canRotateVehicleQr,
  QR_ROTATE_BUTTON_LABEL,
  QR_ROTATE_CONFIRM_DESCRIPTION,
  QR_ROTATE_ERROR_FALLBACK,
  qrRotateConfirmTitle,
  qrRotatedAlertDescription,
  qrRotateErrorMessage,
  qrRotateSuccessMessage,
  replaceVehicleInInfinitePages,
  type InfiniteVehiclePages,
} from "./vehicle-qr-rotate";

type Vehicle = Schema["Vehicle"];

const TENANT_A = "00000000-0000-4000-8000-000000000001";
const TENANT_B = "00000000-0000-4000-8000-000000000002";
const UNIT_POA = "00000000-0000-4000-8000-000000000010";
const UNIT_CWB = "00000000-0000-4000-8000-000000000020";

function makeVehicle(overrides: Partial<Vehicle> = {}): Vehicle {
  return {
    id: "00000000-0000-4000-8000-000000000100",
    tenant_id: TENANT_A,
    unit_id: UNIT_POA,
    plate: "QAT1234",
    kind: "truck",
    brand: "Volvo",
    model: "FH 540",
    year: 2024,
    fleet_number: "101",
    status: "active",
    odometer_km: 50000,
    qr_code: "1111222233334444",
    created_at: "2026-11-18T20:00:00Z",
    updated_at: "2026-11-18T20:00:00Z",
    ...overrides,
  };
}

describe("permissão para trocar o código QR e bloquear ativo", () => {
  it("libera para administrador da empresa, administrador do parceiro e gestor da empresa", () => {
    const vehicle = makeVehicle({ unit_id: null });

    expect(canRotateVehicleQr(undefined, vehicle)).toBe(false);

    expect(
      canRotateVehicleQr(
        {
          active_tenant: { id: TENANT_A },
          memberships: [{ role: "tenant_admin", scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A }],
        },
        vehicle,
      ),
    ).toBe(true);

    expect(
      canRotateVehicleQr(
        {
          active_tenant: { id: TENANT_A },
          memberships: [{ role: "partner_admin", scope_type: "partner", scope_id: "partner-1", tenant_id: null }],
        },
        vehicle,
      ),
    ).toBe(true);

    expect(
      canManageVehicle(
        {
          active_tenant: { id: TENANT_A },
          memberships: [{ role: "manager", scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A }],
        },
        vehicle,
      ),
    ).toBe(true);
  });

  it("respeita o escopo de filial do gestor e recusa vistoriador, motorista, somente leitura e outra empresa", () => {
    const poaVehicle = makeVehicle({ unit_id: UNIT_POA });
    const cwbVehicle = makeVehicle({ unit_id: UNIT_CWB });
    const unassignedVehicle = makeVehicle({ unit_id: null });

    const unitManager = {
      active_tenant: { id: TENANT_A },
      memberships: [{ role: "manager", scope_type: "unit", scope_id: UNIT_POA, tenant_id: TENANT_A }],
    };
    expect(canRotateVehicleQr(unitManager, poaVehicle)).toBe(true);
    expect(canRotateVehicleQr(unitManager, cwbVehicle)).toBe(false);
    expect(canRotateVehicleQr(unitManager, unassignedVehicle)).toBe(false);

    for (const role of ["inspector", "driver", "viewer"]) {
      expect(
        canRotateVehicleQr(
          {
            active_tenant: { id: TENANT_A },
            memberships: [{ role, scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A }],
          },
          poaVehicle,
        ),
      ).toBe(false);
    }

    expect(
      canRotateVehicleQr(
        {
          active_tenant: { id: TENANT_A },
          memberships: [
            { role: "manager", scope_type: "tenant", scope_id: TENANT_B, tenant_id: TENANT_B },
            { role: "viewer", scope_type: "tenant", scope_id: TENANT_A, tenant_id: TENANT_A },
          ],
        },
        poaVehicle,
      ),
    ).toBe(false);
  });

  it("usa a lista de permissões derivada quando memberships não vier preenchida", () => {
    expect(canRotateVehicleQr({ permissions: ["*"] })).toBe(true);
    expect(canRotateVehicleQr({ permissions: ["read:*", "vehicles:block"] })).toBe(true);
    expect(canRotateVehicleQr({ permissions: ["read:*", "vehicles:read"] })).toBe(false);
  });
});

describe("atualização do código QR em cache", () => {
  it("substitui o ativo nas páginas carregadas preservando páginas não alteradas", () => {
    const target = makeVehicle();
    const other = makeVehicle({ id: "00000000-0000-4000-8000-000000000200", plate: "ABC1D23", qr_code: "aaaa" });
    const rotated = { ...target, qr_code: "9999888877776666" };
    const page1 = { items: [target], next_cursor: target.id };
    const page2 = { items: [other], next_cursor: null };
    const initial: InfiniteVehiclePages = { pages: [page1, page2], pageParams: [undefined, target.id] };

    expect(replaceVehicleInInfinitePages(undefined, rotated)).toBeUndefined();

    const next = replaceVehicleInInfinitePages(initial, rotated);
    expect(next?.pages[0]?.items[0]?.qr_code).toBe("9999888877776666");
    expect(next?.pages[1]).toBe(page2);

    const unrelated = makeVehicle({ id: "00000000-0000-4000-8000-000000000999" });
    expect(replaceVehicleInInfinitePages(initial, unrelated)).toBe(initial);
  });

  it("atualiza ficha e listagem imediatamente no QueryClient sem invalidar o bootstrap", () => {
    const queryClient = new QueryClient();
    const before = makeVehicle();
    const after = { ...before, qr_code: "fedcba9876543210" };

    queryClient.setQueryData(["bootstrap", "default"], { active_tenant: { id: TENANT_A } });
    queryClient.setQueryData(["vehicle", TENANT_A, before.id], before);
    queryClient.setQueryData<InfiniteVehiclePages>(["vehicles", TENANT_A, undefined, undefined, undefined, undefined], {
      pages: [{ items: [before], next_cursor: null }],
      pageParams: [undefined],
    });

    applyRotatedVehicleToCache(queryClient, TENANT_A, after);

    expect(queryClient.getQueryData<Vehicle>(["vehicle", TENANT_A, before.id])?.qr_code).toBe("fedcba9876543210");
    const listCache = queryClient.getQueryData<InfiniteVehiclePages>([
      "vehicles",
      TENANT_A,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(listCache?.pages[0]?.items[0]?.qr_code).toBe("fedcba9876543210");
    expect(queryClient.getQueryState(["bootstrap", "default"])?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(["vehicle", TENANT_A, before.id])?.isInvalidated).toBe(true);
  });
});

describe("textos de confirmação, sucesso e erro da troca de QR", () => {
  it("informa que o código atual deixa de funcionar, a etiqueta precisa ser trocada e o app sincroniza", () => {
    expect(QR_ROTATE_BUTTON_LABEL).toBe("Trocar código QR");
    expect(qrRotateConfirmTitle("QAT1234")).toBe("Trocar o código QR de QAT1234?");
    expect(QR_ROTATE_CONFIRM_DESCRIPTION).toContain("deixa de funcionar");
    expect(QR_ROTATE_CONFIRM_DESCRIPTION).toContain("etiqueta colada no ativo");
    expect(QR_ROTATE_CONFIRM_DESCRIPTION).toContain("próxima sincronização");
    expect(qrRotateSuccessMessage("QAT1234")).toContain("QAT1234");
    expect(qrRotatedAlertDescription("QAT1234")).toContain("QAT1234");
  });

  it("mostra o motivo do servidor em português e protege contra erro técnico cru", () => {
    const forbidden = new ApiError(403, { type: "urn:kxfleet:forbidden", title: "Acesso negado", status: 403 });
    expect(qrRotateErrorMessage(forbidden)).toBe(ERROR_MESSAGES.forbidden);

    const notFound = new ApiError(404, { type: "urn:kxfleet:not_found", title: "Não encontrado", status: 404 });
    expect(qrRotateErrorMessage(notFound)).toBe(ERROR_MESSAGES.not_found);

    const conflictWithReason = new ApiError(409, {
      type: "urn:kxfleet:conflict",
      title: "Conflito",
      detail: "Não foi possível trocar o código deste ativo agora.",
      status: 409,
    });
    expect(qrRotateErrorMessage(conflictWithReason)).toBe("Não foi possível trocar o código deste ativo agora.");

    const sqlLeak = new ApiError(500, {
      type: "urn:kxfleet:internal",
      title: "Erro interno",
      detail: "pq: duplicate key value violates unique constraint",
      status: 500,
    });
    expect(qrRotateErrorMessage(sqlLeak)).toBe(ERROR_MESSAGES.server);

    expect(qrRotateErrorMessage(new Error("falha inesperada"))).toBe(QR_ROTATE_ERROR_FALLBACK);
  });
});
