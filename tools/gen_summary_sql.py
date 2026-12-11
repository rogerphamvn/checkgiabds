"""Generate exact SQLite window-function summary migration for `land_price_summary`."""
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "worker" / "migrations" / "0012_populate_land_price_summary.sql"
NOW = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

GROUPS = {
    "all": "1=1",
    "o": "land_type IN ('ODT','ONT','OTC')",
    "tmd": "land_type = 'TMD'",
    "skc": "land_type IN ('SKC','SKS','SKK')",
    "nn": "land_type IN ('CLN','HNK','LUC','NTS','RSX','RPH','RDD','LMU','NKH')",
}

PERIODS = {
    "all": "1=1",
    "2026": "(effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%')",
    "2020-2025": "effective_date = '2020-2025'",
}

IS_2026_EXPR = "CASE WHEN effective_date LIKE '2026%' OR decision_no LIKE '%/2025/NQ%' OR decision_no LIKE '%/2026/NQ%' THEN 1 ELSE 0 END"
AREA_NAME_EXPR = "CASE WHEN TRIM(ward) != '' THEN TRIM(ward) WHEN TRIM(district_old) != '' THEN TRIM(district_old) ELSE 'Khu vực chung' END"

lines = [
    "-- 0012: Tính toán chính xác 100% P10/P25/Trung vị/P75/P90/Min/Max cho Bảng giá đất Nhà nước (34/34 tỉnh & từng khu vực)",
    "DELETE FROM land_price_summary;",
    "",
]

def emit_insert(level: str, period_key: str, group_key: str):
    p_cond = PERIODS[period_key]
    g_cond = GROUPS[group_key]
    base_where = f"is_sample = 0 AND price_per_m2 >= 1000 AND {p_cond} AND {g_cond}"

    if level == "national":
        part = "1"
        id_expr = f"'nat|{period_key}|{group_key}'"
        prov_expr = "''"
        area_expr = "'Toàn quốc'"
        parent_expr = "''"
        grp_by = ""
    elif level == "province":
        part = "province"
        id_expr = f"'prov|' || province || '|{period_key}|{group_key}'"
        prov_expr = "province"
        area_expr = "province"
        parent_expr = "''"
        grp_by = "GROUP BY province"
    else:  # area
        part = "province, area_name"
        id_expr = f"'area|' || province || '|' || area_name || '|{period_key}|{group_key}'"
        prov_expr = "province"
        area_expr = "area_name"
        parent_expr = "MAX(CASE WHEN district_old != '' AND district_old != area_name THEN district_old ELSE '' END)"
        grp_by = "GROUP BY province, area_name"

    extra_cols = f", {AREA_NAME_EXPR} AS area_name, TRIM(COALESCE(district_old, '')) AS district_old" if level == "area" else ""
    sql = f"""INSERT OR REPLACE INTO land_price_summary
  (id, area_level, province, area_name, parent_name, land_group, period, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at)
WITH base AS (
  SELECT province, price_per_m2, COALESCE(road, '') AS road, {IS_2026_EXPR} AS is_2026{extra_cols}
  FROM land_prices
  WHERE {base_where}
),
ranked AS (
  SELECT *,
    ROW_NUMBER() OVER (PARTITION BY {part} ORDER BY price_per_m2 ASC) AS rn,
    COUNT(*) OVER (PARTITION BY {part}) AS cnt
  FROM base
)
SELECT
  {id_expr},
  '{level}',
  {prov_expr},
  {area_expr},
  {parent_expr},
  '{group_key}',
  '{period_key}',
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
  '{NOW}'
FROM ranked
{grp_by}
HAVING MAX(cnt) > 0;
"""
    lines.append(sql)

for period_key in PERIODS:
    for group_key in GROUPS:
        emit_insert("national", period_key, group_key)
        emit_insert("province", period_key, group_key)
        emit_insert("area", period_key, group_key)

OUT.write_text("\n".join(lines), encoding="utf-8")
print(f"Wrote {OUT} ({len(lines)} blocks)")
