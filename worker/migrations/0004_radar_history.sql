-- Radar cập nhật giá định kỳ 5 ngày: lịch sử mốc giá theo khu vực & nhật ký các lần chạy.
-- Chạy lại an toàn (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS price_snapshots (
  id TEXT PRIMARY KEY,
  snapshot_date TEXT NOT NULL,
  province TEXT NOT NULL,
  district TEXT DEFAULT '',
  ward TEXT DEFAULT '',
  land_group TEXT DEFAULT 'all',
  median_price REAL NOT NULL,
  p25 REAL DEFAULT 0,
  p75 REAL DEFAULT 0,
  n_listings INTEGER DEFAULT 0,
  created TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ps_lookup
  ON price_snapshots(province, district, land_group, snapshot_date);
CREATE INDEX IF NOT EXISTS idx_ps_date
  ON price_snapshots(snapshot_date);

CREATE TABLE IF NOT EXISTS radar_runs (
  id TEXT PRIMARY KEY,
  trigger_type TEXT NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  sources TEXT,
  new_listings INTEGER DEFAULT 0,
  total_listings INTEGER DEFAULT 0,
  snapshots_written INTEGER DEFAULT 0,
  changes_detected INTEGER DEFAULT 0,
  status TEXT NOT NULL,
  summary TEXT
);

CREATE INDEX IF NOT EXISTS idx_radar_runs_started
  ON radar_runs(started_at);
