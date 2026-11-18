-- 0070_stock_items_inventory.sql — Almoxarifado: colunas do inventário (código do cliente,
-- tipo da peça, aplicação) e travas de saldo (nunca negativo, reservado nunca passa do saldo).

-- +goose Up
alter table stock_items
  add column client_code text not null default '',
  add column kind        text not null default 'new'
    check (kind in ('new','refurbished','obsolete','scrap')),
  add column application text not null default 'both'
    check (application in ('fleet','operational','both'));

-- not valid: linhas antigas não são revalidadas, toda escrita nova é.
alter table stock_items
  add constraint stock_items_balance_nonneg check (balance >= 0) not valid,
  add constraint stock_items_reserved_nonneg check (reserved >= 0) not valid,
  add constraint stock_items_reserved_within_balance check (reserved <= balance) not valid;

-- +goose Down
alter table stock_items
  drop constraint if exists stock_items_reserved_within_balance,
  drop constraint if exists stock_items_reserved_nonneg,
  drop constraint if exists stock_items_balance_nonneg,
  drop column if exists application,
  drop column if exists kind,
  drop column if exists client_code;
