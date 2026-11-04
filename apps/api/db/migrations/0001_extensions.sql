-- 0001_extensions.sql — Parte 8.3 da spec (transcrição integral).
-- Extensões, uuidv7() e o trigger function set_updated_at usado por toda
-- tabela com coluna updated_at.

-- +goose Up
create extension if not exists pgcrypto;
create extension if not exists citext;

-- +goose StatementBegin
create or replace function uuidv7() returns uuid language plpgsql as $$
declare ts bigint := floor(extract(epoch from clock_timestamp()) * 1000);
        buf bytea := gen_random_bytes(10);
begin
  return encode(
    set_byte(set_byte(
      decode(lpad(to_hex(ts), 12, '0'), 'hex') || buf,
      6, (get_byte(buf, 0) & 15) | 112),      -- versão 7
      8, (get_byte(buf, 2) & 63) | 128), 'hex')::uuid;  -- variante
end $$;
-- +goose StatementEnd

-- +goose StatementBegin
create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
-- +goose StatementEnd

-- +goose Down
drop function if exists set_updated_at();
drop function if exists uuidv7();
drop extension if exists citext;
drop extension if exists pgcrypto;
