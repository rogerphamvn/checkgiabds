import type { Listing } from './stats';
import { authHeaders } from './session';

export type Agg = {
  n: number;
  median: number;
  p25?: number;
  p75?: number;
  min?: number;
  max?: number;
  by_group?: Record<string, { n: number; median: number }>;
  by_type?: Record<string, { n: number; median: number; p25?: number; p75?: number }>;
};
export type WardAgg = Agg & { name: string };
export type DistrictAgg = Agg & { name: string; wards: WardAgg[] };
export type RawRow = {
  id: string; u: string; t: string; a?: string; w?: string; d?: string;
  lt: string; g: string; ar: number; p: number; pm: number; pt?: string; at?: string; img?: string; src?: string;
  lat?: number; lng?: number;
};
export type ProvData = { slug: string; province: string; stats: Agg; districts: DistrictAgg[]; listings: RawRow[] };
export type IndexData = {
  generated_at: string;
  n_posts: number;
  n_ward: number;
  n_province: number;
  provinces: { slug: string; name: string; n: number; median: number; n_ward: number; n_district: number; by_group?: Record<string, { n: number; median: number }> }[];
  groups: { code: string; label: string }[];
  land_types?: { code: string; label: string }[];
};

export function slugify(s: string): string {
  return (s || '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}

let indexPromise: Promise<IndexData> | null = null;
export function loadIndex(): Promise<IndexData> {
  if (!indexPromise) {
    indexPromise = fetch('/data/v2/index.json').then((r) => {
      if (!r.ok) throw new Error(`index ${r.status}`);
      return r.json();
    });
  }
  return indexPromise;
}

const provCache = new Map<string, Promise<ProvData>>();
export function loadProvince(slug: string): Promise<ProvData> {
  let p = provCache.get(slug);
  if (!p) {
    p = fetch(`/data/v2/prov/${slug}.json`, { credentials: 'same-origin', headers: authHeaders() }).then((r) => {
      if (!r.ok) throw new Error(`prov ${r.status}`);
      return r.json();
    });
    provCache.set(slug, p);
  }
  return p;
}

export async function provinceFor(name?: string | null): Promise<ProvData | null> {
  if (!name) return null;
  const idx = await loadIndex();
  const want = slugify(name);
  const bare = want.replace(/^(tinh|thanh-pho)-/, '');
  const hit =
    idx.provinces.find((p) => p.slug === want) ||
    idx.provinces.find((p) => p.slug === bare) ||
    idx.provinces.find((p) => slugify(p.name) === want) ||
    idx.provinces.find((p) => slugify(p.name) === bare);
  if (!hit) return null;
  try {
    return await loadProvince(hit.slug);
  } catch {
    return null;
  }
}

export function toListing(r: RawRow, province: string): Listing {
  return {
    id: r.id,
    source: r.src || 'mogi.vn',
    url: r.u,
    title: r.t,
    addr: r.a || '',
    district: r.d || '',
    ward: r.w || '',
    land_type: r.lt || '',
    land_group: r.g || '',
    province,
    area_m2: r.ar ?? null,
    price_vnd: r.p ?? null,
    price_per_m2: r.pm ?? null,
    price_kind: 'total',
    posted_text: r.at || '',
    image: r.img || '',
    kind: r.lt,
    collected_at: r.at || '',
    lat: typeof r.lat === 'number' ? r.lat : null,
    lng: typeof r.lng === 'number' ? r.lng : null,
  };
}

export type LiveSearchResult = {
  ok: boolean;
  source: string;
  scope: string;
  items: Listing[];
  note?: string;
};

/** Truy vấn tin rao bán trực tiếp theo vị trí (Nhà Tốt công khai qua Cloudflare Worker). */
export async function liveSearchMarket(params: {
  province?: string;
  provinceOld?: string;
  district?: string;
  ward?: string;
  lat?: number;
  lng?: number;
}): Promise<LiveSearchResult> {
  const qs = new URLSearchParams();
  if (params.province) qs.set('province', params.province);
  if (params.provinceOld) qs.set('province_old', params.provinceOld);
  if (params.district) qs.set('district', params.district);
  if (params.ward) qs.set('ward', params.ward);
  if (typeof params.lat === 'number' && isFinite(params.lat)) qs.set('lat', String(params.lat));
  if (typeof params.lng === 'number' && isFinite(params.lng)) qs.set('lng', String(params.lng));
  try {
    const res = await fetch(`/api/live-search?${qs.toString()}`, { credentials: 'same-origin', headers: authHeaders() });
    if (!res.ok) return { ok: false, source: '', scope: '', items: [], note: `HTTP ${res.status}` };
    const data = (await res.json()) as LiveSearchResult;
    return {
      ok: Boolean(data.ok),
      source: data.source || '',
      scope: data.scope || '',
      items: Array.isArray(data.items) ? data.items : [],
      note: data.note,
    };
  } catch {
    return { ok: false, source: '', scope: '', items: [] };
  }
}

export type ParcelInfo = {
  ok: boolean;
  available: boolean;
  source: string;
  source_url?: string;
  code: string;
  land_name: string;
  area_m2: number | null;
  in_qhxd?: boolean;
  distance_m?: number;
  centroid?: { lat: number; lng: number };
  sheet_no: string;
  parcel_no: string;
  decision: string;
  note: string;
  color?: string;
  polygon: { lat: number; lng: number }[] | null;
  owner_note: string;
};

export type NationalParcelRes = {
  found: boolean;
  province_slug?: string | null;
  province_label?: string | null;
  lat?: number;
  lng?: number;
  area_m2?: number;
  in_qhxd?: boolean;
  distance_m?: number;
  inside_polygon?: boolean;
  nearest_m?: number | null;
  polygon?: { lat: number; lng: number }[] | null;
  latency_ms?: number;
  valuation?: {
    method: string;
    kind: string;
    sample_n: number;
    median_vnd_per_m2: number;
    p25_vnd_per_m2: number;
    p75_vnd_per_m2: number;
    est_total_median_vnd: number | null;
    est_total_p25_vnd: number | null;
    est_total_p75_vnd: number | null;
    area_outlier_warning: string | null;
  } | null;
  province_parcel_stats?: {
    province: string;
    parcels: number;
    parcels_in_qhxd: number;
    area_ha: number;
  } | null;
  wards_indexed_in_province?: number;
  accuracy_note?: string;
  legal_disclaimer?: string;
};

/** Tra cứu thông tin thửa / ô quy hoạch từ cổng GIS .gov.vn công khai + 32,8 triệu thửa toàn quốc */
export async function fetchParcelInfo(lat: number, lng: number): Promise<ParcelInfo | null> {
  try {
    const res = await fetch(`/api/parcel-info?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`, { credentials: 'same-origin', headers: authHeaders() });
    if (!res.ok) return null;
    return (await res.json()) as ParcelInfo;
  } catch {
    return null;
  }
}

/** Tra cứu 3 khối (Thửa đất 32,8M · Quy hoạch · Trung vị/P25-P75) tại toạ độ WGS84 */
export async function fetchNationalParcel(lat: number, lng: number, province?: string): Promise<NationalParcelRes | null> {
  try {
    const qs = new URLSearchParams({ lat: String(lat), lng: String(lng) });
    if (province) qs.set('province', province);
    const res = await fetch(`/api/parcel?${qs.toString()}`, { credentials: 'same-origin', headers: authHeaders() });
    if (!res.ok) return null;
    return (await res.json()) as NationalParcelRes;
  } catch {
    return null;
  }
}

export type PriceSnapshot = {
  snapshot_date: string;
  province: string;
  district: string;
  land_group: string;
  median_price: number;
  p25: number;
  p75: number;
  n_listings: number;
};

export type PriceTrend = {
  ok: boolean;
  scope: string;
  land_group: string;
  current: PriceSnapshot | null;
  previous: PriceSnapshot | null;
  delta_vnd: number | null;
  delta_pct: number | null;
  history: PriceSnapshot[];
};

export async function fetchPriceTrend(province?: string, district?: string, landGroup = 'all'): Promise<PriceTrend | null> {
  if (!province) return null;
  const qs = new URLSearchParams({ province, land_group: landGroup });
  if (district) qs.set('district', district);
  try {
    const res = await fetch(`/api/price-trend?${qs.toString()}`, { credentials: 'same-origin', headers: authHeaders() });
    if (!res.ok) return null;
    return (await res.json()) as PriceTrend;
  } catch {
    return null;
  }
}

export type RadarRun = {
  id: string;
  trigger_type: string;
  started_at: string;
  finished_at?: string;
  sources?: string;
  new_listings?: number;
  total_listings?: number;
  snapshots_written?: number;
  changes_detected?: number;
  status: string;
  summary?: string;
};

export type RadarStatus = {
  ok: boolean;
  schedule: string;
  snapshots_total: number;
  latest_snapshot_date: string | null;
  runs: RadarRun[];
};

export async function fetchRadarStatus(): Promise<RadarStatus | null> {
  try {
    const res = await fetch('/api/radar/status');
    if (!res.ok) return null;
    return (await res.json()) as RadarStatus;
  } catch {
    return null;
  }
}

export async function triggerRadarRun(token: string): Promise<{ ok: boolean; summary?: string; error?: string }> {
  const res = await fetch('/api/radar/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: token },
  });
  return (await res.json()) as { ok: boolean; summary?: string; error?: string };
}

const norm = (s?: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Tim ban ghi xa/phuong gan nhat trong du lieu thi truong. */
export function findWard(data: ProvData | null, ward?: string | null): WardAgg | null {
  if (!data || !ward) return null;
  const w = norm(ward);
  for (const d of data.districts) {
    for (const x of d.wards) {
      if (norm(x.name) === w) return x;
    }
  }
  for (const d of data.districts) {
    for (const x of d.wards) {
      if (w && (norm(x.name).includes(w) || w.includes(norm(x.name)))) return x;
    }
  }
  return null;
}

export function findDistrict(data: ProvData | null, district?: string | null): DistrictAgg | null {
  if (!data || !district) return null;
  const d0 = norm(district);
  return data.districts.find((d) => norm(d.name) === d0)
    || data.districts.find((d) => d0 && (norm(d.name).includes(d0) || d0.includes(norm(d.name))))
    || null;
}
