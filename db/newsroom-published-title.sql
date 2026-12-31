-- Run only after the permanent redirects are serving the original in every language.
UPDATE news_articles AS copy SET is_draft = true
FROM news_articles AS original
WHERE original.id = 'a7f80ca1-4b78-48db-84e0-d0bf8a1436f1'
  AND original.slug = 'incendio-no-meier-mata-dois-bombeiros-e-consome-200-mil-litros-de-agua'
  AND original.is_manual AND NOT original.is_draft AND original.source = 'Olá Carioca'
  AND copy.is_manual AND NOT copy.is_draft AND copy.source = original.source
  AND copy.title = original.title AND copy.slug = original.slug || '-' || left(copy.id, 6)
  AND copy.id IN ('5a287a53-6509-4a77-8ec1-9e5181701e47',
    '41e49500-b840-4b59-b9e7-a4a3299cbefd',
    '1c1f999b-5903-4831-a343-a442d13ffa12',
    'd4b40de9-8e95-4411-889e-5a342cf2c518',
    'a4941b95-e7fe-4fdf-9e92-746365ff0798')
RETURNING copy.id;

CREATE UNIQUE INDEX IF NOT EXISTS newsroom_published_title_unique
ON news_articles (lower(btrim(regexp_replace(title, '[[:space:]]+', ' ', 'g'))))
WHERE is_manual AND NOT is_draft AND source = 'Olá Carioca';
