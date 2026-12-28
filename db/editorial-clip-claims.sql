-- Preserve every historical assignment, including legacy duplicates.
-- One atomic migration. No rewrite of news_articles or editorial_videos.
DO $migration$
BEGIN
  LOCK TABLE news_articles, editorial_videos IN SHARE ROW EXCLUSIVE MODE;
  CREATE OR REPLACE FUNCTION editorial_clip_key(url text) RETURNS text
  LANGUAGE sql IMMUTABLE STRICT AS $key$
    SELECT coalesce(
      'pexels:' || substring(url from '(?i)^https?://videos\.pexels\.com/video-files/([0-9]+)/'),
      'pixabay:' || substring(url from '(?i)^https?://cdn\.pixabay\.com/(?:video|vimeo)/.*/([0-9]+)[_./-]'),
      regexp_replace(url, '[?#].*$', '')
    )
  $key$;

  CREATE TABLE IF NOT EXISTS editorial_clip_claims (clip_key text PRIMARY KEY);
  INSERT INTO editorial_clip_claims
    SELECT editorial_clip_key(guide_update->>'videoUrl') FROM news_articles WHERE guide_update->>'videoUrl' IS NOT NULL
    UNION SELECT editorial_clip_key(video_url) FROM editorial_videos WHERE video_url IS NOT NULL
    UNION VALUES ('pexels:35933207'), ('pixabay:250307'), ('pixabay:151031'), ('pexels:29361041'), ('pexels:7986423')
  ON CONFLICT DO NOTHING;

  CREATE OR REPLACE FUNCTION protect_editorial_clip() RETURNS trigger LANGUAGE plpgsql AS $lock$
  BEGIN
    IF TG_OP='DELETE' OR (TG_OP='UPDATE' AND NEW IS DISTINCT FROM OLD) THEN
      RAISE EXCEPTION 'Editorial media already fixed';
    ELSIF TG_OP='INSERT' AND NEW.video_url IS NOT NULL THEN
      INSERT INTO editorial_clip_claims VALUES (editorial_clip_key(NEW.video_url));
    END IF;
    RETURN NEW;
  END $lock$;
  DROP TRIGGER IF EXISTS protect_editorial_clip ON editorial_videos;
  CREATE TRIGGER protect_editorial_clip AFTER INSERT OR UPDATE OR DELETE ON editorial_videos
    FOR EACH ROW EXECUTE FUNCTION protect_editorial_clip();
END $migration$;
