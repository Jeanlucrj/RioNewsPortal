CREATE TABLE IF NOT EXISTS dining_catalog (
  venue_id text PRIMARY KEY,
  added_on date
);

CREATE TABLE IF NOT EXISTS dining_picks (
  day date NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 5),
  venue_id text NOT NULL,
  PRIMARY KEY (day, position),
  UNIQUE (day, venue_id)
);
