/**
 * State Land Price Overview & Regional Drilldown API (GET /api/land-prices/overview)
 *
 * Đọc trực tiếp từ bảng tổng hợp chính xác `land_price_summary` (tính bằng SQLite ROW_NUMBER() trên 100% 573.821 dòng thật):
 * - Cấp 1: 4 chỉ số cốt lõi toàn quốc + Heatmap 34/34 tỉnh/thành (Trung vị, P10-P90, P25-P75, Trần VT1, Min, Số đoạn, Bản 2026)
 * - Cấp 2: Bảng khu vực (Phường/Xã/Quận/Huyện) bên trong tỉnh đang chọn — bấm vào bất kỳ khu vực nào để lọc bảng đoạn đường bên dưới.
 * - Siêu nhẹ cho ngân sách Cloudflare <$20: mỗi lần gọi chỉ đọc ~34–200 dòng (thay vì quét 573k dòng) + Edge Cache 15 phút.
 */

import type { Env } from './index';
import { canonicalProvince } from './analytics';

export type LandOverviewRow = {
  province: string;
  short_name: string;
  area_name: string;
  parent_name: string;
  n_rows: number;
  n_2026: number;
  pct_2026: number;
  min_price: number;
  p10: number;
  p25: number;
  median_price: number;
  p75: number;
  p90: number;
  max_price: number;
  top_road: string;
};

function shortProvName(full: string): string {
  return (full || '').replace(/^(Thành phố|Tỉnh|TP\.?)\s+/i, '').trim() || full;
}

const VALID_GROUPS = new Set(['all', 'o', 'tmd', 'skc', 'nn']);
const VALID_PERIODS = new Set(['all', '2026', '2020-2025']);

