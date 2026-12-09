-- D1 schema — mirror 1:1 của schema/pb_collections.json (4 collection) + users.
-- Chạy lại an toàn (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS listings (
  id TEXT PRIMARY KEY,
  source TEXT, url TEXT, title TEXT, addr TEXT, district TEXT, province TEXT,
  area_m2 REAL, price_vnd REAL, price_per_m2 REAL, price_kind TEXT,
  posted_text TEXT, image TEXT, kind TEXT, collected_at TEXT,
  lat REAL, lng REAL,
  created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listings_url ON listings(url);
CREATE INDEX IF NOT EXISTS idx_listings_created ON listings(created);
CREATE INDEX IF NOT EXISTS idx_listings_province ON listings(province);

CREATE TABLE IF NOT EXISTS land_prices (
  id TEXT PRIMARY KEY,
  province TEXT, province_old TEXT, ward TEXT, district_old TEXT, road TEXT, segment TEXT,
  land_type TEXT, price_per_m2 REAL, decision_no TEXT, effective_date TEXT,
  source_url TEXT, note TEXT, is_sample INTEGER DEFAULT 0,
  created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lp_province ON land_prices(province);
CREATE INDEX IF NOT EXISTS idx_lp_sample ON land_prices(is_sample);

CREATE TABLE IF NOT EXISTS agent_runs (
  id TEXT PRIMARY KEY,
  query TEXT, provider TEXT, model TEXT, status TEXT, duration_ms REAL, result TEXT,
  created TEXT NOT NULL, updated TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS saved_points (
  id TEXT PRIMARY KEY,
  name TEXT, lat REAL, lng REAL, addr TEXT, province TEXT, note TEXT,
  created TEXT NOT NULL, updated TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  token_key TEXT NOT NULL,
  created TEXT NOT NULL, updated TEXT NOT NULL
);
