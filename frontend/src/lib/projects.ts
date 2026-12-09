/**
 * Hồ sơ dự án: nhận diện đầu vào -> toạ độ -> hồ sơ + giá nhà nước/thị trường
 * + danh sách tin bán cùng khu + ranh dự án.
 *
 * Đầu vào nhận 4 dạng (tự nhận diện):
 *   - "10.9337, 108.2872"            (lat, lng)
 *   - link Google Maps (dài hoặc rút gọn)
 *   - tên dự án                      ("Sea Links City Phan Thiết")
 *   - link trang dự án               (batdongsan / guland / web CĐT)
 *
 * LƯU Ý DỮ LIỆU: kho tin thị trường hiện KHÔNG có toạ độ từng tin (chỉ có
 * phường/quận/tỉnh). Vì vậy phần giá thị trường được cắt theo địa chính
 * (quận -> phường -> tỉnh), không cắt theo bán kính. Không suy diễn toạ độ.
 */

import type { LatLng } from './geo';
import { parseCoordInput, isShortMapsLink } from './geo';
import { geocodeAddress, reverseGeocode } from './geocode';
import { loadIndex, loadProvince, slugify, type RawRow } from './market';

export type SourceRef = { label: string; url: string; note?: string };

export type LandTypeStat = { code: string; label: string; n: number; median_m2: number };

export type ProjectProfile = {
  id: string;
  name: string;
  investor?: string;
  address?: string;
  ward?: string;
  district?: string;
  province?: string;
  point: LatLng;
  area_ha?: number;
  scale?: string;
  density?: string;
  floors?: string;
  start?: string;
  handover?: string;
  legal?: string;
  utilities?: string[];
  price_state_m2?: number;
  price_state_decision?: string;
  price_market_m2?: number;
  price_market_p25?: number;
  price_market_p75?: number;
  n_listings: number;
  distinct_authors: number;
  market_scope: string;
  market_level: string;
  market_local: boolean;
  land_types: LandTypeStat[];
  boundary?: LatLng[];
  boundary_source?: 'manual' | 'geojson';
  listings: RawRow[];
  sources: SourceRef[];
  missing: string[];
  created_at: string;
};

