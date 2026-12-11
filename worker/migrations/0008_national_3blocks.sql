-- Migration 0008: Khối 1 (14.440 phường quy hoạch) + Khối 2 (Benchmark trung vị/P25-P75 64 tỉnh) + Khối 3 (Thống kê 32.816.287 thửa đất 59 tỉnh, đã vá lỗi Yên Bái)

CREATE TABLE IF NOT EXISTS parcel_province_stats (
  slug TEXT PRIMARY KEY,
  province TEXT NOT NULL,
  province_new TEXT,
  parcels INTEGER NOT NULL,
  parcels_bo_sung INTEGER NOT NULL DEFAULT 0,
  area_ha REAL NOT NULL DEFAULT 0,
  parcels_in_qhxd INTEGER NOT NULL DEFAULT 0,
  updated TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS market_price_benchmarks (
  province_slug TEXT NOT NULL,
  kind TEXT NOT NULL, -- 'all' | 'dat' | 'nha'
  province_new TEXT,
  n INTEGER NOT NULL,
  median_vnd_per_m2 REAL NOT NULL,
  p25 REAL NOT NULL,
  p75 REAL NOT NULL,
  updated TEXT NOT NULL,
  PRIMARY KEY (province_slug, kind)
);
CREATE INDEX IF NOT EXISTS idx_mpb_prov_new ON market_price_benchmarks(province_new);

CREATE TABLE IF NOT EXISTS ward_zoning_index (
  id TEXT PRIMARY KEY,
  province_slug TEXT NOT NULL,
  province_new TEXT,
  district_slug TEXT NOT NULL,
  ward_slug TEXT NOT NULL,
  title TEXT NOT NULL,
  n_layers INTEGER NOT NULL DEFAULT 0,
  layers_json TEXT NOT NULL,
  source_url TEXT
);
CREATE INDEX IF NOT EXISTS idx_wzi_prov ON ward_zoning_index(province_slug);
CREATE INDEX IF NOT EXISTS idx_wzi_prov_new ON ward_zoning_index(province_new);
CREATE INDEX IF NOT EXISTS idx_wzi_ward ON ward_zoning_index(ward_slug);
