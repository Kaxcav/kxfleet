-- 0038_form_links.sql — Formulário por link: um TERCEIRO (oficina, fornecedor,
-- motorista agregado) responde um formulário publicado por um link, sem usuário
-- no sistema; a resposta entra como um checklist normal (origem "link").
--
-- Por que tabela própria e não o portal por token existente (0030): os portais
-- ficam em colunas da própria entidade (O.S., orçamento, convite) e leem o
-- registro; aqui o link É o registro (validade, destinatário, código por e-mail,
-- versão fixada, resposta única) e um mesmo formulário tem vários links.
--
-- O token nunca é guardado: só o SHA-256 (token_hash) e os 4 últimos caracteres
-- para o admin reconhecer o link. Código por e-mail e comprovante também ficam
-- só como hash. RLS no padrão do projeto (tenant_isolation, FORCE).
--
-- Também libera notifications.user_id nulo para e-mail a destinatário externo
-- (o endereço vai em payload.to); entrega em notifications/queue.go.

-- +goose Up
create table form_links (
  id                  uuid primary key default uuidv7(),
  tenant_id           uuid not null references tenants(id),
  template_id         uuid not null references checklist_templates(id),
  -- o servidor exige ativo na criação (a ingestão exige veículo primário); a coluna
  -- aceita nulo só para o dia em que o contrato permitir link sem ativo
  vehicle_id          uuid references vehicles(id),
  recipient_email     text,
  require_email_code  boolean not null default false,
  note                text,
  token_hash          bytea not null unique,
  token_last4         text not null,
  expires_at          timestamptz not null,
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  cancelled_at        timestamptz,
  cancelled_by        uuid references users(id) on delete set null,
  -- versão PUBLICADA fixada na primeira abertura: a resposta daquele link usa sempre ela
  first_opened_at     timestamptz,
  template_version_id uuid references checklist_template_versions(id),
  -- resposta única: o link nasce sem resposta e recebe exatamente uma
  answered_at         timestamptz,
  checklist_id        uuid,
  answer_client_id    uuid,
  -- código por e-mail (hash) e comprovante de curta duração (hash)
  code_hash           bytea,
  code_expires_at     timestamptz,
  code_sent_at        timestamptz,
  receipt_hash        bytea,
  receipt_expires_at  timestamptz,
  check (not require_email_code or recipient_email is not null),
  check (expires_at > created_at)
);
create index form_links_template_idx on form_links (tenant_id, template_id, created_at desc);

-- arquivos enviados antes da resposta (presign): contam para o limite por link e
-- são conferidos no envio (a chave é derivada do link, nunca do cliente)
create table form_link_uploads (
  id           uuid primary key default uuidv7(),
  tenant_id    uuid not null references tenants(id),
  link_id      uuid not null references form_links(id) on delete cascade,
  object_key   text not null unique,
  sha256       bytea not null,
  bytes        int not null,
  content_type text not null,
  item_code    text,
  created_at   timestamptz not null default now(),
  unique (link_id, sha256)
);

grant select, insert, update, delete on form_links, form_link_uploads to kxfleet_api, kxfleet_worker;

alter table form_links enable row level security;
alter table form_links force row level security;
create policy tenant_isolation on form_links
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

alter table form_link_uploads enable row level security;
alter table form_link_uploads force row level security;
create policy tenant_isolation on form_link_uploads
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

-- e-mail a destinatário externo (sem usuário): user_id nulo, endereço em payload.to
alter table notifications alter column user_id drop not null;
alter table notifications add constraint notifications_recipient_chk
  check (user_id is not null or (channel = 'email' and payload ->> 'to' is not null));

-- +goose Down
alter table notifications drop constraint if exists notifications_recipient_chk;
delete from notifications where user_id is null;
alter table notifications alter column user_id set not null;
drop table if exists form_link_uploads;
drop table if exists form_links;