const norm = (s?: string | null) =>
  (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(tp|tinh|thanh pho|quan|huyen|phuong|xa|thi tran|thi xa)\b\.?/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Geocode hay thiếu cấp quận (nhất là sau sáp nhập). Suy quận cũ từ tên phường/xã
 * bằng dữ liệu hành chính 63 tỉnh cũ -> 34 tỉnh mới. Không đoán mò: chỉ trả về
 * khi tên phường khớp thật trong danh sách của quận đó.
 */
export async function districtFromWard(province?: string, ward?: string): Promise<string | null> {
  if (!province || !ward) return null;
  try {
    const [old, map] = await Promise.all([
      fetch('/data/provinces_old.json').then((r) => r.json()),
      fetch('/data/old_to_new.json').then((r) => r.json()),
    ]);
    const strip = (x: string) => x;
    const target = strip(norm(province));
    const w = norm(ward);
    for (const p of old as { name: string; districts: { name: string; wards: string[] }[] }[]) {
      const mapped = (map as Record<string, { new?: string }>)[p.name]?.new;
      if (!mapped || strip(norm(mapped)) !== target) continue;
      for (const d of p.districts) {
        if (d.wards.some((x) => norm(x) === w)) return d.name;
      }
      if (w.length > 4) {
        for (const d of p.districts) {
          if (d.wards.some((x) => norm(x).includes(w) || w.includes(norm(x)))) return d.name;
        }
      }
    }
  } catch {
    /* thiếu file hành chính -> bỏ qua */
  }
  return null;
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export type ResolveKind = 'coord' | 'gmaps' | 'name' | 'url';

export type ResolveResult =
  | { ok: true; kind: ResolveKind; point: LatLng; name?: string; url?: string; note?: string }
  | { ok: false; error: string; shortLink?: string };

const URL_RE = /^https?:\/\//i;

/** Nhận diện đầu vào dự án. */
export function classifyProjectInput(raw: string): ResolveKind {
  const s = raw.trim();
  if (URL_RE.test(s)) {
    return /google\.[a-z.]+\/maps|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(s) ? 'gmaps' : 'url';
  }
  const c = parseCoordInput(s);
  if (c.ok) return c.kind === 'gmaps' ? 'gmaps' : 'coord';
  return 'name';
}

/** Bóc toạ độ từ link Google Maps dài (không cần mở link). */
export function pointFromMapsUrl(url: string): LatLng | null {
  const pats = [
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+),\s*(-?\d+\.\d+)/,
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /ll=(-?\d+\.\d+),(-?\d+\.\d+)/,
  ];
  for (const p of pats) {
    const m = url.match(p);
    if (m) return { lat: parseFloat(m[1]), lng: parseFloat(m[2]) };
  }
  return null;
}

export type AiFill = (ctx: {
  name?: string;
  url?: string;
  point?: LatLng;
  text?: string;
}) => Promise<Partial<ProjectProfile> | null>;

export type ResolveOptions = {
  /** Đọc nội dung trang dự án — chỉ có khi đã cắm provider có web grounding. */
  aiFill?: AiFill;
};

/** Bước 1: xác định toạ độ + tên từ bất kỳ đầu vào nào. */
export async function resolveInput(raw: string, opt: ResolveOptions = {}): Promise<ResolveResult> {
  const s = raw.trim();
  if (!s) return { ok: false, error: 'Chưa nhập gì.' };
  const kind = classifyProjectInput(s);

  if (kind === 'coord') {
    const c = parseCoordInput(s);
    if (c.ok) return { ok: true, kind: 'coord', point: c.point, note: c.note };
    return { ok: false, error: c.error };
  }

  if (kind === 'gmaps') {
    const p = pointFromMapsUrl(s);
    if (p) return { ok: true, kind: 'gmaps', point: p };
    if (isShortMapsLink(s)) {
      const viaAi = await opt.aiFill?.({ url: s }).catch(() => null);
      if (viaAi?.point) return { ok: true, kind: 'gmaps', point: viaAi.point, name: viaAi.name };
      return {
        ok: false,
        error: 'Link rút gọn không chứa toạ độ. Mở link rồi copy thanh địa chỉ đầy đủ (có @lat,lng), hoặc dán toạ độ.',
        shortLink: s,
      };
    }
    const q = decodeURIComponent((s.match(/[?&]q=([^&]+)/) || [])[1] || '').replace(/\+/g, ' ');
    if (q && !/^-?\d/.test(q)) {
      const g = await geocodeAddress(q).catch(() => null);
      if (g) return { ok: true, kind: 'gmaps', point: g.point, name: q };
    }
    return { ok: false, error: 'Không bóc được toạ độ từ link này.' };
  }

  if (kind === 'url') {
    const ai = await opt.aiFill?.({ url: s }).catch(() => null);
    let point = ai?.point || null;
    if (!point && ai?.name) {
      const g = await geocodeAddress(`${ai.name}, Việt Nam`).catch(() => null);
      if (g) point = g.point;
    }
    if (!point) {
      return { ok: false, error: 'Chưa xác định được vị trí từ link này — nhập thêm toạ độ hoặc tên dự án.' };
    }
    return { ok: true, kind: 'url', point, name: ai?.name, url: s };
  }

  const name = s.replace(/^(dự án|du an)\s*:?\s*/i, '');
  const g = await geocodeAddress(`${name}, Việt Nam`).catch(() => null);
  if (!g) return { ok: false, error: 'Không tìm thấy địa danh này. Thêm tỉnh/thành hoặc dán toạ độ.' };
  return { ok: true, kind: 'name', point: g.point, name };
}

export type MarketSlice = {
  n: number;
  distinct_authors: number;
  median_m2: number;
  p25: number;
  p75: number;
  land_types: LandTypeStat[];
  rows: RawRow[];
  scope: string;
  level: 'quan/huyen' | 'xa/phuong' | 'tinh';
  /** true = số liệu đúng khu vực dự án; false = phải tụt lên tỉnh vì khu vực chưa có tin */
  local: boolean;
};

/**
 * Bước 2: cắt dữ liệu thị trường thật cùng khu.
 * Thứ tự thu hẹp: quận/huyện -> phường/xã -> cả tỉnh.
 */
export async function marketAround(
  ctx: { ward?: string; district?: string; province?: string },
  minRows = 3,
): Promise<MarketSlice> {
  const empty: MarketSlice = {
    n: 0, distinct_authors: 0, median_m2: 0, p25: 0, p75: 0,
    land_types: [], rows: [], scope: '', level: 'tinh', local: false,
  };
  if (!ctx.province) return empty;

  const idx = await loadIndex();
  const want = slugify(ctx.province);
  const bare = want.replace(/^(tinh|thanh-pho)-/, '');
  const hit =
    idx.provinces.find((p) => p.slug === want) ||
    idx.provinces.find((p) => p.slug === bare) ||
    idx.provinces.find((p) => slugify(p.name) === want) ||
    idx.provinces.find((p) => slugify(p.name) === bare);
  if (!hit) return empty;

  const data = await loadProvince(hit.slug).catch(() => null);
  if (!data) return empty;

  const all = data.listings.filter((r) => (r.pm || 0) > 0 && (r.ar || 0) > 0);
  const dNorm = norm(ctx.district);
  const wNorm = norm(ctx.ward);

  const byDistrict = dNorm ? all.filter((r) => norm(r.d) === dNorm) : [];
  const byWard = wNorm ? all.filter((r) => norm(r.w) === wNorm) : [];

  let rows = byWard;
  let level: MarketSlice['level'] = 'xa/phuong';
  let scope = ctx.ward || '';
  if (rows.length < minRows) {
    rows = byDistrict.length >= byWard.length ? byDistrict : byWard;
    level = byDistrict.length >= byWard.length ? 'quan/huyen' : 'xa/phuong';
    scope = level === 'quan/huyen' ? (ctx.district || '') : (ctx.ward || '');
  }
  let local = true;
  if (rows.length < minRows) {
    rows = all;
    level = 'tinh';
    scope = hit.name;
    local = false;
  }
  if (!rows.length) return { ...empty, scope: hit.name, level: 'tinh', local: false };

  const prices = rows.map((r) => r.pm);
  const byType = new Map<string, number[]>();
  for (const r of rows) {
    const k = r.lt || 'khác';
    const arr = byType.get(k);
    if (arr) arr.push(r.pm);
    else byType.set(k, [r.pm]);
  }
  const land_types: LandTypeStat[] = [...byType.entries()]
    .map(([code, arr]) => ({ code, label: code, n: arr.length, median_m2: Math.round(median(arr)) }))
    .sort((a, b) => b.n - a.n);

  return {
    n: rows.length,
    distinct_authors: new Set(rows.map((r) => r.u)).size,
    median_m2: Math.round(median(prices)),
    p25: Math.round(quantile(prices, 0.25)),
    p75: Math.round(quantile(prices, 0.75)),
    land_types,
    rows: [...rows].sort((a, b) => b.pm - a.pm).slice(0, 60),
    scope,
    level,
    local,
  };
}

/** Bước 3: ghép thành hồ sơ hoàn chỉnh. */
export async function buildProfile(
  raw: string,
  resolved: Extract<ResolveResult, { ok: true }>,
  opt: ResolveOptions = {},
): Promise<ProjectProfile> {
  const rev = await reverseGeocode(resolved.point).catch(() => null);

  let ai: Partial<ProjectProfile> | null = null;
  if (opt.aiFill) {
    ai = await opt.aiFill({
      name: resolved.name || raw,
      url: resolved.url,
      point: resolved.point,
      text: rev?.display,
    }).catch(() => null);
  }

  const ctx = {
    ward: ai?.ward || rev?.suburb,
    district: ai?.district || rev?.district || (await districtFromWard(ai?.province || rev?.state, ai?.ward || rev?.suburb)) || undefined,
    province: ai?.province || rev?.state,
  };
  const market = await marketAround(ctx);

  const sources: SourceRef[] = [];
  if (rev) {
    sources.push({
      label: 'Địa chính (OpenStreetMap)',
      url: `https://www.openstreetmap.org/?mlat=${resolved.point.lat}&mlon=${resolved.point.lng}#map=16`,
      note: rev.display,
    });
  }
  sources.push({
    label: 'Tin rao bán thật (kho nội bộ)',
    url: '',
    note: `${market.n} tin · phạm vi ${market.scope || 'chưa rõ'} (${market.level})`,
  });
  if (resolved.url) sources.push({ label: 'Trang dự án', url: resolved.url });
  if (ai?.sources) sources.push(...ai.sources.filter((s) => s.url));

  const missing: string[] = [];
  const need: [keyof ProjectProfile, string][] = [
    ['investor', 'chủ đầu tư'],
    ['area_ha', 'diện tích'],
    ['scale', 'quy mô'],
    ['density', 'mật độ xây dựng'],
    ['floors', 'tầng cao'],
    ['start', 'khởi công'],
    ['handover', 'bàn giao'],
    ['legal', 'pháp lý'],
  ];
  for (const [k, label] of need) {
    const v = ai ? (ai as Record<string, unknown>)[k as string] : undefined;
    if (v === undefined || v === null || v === '') missing.push(label);
  }

  return {
    id: `pj_${Date.now().toString(36)}`,
    name: ai?.name || resolved.name || raw,
    investor: ai?.investor,
    address: ai?.address || rev?.display,
    ward: ctx.ward,
    district: ctx.district,
    province: ctx.province,
    point: resolved.point,
    area_ha: ai?.area_ha,
    scale: ai?.scale,
    density: ai?.density,
    floors: ai?.floors,
    start: ai?.start,
    handover: ai?.handover,
    legal: ai?.legal,
    utilities: ai?.utilities,
    price_market_m2: market.median_m2 || undefined,
    price_market_p25: market.p25 || undefined,
    price_market_p75: market.p75 || undefined,
    n_listings: market.n,
    distinct_authors: market.distinct_authors,
    market_scope: market.scope,
    market_level: market.level,
    market_local: market.local,
    land_types: market.land_types,
    boundary: ai?.boundary && ai.boundary.length >= 3 ? ai.boundary : undefined,
    boundary_source: ai?.boundary && ai.boundary.length >= 3 ? 'geojson' : undefined,
    listings: market.rows,
    sources,
    missing,
    created_at: new Date().toISOString(),
  };
}

const STORE_KEY = 'dinhgiadat.projects.v1';

export function loadProjects(): ProjectProfile[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const arr = raw ? (JSON.parse(raw) as ProjectProfile[]) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function saveProject(p: ProjectProfile): ProjectProfile[] {
  const next = [p, ...loadProjects().filter((x) => x.id !== p.id)].slice(0, 40);
  localStorage.setItem(STORE_KEY, JSON.stringify(next));
  return next;
}

export function deleteProject(id: string): ProjectProfile[] {
  const next = loadProjects().filter((x) => x.id !== id);
  localStorage.setItem(STORE_KEY, JSON.stringify(next));
  return next;
}
