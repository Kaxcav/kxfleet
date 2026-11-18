-- 0091_acquisition_approvals_terms.sql — aprovação por alçada (quem aprovou, quando, em que valor)
-- e condições comerciais por fornecedor (frete, desconto, prazo de pagamento).

-- +goose Up
create table acquisition_approvals (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id) on delete cascade,
  acquisition_id uuid not null references acquisitions(id) on delete cascade,
  phase          text not null check (phase in ('3_technical_approval','4_commercial_approval')),
  decision       text not null check (decision in ('approved','refused')),
  user_id        uuid references users(id) on delete set null,
  user_name      text not null default '',
  level          int,
  amount         numeric(12,2) not null default 0 check (amount >= 0),
  reason         text not null default '',
  voided_at      timestamptz,
  created_at     timestamptz not null default now());
create index acquisition_approvals_acq_idx on acquisition_approvals (acquisition_id, created_at);
create unique index acquisition_approvals_one_active_uq on acquisition_approvals (acquisition_id, phase)
  where decision = 'approved' and voided_at is null;

create table acquisition_supplier_terms (
  id                 uuid primary key default uuidv7(),
  tenant_id          uuid not null references tenants(id) on delete cascade,
  acquisition_id     uuid not null references acquisitions(id) on delete cascade,
  supplier_name      text not null,
  freight            numeric(12,2) not null default 0 check (freight >= 0),
  discount           numeric(12,2) not null default 0 check (discount >= 0),
  payment_term_code  text not null default '',
  payment_term_text  text not null default '',
  payment_days       int not null default 0 check (payment_days >= 0),
  updated_at         timestamptz not null default now(),
  unique (acquisition_id, supplier_name));
create index acquisition_supplier_terms_tenant_idx on acquisition_supplier_terms (tenant_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['acquisition_approvals','acquisition_supplier_terms'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)', t);
    execute format('grant select, insert, update, delete on %I to kxfleet_api, kxfleet_worker', t);
  end loop;
end $$;
-- +goose StatementEnd

-- +goose Down
drop table if exists acquisition_supplier_terms;
drop table if exists acquisition_approvals;
