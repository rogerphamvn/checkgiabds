// Client truy vấn API phân tích biến động giá & Heatmap toàn quốc (100% từ D1 thật)
import { authHeaders } from './session';

export type PriceHistoryPoint = {
  key: string;
  label: string;
  date_from: string;
  date_to: string;
  n: number;
  median: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  thin: boolean;
};

export type PriceHistorySummary = {
  latest_median: number | null;
  latest_label: string;
  latest_n: number;
  change_pct: number | null;
  change_from_label: string;
  change_to_label: string;
  earliest_n?: number;
  sample_shift?: boolean;
  peak_median: number | null;
  peak_label: string;
  vs_peak_pct: number | null;
  p25: number | null;
  p75: number | null;
};

export type PriceHistoryData = {
  ok: boolean;
  scope: string;
  province: string;
  district: string;
  scope_fallback: boolean;
  land_group: string;
  bucket: 'week' | 'day' | 'month';
  total_listings: number;
  date_from: string;
  date_to: string;
  summary: PriceHistorySummary;
  points: PriceHistoryPoint[];
};

export type HeatmapDistrict = {
  name: string;
  n_total: number;
  n_recent: number;
  n_prev: number;
  median: number;
  p25: number;
  p75: number;
  delta_pct: number | null;
};

export type HeatmapGroupStat = {
  key: 'o' | 'nha' | 'can_ho' | 'nn';
  label: string;
  short: string;
  n_total: number;
  n_recent: number;
  n_prev: number;
  share_pct: number;
  median: number;
  p25: number;
  p75: number;
  delta_pct: number | null;
};

export type HeatmapProvince = {
  name: string;
  short_name: string;
  slug: string;
  n_total: number;
  n_recent: number;
  n_prev: number;
  median: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  median_recent: number | null;
  median_prev: number | null;
  delta_pct: number | null;
  thin: boolean;
  median_o: number | null;
  n_o: number;
  median_nn: number | null;
  n_nn: number;
  by_group?: HeatmapGroupStat[];
  sparkline: { label: string; median: number; n: number }[];
  districts: HeatmapDistrict[];
};

export type HeatmapSummary = {
  total_listings: number;
  recent_listings: number;
  prev_listings: number;
  volume_delta_pct: number | null;
  national_median: number;
  national_p25: number;
  national_p75: number;
  national_delta_pct: number | null;
  provinces_total: number;
  up_count: number;
  down_count: number;
  flat_count: number;
  insufficient_count: number;
  spread_ratio: number;
  by_group?: HeatmapGroupStat[];
  spark_price: { label: string; value: number }[];
  spark_volume: { label: string; value: number }[];
  spark_spread: { label: string; value: number }[];
};

export type MarketHeatmapData = {
  ok: boolean;
  window: '7d' | '14d' | '30d';
  land_group: string;
  date_from: string;
  date_to: string;
  recent_period: string;
  prev_period: string;
  summary: HeatmapSummary | null;
  provinces: HeatmapProvince[];
};

export type DrillItem = {
  name: string;
  parent: string;
  n_total: number;
  n_recent: number;
  n_prev: number;
  median: number;
  p10: number;
  p25: number;
  p75: number;
  p90: number;
  delta_pct: number | null;
  thin: boolean;
  state_price?: number | null;
  state_land_type?: string;
  sparkline: { label: string; median: number; n: number }[];
};

export type ScopeOfficialRow = {
  id: string;
  district_old: string;
  ward: string;
  road: string;
  segment: string;
  land_type: string;
  price_per_m2: number;
  decision_no: string;
  effective_date: string;
};

export type ScopeListingRow = {
  id: string;
  title: string;
  addr: string;
  district: string;
  ward: string;
  road: string;
  land_type: string;
  land_group: string;
  area_m2: number;
  price_vnd: number;
  price_per_m2: number;
  dt: string;
  source: string;
  url: string;
  image?: string;
};

export type AreaDrilldownData = {
  ok: boolean;
  province: string;
  short_province: string;
  district: string;
  ward: string;
  road?: string;
  window: '7d' | '14d' | '30d';
  land_group: string;
  recent_period: string;
  prev_period: string;
  scope_market?: {
    n: number;
    median: number;
    p10: number;
    p25: number;
    p75: number;
    p90: number;
  } | null;
  scope_official?: {
    n: number;
    median: number;
    min: number;
    max: number;
    scope_label: string;
    items: ScopeOfficialRow[];
  } | null;
  scope_listings?: ScopeListingRow[];
  districts: DrillItem[];
  wards: DrillItem[];
  roads: DrillItem[];
};

