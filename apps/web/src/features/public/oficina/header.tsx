import { MessageSquare, Printer } from "lucide-react";
import { Button } from "ui";
import { FillCard } from "../form-fill/layout";
import type { PublicState } from "./types";

/** Cabeçalho da O.S.: Pedido de orçamento · O.S. #, Empresa:, CNPJ:, Placa:, Modelo:, Imprimir e Conversas. */
export function OsHeader({ state, unread, onChat }: { state: PublicState; unread: number; onChat(): void }) {
  const { order } = state;
  return <FillCard className="mb-3">
    <h1 className="text-xl font-semibold leading-snug">Pedido de orçamento · O.S. #{order.code}</h1>
    <dl className="mt-3 grid gap-x-4 gap-y-2 text-base sm:grid-cols-2">
      <div><dt className="inline text-muted-foreground">Empresa: </dt><dd className="inline font-medium">{order.tenant_name}</dd></div>
      {order.tenant_cnpj ? <div><dt className="inline text-muted-foreground">CNPJ: </dt><dd className="inline font-medium">{order.tenant_cnpj}</dd></div> : null}
      <div><dt className="inline text-muted-foreground">Placa: </dt><dd className="inline font-mono font-medium">{order.vehicle_plate}</dd></div>
      <div><dt className="inline text-muted-foreground">Modelo: </dt><dd className="inline font-medium">{order.vehicle_model || "—"}</dd></div>
    </dl>
    <p className="mt-2 text-base text-muted-foreground">{state.phase_label}</p>
    <div className="mt-4 flex gap-3 print:hidden">
      <Button type="button" variant="outline" className="h-12 flex-1 text-base" onClick={() => window.print()}><Printer aria-hidden="true" />Imprimir</Button>
      <Button type="button" variant="outline" className="h-12 flex-1 text-base" onClick={onChat}><MessageSquare aria-hidden="true" />Conversas{unread > 0 ? ` (${unread})` : ""}</Button>
    </div>
  </FillCard>;
}
