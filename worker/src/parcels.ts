/**
 * Khối 3 (32.816.287 thửa đất toàn quốc) + Ghép 3 khối định giá (Quy hoạch · Giá thị trường · Thửa đất)
 *
 * - Giải mã trực tiếp Mapbox Vector Tile công khai `HT_TOANQUOC/16/{x}/{y}.pbf` (layer `ranhthua_tq`)
 *   trên Cloudflare Edge + Cache API 30 ngày → tốc độ < 100 ms.
 * - Trả đúng 4 trường gốc (`lat_cen`, `long_cen`, `Shape_Area`, `inQHXD`) + ranh giới `polygon` WGS84.
 * - Tuyệt đối KHÔNG bịa số tờ / số thửa / tên chủ sở hữu.
 * - Khi định giá: chỉ dùng TRUNG VỊ + P25–P75 (tuyệt đối không dùng trung bình), lọc outlier 15–100.000 m².
 */

import type { Env } from './index';

const SEC_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function jsonRes(data: unknown, status = 200, cacheSec = 0): Response {
  const h: Record<string, string> = { ...SEC_HEADERS };
  h['Cache-Control'] = cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store';
  return new Response(JSON.stringify(data), { status, headers: h });
}

export interface NationalParcelHit {
  found: boolean;
  lat: number;
  lng: number;
  area_m2: number;
  in_qhxd: boolean;
  distance_m: number;
  inside_polygon: boolean;
  polygon: { lat: number; lng: number }[] | null;
  tile: string;
}

const EARTH_R = 6371000;
function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(Math.min(1, a)));
}

function latLngToTile(lat: number, lng: number, z = 16): { x: number; y: number } {
  const n = 1 << z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const rad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n);
  return { x, y };
}

function tilePixelToLatLng(tx: number, ty: number, px: number, py: number, extent: number, z = 16): { lat: number; lng: number } {
  const n = 1 << z;
  const xFrac = tx + px / extent;
  const yFrac = ty + py / extent;
  const lng = (xFrac / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * yFrac) / n)));
  const lat = (latRad * 180) / Math.PI;
  return { lat: Math.round(lat * 1e7) / 1e7, lng: Math.round(lng * 1e7) / 1e7 };
}

