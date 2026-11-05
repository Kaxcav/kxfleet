-- 0010_rum_insert_policy.sql — Etapa 6: INSERT público em rum_samples.
-- POST /v1/rum é security: [] (shell web envia Web Vitals sem sessão). A
-- policy tenant_isolation exige tenant_id = app.tenant_id, o que negaria o
-- insert anônimo. Esta policy permissiva adicional libera SÓ o INSERT; o
-- SELECT continua protegido por tenant_isolation (policies permissivas são
-- OR-ed). Amostras RUM não carregam dado sensível (rota, lcp/inp/cls, UA).

-- +goose Up
create policy rum_public_insert on rum_samples for insert with check (true);

-- +goose Down
drop policy if exists rum_public_insert on rum_samples;
