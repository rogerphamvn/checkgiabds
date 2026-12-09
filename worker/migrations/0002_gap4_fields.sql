-- GAP-4: đồng bộ 4 trường v2 (province_new, ward, land_type, land_group) vào bảng listings
-- Khớp 1:1 với schema/pb_collections.json (bất biến I9).

ALTER TABLE listings ADD COLUMN province_new TEXT;
ALTER TABLE listings ADD COLUMN ward TEXT;
ALTER TABLE listings ADD COLUMN land_type TEXT;
ALTER TABLE listings ADD COLUMN land_group TEXT;

CREATE INDEX IF NOT EXISTS idx_listings_prov_new ON listings(province_new);
CREATE INDEX IF NOT EXISTS idx_listings_ward ON listings(ward);
CREATE INDEX IF NOT EXISTS idx_listings_land_type ON listings(land_type);
