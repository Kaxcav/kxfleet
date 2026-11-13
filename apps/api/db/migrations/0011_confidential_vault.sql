-- 0011_confidential_vault.sql — Cofre LGPD (req. 6/7/8): campo sigiloso cifrado
-- em repouso no servidor. O valor em claro de um item sigiloso NUNCA é gravado:
-- vai cifrado em value_enc (AES-256-GCM, nonce‖ciphertext) com a classificação
-- legal e a versão de chave. value_sha256 prova a integridade do claro sem
-- revelá-lo. A constraint chk_confidential_vault é a garantia dura de que um
-- item confidential não carrega o claro nas colunas abertas (value_text/number).
-- checklist_items é particionada por completed_at; ALTER propaga às partições.

-- +goose Up
alter table checklist_items
  add column confidential   boolean not null default false,
  add column classification text,
  add column value_enc       bytea,
  add column value_sha256    bytea,
  add column key_version     text;

alter table checklist_items
  add constraint chk_confidential_vault check (
    confidential = false
    or (
      value_text is null
      and value_number is null
      and value_enc is not null
      and value_sha256 is not null
      and key_version is not null
      and classification in ('PII_ART5', 'SENSITIVE_ART11', 'OPERATIONAL_SECRET')
    )
  );

-- Histórico de break-glass consultável sobre o audit_log (a trilha imutável já
-- existe; esta view só projeta as revelações). RLS: herda audit_log.
create view confidential_reveals as
  select id,
         tenant_id,
         actor_user_id,
         target_id                 as checklist_id,
         diff ->> 'item_code'      as item_code,
         diff ->> 'classification' as classification,
         diff ->> 'justification'  as justification,
         diff ->> 'value_sha256'   as value_sha256,
         ip,
         created_at
  from audit_log
  where action = 'lgpd.reveal_confidential';

-- +goose Down
drop view if exists confidential_reveals;
alter table checklist_items drop constraint if exists chk_confidential_vault;
alter table checklist_items
  drop column if exists key_version,
  drop column if exists value_sha256,
  drop column if exists value_enc,
  drop column if exists classification,
  drop column if exists confidential;