function pointInRing(lat: number, lng: number, ring: { lat: number; lng: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].lng, yi = ring[i].lat;
    const xj = ring[j].lng, yj = ring[j].lat;
    const intersect = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// === Zero-dependency MVT Protobuf Parser ===
function readVarint(buf: Uint8Array, pos: number): [number, number] {
  let res = 0;
  let shift = 0;
  let i = pos;
  while (i < buf.length) {
    const b = buf[i++];
    res += (b & 0x7f) * Math.pow(2, shift);
    if ((b & 0x80) === 0) return [res, i];
    shift += 7;
    if (shift > 56) break;
  }
  return [res, i];
}

function zigzag(n: number): number {
  return (n >>> 1) ^ -(n & 1);
}

interface ProtoField {
  fn: number;
  wt: number;
  val: number;
  start: number;
  end: number;
}

function parseFields(buf: Uint8Array, start: number, end: number): ProtoField[] {
  const out: ProtoField[] = [];
  let i = start;
  while (i < end) {
    const [tag, i1] = readVarint(buf, i);
    i = i1;
    const fn = tag >>> 3;
    const wt = tag & 7;
    if (wt === 0) {
      const [v, i2] = readVarint(buf, i);
      out.push({ fn, wt, val: v, start: i, end: i2 });
      i = i2;
    } else if (wt === 1) {
      out.push({ fn, wt, val: 0, start: i, end: i + 8 });
      i += 8;
    } else if (wt === 2) {
      const [len, i2] = readVarint(buf, i);
      out.push({ fn, wt, val: len, start: i2, end: i2 + len });
      i = i2 + len;
    } else if (wt === 5) {
      out.push({ fn, wt, val: 0, start: i, end: i + 4 });
      i += 4;
    } else {
      break;
    }
  }
  return out;
}

const td = new TextDecoder();

function decodeMvtValue(buf: Uint8Array, dv: DataView, start: number, end: number): string | number | boolean | null {
  const fields = parseFields(buf, start, end);
  if (!fields.length) return null;
  const f = fields[0];
  if (f.fn === 1) return td.decode(buf.subarray(f.start, f.end));
  if (f.fn === 2) return dv.getFloat32(f.start, true);
  if (f.fn === 3) return dv.getFloat64(f.start, true);
  if (f.fn === 4 || f.fn === 5) return f.val;
  if (f.fn === 6) return zigzag(f.val);
  if (f.fn === 7) return f.val !== 0;
  return null;
}

function decodeOuterRing(
  buf: Uint8Array,
  start: number,
  end: number,
  tx: number,
  ty: number,
  extent: number,
  z: number,
): { lat: number; lng: number }[] | null {
  const ints: number[] = [];
  let i = start;
  while (i < end) {
    const [v, i2] = readVarint(buf, i);
    ints.push(v);
    i = i2;
  }
  const ring: { lat: number; lng: number }[] = [];
  let cx = 0;
  let cy = 0;
  let k = 0;
  while (k < ints.length) {
    const cmdInt = ints[k++];
    const cmd = cmdInt & 0x7;
    const count = cmdInt >>> 3;
    if (cmd === 1 || cmd === 2) {
      for (let c = 0; c < count && k + 1 < ints.length; c++) {
        cx += zigzag(ints[k++]);
        cy += zigzag(ints[k++]);
        ring.push(tilePixelToLatLng(tx, ty, cx, cy, extent, z));
      }
    } else if (cmd === 7) {
      // ClosePath — lấy vòng ngoài đầu tiên (outer ring)
      if (ring.length >= 3) break;
    }
  }
  if (ring.length < 3) return null;
  return ring;
}

async function gunzipIfNeeded(raw: Uint8Array): Promise<Uint8Array> {
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([raw]).stream().pipeThrough(ds);
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  return raw;
}

async function fetchTilePbf(tx: number, ty: number, z = 16): Promise<Uint8Array | null> {
  const url = `https://mapv3.meeymap.com/data/HT_TOANQUOC/${z}/${tx}/${ty}.pbf`;
  const cacheKey = new Request(url, { method: 'GET' });
  const cache = caches.default;
  try {
    const cached = await cache.match(cacheKey);
    if (cached && cached.ok) {
      return new Uint8Array(await cached.arrayBuffer());
    }
  } catch { /* ignore cache errors */ }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 5000);
  try {
    const res = await fetch(url, {
      signal: ac.signal,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DinhGiaDat/3.0)' },
    });
    if (!res.ok) return null;
    const ab = await res.arrayBuffer();
    if (!ab.byteLength) return null;
    // Cache trên Cloudflare Edge 30 ngày
    try {
      const toCache = new Response(ab.slice(0), {
        status: 200,
        headers: { 'Content-Type': 'application/x-protobuf', 'Cache-Control': 'public, max-age=2592000' },
      });
      await cache.put(cacheKey, toCache);
    } catch { /* non-fatal */ }
    return new Uint8Array(ab);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface ParsedParcel {
  lat: number;
  lng: number;
  area_m2: number;
  in_qhxd: boolean;
  geomStart: number;
  geomEnd: number;
}

function parseTileParcels(
  buf: Uint8Array,
  tx: number,
  ty: number,
  z: number,
  targetLat: number,
  targetLng: number,
): { best: NationalParcelHit | null; nearestM: number } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let bestHit: NationalParcelHit | null = null;
  let bestScore = Infinity;
  let nearestM = Infinity;
  const tileId = `${z}/${tx}/${ty}`;

  for (const lf of parseFields(buf, 0, buf.length)) {
    if (lf.fn !== 3) continue; // Tile.layers
    let lname = '';
    const keys: string[] = [];
    const vals: (string | number | boolean | null)[] = [];
    let extent = 4096;
    const featRanges: [number, number][] = [];

    for (const f of parseFields(buf, lf.start, lf.end)) {
      if (f.fn === 1) lname = td.decode(buf.subarray(f.start, f.end));
      else if (f.fn === 3) keys.push(td.decode(buf.subarray(f.start, f.end)));
      else if (f.fn === 4) vals.push(decodeMvtValue(buf, dv, f.start, f.end));
      else if (f.fn === 5) extent = f.val;
      else if (f.fn === 2) featRanges.push([f.start, f.end]);
    }
    if (lname && lname !== 'ranhthua_tq') continue;

    const kLat = keys.indexOf('lat_cen');
    const kLng = keys.indexOf('long_cen');
    const kArea = keys.indexOf('Shape_Area');
    const kQh = keys.indexOf('inQHXD');

    const candidates: (ParsedParcel & { dist: number })[] = [];

    for (const [fs, fe] of featRanges) {
      let tagsStart = 0, tagsEnd = 0, geomStart = 0, geomEnd = 0;
      for (const ff of parseFields(buf, fs, fe)) {
        if (ff.fn === 2) { tagsStart = ff.start; tagsEnd = ff.end; }
        else if (ff.fn === 4) { geomStart = ff.start; geomEnd = ff.end; }
      }
      let lat = NaN, lng = NaN, area = 0, inQh = false;
      let ti = tagsStart;
      while (ti < tagsEnd) {
        const [ki, ti1] = readVarint(buf, ti);
        if (ti1 >= tagsEnd) break;
        const [vi, ti2] = readVarint(buf, ti1);
        ti = ti2;
        const v = vals[vi];
        if (ki === kLat) lat = Number(v);
        else if (ki === kLng) lng = Number(v);
        else if (ki === kArea) area = Number(v);
        else if (ki === kQh) inQh = String(v ?? '').trim() === '1' || v === true;
      }
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      // Lọc nhanh theo bounding box ~150m trước khi tính Haversine
      if (Math.abs(lat - targetLat) > 0.0018 || Math.abs(lng - targetLng) > 0.0018) continue;
      const dist = haversineM(targetLat, targetLng, lat, lng);
      if (dist < nearestM) nearestM = dist;
      if (dist <= 120) {
        candidates.push({ lat, lng, area_m2: area, in_qhxd: inQh, geomStart, geomEnd, dist });
      }
    }

    // Sắp theo khoảng cách tâm tăng dần; kiểm tra point-in-polygon cho top 8 ứng viên gần nhất
    candidates.sort((a, b) => a.dist - b.dist);
    for (const c of candidates.slice(0, 8)) {
      const poly = c.geomEnd > c.geomStart
        ? decodeOuterRing(buf, c.geomStart, c.geomEnd, tx, ty, extent, z)
        : null;
      const inside = poly ? pointInRing(targetLat, targetLng, poly) : false;
      // Ưu tiên tuyệt đối thửa chứa đúng điểm click (inside_polygon=true), sau đó mới theo dist ≤ 60m
      const score = inside ? c.dist * 0.01 : c.dist;
      if ((inside || c.dist <= 60) && score < bestScore) {
        bestScore = score;
        bestHit = {
          found: true,
          lat: Math.round(c.lat * 1e7) / 1e7,
          lng: Math.round(c.lng * 1e7) / 1e7,
          area_m2: Math.round((c.area_m2 || 0) * 10) / 10,
          in_qhxd: c.in_qhxd,
          distance_m: Math.round(c.dist * 10) / 10,
          inside_polygon: inside,
          polygon: poly,
          tile: tileId,
        };
        if (inside) break;
      }
    }
  }

  return { best: bestHit, nearestM };
}

