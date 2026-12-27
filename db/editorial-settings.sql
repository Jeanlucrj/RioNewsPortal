CREATE TABLE IF NOT EXISTS editorial_settings (
  id text PRIMARY KEY,
  enabled_categories jsonb NOT NULL,
  daily_media_mode text NOT NULL DEFAULT 'auto',
  daily_video_quota integer NOT NULL DEFAULT 2,
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
