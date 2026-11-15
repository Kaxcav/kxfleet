-- 0028_ops_review_fixes.sql — Correções apontadas na revisão do módulo ops.
--
-- 1) Índices nas colunas de token consultadas pelos portais PÚBLICOS. Sem eles,
--    cada requisição anônima fazia varredura completa da tabela — lentidão e um
--    vetor barato de negação de serviço, já que o endpoint não exige login.
--    São únicos porque o token é a credencial: dois registros com o mesmo token
--    seriam uma colisão de credencial, não um dado válido.
-- 2) Convite por fornecedor. O token de cotação era um só por aquisição e era
--    compartilhado com todos os convidados, enquanto o nome do fornecedor vinha
--    do corpo da requisição anônima. Qualquer convidado podia sobrescrever a
--    proposta de um concorrente. Agora cada fornecedor recebe o seu token e a
--    identidade passa a vir do convite, nunca do payload.
-- 3) Uma OS automática por não conformidade: o robô fazia select-depois-insert
--    sem trava, então dois cliques abriam duas OS para a mesma NC.
-- 4) CNPJ vazio deixa de colidir: com `default ''` e UNIQUE comum, o segundo
--    cadastro sem CNPJ falhava como "registro duplicado".
-- 5) Integridade das notas fiscais: service_order_id e unit_id ganham FK.

-- +goose Up

-- 1) tokens dos portais anônimos
create unique index if not exists service_orders_external_token_key on service_orders (external_token);
create unique index if not exists acquisitions_external_supplier_token_key on acquisitions (external_supplier_token);
create unique index if not exists budgets_external_token_key on budgets (external_token);

-- 2) convite por fornecedor
create table acquisition_invites (
  id             uuid primary key default uuidv7(),
  tenant_id      uuid not null references tenants(id),
  acquisition_id uuid not null references acquisitions(id) on delete cascade,
  supplier_name  text not null,
  distributor_id uuid references distributors(id),
  token          text not null default encode(gen_random_bytes(16), 'hex'),
  revoked_at     timestamptz,
  created_at     timestamptz not null default now(),
  unique (acquisition_id, supplier_name));
create unique index on acquisition_invites (token);
create index on acquisition_invites (tenant_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table acquisition_invites enable row level security';
  execute 'alter table acquisition_invites force row level security';
  execute 'create policy tenant_isolation on acquisition_invites using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on acquisition_invites to kxfleet_api, kxfleet_worker;

-- 3) no máximo uma OS por NC (parcial: nc_id é opcional na OS manual)
create unique index if not exists service_orders_nc_id_key on service_orders (nc_id) where nc_id is not null;

-- 4) CNPJ só é único quando preenchido
alter table distributors drop constraint if exists distributors_tenant_id_cnpj_key;
alter table service_centers drop constraint if exists service_centers_tenant_id_cnpj_key;
create unique index if not exists distributors_tenant_cnpj_key on distributors (tenant_id, cnpj) where cnpj <> '';
create unique index if not exists service_centers_tenant_cnpj_key on service_centers (tenant_id, cnpj) where cnpj <> '';

-- 5) integridade das notas fiscais
alter table fiscal_invoices
  add constraint fiscal_invoices_service_order_id_fkey
  foreign key (service_order_id) references service_orders(id) on delete set null;
alter table fiscal_invoices
  add constraint fiscal_invoices_unit_id_fkey
  foreign key (unit_id) references units(id);

-- +goose Down
alter table fiscal_invoices drop constraint if exists fiscal_invoices_unit_id_fkey;
alter table fiscal_invoices drop constraint if exists fiscal_invoices_service_order_id_fkey;
drop index if exists service_centers_tenant_cnpj_key;
drop index if exists distributors_tenant_cnpj_key;
alter table service_centers add constraint service_centers_tenant_id_cnpj_key unique (tenant_id, cnpj);
alter table distributors add constraint distributors_tenant_id_cnpj_key unique (tenant_id, cnpj);
drop index if exists service_orders_nc_id_key;
drop table if exists acquisition_invites;
drop index if exists budgets_external_token_key;
drop index if exists acquisitions_external_supplier_token_key;
drop index if exists service_orders_external_token_key;
