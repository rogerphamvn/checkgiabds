-- 0011: Chuẩn hoá toàn diện bảng `land_prices` (573.821 dòng, 34/34 tỉnh) + tạo bảng tổng hợp chính xác `land_price_summary`
-- Sửa dứt điểm các dòng nhân nhầm 100x/1000x từ nguồn 2020-2025, chuẩn hoá mã loại đất, bỏ lặp tên tỉnh trong cột ward/province_old.

-- 1. Xoá dòng tiêu đề rác (Cà Mau price_per_m2 = 1)
DELETE FROM land_prices WHERE price_per_m2 < 100 OR road = 'Tên đường / Đoạn đường';

-- 2. Sửa chính xác 11 dòng Bình Thuận cũ (QĐ 25/2020) bị nhân nhầm 1000x (1,4 tỷ -> 1,4 tr/m²)
UPDATE land_prices
SET price_per_m2 = ROUND(price_per_m2 / 1000.0)
WHERE decision_no = 'Quyết định số 25/2020/QĐ-UBND'
  AND province = 'Tỉnh Lâm Đồng'
  AND price_per_m2 >= 200000000;

-- 3. Sửa chính xác 2 dòng Lạng Sơn cũ (QĐ 32/2019, Xã Khuất Xá) bị nhân nhầm 1000x (520 tr -> 520k)
UPDATE land_prices
SET price_per_m2 = ROUND(price_per_m2 / 1000.0)
WHERE decision_no = 'Quyết định số 32/2019/QĐ-UBND'
  AND province = 'Tỉnh Lạng Sơn'
  AND price_per_m2 >= 200000000;

-- 4. Sửa chính xác 4 dòng Phú Thọ cũ (QĐ 20/2019, Việt Trì TMD) bị nhân nhầm 100x (320 tr -> 3,2 tr/m²)
UPDATE land_prices
SET price_per_m2 = ROUND(price_per_m2 / 100.0)
WHERE decision_no = 'Quyết định số 20/2019/QĐ-UBND'
  AND province = 'Tỉnh Phú Thọ'
  AND price_per_m2 >= 200000000;

-- 5. Chuẩn hoá đồng nhất toàn bộ mã `land_type` về mã ngắn chuẩn Luật Đất đai 2024
UPDATE land_prices SET land_type = 'ODT' WHERE land_type = 'Đất ở đô thị (ODT)';
UPDATE land_prices SET land_type = 'ONT' WHERE land_type = 'Đất ở nông thôn (ONT)';
UPDATE land_prices SET land_type = 'TMD' WHERE land_type = 'Đất thương mại dịch vụ (TMD)';
UPDATE land_prices SET land_type = 'SKC' WHERE land_type = 'Đất sản xuất kinh doanh (SKC)';
UPDATE land_prices SET land_type = 'CLN' WHERE land_type = 'Đất trồng cây lâu năm (CLN)';
UPDATE land_prices SET land_type = 'HNK' WHERE land_type IN ('Đất trồng cây hằng năm (HNK)', 'CHN');
UPDATE land_prices SET land_type = 'LUC' WHERE land_type = 'Đất trồng lúa (LUC)';
UPDATE land_prices SET land_type = 'NTS' WHERE land_type = 'Đất nuôi trồng thủy sản (NTS)';
UPDATE land_prices SET land_type = 'RSX' WHERE land_type = 'Đất rừng sản xuất (RSX)';

-- 6. Bỏ trùng lặp `province_old = ward` và tiền tố tên tỉnh thừa ở đầu `ward` (VD: "TP. Hồ Chí Minh Phường Sài Gòn" -> "Phường Sài Gòn")
UPDATE land_prices SET province_old = '' WHERE ward != '' AND province_old = ward;
UPDATE land_prices SET ward = TRIM(SUBSTR(ward, INSTR(ward, 'Phường '))) WHERE ward LIKE 'TP.% Phường %' OR ward LIKE 'Tỉnh % Phường %' OR ward LIKE 'Thành phố % Phường %';
UPDATE land_prices SET ward = TRIM(SUBSTR(ward, INSTR(ward, 'Xã '))) WHERE ward LIKE 'TP.% Xã %' OR ward LIKE 'Tỉnh % Xã %' OR ward LIKE 'Thành phố % Xã %';
UPDATE land_prices SET ward = TRIM(SUBSTR(ward, INSTR(ward, 'Đặc khu '))) WHERE ward LIKE 'TP.% Đặc khu %' OR ward LIKE 'Tỉnh % Đặc khu %' OR ward LIKE 'Thành phố % Đặc khu %';
UPDATE land_prices SET ward = TRIM(SUBSTR(ward, INSTR(ward, 'Thị trấn '))) WHERE ward LIKE 'TP.% Thị trấn %' OR ward LIKE 'Tỉnh % Thị trấn %' OR ward LIKE 'Thành phố % Thị trấn %';

-- 7. Bảng tổng hợp chỉ số Bảng giá đất Nhà nước (tính chính xác P10/P25/Median/P75/P90/Min/Max trên toàn bộ 573k+ dòng, đọc <2ms, siêu tiết kiệm D1 reads)
CREATE TABLE IF NOT EXISTS land_price_summary (
  id           TEXT PRIMARY KEY,
  area_level   TEXT NOT NULL,          -- 'national' | 'province' | 'area'
  province     TEXT NOT NULL DEFAULT '',
  area_name    TEXT NOT NULL DEFAULT '',
  parent_name  TEXT NOT NULL DEFAULT '',
  land_group   TEXT NOT NULL DEFAULT 'all', -- 'all' | 'o' | 'tmd' | 'skc' | 'nn'
  period       TEXT NOT NULL DEFAULT 'all', -- 'all' | '2026' | '2020-2025'
  n_rows       INTEGER NOT NULL DEFAULT 0,
  n_2026       INTEGER NOT NULL DEFAULT 0,
  min_price    INTEGER NOT NULL DEFAULT 0,
  p10          INTEGER NOT NULL DEFAULT 0,
  p25          INTEGER NOT NULL DEFAULT 0,
  median_price INTEGER NOT NULL DEFAULT 0,
  p75          INTEGER NOT NULL DEFAULT 0,
  p90          INTEGER NOT NULL DEFAULT 0,
  max_price    INTEGER NOT NULL DEFAULT 0,
  top_road     TEXT NOT NULL DEFAULT '',
  updated_at   TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_lps_lookup ON land_price_summary(area_level, period, land_group, province);
CREATE INDEX IF NOT EXISTS idx_lp_prov_lt_price ON land_prices(is_sample, province, land_type, price_per_m2);
