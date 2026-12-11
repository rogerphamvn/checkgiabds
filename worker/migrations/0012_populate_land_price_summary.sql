-- 0012: Tính toán chính xác 100% P10/P25/Trung vị/P75/P90/Min/Max cho Bảng giá đất Nhà nước (34/34 tỉnh & từng khu vực)
DELETE FROM land_price_summary;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|all|all',
  'national',
  '',
  'Toàn quốc',
  '',
  'all',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|all|all',
  'province',
  province,
  province,
  '',
  'all',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|all|all',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'all',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|all|o',
  'national',
  '',
  'Toàn quốc',
  '',
  'o',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|all|o',
  'province',
  province,
  province,
  '',
  'o',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|all|o',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'o',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|all|tmd',
  'national',
  '',
  'Toàn quốc',
  '',
  'tmd',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|all|tmd',
  'province',
  province,
  province,
  '',
  'tmd',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|all|tmd',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'tmd',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|all|skc',
  'national',
  '',
  'Toàn quốc',
  '',
  'skc',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|all|skc',
  'province',
  province,
  province,
  '',
  'skc',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|all|skc',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'skc',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|all|nn',
  'national',
  '',
  'Toàn quốc',
  '',
  'nn',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|all|nn',
  'province',
  province,
  province,
  '',
  'nn',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND 1=1 AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|all|nn',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'nn',
  'all',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2026|all',
  'national',
  '',
  'Toàn quốc',
  '',
  'all',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2026|all',
  'province',
  province,
  province,
  '',
  'all',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2026|all',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'all',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2026|o',
  'national',
  '',
  'Toàn quốc',
  '',
  'o',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2026|o',
  'province',
  province,
  province,
  '',
  'o',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2026|o',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'o',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2026|tmd',
  'national',
  '',
  'Toàn quốc',
  '',
  'tmd',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2026|tmd',
  'province',
  province,
  province,
  '',
  'tmd',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2026|tmd',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'tmd',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2026|skc',
  'national',
  '',
  'Toàn quốc',
  '',
  'skc',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2026|skc',
  'province',
  province,
  province,
  '',
  'skc',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2026|skc',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'skc',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2026|nn',
  'national',
  '',
  'Toàn quốc',
  '',
  'nn',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2026|nn',
  'province',
  province,
  province,
  '',
  'nn',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND (effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%') AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2026|nn',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'nn',
  '2026',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2020-2025|all',
  'national',
  '',
  'Toàn quốc',
  '',
  'all',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2020-2025|all',
  'province',
  province,
  province,
  '',
  'all',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND 1=1
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2020-2025|all',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'all',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2020-2025|o',
  'national',
  '',
  'Toàn quốc',
  '',
  'o',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2020-2025|o',
  'province',
  province,
  province,
  '',
  'o',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('ODT','ONT','OTC')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2020-2025|o',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'o',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2020-2025|tmd',
  'national',
  '',
  'Toàn quốc',
  '',
  'tmd',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2020-2025|tmd',
  'province',
  province,
  province,
  '',
  'tmd',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type = 'TMD'
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2020-2025|tmd',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'tmd',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2020-2025|skc',
  'national',
  '',
  'Toàn quốc',
  '',
  'skc',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2020-2025|skc',
  'province',
  province,
  province,
  '',
  'skc',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('SKC','SKS','SKK')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2020-2025|skc',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'skc',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY 1 ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY 1) AS cnt
  FROM base
)
SELECT
  'nat|2020-2025|nn',
  'national',
  '',
  'Toàn quốc',
  '',
  'nn',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked

HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province) AS cnt
  FROM base
)
SELECT
  'prov|' || province || '|2020-2025|nn',
  'province',
  province,
  province,
  '',
  'nn',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province
HAVING MAX(cnt) > 0;

INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END AS is_2026, CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END AS area_name, TRIM(COALESCE(district_old, '')) AS district_old
  FROM land_prices
  WHERE is_sample = 0 AND price_per_m2 >= 1000 AND effective_date = '2020-2025' AND land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY province, area_name ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY province, area_name) AS cnt
  FROM base
)
SELECT
  'area|' || province || '|' || area_name || '|2020-2025|nn',
  'area',
  province,
  area_name,
  MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END),
  'nn',
  '2020-2025',
  MAX(cnt),
  SUM(is_2026),
  MIN(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.10 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.25 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.50 AS INT)) THEN price_per_m2 END), MIN(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.75 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  COALESCE(MAX(CASE WHEN rn = MAX(1, CAST((cnt + 1) * 0.90 AS INT)) THEN price_per_m2 END), MAX(price_per_m2)),
  MAX(price_per_m2),
  COALESCE(MAX(CASE WHEN rn = cnt THEN road END), ''),
  '2026-12-11 06:50:21'
FROM ranked
GROUP BY province, area_name
HAVING MAX(cnt) > 0;
