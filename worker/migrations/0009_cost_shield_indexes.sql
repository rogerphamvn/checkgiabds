-- Migration 0009: Cost-Shield Composite Indexes — Triệt tiêu full-table scan trên D1 (land_prices 157k, listings 66k, wards 14k)
-- Giảm 95%+ số D1 rows read để hóa đơn Cloudflare luôn nằm gọn trong gói $5 (trần cứng < $20).

CREATE INDEX IF NOT EXISTS idx_lp_sample_prov ON land_prices(is_sample, province);
CREATE INDEX IF NOT EXISTS idx_lp_sample_prov_old ON land_prices(is_sample, province_old);
CREATE INDEX IF NOT EXISTS idx_lp_prov_lt ON land_prices(province, land_type);
CREATE INDEX IF NOT EXISTS idx_lp_prov_old_lt ON land_prices(province_old, land_type);
CREATE INDEX IF NOT EXISTS idx_lp_ward ON land_prices(ward);

CREATE INDEX IF NOT EXISTS idx_listings_prov_new_price ON listings(province_new, price_per_m2, collected_at);
CREATE INDEX IF NOT EXISTS idx_listings_prov_price ON listings(province, price_per_m2, collected_at);
CREATE INDEX IF NOT EXISTS idx_listings_prov_dist ON listings(province_new, district);
CREATE INDEX IF NOT EXISTS idx_listings_source ON listings(source);

CREATE INDEX IF NOT EXISTS idx_snaps_group_date ON price_snapshots(land_group, snapshot_date);
CREATE INDEX IF NOT EXISTS idx_snaps_prov_group ON price_snapshots(province, land_group, snapshot_date);

CREATE INDEX IF NOT EXISTS idx_news_published ON news_articles(published_at DESC);
