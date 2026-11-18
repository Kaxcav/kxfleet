-- 0051_workshop_flow.sql — Oficina externa, parte 2: estado do fluxo da oficina por O.S.
-- (fase, rascunho, finalização), resultado da verificação por apontamento e arquivos enviados
-- por URL assinada. Mesma política de isolamento por empresa (RLS, FORCE) das tabelas vizinhas.
--
-- Fases: diagnostic (Diagnóstico em andamento) → regulation (Ag. Regulação) → execution
-- (Em execução) → completed (Finalizada, com a marca awaiting_conciliation). O step da O.S.
-- acompanha: diagnostic=open, regulation=waiting_approval, execution=in_progress, completed=completed.

-- +goose Up
create table service_order_workshop (
  service_order_id      uuid primary key references service_orders(id) on delete cascade,
  tenant_id             uuid not null references tenants(id) on delete cascade,
  phase                 text not null default 'diagnostic'
                        check (phase in ('diagnostic','regulation','execution','completed')),
  awaiting_conciliation boolean not null default false,
  -- recotação pedida pelo gestor, ainda não atendida pela oficina
  quote_request         text check (quote_request in ('all','items')),
  quote_request_message text,
  quote_request_at      timestamptz,
  -- o que está na regulação agora é só o complementar
  regulation_is_complementary boolean not null default false,
  draft                 jsonb,
  draft_updated_at      timestamptz,
  -- finalização
  finalized_at          timestamptz,
  finalize_client_id    uuid,
  finalize_files        jsonb,
  signer_name           text,
  conciliate_now        boolean,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now());
create index service_order_workshop_tenant_phase_idx on service_order_workshop (tenant_id, phase);
create trigger trg_updated_at before update on service_order_workshop for each row execute function set_updated_at();

create table workshop_files (
  id               uuid primary key default uuidv7(),
  tenant_id        uuid not null references tenants(id) on delete cascade,
  service_order_id uuid not null references service_orders(id) on delete cascade,
  link_id          uuid references service_order_links(id) on delete set null,
  purpose          text not null check (purpose in ('evidence','quote','execution','nf_parts','nf_services','boleto','signature')),
  object_key       text not null unique,
  sha256           bytea not null,
  bytes            int not null check (bytes > 0),
  content_type     text not null,
  original_name    text,
  created_at       timestamptz not null default now(),
  unique (service_order_id, sha256));
create index workshop_files_order_idx on workshop_files (service_order_id, created_at);

create table workshop_appointment_outcomes (
  appointment_id    uuid primary key references service_order_appointments(id) on delete cascade,
  tenant_id         uuid not null references tenants(id) on delete cascade,
  service_order_id  uuid not null references service_orders(id) on delete cascade,
  outcome           text not null check (outcome in ('compliant','non_compliant','not_performed')),
  evidence_file_ids uuid[] not null default '{}',
  updated_at        timestamptz not null default now());
create index workshop_appointment_outcomes_order_idx on workshop_appointment_outcomes (service_order_id);

-- +goose StatementBegin
do $$
declare t text;
begin
  foreach t in array array['service_order_workshop','workshop_files','workshop_appointment_outcomes']
  loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format(
      'create policy tenant_isolation on %I using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
      t);
  end loop;
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on service_order_workshop, workshop_files, workshop_appointment_outcomes
  to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists workshop_appointment_outcomes;
drop table if exists workshop_files;
drop table if exists service_order_workshop;
