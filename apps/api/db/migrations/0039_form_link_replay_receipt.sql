-- 0039_form_link_replay_receipt.sql — formulário por link: o reenvio idempotente (mesmo client_id)
-- passa a exigir o comprovante do código, como o envio. Ao responder, o comprovante em uso sai de
-- receipt_hash (deixa de valer para qualquer outra coisa) e fica guardado aqui, só como prova do
-- reenvio, com a mesma validade curta. Só o hash, nunca o valor.

-- +goose Up
alter table form_links
  add column answer_receipt_hash       bytea,
  add column answer_receipt_expires_at timestamptz;

-- +goose Down
alter table form_links
  drop column if exists answer_receipt_expires_at,
  drop column if exists answer_receipt_hash;
