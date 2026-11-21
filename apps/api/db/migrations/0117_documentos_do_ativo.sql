-- +goose Up
-- Documentos do ativo (CRLV, apólice de seguro, contrato, laudos, nota fiscal, fotos cadastrais).
-- Os arquivos moram no armazenamento de objetos (MinIO/S3) com chave por empresa e ativo
-- (t/<tenant>/veh/<vehicle>/<sha256>.<ext>) e nunca têm endereço público: o envio e a leitura
-- usam sempre URL assinada curta.

create table vehicle_documents (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  vehicle_id    uuid not null references vehicles(id) on delete cascade,
  title         text not null check (char_length(btrim(title)) between 1 and 120),
  object_key    text not null unique,
  sha256        bytea not null,
  bytes         int not null check (bytes > 0),
  content_type  text not null,
  original_name text not null default '',
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  created_by    uuid references users(id) on delete set null,
  unique (vehicle_id, sha256)
);

create index vehicle_documents_vehicle_created_idx on vehicle_documents (vehicle_id, created_at);

alter table vehicle_documents enable row level security;
alter table vehicle_documents force row level security;
create policy tenant_isolation on vehicle_documents
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

grant select, insert, update, delete on vehicle_documents to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists vehicle_documents;
