CREATE TABLE IF NOT EXISTS app_sessions (
  sid text PRIMARY KEY,
  sess jsonb NOT NULL,
  expire timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_app_sessions_expire ON app_sessions (expire);
