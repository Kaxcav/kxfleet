-- 0109_drivers_cpf_hash.sql — CPF do condutor conferido e sem repetição (adendo do teste de 19/11/2026).
-- O CPF continua guardado só mascarado (cpf_masked). Para recusar o mesmo CPF duas vezes na empresa,
-- o servidor grava também cpf_hash = HMAC-SHA256(chave de campos do servidor, tenant_id|11 dígitos)
-- em hexadecimal: compara sem guardar o número, e sem a chave não dá para descobrir o CPF por força
-- bruta. Linhas antigas ficam com '' (só têm o CPF mascarado) e não entram na trava de repetição.

-- +goose Up
alter table drivers add column cpf_hash text not null default '';
create unique index drivers_tenant_cpf_hash_key on drivers (tenant_id, cpf_hash) where cpf_hash <> '';

-- +goose Down
drop index if exists drivers_tenant_cpf_hash_key;
alter table drivers drop column if exists cpf_hash;