const historyCache = new Map<string, Promise<PriceHistoryData | null>>();
const heatmapCache = new Map<string, Promise<MarketHeatmapData | null>>();
const drilldownCache = new Map<string, Promise<AreaDrilldownData | null>>();

export function fetchPriceHistory(params: {
  province?: string;
  district?: string;
  ward?: string;
  road?: string;
  landGroup?: string;
  bucket?: 'week' | 'day' | 'month';
}): Promise<PriceHistoryData | null> {
  const qs = new URLSearchParams();
  if (params.province) qs.set('province', params.province);
  if (params.district) qs.set('district', params.district);
  if (params.ward) qs.set('ward', params.ward);
  if (params.road) qs.set('road', params.road);
  qs.set('land_group', params.landGroup || 'all');
  qs.set('bucket', params.bucket || 'week');
  qs.set('_v', '36');
  const key = qs.toString();
  let p = historyCache.get(key);
  if (!p) {
    p = fetch(`/api/price-history?${key}`, { credentials: 'same-origin', headers: authHeaders() })
      .then((r) => (r.ok ? (r.json() as Promise<PriceHistoryData>) : null))
      .catch(() => null);
    historyCache.set(key, p);
  }
  return p;
}

export function fetchAreaDrilldown(params: {
  province: string;
  district?: string;
  ward?: string;
  road?: string;
  landGroup?: string;
  window?: '7d' | '14d' | '30d';
}): Promise<AreaDrilldownData | null> {
  const qs = new URLSearchParams({
    province: params.province,
    land_group: params.landGroup || 'all',
    window: params.window || '14d',
    _v: '44',
  });
  if (params.district) qs.set('district', params.district);
  if (params.ward) qs.set('ward', params.ward);
  if (params.road) qs.set('road', params.road);
  const key = qs.toString();
  let p = drilldownCache.get(key);
  if (!p) {
    p = fetch(`/api/area-drilldown?${key}`, { credentials: 'same-origin', headers: authHeaders() })
      .then((r) => (r.ok ? (r.json() as Promise<AreaDrilldownData>) : null))
      .catch(() => null);
    drilldownCache.set(key, p);
  }
  return p;
}

export function fetchMarketHeatmap(params: {
  landGroup?: string;
  window?: '7d' | '14d' | '30d';
}): Promise<MarketHeatmapData | null> {
  const qs = new URLSearchParams();
  qs.set('land_group', params.landGroup || 'all');
  qs.set('window', params.window || '14d');
  qs.set('_v', '36');
  const key = qs.toString();
  let p = heatmapCache.get(key);
  if (!p) {
    p = fetch(`/api/market-heatmap?${key}`)
      .then((r) => (r.ok ? (r.json() as Promise<MarketHeatmapData>) : null))
      .catch(() => null);
    heatmapCache.set(key, p);
  }
  return p;
}

/** Định dạng giá về triệu/m² gọn đẹp cho trục & thẻ KPI (VD: 65,4 tr/m² hoặc 0,85 tr/m²) */
export function fmtTrM2(vnd?: number | null): string {
  if (!vnd || !Number.isFinite(vnd)) return '—';
  const tr = vnd / 1_000_000;
  if (tr >= 100) return `${Math.round(tr).toLocaleString('vi-VN')} tr/m²`;
  if (tr >= 10) return `${tr.toFixed(1).replace('.', ',')} tr/m²`;
  if (tr >= 1) return `${tr.toFixed(2).replace('.', ',')} tr/m²`;
  return `${Math.round(vnd / 1000).toLocaleString('vi-VN')} nghìn/m²`;
}

export function fmtTrAxis(vnd: number): string {
  if (!vnd || vnd <= 0) return '0';
  const tr = vnd / 1_000_000;
  if (tr >= 100) return String(Math.round(tr));
  if (tr >= 10) return tr.toFixed(0);
  if (tr >= 1) return tr.toFixed(1).replace('.', ',');
  return tr.toFixed(2).replace('.', ',');
}

export function fmtDeltaPct(v?: number | null): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const sign = v > 0 ? '+' : '';
  return `${sign}${v.toFixed(1).replace('.', ',')}%`;
}
