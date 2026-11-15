-- 0022_ops_fiscal_invoices.sql — Financeiro: notas fiscais lançadas pelo cliente
-- e conciliadas contra a OS real (match OS × NF). A nota guarda apenas o que o
-- cliente digita (número/série/chave/fornecedor/valor) e o vínculo com a OS real
-- (service_order_id). O valor da OS, a divergência e o status de match são
-- DERIVADOS em leitura a partir de service_orders.actual_cost — nada inventado.
-- O orçamento (budget) entra quando o módulo Aquisições existir.
-- reconcile_status guarda a decisão manual do operador sobre a divergência.

-- +goose Up
create table fiscal_invoices (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id),
  nf_number        text not null,
  nf_series        text not null default '1',
  access_key       text not null default '',
  supplier_name    text not null default '',
  unit_id          uuid,
  service_order_id uuid,
  nf_amount        numeric(14,2) not null default 0,
  issued_at        timestamptz,
  due_at           timestamptz,
  reconcile_status text not null default '' check (reconcile_status in ('', 'reconciled', 'contested')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (tenant_id, nf_number, nf_series));
create index on fiscal_invoices (tenant_id);
create index on fiscal_invoices (service_order_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table fiscal_invoices enable row level security';
  execute 'alter table fiscal_invoices force row level security';
  execute 'create policy tenant_isolation on fiscal_invoices using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on fiscal_invoices to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists fiscal_invoices;
