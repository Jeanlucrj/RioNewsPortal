CREATE TABLE IF NOT EXISTS google_sitemap_deliveries (
  article_id text NOT NULL,
  url text NOT NULL,
  sitemap text NOT NULL,
  first_sent timestamptz NOT NULL,
  last_sent timestamptz NOT NULL,
  PRIMARY KEY (article_id, url, sitemap)
);