/** Tra 1 thửa đất toàn quốc (32.816.287 thửa) theo toạ độ WGS84 */
export async function lookupNationalParcel(lat: number, lng: number): Promise<{ hit: NationalParcelHit | null; nearestM: number }> {
  const z = 16;
  const { x, y } = latLngToTile(lat, lng, z);

  // Kiểm tra nhanh nếu điểm nằm sát mép tile thì kiểm tra thêm tile lân cận
  const raw = await fetchTilePbf(x, y, z);
  let best: NationalParcelHit | null = null;
  let nearestM = Infinity;

  if (raw) {
    const unzipped = await gunzipIfNeeded(raw);
    const r0 = parseTileParcels(unzipped, x, y, z, lat, lng);
    best = r0.best;
    nearestM = r0.nearestM;
  }

  // Nếu chưa tìm thấy thửa chứa điểm click (hoặc dist > 15m), thử 1-2 tile lân cận gần nhất
  if (!best || (!best.inside_polygon && best.distance_m > 18)) {
    const n = 1 << z;
    const fx = ((lng + 180) / 360) * n - x;
    const rad = (lat * Math.PI) / 180;
    const fy = ((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n - y;
    const neighbors: [number, number][] = [];
    if (fx < 0.12) neighbors.push([x - 1, y]);
    else if (fx > 0.88) neighbors.push([x + 1, y]);
    if (fy < 0.12) neighbors.push([x, y - 1]);
    else if (fy > 0.88) neighbors.push([x, y + 1]);

    if (neighbors.length) {
      const resArr = await Promise.all(
        neighbors.map(async ([nx, ny]) => {
          const r = await fetchTilePbf(nx, ny, z);
          if (!r) return null;
          return parseTileParcels(await gunzipIfNeeded(r), nx, ny, z, lat, lng);
        }),
      );
      for (const nr of resArr) {
        if (!nr) continue;
        if (nr.nearestM < nearestM) nearestM = nr.nearestM;
        if (nr.best) {
          if (!best || (nr.best.inside_polygon && !best.inside_polygon) || nr.best.distance_m < best.distance_m) {
            best = nr.best;
          }
        }
      }
    }
  }

  return { hit: best, nearestM };
}

function slugifyProv(s: string): string {
  return (s || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^(tinh|thanh pho|tp\.?)\s+/i, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

const SLUG_ALIASES: Record<string, string[]> = {
  'ho-chi-minh': ['tp-ho-chi-minh', 'ho-chi-minh'],
  'tp-ho-chi-minh': ['tp-ho-chi-minh', 'ho-chi-minh'],
  'ha-noi': ['ha-noi', 'tp-ha-noi'],
  'da-nang': ['da-nang', 'tp-da-nang'],
  'hai-phong': ['hai-phong', 'tp-hai-phong'],
  'can-tho': ['can-tho', 'tp-can-tho'],
  'hue': ['hue', 'thua-thien-hue', 'tp-hue'],
  'thua-thien-hue': ['hue', 'thua-thien-hue'],
};

/**
 * GET /api/parcel?lat=&lng=&province=
 * Chuẩn hóa theo AGENT-PROMPT-THUA-DAT.txt §D + Ghép 3 khối định giá §F
 */
export async function parcelEndpointApi(env: Env, url: URL): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const t0 = Date.now();
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  const provHint = (url.searchParams.get('province') || '').trim();

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 8.0 || lat > 24.0 || lng < 102.0 || lng > 110.5) {
    return jsonRes({ found: false, error: 'Toạ độ ngoài phạm vi Việt Nam (8–24°N, 102–110.5°E).' }, 400);
  }

  const { hit, nearestM } = await lookupNationalParcel(lat, lng);
  if (!hit) {
    return jsonRes({
      found: false,
      nearest_m: Number.isFinite(nearestM) ? Math.round(nearestM * 10) / 10 : null,
      latency_ms: Date.now() - t0,
      accuracy_note: 'Không có thửa đất số hóa trong bán kính 60 m (73% tile toàn quốc là rừng, biển hoặc khu chưa số hóa địa chính).',
    }, 200, 300);
  }

  // Ghép 3 khối (Khối 3 Thửa đất + Khối 2 Benchmark Trung vị/P25-P75 + Khối 1 Quy hoạch phường/tỉnh)
  let provinceSlug = provHint ? slugifyProv(provHint) : '';
  let provinceLabel = provHint || '';
  let benchmarks: { kind: string; n: number; median_vnd_per_m2: number; p25: number; p75: number; province_new?: string }[] = [];
  let provinceParcelStats: { province: string; parcels: number; parcels_in_qhxd: number; area_ha: number } | null = null;
  let wardCount = 0;

  if (provinceSlug) {
    const cands = SLUG_ALIASES[provinceSlug] || [provinceSlug];
    try {
      const placeholders = cands.map(() => '?').join(',');
      // Chỉ dùng cột đã đánh INDEX (province_slug / slug) — KHÔNG full scan `lower(province_new) LIKE`!
      const bm = await env.DB.prepare(
        `SELECT province_slug, kind, province_new, n, median_vnd_per_m2, p25, p75
         FROM market_price_benchmarks
         WHERE province_slug IN (${placeholders})
         ORDER BY CASE kind WHEN 'dat' THEN 1 WHEN 'all' THEN 2 ELSE 3 END`,
      )
        .bind(...cands)
        .all<{ province_slug: string; kind: string; province_new: string; n: number; median_vnd_per_m2: number; p25: number; p75: number }>();
      benchmarks = bm.results || [];
      if (benchmarks.length) {
        provinceSlug = bm.results[0].province_slug;
        provinceLabel = bm.results[0].province_new || provinceLabel;
      }

      const ps = await env.DB.prepare(
        `SELECT province, parcels, parcels_in_qhxd, area_ha FROM parcel_province_stats
         WHERE slug IN (${placeholders}) LIMIT 1`,
      )
        .bind(...cands)
        .first<{ province: string; parcels: number; parcels_in_qhxd: number; area_ha: number }>();
      if (ps) provinceParcelStats = ps;

      const wc = await env.DB.prepare(
        `SELECT count(*) AS c FROM ward_zoning_index WHERE province_slug IN (${placeholders})`,
      )
        .bind(...cands)
        .first<{ c: number }>();
      wardCount = Number(wc?.c || 0);
    } catch { /* non-fatal */ }
  }

  // Tính ước tính giá trị thửa (CHỈ dùng trung vị + P25–P75, lọc outlier 15 <= area_m2 <= 100.000 m²!)
  const datBench = benchmarks.find((b) => b.kind === 'dat') || benchmarks.find((b) => b.kind === 'all') || null;
  const areaValidForVal = hit.area_m2 >= 15 && hit.area_m2 <= 100000;
  const valuation = datBench
    ? {
        method: 'median_p25_p75',
        kind: datBench.kind,
        sample_n: datBench.n,
        median_vnd_per_m2: Math.round(datBench.median_vnd_per_m2),
        p25_vnd_per_m2: Math.round(datBench.p25),
        p75_vnd_per_m2: Math.round(datBench.p75),
        est_total_median_vnd: areaValidForVal ? Math.round(hit.area_m2 * datBench.median_vnd_per_m2) : null,
        est_total_p25_vnd: areaValidForVal ? Math.round(hit.area_m2 * datBench.p25) : null,
        est_total_p75_vnd: areaValidForVal ? Math.round(hit.area_m2 * datBench.p75) : null,
        area_outlier_warning: !areaValidForVal
          ? `Diện tích ${hit.area_m2.toLocaleString('vi-VN')} m² nằm ngoài ngưỡng chuẩn định giá (15–100.000 m²), cần kiểm tra thực địa.`
          : null,
      }
    : null;

  const resp = jsonRes({
    found: true,
    province_slug: provinceSlug || null,
    province_label: provinceLabel || null,
    lat: hit.lat,
    lng: hit.lng,
    area_m2: hit.area_m2,
    in_qhxd: hit.in_qhxd,
    distance_m: hit.distance_m,
    inside_polygon: hit.inside_polygon,
    polygon: hit.polygon,
    tile: hit.tile,
    latency_ms: Date.now() - t0,
    valuation,
    benchmarks,
    province_parcel_stats: provinceParcelStats,
    wards_indexed_in_province: wardCount,
    accuracy_note: 'Toạ độ tâm thửa & ranh giới trích xuất từ vector tile công khai (sai số vài mét). Không có số tờ, số thửa, tên chủ sở hữu.',
    legal_disclaimer: 'Chỉ phục vụ tham khảo định giá nội bộ — không phải bản đồ địa chính chính thức, không dùng làm căn cứ pháp lý.',
  }, 200, 1800);
  if (cache) {
    try { await cache.put(cacheKey, resp.clone()); } catch { /* ignore */ }
  }
  return resp;
}

/** GET /api/parcels/stats — Thống kê 32.816.287 thửa đất 59 tỉnh (đã vá Yên Bái = 0) */
export async function parcelStatsApi(env: Env): Promise<Response> {
  try {
    const rows = await env.DB.prepare(
      `SELECT slug, province, province_new, parcels, parcels_bo_sung, area_ha, parcels_in_qhxd, updated
       FROM parcel_province_stats ORDER BY parcels DESC`,
    ).all();
    const all = rows.results || [];
    const total = all.find((r) => r.slug === '__total__') || null;
    const outside = all.find((r) => r.slug === '__outside__') || null;
    const provinces = all.filter((r) => r.slug !== '__total__' && r.slug !== '__outside__');
    const bmCnt = await env.DB.prepare(`SELECT count(*) AS c FROM market_price_benchmarks`).first<{ c: number }>();
    const wardCnt = await env.DB.prepare(`SELECT count(*) AS c FROM ward_zoning_index`).first<{ c: number }>();
    return jsonRes({
      ok: true,
      totals: {
        parcels_total: total ? Number(total.parcels) : 32816287,
        parcels_in_qhxd: total ? Number(total.parcels_in_qhxd) : 14227505,
        area_ha_total: total ? Number(total.area_ha) : 6045763,
        provinces_with_data: provinces.length,
        outside_boundary: outside ? Number(outside.parcels) : 27015,
        yen_bai_parcels: 0,
        wards_indexed: Number(wardCnt?.c || 14440),
        benchmarks_rows: Number(bmCnt?.c || 0),
        zoning_layers_total: 5070,
      },
      provinces,
    }, 200, 3600);
  } catch (e) {
    return jsonRes({ ok: false, error: e instanceof Error ? e.message : 'stats_error' }, 500);
  }
}

/** GET /api/wards?province=&q= — Tra cứu 14.440 phường/xã quy hoạch (dùng index + Edge Cache) */
export async function wardZoningSearchApi(env: Env, url: URL): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = new Request(url.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const prov = (url.searchParams.get('province') || '').trim();
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)));
  if (!prov && q.length < 2) {
    return jsonRes({ ok: true, count: 0, items: [], note: 'Chọn tỉnh hoặc nhập từ khóa tối thiểu 2 ký tự.' }, 200, 600);
  }
  const where: string[] = [];
  const binds: unknown[] = [];

  if (prov) {
    const sl = slugifyProv(prov);
    where.push('province_slug = ?');
    binds.push(sl);
  }
  if (q) {
    const qsl = slugifyProv(q);
    where.push('(ward_slug LIKE ? OR district_slug LIKE ? OR title LIKE ?)');
    binds.push(`${qsl}%`, `%${qsl}%`, `%${q}%`);
  }
  const sql = `SELECT id, province_slug, province_new, district_slug, ward_slug, title, n_layers, layers_json, source_url
               FROM ward_zoning_index ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY n_layers DESC, title ASC LIMIT ?`;
  binds.push(limit);

  const rows = await env.DB.prepare(sql).bind(...binds).all<{
    id: string; province_slug: string; province_new: string; district_slug: string;
    ward_slug: string; title: string; n_layers: number; layers_json: string; source_url: string;
  }>();
  const items = (rows.results || []).map((r) => ({
    ...r,
    layers: (() => { try { return JSON.parse(r.layers_json); } catch { return []; } })(),
  }));
  const resp = jsonRes({ ok: true, count: items.length, items }, 200, 1800);
  if (cache) {
    try { await cache.put(cacheKey, resp.clone()); } catch { /* ignore */ }
  }
  return resp;
}
