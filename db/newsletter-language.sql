ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS lang varchar(5) NOT NULL DEFAULT 'pt';
