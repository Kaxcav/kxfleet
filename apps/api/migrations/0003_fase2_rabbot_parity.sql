-- Fase 2 — snapshot operacional versionado por tenant para paridade Rabbot v3+.
-- O estado é carregado sob demanda e cada mutação substitui o documento JSONB.

-- +goose Up
CREATE TABLE IF NOT EXISTS ops_tenant_state (
  tenant_id text PRIMARY KEY,
  state_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE ops_tenant_state IS
  'Estado operacional completo da Fase 2, isolado pelo identificador textual do tenant.';
COMMENT ON COLUMN ops_tenant_state.state_json IS
  'Documento TenantOpsState: Kanban, OS, preventiva, suprimentos, P2P, robôs, finanças e cadastros.';
COMMENT ON COLUMN ops_tenant_state.updated_at IS
  'Momento da última persistência atômica do snapshot do tenant.';

CREATE INDEX IF NOT EXISTS ops_tenant_state_json_gin
  ON ops_tenant_state USING GIN (state_json jsonb_path_ops);
CREATE INDEX IF NOT EXISTS ops_tenant_state_boards_gin
  ON ops_tenant_state USING GIN ((state_json -> 'boards'));

-- +goose Down
DROP INDEX IF EXISTS ops_tenant_state_boards_gin;
DROP INDEX IF EXISTS ops_tenant_state_json_gin;
DROP TABLE IF EXISTS ops_tenant_state;