export async function landPricesOverviewApi(env: Env, url: URL, req?: Request): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = req ? new Request(url.toString(), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const rawGroup = (url.searchParams.get('land_group') || 'all').trim().toLowerCase();
  const landGroup = VALID_GROUPS.has(rawGroup) ? rawGroup : 'all';
  const rawPeriod = (url.searchParams.get('period') || 'all').trim().toLowerCase();
  const period = VALID_PERIODS.has(rawPeriod) ? rawPeriod : 'all';
  const rawProv = (url.searchParams.get('province') || '').trim();
  const targetProv = rawProv ? canonicalProvince(rawProv) : '';

  const [natRow, natGroupsRes, provRes, areaRes] = await Promise.all([
    env.DB.prepare(
      `SELECT n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road, updated_at
       FROM land_price_summary
       WHERE area_level = 'national' AND period = ? AND land_group = ? LIMIT 1`,
    )
      .bind(period, landGroup)
      .first<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT land_group, n_rows, n_2026, min_price, p25, median_price, p75, max_price, top_road
       FROM land_price_summary
       WHERE area_level = 'national' AND period = ? AND land_group IN ('o','tmd','skc','nn')`,
    )
      .bind(period)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT province, area_name, parent_name, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road
       FROM land_price_summary
       WHERE area_level = 'province' AND period = ? AND land_group = ?
       ORDER BY median_price DESC, n_rows DESC`,
    )
      .bind(period, landGroup)
      .all<Record<string, unknown>>(),
    targetProv
      ? env.DB.prepare(
          `SELECT province, area_name, parent_name, n_rows, n_2026, min_price, p10, p25, median_price, p75, p90, max_price, top_road
           FROM land_price_summary
           WHERE area_level = 'area' AND period = ? AND land_group = ? AND province = ?
           ORDER BY median_price DESC, n_rows DESC
           LIMIT 200`,
        )
          .bind(period, landGroup, targetProv)
          .all<Record<string, unknown>>()
      : Promise.resolve({ results: [] as Record<string, unknown>[] }),
  ]);

  const mapRow = (r: Record<string, unknown>): LandOverviewRow => {
    const nRows = Number(r.n_rows || 0);
    const n2026 = Number(r.n_2026 || 0);
    const prov = String(r.province || '');
    return {
      province: prov,
      short_name: shortProvName(prov),
      area_name: String(r.area_name || shortProvName(prov)),
      parent_name: String(r.parent_name || ''),
      n_rows: nRows,
      n_2026: n2026,
      pct_2026: nRows > 0 ? Math.round((n2026 / nRows) * 100) : 0,
      min_price: Number(r.min_price || 0),
      p10: Number(r.p10 || 0),
      p25: Number(r.p25 || 0),
      median_price: Number(r.median_price || 0),
      p75: Number(r.p75 || 0),
      p90: Number(r.p90 || 0),
      max_price: Number(r.max_price || 0),
      top_road: String(r.top_road || ''),
    };
  };

  const provinces = (provRes.results || []).map(mapRow);
  const areas = (areaRes.results || []).map(mapRow);

  const natTotal = Number(natRow?.n_rows || 0) || provinces.reduce((s, p) => s + p.n_rows, 0);
  const nat2026 = Number(natRow?.n_2026 || 0) || provinces.reduce((s, p) => s + p.n_2026, 0);
  const prov2026Count = provinces.filter((p) => p.n_2026 >= 100).length;

  const GROUP_ORDER: { key: string; label: string; short: string }[] = [
    { key: 'o', label: 'Đất ở (ODT/ONT)', short: 'Đất ở' },
    { key: 'tmd', label: 'Thương mại (TMD)', short: 'Thương mại' },
    { key: 'skc', label: 'SXKD (SKC/SKS)', short: 'SXKD' },
    { key: 'nn', label: 'Nông nghiệp (CLN/LUC)', short: 'Nông nghiệp' },
  ];
  const grpMap = new Map<string, Record<string, unknown>>();
  for (const g of natGroupsRes.results || []) {
    grpMap.set(String(g.land_group || ''), g);
  }
  const byGroup = GROUP_ORDER.map((m) => {
    const g = grpMap.get(m.key);
    const nRows = Number(g?.n_rows || 0);
    const n2026 = Number(g?.n_2026 || 0);
    return {
      key: m.key,
      label: m.label,
      short: m.short,
      n_rows: nRows,
      n_2026: n2026,
      share_pct: natTotal > 0 ? Number(((nRows / natTotal) * 100).toFixed(1)) : 0,
      min_price: Number(g?.min_price || 0),
      p25: Number(g?.p25 || 0),
      median_price: Number(g?.median_price || 0),
      p75: Number(g?.p75 || 0),
      max_price: Number(g?.max_price || 0),
      top_road: String(g?.top_road || ''),
    };
  }).filter((x) => x.n_rows > 0);

  const payload = {
    ok: true,
    land_group: landGroup,
    period,
    selected_province: targetProv,
    updated_at: String(natRow?.updated_at || ''),
    summary: {
      total_rows: natTotal,
      total_2026: nat2026,
      pct_2026: natTotal > 0 ? Math.round((nat2026 / natTotal) * 100) : 0,
      provinces_count: provinces.length,
      provinces_with_full_2026: prov2026Count,
      min_price: Number(natRow?.min_price || 0),
      p10: Number(natRow?.p10 || 0),
      p25: Number(natRow?.p25 || 0),
      median_price: Number(natRow?.median_price || 0),
      p75: Number(natRow?.p75 || 0),
      p90: Number(natRow?.p90 || 0),
      max_price: Number(natRow?.max_price || 0),
      top_road: String(natRow?.top_road || ''),
      by_group: byGroup,
    },
    provinces,
    areas,
  };

  const resp = new Response(JSON.stringify(payload), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600, s-maxage=1800',
      'X-Robots-Tag': 'noindex, nofollow',
      'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
      'X-Content-Type-Options': 'nosniff',
    },
  });
  if (cache && cacheKey) {
    try {
      await cache.put(cacheKey, resp.clone());
    } catch {
      /* ignore */
    }
  }
  return resp;
}
