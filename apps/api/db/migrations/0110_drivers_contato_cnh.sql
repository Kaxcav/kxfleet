-- 0110_drivers_contato_cnh.sql — condutor com os campos da plataforma anterior: e-mail, WhatsApp, RG,
-- endereço, complemento e os arquivos da CNH (frente e verso).
-- O RG segue a regra do CPF: o servidor guarda só mascarado (rg_masked, últimos 2 caracteres à mostra).
-- Linhas antigas continuam válidas: os campos novos começam vazios. O e-mail passa a ser exigido pelo
-- servidor ao criar e ao editar, mas condutor antigo sem e-mail continua na lista.
-- Os arquivos da CNH ficam no armazenamento de objetos (nunca em endereço público): aqui só a chave,
-- o tamanho, o tipo e a impressão digital. A linha nasce "pendente" (confirmed_at nulo) quando a URL
-- de envio é assinada e vira confirmada quando o servidor confere o objeto enviado.

-- +goose Up
alter table drivers
  add column email              text not null default '',
  add column whatsapp           text not null default '',
  add column rg_masked          text not null default '',
  add column address            text not null default '',
  add column address_complement text not null default '';

create table driver_cnh_files (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  driver_id     uuid not null references drivers(id) on delete cascade,
  object_key    text not null unique,
  sha256        bytea not null,
  bytes         int not null check (bytes > 0),
  content_type  text not null,
  original_name text not null default '',
  uploaded_by   uuid references users(id) on delete set null,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (driver_id, sha256));
create index driver_cnh_files_driver_idx on driver_cnh_files (tenant_id, driver_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table driver_cnh_files enable row level security';
  execute 'alter table driver_cnh_files force row level security';
  execute 'create policy tenant_isolation on driver_cnh_files using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on driver_cnh_files to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists driver_cnh_files;
alter table drivers
  drop column if exists address_complement,
  drop column if exists address,
  drop column if exists rg_masked,
  drop column if exists whatsapp,
  drop column if exists email;
