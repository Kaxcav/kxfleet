-- 0106_portal_token_hashes.sql — links de aprovação de orçamento (budgets) e convites de cotação
-- (acquisition_invites) passam para o mesmo desenho do link da oficina (0050): só o hash do token
-- (SHA-256) é guardado; o link completo aparece UMA vez, na resposta de quem o gera; tem validade
-- (30 dias); reemitir troca o hash e o anterior deixa de abrir.
--
-- Como o código que cria orçamento e convite (aquisicoes.go) é de outra frente e lê a coluna de texto
-- logo após o insert, o texto puro vive só até o fim da transação que gera o link:
--   1. gatilho BEFORE INSERT: gera o token (43 caracteres, 32 bytes aleatórios), grava o hash e os 4
--      últimos caracteres; a linha que o INSERT devolve ainda traz o texto, e é esta a única vez;
--   2. gatilho AFTER INSERT adiado (roda no COMMIT): apaga o texto da coluna.
-- Depois disso a coluna fica vazia para sempre: nenhuma listagem devolve mais o token. Quando a frente
-- de Aquisição mover a geração para o Go (como a oficina faz), os dois gatilhos e a coluna de texto
-- podem sair.
--
-- Linhas que já existem: o hash é calculado do token atual, o texto é apagado e o convite, que não
-- expirava, ganha validade de 30 dias a partir desta migration (o link já enviado continua abrindo).

-- +goose Up
-- ---------- orçamentos ----------
alter table budgets
  add column external_token_hash bytea,
  add column external_token_last4 text;
update budgets set external_token_hash = sha256(convert_to(external_token, 'UTF8')), external_token_last4 = right(external_token, 4);
update budgets set external_token = '';
alter table budgets alter column external_token set default '';
drop index if exists budgets_external_token_key;
drop index if exists budgets_external_token_active_idx;
create unique index budgets_external_token_hash_key on budgets (external_token_hash) where external_token_hash is not null;

-- ---------- convites de cotação ----------
alter table acquisition_invites
  add column token_hash bytea,
  add column token_last4 text,
  add column expires_at timestamptz;
update acquisition_invites set token_hash = sha256(convert_to(token, 'UTF8')), token_last4 = right(token, 4),
       expires_at = now() + interval '30 days';
update acquisition_invites set token = '';
alter table acquisition_invites alter column token set default '';
alter table acquisition_invites alter column expires_at set default (now() + interval '30 days');
drop index if exists acquisition_invites_token_idx;
create unique index acquisition_invites_token_hash_key on acquisition_invites (token_hash) where token_hash is not null;

-- +goose StatementBegin
create function portal_token_issue() returns trigger language plpgsql as $$
declare
  tok text;
begin
  -- token explícito (carga de dados antiga ou teste) é guardado como veio; vazio = gera um novo
  if tg_table_name = 'budgets' then
    tok := new.external_token;
  else
    tok := new.token;
  end if;
  if tok is null or tok = '' then
    tok := translate(encode(gen_random_bytes(32), 'base64'), '+/=' || E'\n', '-_');
  end if;
  if tg_table_name = 'budgets' then
    new.external_token := tok;
    new.external_token_hash := sha256(convert_to(tok, 'UTF8'));
    new.external_token_last4 := right(tok, 4);
  else
    new.token := tok;
    new.token_hash := sha256(convert_to(tok, 'UTF8'));
    new.token_last4 := right(tok, 4);
  end if;
  return new;
end $$;

-- apaga o texto do token quando a transação que gerou o link termina
create function portal_token_wipe() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'budgets' then
    update budgets set external_token = '' where id = new.id and external_token <> '';
  else
    update acquisition_invites set token = '' where id = new.id and token <> '';
  end if;
  return null;
end $$;
-- +goose StatementEnd

create trigger budgets_token_issue before insert on budgets
  for each row execute function portal_token_issue();
create constraint trigger budgets_token_wipe after insert on budgets
  deferrable initially deferred for each row execute function portal_token_wipe();
create trigger acquisition_invites_token_issue before insert on acquisition_invites
  for each row execute function portal_token_issue();
create constraint trigger acquisition_invites_token_wipe after insert on acquisition_invites
  deferrable initially deferred for each row execute function portal_token_wipe();

-- +goose Down
drop trigger if exists acquisition_invites_token_wipe on acquisition_invites;
drop trigger if exists acquisition_invites_token_issue on acquisition_invites;
drop trigger if exists budgets_token_wipe on budgets;
drop trigger if exists budgets_token_issue on budgets;
drop function if exists portal_token_wipe();
drop function if exists portal_token_issue();

-- o texto antigo não existe mais (só o hash): quem desfaz recebe tokens novos e os links já enviados deixam de abrir
alter table acquisition_invites alter column token set default encode(gen_random_bytes(16), 'hex');
update acquisition_invites set token = encode(gen_random_bytes(16), 'hex');
drop index if exists acquisition_invites_token_hash_key;
create unique index acquisition_invites_token_idx on acquisition_invites (token);
alter table acquisition_invites drop column expires_at, drop column token_last4, drop column token_hash;

alter table budgets alter column external_token set default encode(gen_random_bytes(12), 'hex');
update budgets set external_token = encode(gen_random_bytes(12), 'hex');
drop index if exists budgets_external_token_hash_key;
create unique index budgets_external_token_key on budgets (external_token);
create index budgets_external_token_active_idx on budgets (external_token) where external_token_revoked_at is null;
alter table budgets drop column external_token_last4, drop column external_token_hash;
