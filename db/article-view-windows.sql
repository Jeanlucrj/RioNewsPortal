CREATE TABLE IF NOT EXISTS article_view_windows (
  view_key text PRIMARY KEY,
  counted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_view_windows_time ON article_view_windows (counted_at);
