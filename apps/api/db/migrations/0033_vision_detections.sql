-- 0033_vision_detections.sql — IA Visual: pipeline de inspeção por imagem sobre
-- as fotos reais já salvas no storage (checklist_photos). Cada detecção é um
-- achado real computado a partir dos bytes da foto (qualidade/legibilidade pelo
-- provider embutido, ou classe/avaria por um modelo externo plugado via
-- ml_models.provider). O resultado passa por revisão humana (status) e uma
-- detecção crítica confirmada vira não conformidade (nc_id). Nada é inventado:
-- sem foto não há detecção.

-- +goose Up
create table vision_detections (
  id           uuid primary key default uuidv7(),
  tenant_id    uuid not null references tenants(id),
  checklist_id uuid not null,
  completed_at timestamptz not null,
  photo_id     uuid not null references checklist_photos(id) on delete cascade,
  item_code    text not null default '',
  model_id     uuid references ml_models(id) on delete set null,
  provider     text not null,
  label        text not null,
  score        numeric(5,4) not null default 0,
  severity     text not null check (severity in ('low','medium','high','critical')),
  bbox         jsonb,
  status       text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  nc_id        uuid references nonconformities(id) on delete set null,
  reviewed_by  uuid references users(id),
  reviewed_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now());
create index on vision_detections (tenant_id, checklist_id);
create index on vision_detections (tenant_id, status, severity);

-- +goose StatementBegin
do $$
begin
  execute 'alter table vision_detections enable row level security';
  execute 'alter table vision_detections force row level security';
  execute 'create policy tenant_isolation on vision_detections using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on vision_detections to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists vision_detections;
