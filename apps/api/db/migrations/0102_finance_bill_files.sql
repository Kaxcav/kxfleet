-- 0102_finance_bill_files.sql — Notas fiscais do lote (NF de Peças / NF de Serviços), enviadas por URL
-- assinada direto ao armazenamento. O arquivo nasce ligado à oficina e à empresa; ao conciliar, passa
-- a pertencer à fatura (bill_id). Um arquivo já usado numa fatura não serve a outra.

-- +goose Up
create table finance_bill_files (
  id                uuid primary key default uuidv7(),
  tenant_id         uuid not null references tenants(id) on delete cascade,
  service_center_id uuid not null references service_centers(id),
  bill_id           uuid references finance_bills(id) on delete set null,
  purpose           text not null check (purpose in ('nf_parts','nf_services')),
  object_key        text not null unique,
  sha256            bytea not null,
  bytes             int not null check (bytes > 0),
  content_type      text not null,
  original_name     text,
  uploaded_by       uuid references users(id) on delete set null,
  uploaded_via      text not null check (uploaded_via in ('client','workshop')),
  created_at        timestamptz not null default now(),
  unique (service_center_id, sha256));
create index finance_bill_files_bill_idx on finance_bill_files (bill_id);
create index finance_bill_files_center_idx on finance_bill_files (tenant_id, service_center_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table finance_bill_files enable row level security';
  execute 'alter table finance_bill_files force row level security';
  execute 'create policy tenant_isolation on finance_bill_files using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on finance_bill_files to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists finance_bill_files;
