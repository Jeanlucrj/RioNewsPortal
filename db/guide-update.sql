-- Additive migration. Existing guide bodies and publication dates stay intact.
ALTER TABLE news_articles ADD COLUMN IF NOT EXISTS guide_update json;
