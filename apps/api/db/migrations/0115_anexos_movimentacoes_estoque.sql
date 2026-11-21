-- 0115_anexos_movimentacoes_estoque.sql — anexos das movimentações de estoque (nota fiscal, comprovante e romaneio).
-- Os arquivos ficam no armazenamento de objetos (nunca em endereço público): o banco guarda a chave,
-- o resumo criptográfico (sha256), o tamanho, o tipo e o nome original. A linha nasce pendente
-- (confirmed_at nulo) ao emitir a URL assinada de envio e só passa a valer quando o servidor confere
-- o objeto enviado no armazenamento. Linhas antigas de stock_movements continuam válidas.

-- +goose Up
create table stock_movement_files (
  id            uuid primary key default uuidv7(),
  tenant_id     uuid not null references tenants(id) on delete cascade,
  movement_id   uuid not null references stock_movements(id) on delete cascade,
  object_key    text not null unique,
  sha256        bytea not null,
  bytes         int not null check (bytes > 0),
  content_type  text not null,
  original_name text not null default '',
  uploaded_by   uuid references users(id) on delete set null,
  confirmed_at  timestamptz,
  created_at    timestamptz not null default now(),
  unique (movement_id, sha256));
create index stock_movement_files_movement_idx on stock_movement_files (tenant_id, movement_id);

-- +goose StatementBegin
do $$
begin
  execute 'alter table stock_movement_files enable row level security';
  execute 'alter table stock_movement_files force row level security';
  execute 'create policy tenant_isolation on stock_movement_files using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)';
end $$;
-- +goose StatementEnd

grant select, insert, update, delete on stock_movement_files to kxfleet_api, kxfleet_worker;

-- +goose Down
drop table if exists stock_movement_files;
