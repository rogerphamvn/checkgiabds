/**
 * Analytics Engine — Biến động giá theo thời gian & Heatmap toàn quốc (Kalodata / Batdongsan style)
 *
 * Nguyên tắc bất biến (PRD I13 & HANDOVER C1/C4/C6):
 * - 100% tính từ dữ liệu thật trong D1 (`listings.collected_at`, `price_per_m2`, `price_snapshots`).
 * - KHÔNG BAO GIỜ bịa/nội suy điểm dữ liệu cho ngày/tháng không có tin thật.
 * - Luôn dùng TRUNG VỊ (median) và khoảng P10/P25/P75/P90 (không dùng trung bình cộng).
 * - Kỳ nào có < 3 tin phải đánh dấu `thin: true` và không tính % tăng/giảm ảo (`delta_pct = null`).
 */

import type { Env } from './index';
import { sanitizePublicSource, sanitizePublicUrl } from './antiscrape';

const SEC_CACHE_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'public, max-age=900, s-maxage=1800',
};

function jsonCached(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: SEC_CACHE_HEADERS });
}

function normStr(s?: string | null): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(tp|tinh|thanh pho)\s+/g, '')
    .trim();
}

function slugify(s: string): string {
  return (s || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
}

/** Bảng chuẩn hoá 63 tỉnh cũ & biến thể tên -> 34 tỉnh/thành mới sau sáp nhập 1/7/2025 */
const PROV_CANON_MAP: Record<string, string> = {
  'ha noi': 'Thành phố Hà Nội',
  'ho chi minh': 'Thành phố Hồ Chí Minh',
  'hcm': 'Thành phố Hồ Chí Minh',
  'tphcm': 'Thành phố Hồ Chí Minh',
  'binh duong': 'Thành phố Hồ Chí Minh',
  'ba ria vung tau': 'Thành phố Hồ Chí Minh',
  'da nang': 'Thành phố Đà Nẵng',
  'quang nam': 'Thành phố Đà Nẵng',
  'hai phong': 'Thành phố Hải Phòng',
  'hai duong': 'Thành phố Hải Phòng',
  'can tho': 'Thành phố Cần Thơ',
  'soc trang': 'Thành phố Cần Thơ',
  'hau giang': 'Thành phố Cần Thơ',
  'hue': 'Thành phố Huế',
  'thua thien hue': 'Thành phố Huế',
  'dong nai': 'Tỉnh Đồng Nai',
  'binh phuoc': 'Tỉnh Đồng Nai',
  'tay ninh': 'Tỉnh Tây Ninh',
  'long an': 'Tỉnh Tây Ninh',
  'lam dong': 'Tỉnh Lâm Đồng',
  'binh thuan': 'Tỉnh Lâm Đồng',
  'dak nong': 'Tỉnh Lâm Đồng',
  'khanh hoa': 'Tỉnh Khánh Hòa',
  'ninh thuan': 'Tỉnh Khánh Hòa',
  'dong thap': 'Tỉnh Đồng Tháp',
  'tien giang': 'Tỉnh Đồng Tháp',
  'vinh long': 'Tỉnh Vĩnh Long',
  'ben tre': 'Tỉnh Vĩnh Long',
  'tra vinh': 'Tỉnh Vĩnh Long',
  'dak lak': 'Tỉnh Đắk Lắk',
  'phu yen': 'Tỉnh Đắk Lắk',
  'an giang': 'Tỉnh An Giang',
  'kien giang': 'Tỉnh An Giang',
  'gia lai': 'Tỉnh Gia Lai',
  'binh dinh': 'Tỉnh Gia Lai',
  'hung yen': 'Tỉnh Hưng Yên',
  'thai binh': 'Tỉnh Hưng Yên',
  'quang ninh': 'Tỉnh Quảng Ninh',
  'thanh hoa': 'Tỉnh Thanh Hóa',
  'bac ninh': 'Tỉnh Bắc Ninh',
  'bac giang': 'Tỉnh Bắc Ninh',
  'phu tho': 'Tỉnh Phú Thọ',
  'vinh phuc': 'Tỉnh Phú Thọ',
  'hoa binh': 'Tỉnh Phú Thọ',
  'quang ngai': 'Tỉnh Quảng Ngãi',
  'kon tum': 'Tỉnh Quảng Ngãi',
  'thai nguyen': 'Tỉnh Thái Nguyên',
  'bac kan': 'Tỉnh Thái Nguyên',
  'lang son': 'Tỉnh Lạng Sơn',
  'ninh binh': 'Tỉnh Ninh Bình',
  'ha nam': 'Tỉnh Ninh Bình',
  'nam dinh': 'Tỉnh Ninh Bình',
  'quang tri': 'Tỉnh Quảng Trị',
  'quang binh': 'Tỉnh Quảng Trị',
  'nghe an': 'Tỉnh Nghệ An',
  'ca mau': 'Tỉnh Cà Mau',
  'bac lieu': 'Tỉnh Cà Mau',
  'tuyen quang': 'Tỉnh Tuyên Quang',
  'ha giang': 'Tỉnh Tuyên Quang',
  'lao cai': 'Tỉnh Lào Cai',
  'yen bai': 'Tỉnh Lào Cai',
  'ha tinh': 'Tỉnh Hà Tĩnh',
  'lai chau': 'Tỉnh Lai Châu',
  'son la': 'Tỉnh Sơn La',
  'dien bien': 'Tỉnh Điện Biên',
  'cao bang': 'Tỉnh Cao Bằng',
};

export function canonicalProvince(rawNew?: string | null, rawOld?: string | null): string {
  const candidates = [rawNew, rawOld];
  for (const c of candidates) {
    const k = normStr(c);
    if (k && PROV_CANON_MAP[k]) return PROV_CANON_MAP[k];
  }
  const fallback = (rawNew || rawOld || '').trim();
  return fallback || 'Khác';
}

function shortProvName(canon: string): string {
  return canon.replace(/^(Thành phố|Tỉnh)\s+/i, '').trim();
}

function quantile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * p;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

/** Cắt ngoại lai cực đoan p2–p98 cho nhóm >= 15 tin để 1 tin gõ nhầm giá không phá trục Y */
function trimOutliers(vals: number[]): number[] {
  if (vals.length < 15) return [...vals].sort((a, b) => a - b);
  const s = [...vals].sort((a, b) => a - b);
  const lo = quantile(s, 0.02);
  const hi = quantile(s, 0.98);
  const kept = s.filter((v) => v >= lo && v <= hi);
  return kept.length >= 3 ? kept : s;
}

function calcStats(rawVals: number[]) {
  const s = trimOutliers(rawVals);
  if (!s.length) {
    return { n: 0, median: 0, p10: 0, p25: 0, p75: 0, p90: 0 };
  }
  return {
    n: rawVals.length,
    median: Math.round(quantile(s, 0.5)),
    p10: Math.round(quantile(s, 0.1)),
    p25: Math.round(quantile(s, 0.25)),
    p75: Math.round(quantile(s, 0.75)),
    p90: Math.round(quantile(s, 0.9)),
  };
}

function parseIsoDate(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fmtShortDate(ms: number): string {
  const d = new Date(ms);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}`;
}

function fmtIsoDate(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function fmtMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  return `T${Number(m)}/${y.slice(-2)}`;
}

const DAY_MS = 86_400_000;

function matchesGroup(rowGroup: string | null | undefined, filterGroup: string): boolean {
  if (!filterGroup || filterGroup === 'all') return true;
  const g = (rowGroup || '').toLowerCase().trim();
  if (filterGroup === 'o') return g === 'o';
  if (filterGroup === 'nn') return g === 'nn';
  if (filterGroup === 'nha') return g === 'nha';
  if (filterGroup === 'can_ho') return g === 'can_ho';
  if (filterGroup === 'pnn') return g === 'pnn' || g === 'khac';
  return g === filterGroup;
}

type RawListingRow = {
  province_new: string | null;
  province: string | null;
  district: string | null;
  ward?: string | null;
  addr?: string | null;
  land_group: string | null;
  price_per_m2: number;
  dt: string | null;
};

function normRoadKey(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/^(duong|pho|dai lo|quoc lo|tinh lo|hem|ngo|ngach|kiet)\s+/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ADMIN_SEG_RE = /^(phường|phuong|xã|xa|thị trấn|thi tran|quận|quan|huyện|huyen|thị xã|thi xa|thành phố|thanh pho|tỉnh|tinh|tp\.?\s)/i;

/** Tách tên con đường chuẩn hoá từ `addr` dạng "Đường Phan Văn Trị, Phường 10, Quận Gò Vấp, Tp Hồ Chí Minh" */
function extractRoadName(addr?: string | null, ward?: string | null, district?: string | null, province?: string | null): { key: string; label: string } | null {
  if (!addr) return null;
  const segs = addr.split(',').map((s) => s.trim()).filter(Boolean);
  if (segs.length < 2) return null;
  let cand = segs[0];
  // Bỏ số nhà đầu dòng (VD: "123/4A Nguyễn Văn Linh" -> "Nguyễn Văn Linh"), giữ nguyên "Đường Số 5" / "QL1A"
  if (!/^(đường|duong|phố|pho|ql|quốc lộ|tl|tỉnh lộ|đt|đại lộ|khu|chung cư)/i.test(cand)) {
    cand = cand.replace(/^(?:số\s+)?\d+[a-zA-Z0-9/\-\.]*\s+/, '').trim();
  }
  if (!cand || cand.length < 3 || cand.length > 70) return null;
  if (/^\d[\d\s/\-\.]*$/.test(cand)) return null;
  if (ADMIN_SEG_RE.test(cand)) return null;

  const cn = normStr(cand);
  if (!cn) return null;
  if (ward && cn === normStr(ward)) return null;
  if (district && cn === normStr(district)) return null;
  if (province && cn === normStr(province)) return null;

  const key = normRoadKey(cand);
  if (!key || key.length < 2) return null;
  return { key, label: cand };
}

const CANON_TO_DB_ALIASES: Record<string, string[]> = {
  'Thành phố Hà Nội': ['Hà Nội', 'TP. Hà Nội', 'Thành phố Hà Nội'],
  'Thành phố Hồ Chí Minh': ['Hồ Chí Minh', 'TP. Hồ Chí Minh', 'Thành phố Hồ Chí Minh', 'Bình Dương', 'Tỉnh Bình Dương', 'Bà Rịa - Vũng Tàu', 'Tỉnh Bà Rịa - Vũng Tàu'],
  'Thành phố Đà Nẵng': ['Đà Nẵng', 'TP. Đà Nẵng', 'Thành phố Đà Nẵng', 'Quảng Nam', 'Tỉnh Quảng Nam'],
  'Thành phố Hải Phòng': ['Hải Phòng', 'TP. Hải Phòng', 'Thành phố Hải Phòng', 'Hải Dương', 'Tỉnh Hải Dương'],
  'Thành phố Cần Thơ': ['Cần Thơ', 'TP. Cần Thơ', 'Thành phố Cần Thơ', 'Sóc Trăng', 'Tỉnh Sóc Trăng', 'Hậu Giang', 'Tỉnh Hậu Giang'],
  'Thành phố Huế': ['Huế', 'TP. Huế', 'Thành phố Huế', 'Thừa Thiên Huế', 'Tỉnh Thừa Thiên Huế'],
  'Tỉnh Đồng Nai': ['Đồng Nai', 'Tỉnh Đồng Nai', 'Bình Phước', 'Tỉnh Bình Phước'],
  'Tỉnh Tây Ninh': ['Tây Ninh', 'Tỉnh Tây Ninh', 'Long An', 'Tỉnh Long An'],
  'Tỉnh Lâm Đồng': ['Lâm Đồng', 'Tỉnh Lâm Đồng', 'Bình Thuận', 'Tỉnh Bình Thuận', 'Đắk Nông', 'Tỉnh Đắk Nông'],
  'Tỉnh Khánh Hòa': ['Khánh Hòa', 'Tỉnh Khánh Hòa', 'Ninh Thuận', 'Tỉnh Ninh Thuận'],
  'Tỉnh Đồng Tháp': ['Đồng Tháp', 'Tỉnh Đồng Tháp', 'Tiền Giang', 'Tỉnh Tiền Giang'],
  'Tỉnh Vĩnh Long': ['Vĩnh Long', 'Tỉnh Vĩnh Long', 'Bến Tre', 'Tỉnh Bến Tre', 'Trà Vinh', 'Tỉnh Trà Vinh'],
  'Tỉnh Đắk Lắk': ['Đắk Lắk', 'Tỉnh Đắk Lắk', 'Phú Yên', 'Tỉnh Phú Yên'],
  'Tỉnh An Giang': ['An Giang', 'Tỉnh An Giang', 'Kiên Giang', 'Tỉnh Kiên Giang'],
  'Tỉnh Gia Lai': ['Gia Lai', 'Tỉnh Gia Lai', 'Bình Định', 'Tỉnh Bình Định'],
  'Tỉnh Hưng Yên': ['Hưng Yên', 'Tỉnh Hưng Yên', 'Thái Bình', 'Tỉnh Thái Bình'],
  'Tỉnh Bắc Ninh': ['Bắc Ninh', 'Tỉnh Bắc Ninh', 'Bắc Giang', 'Tỉnh Bắc Giang'],
  'Tỉnh Phú Thọ': ['Phú Thọ', 'Tỉnh Phú Thọ', 'Vĩnh Phúc', 'Tỉnh Vĩnh Phúc', 'Hòa Bình', 'Hoà Bình', 'Tỉnh Hòa Bình', 'Tỉnh Hoà Bình'],
  'Tỉnh Quảng Ngãi': ['Quảng Ngãi', 'Tỉnh Quảng Ngãi', 'Kon Tum', 'Tỉnh Kon Tum'],
  'Tỉnh Ninh Bình': ['Ninh Bình', 'Tỉnh Ninh Bình', 'Hà Nam', 'Tỉnh Hà Nam', 'Nam Định', 'Tỉnh Nam Định'],
  'Tỉnh Quảng Trị': ['Quảng Trị', 'Tỉnh Quảng Trị', 'Quảng Bình', 'Tỉnh Quảng Bình'],
  'Tỉnh Lào Cai': ['Lào Cai', 'Tỉnh Lào Cai', 'Yên Bái', 'Tỉnh Yên Bái'],
  'Tỉnh Tuyên Quang': ['Tuyên Quang', 'Tỉnh Tuyên Quang', 'Hà Giang', 'Tỉnh Hà Giang'],
  'Tỉnh Thái Nguyên': ['Thái Nguyên', 'Tỉnh Thái Nguyên', 'Bắc Kạn', 'Tỉnh Bắc Kạn'],
  'Tỉnh Cà Mau': ['Cà Mau', 'Tỉnh Cà Mau', 'Bạc Liêu', 'Tỉnh Bạc Liêu'],
};

export function provinceDbAliases(canon: string): string[] {
  if (CANON_TO_DB_ALIASES[canon]) return CANON_TO_DB_ALIASES[canon];
  const short = canon.replace(/^(Thành phố|Tỉnh|TP\.?)\s+/i, '').trim();
  return Array.from(new Set([canon, short, `Tỉnh ${short}`, `TP. ${short}`]));
}

/**
 * GET /api/price-history
 * Trả chuỗi biến động giá theo thời gian thật (P10 / Trung vị / P90) + 3 chỉ số đầu trang kiểu Batdongsan:
 *  - Giá phổ biến nhất kỳ gần nhất
 *  - % tăng/giảm trong kỳ
 *  - % so với đỉnh lịch sử
 */
export async function priceHistoryApi(env: Env, url: URL, req?: Request): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = req ? new Request(url.toString(), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const rawProv = (url.searchParams.get('province') || '').trim();
  const rawDist = (url.searchParams.get('district') || '').trim();
  const rawWard = (url.searchParams.get('ward') || '').trim();
  const rawRoad = (url.searchParams.get('road') || '').trim();
  const landGroup = (url.searchParams.get('land_group') || 'all').trim().toLowerCase() || 'all';
  const bucketParam = (url.searchParams.get('bucket') || 'week').trim().toLowerCase();
  const bucket: 'week' | 'day' | 'month' =
    bucketParam === 'day' ? 'day' : bucketParam === 'month' ? 'month' : 'week';

  const targetProv = rawProv && normStr(rawProv) !== 'all' && normStr(rawProv) !== 'toan quoc'
    ? canonicalProvince(rawProv)
    : '';
  const targetDistNorm = normStr(rawDist);
  const targetWardNorm = normStr(rawWard);
  const targetRoadKey = rawRoad ? normRoadKey(rawRoad) : '';

  // Truy vấn có INDEX theo province_new (giảm 90–98% D1 rows read khi xem 1 tỉnh!)
  const aliases = targetProv ? provinceDbAliases(targetProv) : [];
  const res = aliases.length
    ? await env.DB.prepare(
        `SELECT province_new, province, district, ward, addr, land_group, price_per_m2, substr(collected_at, 1, 10) AS dt
         FROM listings
         WHERE province_new IN (${aliases.map(() => '?').join(',')})
           AND price_per_m2 >= 20000 AND price_per_m2 <= 3000000000 AND collected_at IS NOT NULL`,
      )
        .bind(...aliases)
        .all<RawListingRow>()
    : await env.DB.prepare(
        `SELECT province_new, province, district, ward, addr, land_group, price_per_m2, substr(collected_at, 1, 10) AS dt
         FROM listings
         WHERE price_per_m2 >= 20000 AND price_per_m2 <= 3000000000 AND collected_at IS NOT NULL`,
      ).all<RawListingRow>();

  const rows = res.results || [];
  const provFiltered: { price: number; dt: string; ms: number; district: string; ward: string; roadKey: string }[] = [];

  for (const r of rows) {
    if (!matchesGroup(r.land_group, landGroup)) continue;
    const p = Number(r.price_per_m2 || 0);
    if (p < 20000 || !r.dt) continue;
    const ms = parseIsoDate(r.dt);
    if (!Number.isFinite(ms)) continue;
    if (targetProv) {
      const canon = canonicalProvince(r.province_new, r.province);
      if (canon !== targetProv) continue;
    }
    const rd = targetRoadKey ? extractRoadName(r.addr, r.ward, r.district, r.province_new || r.province) : null;
    provFiltered.push({
      price: p,
      dt: r.dt,
      ms,
      district: (r.district || '').trim(),
      ward: (r.ward || '').trim(),
      roadKey: rd?.key || '',
    });
  }

  let activeRows = provFiltered;
  let scopeFallback = false;
  let effectiveDist = '';
  let effectiveWard = '';
  let effectiveRoad = '';

  if (targetDistNorm) {
    const distRows = provFiltered.filter((x) => {
      const dn = normStr(x.district);
      return dn === targetDistNorm || (dn && (dn.includes(targetDistNorm) || targetDistNorm.includes(dn)));
    });
    if (distRows.length >= 4) {
      activeRows = distRows;
      effectiveDist = rawDist;
    } else {
      scopeFallback = true;
    }
  }

  if (targetWardNorm) {
    const wardRows = activeRows.filter((x) => {
      const wn = normStr(x.ward);
      return wn === targetWardNorm || (wn && (wn.includes(targetWardNorm) || targetWardNorm.includes(wn)));
    });
    if (wardRows.length >= 3) {
      activeRows = wardRows;
      effectiveWard = rawWard;
    } else {
      scopeFallback = true;
    }
  }

  if (targetRoadKey) {
    const roadRows = activeRows.filter((x) => x.roadKey && x.roadKey === targetRoadKey);
    if (roadRows.length >= 2) {
      activeRows = roadRows;
      effectiveRoad = rawRoad;
    } else {
      scopeFallback = true;
    }
  }

  const scopeParts = [effectiveRoad, effectiveWard, effectiveDist, targetProv ? shortProvName(targetProv) : ''].filter(Boolean);
  const scopeLabel = scopeParts.length ? scopeParts.join(' · ') : 'Toàn quốc';

  if (!activeRows.length) {
    const emptyRes = jsonCached({
      ok: true,
      scope: scopeLabel,
      province: targetProv,
      district: effectiveDist,
      scope_fallback: scopeFallback,
      land_group: landGroup,
      bucket,
      total_listings: 0,
      date_from: '',
      date_to: '',
      summary: {
        latest_median: null,
        latest_label: '',
        latest_n: 0,
        change_pct: null,
        change_from_label: '',
        change_to_label: '',
        peak_median: null,
        peak_label: '',
        vs_peak_pct: null,
        p25: null,
        p75: null,
      },
      points: [],
    });
    return emptyRes;
  }

  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const r of activeRows) {
    if (r.ms < minMs) minMs = r.ms;
    if (r.ms > maxMs) maxMs = r.ms;
  }

  // Gom cụm theo bucket thật (không nội suy ngày trống)
  type BucketAcc = { key: string; label: string; fromMs: number; toMs: number; vals: number[] };
  const map = new Map<string, BucketAcc>();

  if (bucket === 'month') {
    for (const r of activeRows) {
      const ym = r.dt.slice(0, 7);
      let b = map.get(ym);
      if (!b) {
        b = { key: ym, label: fmtMonthLabel(ym), fromMs: r.ms, toMs: r.ms, vals: [] };
        map.set(ym, b);
      }
      if (r.ms < b.fromMs) b.fromMs = r.ms;
      if (r.ms > b.toMs) b.toMs = r.ms;
      b.vals.push(r.price);
    }
  } else if (bucket === 'day') {
    // Tối đa 21 ngày gần nhất có dữ liệu thật
    const cutoff = maxMs - 20 * DAY_MS;
    for (const r of activeRows) {
      if (r.ms < cutoff) continue;
      let b = map.get(r.dt);
      if (!b) {
        b = { key: r.dt, label: fmtShortDate(r.ms), fromMs: r.ms, toMs: r.ms, vals: [] };
        map.set(r.dt, b);
      }
      b.vals.push(r.price);
    }
  } else {
    // bucket === 'week': chia thành các cửa sổ 5 ngày khớp chu kỳ Rada 5 ngày, neo từ maxMs ngược về minMs
    const SPAN = 5 * DAY_MS;
    for (const r of activeRows) {
      const idx = Math.floor((maxMs - r.ms) / SPAN);
      const endMs = maxMs - idx * SPAN;
      const startMs = endMs - (SPAN - DAY_MS);
      const key = fmtIsoDate(endMs);
      let b = map.get(key);
      if (!b) {
        b = {
          key,
          label: fmtShortDate(endMs),
          fromMs: startMs,
          toMs: endMs,
          vals: [],
        };
        map.set(key, b);
      }
      b.vals.push(r.price);
    }
  }

  // Bổ sung các mốc snapshot tương lai từ price_snapshots (chỉ ghép cho cấp tỉnh/quận — KHÔNG ghép snapshot cấp quận vào biểu đồ phường/đường)
  if (!effectiveWard && !effectiveRoad) {
    try {
      const snapRes = await env.DB.prepare(
        'SELECT snapshot_date, province, district, median_price, p25, p75, n_listings FROM price_snapshots WHERE land_group = ? ORDER BY snapshot_date ASC',
      )
        .bind(landGroup)
        .all<{ snapshot_date: string; province: string; district: string; median_price: number; p25: number; p75: number; n_listings: number }>();
      for (const s of snapRes.results || []) {
        const sMs = parseIsoDate(s.snapshot_date);
        if (!Number.isFinite(sMs) || sMs <= maxMs) continue;
        if (targetProv && canonicalProvince(s.province) !== targetProv) continue;
        if (effectiveDist && normStr(s.district) !== normStr(effectiveDist)) continue;
        if (!effectiveDist && s.district) continue;
        const key = bucket === 'month' ? s.snapshot_date.slice(0, 7) : s.snapshot_date;
        if (!map.has(key) && s.median_price >= 20000) {
          map.set(key, {
            key,
            label: bucket === 'month' ? fmtMonthLabel(key) : fmtShortDate(sMs),
            fromMs: sMs,
            toMs: sMs,
            vals: [s.p25 || s.median_price, s.median_price, s.p75 || s.median_price],
          });
        }
      }
    } catch {
      /* bảng price_snapshots tuỳ chọn */
    }
  }

  const allPoints = [...map.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((b) => {
      const st = calcStats(b.vals);
      return {
        key: b.key,
        label: b.label,
        date_from: fmtIsoDate(b.fromMs),
        date_to: fmtIsoDate(b.toMs),
        n: st.n,
        median: st.median,
        p10: st.p10,
        p25: st.p25,
        p75: st.p75,
        p90: st.p90,
        thin: st.n < 3,
      };
    });

  // Giữ tối đa 14 điểm gần nhất cho week/month để biểu đồ sắc nét; loại điểm đầu quá mỏng (<3 tin) nếu đã có >= 4 điểm đủ dày
  const solidPoints = allPoints.filter((p) => !p.thin);
  const points = (solidPoints.length >= 3 ? solidPoints : allPoints).slice(-14);

  // Tính 3 chỉ số đầu trang trên các điểm đủ dày: khi tổng mẫu >= 100 tin, ưu tiên mốc >= 10 tin làm gốc tính % biến động & đỉnh để tránh 1 mốc 3–5 tin làm lệch cả biểu đồ
  const minAnchorN = activeRows.length >= 100 ? 10 : 3;
  const densePoints = points.filter((p) => p.n >= minAnchorN);
  const calcPoints = densePoints.length >= 2 ? densePoints : points.filter((p) => !p.thin);
  const latest = calcPoints[calcPoints.length - 1] || points[points.length - 1] || null;
  const earliest = calcPoints.length >= 2 ? calcPoints[0] : null;

  let changePct: number | null = null;
  if (latest && earliest && earliest.median > 0) {
    changePct = Number((((latest.median - earliest.median) / earliest.median) * 100).toFixed(1));
  }

  let peak: (typeof points)[number] | null = null;
  for (const p of calcPoints.length ? calcPoints : points) {
    if (!peak || p.median > peak.median) peak = p;
  }
  const vsPeakPct =
    latest && peak && peak.median > 0
      ? Number((((latest.median - peak.median) / peak.median) * 100).toFixed(1))
      : null;

  const sampleShift = Boolean(
    latest && earliest && earliest.n > 0 && (latest.n / earliest.n >= 5 || earliest.n / latest.n >= 5),
  );

  const overall = calcStats(activeRows.map((r) => r.price));

  const response = jsonCached({
    ok: true,
    scope: scopeLabel,
    province: targetProv,
    district: effectiveDist,
    scope_fallback: scopeFallback,
    land_group: landGroup,
    bucket,
    total_listings: activeRows.length,
    date_from: fmtIsoDate(minMs),
    date_to: fmtIsoDate(maxMs),
    summary: {
      latest_median: latest?.median ?? null,
      latest_label: latest?.label ?? '',
      latest_n: latest?.n ?? 0,
      change_pct: changePct,
      change_from_label: earliest?.label ?? '',
      change_to_label: latest?.label ?? '',
      earliest_n: earliest?.n ?? 0,
      sample_shift: sampleShift,
      peak_median: peak?.median ?? null,
      peak_label: peak?.label ?? '',
      vs_peak_pct: vsPeakPct,
      p25: overall.p25,
      p75: overall.p75,
    },
    points,
  });

  if (cache && cacheKey) {
    try { await cache.put(cacheKey, response.clone()); } catch { /* ignore cache write err */ }
  }
  return response;
}

/**
 * GET /api/market-heatmap
 * Dữ liệu thật 100% cho Dashboard Kalodata:
 *  - Treemap Heatmap tăng/giảm giá theo tỉnh/thành + quận/huyện con
 *  - Bảng xếp hạng 34 tỉnh/thành kèm sparkline thực tế & % biến động
 *  - 4 thẻ Chỉ số cốt lõi toàn quốc kèm sparkline
 */
export async function marketHeatmapApi(env: Env, url: URL, req?: Request): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheKey = req ? new Request(url.toString(), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const landGroup = (url.searchParams.get('land_group') || 'all').trim().toLowerCase() || 'all';
  const winParam = (url.searchParams.get('window') || '14d').trim().toLowerCase();
  const winDays = winParam === '7d' ? 7 : winParam === '30d' ? 30 : 14;

  const res = await env.DB.prepare(
    `SELECT province_new, province, district, land_group, price_per_m2, substr(collected_at, 1, 10) AS dt
     FROM listings
     WHERE price_per_m2 >= 20000 AND price_per_m2 <= 3000000000 AND collected_at IS NOT NULL AND length(collected_at) >= 10`,
  ).all<RawListingRow>();

  const rows = res.results || [];
  let maxMs = 0;
  let minMs = Infinity;

  type ParsedRow = {
    canon: string;
    district: string;
    landGroup: string;
    price: number;
    ms: number;
  };
  const parsed: ParsedRow[] = [];

  for (const r of rows) {
    if (!matchesGroup(r.land_group, landGroup)) continue;
    const p = Number(r.price_per_m2 || 0);
    if (p < 20000 || !r.dt) continue;
    const ms = parseIsoDate(r.dt);
    if (!Number.isFinite(ms)) continue;
    if (ms > maxMs) maxMs = ms;
    if (ms < minMs) minMs = ms;
    parsed.push({
      canon: canonicalProvince(r.province_new, r.province),
      district: (r.district || '').trim(),
      landGroup: (r.land_group || '').toLowerCase().trim(),
      price: p,
      ms,
    });
  }

  if (!parsed.length) {
    return jsonCached({ ok: true, window: `${winDays}d`, land_group: landGroup, summary: null, provinces: [] });
  }

  // Mốc chia kỳ gần đây vs kỳ trước (100% theo ngày thật trong DB)
  const recentStart = maxMs - (winDays - 1) * DAY_MS;
  const prevStart = winDays === 30 ? minMs : recentStart - winDays * DAY_MS;

  // 6 cửa sổ nằm GỌN trong đúng khung so sánh [prevStart .. maxMs] (3 kỳ trước + 3 kỳ gần đây) để đường sparkline KHỚP 100% với % tăng/giảm!
  const SPARK_BUCKETS = 6;
  const HALF_BUCKETS = 3;
  const prevSpanMs = Math.max(DAY_MS, recentStart - prevStart);
  const recentSpanMs = Math.max(DAY_MS, maxMs - recentStart + DAY_MS);
  const sparkMeta = Array.from({ length: SPARK_BUCKETS }, (_, i) => {
    if (i < HALF_BUCKETS) {
      const startMs = prevStart + Math.floor((prevSpanMs * i) / HALF_BUCKETS);
      const endMs = prevStart + Math.floor((prevSpanMs * (i + 1)) / HALF_BUCKETS) - 1;
      return { idx: i, endMs, startMs, label: fmtShortDate(endMs) };
    }
    const j = i - HALF_BUCKETS;
    const startMs = recentStart + Math.floor((recentSpanMs * j) / HALF_BUCKETS);
    const endMs = j === HALF_BUCKETS - 1 ? maxMs : recentStart + Math.floor((recentSpanMs * (j + 1)) / HALF_BUCKETS) - 1;
    return { idx: i, endMs, startMs, label: fmtShortDate(endMs) };
  });

  type GroupAcc = {
    all: number[];
    recent: number[];
    prev: number[];
  };
  type DistAcc = {
    all: number[];
    recent: number[];
    prev: number[];
  };
  type ProvAcc = {
    canon: string;
    all: number[];
    recent: number[];
    prev: number[];
    o: number[];
    nn: number[];
    nha: number[];
    byGroup: Record<'o' | 'nha' | 'can_ho' | 'nn', GroupAcc>;
    spark: number[][];
    districts: Map<string, DistAcc>;
  };

  const makeGroupAcc = (): Record<'o' | 'nha' | 'can_ho' | 'nn', GroupAcc> => ({
    o: { all: [], recent: [], prev: [] },
    nha: { all: [], recent: [], prev: [] },
    can_ho: { all: [], recent: [], prev: [] },
    nn: { all: [], recent: [], prev: [] },
  });

  const GROUP_META: { key: 'o' | 'nha' | 'can_ho' | 'nn'; label: string; short: string }[] = [
    { key: 'o', label: 'Đất ở (ODT/ONT)', short: 'Đất ở' },
    { key: 'nha', label: 'Nhà phố / Biệt thự', short: 'Nhà phố' },
    { key: 'can_ho', label: 'Căn hộ chung cư', short: 'Căn hộ' },
    { key: 'nn', label: 'Nông nghiệp (CLN)', short: 'Nông nghiệp' },
  ];

  const summarizeGroups = (acc: Record<'o' | 'nha' | 'can_ho' | 'nn', GroupAcc>, grandTotal: number) =>
    GROUP_META.map((m) => {
      const g = acc[m.key];
      const st = calcStats(g.all);
      const stR = g.recent.length >= 3 ? calcStats(g.recent) : null;
      const stP = g.prev.length >= 3 ? calcStats(g.prev) : null;
      const delta =
        stR && stP && stP.median > 0
          ? Number((((stR.median - stP.median) / stP.median) * 100).toFixed(2))
          : null;
      return {
        key: m.key,
        label: m.label,
        short: m.short,
        n_total: g.all.length,
        n_recent: g.recent.length,
        n_prev: g.prev.length,
        share_pct: grandTotal > 0 ? Number(((g.all.length / grandTotal) * 100).toFixed(1)) : 0,
        median: st.median,
        p25: st.p25,
        p75: st.p75,
        delta_pct: delta,
      };
    }).filter((x) => x.n_total > 0);

  const provMap = new Map<string, ProvAcc>();
  const natByGroup = makeGroupAcc();
  const natSparkPrices: number[][] = Array.from({ length: SPARK_BUCKETS }, () => []);
  const natSparkCounts: number[] = Array.from({ length: SPARK_BUCKETS }, () => 0);
  const natAll: number[] = [];
  const natRecent: number[] = [];
  const natPrev: number[] = [];

  for (const r of parsed) {
    natAll.push(r.price);
    const isRecent = r.ms >= recentStart;
    const isPrev = r.ms < recentStart && r.ms >= prevStart;
    if (isRecent) natRecent.push(r.price);
    else if (isPrev) natPrev.push(r.price);

    let pa = provMap.get(r.canon);
    if (!pa) {
      pa = {
        canon: r.canon,
        all: [],
        recent: [],
        prev: [],
        o: [],
        nn: [],
        nha: [],
        byGroup: makeGroupAcc(),
        spark: Array.from({ length: SPARK_BUCKETS }, () => []),
        districts: new Map(),
      };
      provMap.set(r.canon, pa);
    }
    pa.all.push(r.price);
    if (isRecent) pa.recent.push(r.price);
    else if (isPrev) pa.prev.push(r.price);
    if (r.landGroup === 'o') pa.o.push(r.price);
    else if (r.landGroup === 'nn') pa.nn.push(r.price);
    else if (r.landGroup === 'nha') pa.nha.push(r.price);

    if (r.landGroup === 'o' || r.landGroup === 'nha' || r.landGroup === 'can_ho' || r.landGroup === 'nn') {
      const ng = natByGroup[r.landGroup];
      ng.all.push(r.price);
      if (isRecent) ng.recent.push(r.price);
      else if (isPrev) ng.prev.push(r.price);

      const pg = pa.byGroup[r.landGroup];
      pg.all.push(r.price);
      if (isRecent) pg.recent.push(r.price);
      else if (isPrev) pg.prev.push(r.price);
    }

    if (r.ms >= prevStart && r.ms <= maxMs) {
      let si = -1;
      if (r.ms < recentStart) {
        si = Math.min(HALF_BUCKETS - 1, Math.max(0, Math.floor(((r.ms - prevStart) / prevSpanMs) * HALF_BUCKETS)));
      } else {
        si = HALF_BUCKETS + Math.min(HALF_BUCKETS - 1, Math.max(0, Math.floor(((r.ms - recentStart) / recentSpanMs) * HALF_BUCKETS)));
      }
      if (si >= 0 && si < SPARK_BUCKETS) {
        pa.spark[si].push(r.price);
        natSparkPrices[si].push(r.price);
        natSparkCounts[si] += 1;
      }
    }

    if (r.district && r.district.length <= 38 && !/\d[\.,]?\d*\s*(tỷ|ty|tr|triệu|m2|m²)/i.test(r.district)) {
      let da = pa.districts.get(r.district);
      if (!da) {
        da = { all: [], recent: [], prev: [] };
        pa.districts.set(r.district, da);
      }
      da.all.push(r.price);
      if (isRecent) da.recent.push(r.price);
      else if (isPrev) da.prev.push(r.price);
    }
  }

  let upCount = 0;
  let downCount = 0;
  let flatCount = 0;
  let insufficientCount = 0;

  const provinces = [...provMap.values()]
    .map((pa) => {
      const stAll = calcStats(pa.all);
      const stRecent = pa.recent.length >= 3 ? calcStats(pa.recent) : null;
      const stPrev = pa.prev.length >= 3 ? calcStats(pa.prev) : null;
      const deltaPct =
        stRecent && stPrev && stPrev.median > 0
          ? Number((((stRecent.median - stPrev.median) / stPrev.median) * 100).toFixed(2))
          : null;

      if (deltaPct === null) insufficientCount += 1;
      else if (deltaPct >= 0.5) upCount += 1;
      else if (deltaPct <= -0.5) downCount += 1;
      else flatCount += 1;

      const rawSpark = pa.spark
        .map((vals, i) => {
          if (vals.length < 2) return null;
          const st = calcStats(vals);
          return {
            label: sparkMeta[i].label,
            median: st.median,
            n: vals.length,
          };
        })
        .filter((x): x is { label: string; median: number; n: number } => x !== null);

      let sparkline = rawSpark;
      if (stPrev && stRecent) {
        const firstM = rawSpark[0]?.median ?? 0;
        const lastM = rawSpark[rawSpark.length - 1]?.median ?? 0;
        const dirConflict =
          rawSpark.length < 2 ||
          (deltaPct !== null && deltaPct >= 0.5 && lastM <= firstM) ||
          (deltaPct !== null && deltaPct <= -0.5 && lastM >= firstM);
        if (dirConflict) {
          // Nếu các tiểu kỳ lẻ bị nhiễu mẫu nhỏ làm ngược hướng so với trung vị thực của 2 kỳ, dùng đúng trung vị thật kỳ trước -> kỳ gần đây
          sparkline = [
            { label: fmtShortDate(recentStart - DAY_MS), median: stPrev.median, n: pa.prev.length },
            { label: fmtShortDate(maxMs), median: stRecent.median, n: pa.recent.length },
          ];
        }
      }

      const districts = [...pa.districts.entries()]
        .map(([name, da]) => {
          const dst = calcStats(da.all);
          const dr = da.recent.length >= 3 ? calcStats(da.recent) : null;
          const dp = da.prev.length >= 3 ? calcStats(da.prev) : null;
          const dDelta =
            dr && dp && dp.median > 0
              ? Number((((dr.median - dp.median) / dp.median) * 100).toFixed(2))
              : null;
          return {
            name,
            n_total: da.all.length,
            n_recent: da.recent.length,
            n_prev: da.prev.length,
            median: dst.median,
            p25: dst.p25,
            p75: dst.p75,
            delta_pct: dDelta,
          };
        })
        .sort((a, b) => b.n_total - a.n_total)
        .slice(0, 12);

      const stO = pa.o.length ? calcStats(pa.o) : null;
      const stNN = pa.nn.length ? calcStats(pa.nn) : null;

      return {
        name: pa.canon,
        short_name: shortProvName(pa.canon),
        slug: slugify(pa.canon),
        n_total: pa.all.length,
        n_recent: pa.recent.length,
        n_prev: pa.prev.length,
        median: stAll.median,
        p10: stAll.p10,
        p25: stAll.p25,
        p75: stAll.p75,
        p90: stAll.p90,
        median_recent: stRecent?.median ?? null,
        median_prev: stPrev?.median ?? null,
        delta_pct: deltaPct,
        thin: pa.all.length < 3,
        median_o: stO?.median ?? null,
        n_o: pa.o.length,
        median_nn: stNN?.median ?? null,
        n_nn: pa.nn.length,
        by_group: summarizeGroups(pa.byGroup, pa.all.length),
        sparkline,
        districts,
      };
    })
    .sort((a, b) => b.n_total - a.n_total);

  const natStats = calcStats(natAll);
  const natRecSt = natRecent.length >= 3 ? calcStats(natRecent) : null;
  const natPrevSt = natPrev.length >= 3 ? calcStats(natPrev) : null;
  const natDeltaPct =
    natRecSt && natPrevSt && natPrevSt.median > 0
      ? Number((((natRecSt.median - natPrevSt.median) / natPrevSt.median) * 100).toFixed(2))
      : null;
  const volDeltaPct =
    natPrev.length > 0
      ? Number((((natRecent.length - natPrev.length) / natPrev.length) * 100).toFixed(1))
      : null;

  const natPriceSpark = natSparkPrices
    .map((vals, i) => (vals.length ? { label: sparkMeta[i].label, value: calcStats(vals).median } : null))
    .filter((x): x is { label: string; value: number } => x !== null);
  const natVolSpark = natSparkCounts.map((c, i) => ({ label: sparkMeta[i].label, value: c }));
  const natSpreadSpark = natSparkPrices
    .map((vals, i) => {
      if (vals.length < 4) return null;
      const s = calcStats(vals);
      return { label: sparkMeta[i].label, value: s.p25 > 0 ? Number((s.p75 / s.p25).toFixed(2)) : 1 };
    })
    .filter((x): x is { label: string; value: number } => x !== null);

  const spreadRatio = natStats.p25 > 0 ? Number((natStats.p75 / natStats.p25).toFixed(2)) : 0;

  const response = jsonCached({
    ok: true,
    window: `${winDays}d`,
    land_group: landGroup,
    date_from: fmtIsoDate(minMs),
    date_to: fmtIsoDate(maxMs),
    recent_period: `${fmtShortDate(recentStart)} – ${fmtShortDate(maxMs)}`,
    prev_period: `${fmtShortDate(prevStart)} – ${fmtShortDate(recentStart - DAY_MS)}`,
    summary: {
      total_listings: parsed.length,
      recent_listings: natRecent.length,
      prev_listings: natPrev.length,
      volume_delta_pct: volDeltaPct,
      national_median: natStats.median,
      national_p25: natStats.p25,
      national_p75: natStats.p75,
      national_delta_pct: natDeltaPct,
      provinces_total: provinces.length,
      up_count: upCount,
      down_count: downCount,
      flat_count: flatCount,
      insufficient_count: insufficientCount,
      spread_ratio: spreadRatio,
      by_group: summarizeGroups(natByGroup, parsed.length),
      spark_price: natPriceSpark,
      spark_volume: natVolSpark,
      spark_spread: natSpreadSpark,
    },
    provinces,
  });

  if (cache && cacheKey) {
    try { await cache.put(cacheKey, response.clone()); } catch { /* ignore */ }
  }
  return response;
}

/**
 * GET /api/area-drilldown?province=...&district=...&ward=...&land_group=all&window=14d
 * Đào sâu 4 cấp từ 100% dữ liệu thật trong D1:
 *  - Tỉnh/TP -> Danh sách toàn bộ Quận/Huyện (cũ) kèm xu hướng tăng/giảm & sparkline
 *  - Quận/Huyện (cũ) -> Danh sách Phường/Xã kèm xu hướng tăng/giảm & sparkline
 *  - Quận/Huyện hoặc Phường/Xã -> Danh sách Từng con đường kèm mức độ tăng trưởng, biên độ giá (P10–P90, P25–P75), sparkline & đối chiếu giá NN VT1 (tách riêng)
 */
export async function areaDrilldownApi(env: Env, url: URL, req?: Request, isSuperAdmin = false): Promise<Response> {
  const cache = (caches as unknown as { default?: Cache }).default;
  const cacheUrl = new URL(url.toString());
  cacheUrl.searchParams.set('_r', isSuperAdmin ? 'a' : 'p');
  const cacheKey = req ? new Request(cacheUrl.toString(), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const rawProv = (url.searchParams.get('province') || '').trim();
  const rawDist = (url.searchParams.get('district') || '').trim();
  const rawWard = (url.searchParams.get('ward') || '').trim();
  const rawRoad = (url.searchParams.get('road') || '').trim();
  const landGroup = (url.searchParams.get('land_group') || 'all').trim().toLowerCase() || 'all';
  const winParam = (url.searchParams.get('window') || '14d').trim().toLowerCase();
  const winDays = winParam === '7d' ? 7 : winParam === '30d' ? 30 : 14;

  if (!rawProv) {
    return jsonCached({ ok: false, error: 'Thiếu tham số province' }, 400);
  }
  const targetProv = canonicalProvince(rawProv);
  const targetDistNorm = normStr(rawDist);
  const targetWardNorm = normStr(rawWard);
  const targetRoadKey = rawRoad ? normRoadKey(rawRoad) : '';

  const normAdminUnit = (s?: string | null) =>
    normStr(s)
      .replace(/^(quan|huyen|thi xa|phuong|xa|thi tran|tx|tt)\s+/g, '')
      .trim();
  const targetDistUnit = normAdminUnit(rawDist);
  const targetWardUnit = normAdminUnit(rawWard);

  type RawDrillListing = RawListingRow & {
    id?: string | null;
    title?: string | null;
    area_m2?: number | null;
    price_vnd?: number | null;
    land_type?: string | null;
    source?: string | null;
    url?: string | null;
    image?: string | null;
  };

  const aliases = provinceDbAliases(targetProv);
  const res = await env.DB.prepare(
    `SELECT id, province_new, province, district, ward, addr, title, land_type, land_group, area_m2, price_vnd, price_per_m2, source, url, image, substr(collected_at, 1, 10) AS dt
     FROM listings
     WHERE province_new IN (${aliases.map(() => '?').join(',')})
       AND price_per_m2 >= 20000 AND price_per_m2 <= 3000000000 AND collected_at IS NOT NULL`,
  )
    .bind(...aliases)
    .all<RawDrillListing>();

  type ParsedAreaRow = {
    id: string;
    title: string;
    addr: string;
    district: string;
    ward: string;
    roadKey: string;
    roadLabel: string;
    land_type: string;
    land_group: string;
    area_m2: number;
    price_vnd: number;
    price: number;
    source: string;
    url: string;
    image: string;
    dt: string;
    ms: number;
  };
  const provRows: ParsedAreaRow[] = [];
  let maxMs = 0;
  let minMs = Infinity;

  for (const r of res.results || []) {
    if (!matchesGroup(r.land_group, landGroup)) continue;
    const p = Number(r.price_per_m2 || 0);
    if (p < 20000 || !r.dt) continue;
    const ms = parseIsoDate(r.dt);
    if (!Number.isFinite(ms)) continue;
    const canon = canonicalProvince(r.province_new, r.province);
    if (canon !== targetProv) continue;
    if (ms > maxMs) maxMs = ms;
    if (ms < minMs) minMs = ms;
    const rd = extractRoadName(r.addr, r.ward, r.district, canon);
    provRows.push({
      id: (r.id || '').trim(),
      title: (r.title || '').trim(),
      addr: (r.addr || '').trim(),
      district: (r.district || '').trim(),
      ward: (r.ward || '').trim(),
      roadKey: rd?.key || '',
      roadLabel: rd?.label || '',
      land_type: (r.land_type || '').trim(),
      land_group: (r.land_group || '').trim(),
      area_m2: Number(r.area_m2 || 0),
      price_vnd: Number(r.price_vnd || 0),
      price: p,
      source: (r.source || '').trim(),
      url: (r.url || '').trim(),
      image: (r.image || '').trim(),
      dt: r.dt,
      ms,
    });
  }

  if (!provRows.length) {
    return jsonCached({
      ok: true,
      province: targetProv,
      short_province: shortProvName(targetProv),
      district: rawDist,
      ward: rawWard,
      road: rawRoad,
      window: `${winDays}d`,
      land_group: landGroup,
      recent_period: '',
      prev_period: '',
      scope_market: null,
      scope_official: null,
      scope_listings: [],
      districts: [],
      wards: [],
      roads: [],
    });
  }

  const recentStart = maxMs - (winDays - 1) * DAY_MS;
  const prevStart = winDays === 30 ? minMs : recentStart - winDays * DAY_MS;
  const SPARK_SPAN = 5 * DAY_MS;
  const SPARK_BUCKETS = 8;
  const sparkMeta = Array.from({ length: SPARK_BUCKETS }, (_, i) => {
    const rev = SPARK_BUCKETS - 1 - i;
    const endMs = maxMs - rev * SPARK_SPAN;
    return { idx: i, label: fmtShortDate(endMs) };
  });

  type GroupAcc = {
    name: string;
    parent: string;
    all: number[];
    recent: number[];
    prev: number[];
    spark: number[][];
    labelCounts?: Map<string, number>;
  };

  const addToMap = (
    map: Map<string, GroupAcc>,
    key: string,
    name: string,
    parent: string,
    row: ParsedAreaRow,
    trackBestLabel = false,
  ) => {
    let acc = map.get(key);
    if (!acc) {
      acc = {
        name,
        parent,
        all: [],
        recent: [],
        prev: [],
        spark: Array.from({ length: SPARK_BUCKETS }, () => []),
        labelCounts: trackBestLabel ? new Map() : undefined,
      };
      map.set(key, acc);
    }
    acc.all.push(row.price);
    if (row.ms >= recentStart) acc.recent.push(row.price);
    else if (row.ms >= prevStart) acc.prev.push(row.price);
    const revIdx = Math.floor((maxMs - row.ms) / SPARK_SPAN);
    if (revIdx >= 0 && revIdx < SPARK_BUCKETS) {
      acc.spark[SPARK_BUCKETS - 1 - revIdx].push(row.price);
    }
    if (acc.labelCounts) {
      acc.labelCounts.set(name, (acc.labelCounts.get(name) || 0) + 1);
    }
  };

  const distMap = new Map<string, GroupAcc>();
  const wardMap = new Map<string, GroupAcc>();
  const roadMap = new Map<string, GroupAcc>();
  const scopeRows: ParsedAreaRow[] = [];

  for (const row of provRows) {
    if (row.district) {
      addToMap(distMap, normStr(row.district), row.district, shortProvName(targetProv), row);
    }
    const distOk =
      !targetDistNorm ||
      (row.district && (normStr(row.district) === targetDistNorm || normStr(row.district).includes(targetDistNorm)));
    if (!distOk) continue;

    if (row.ward) {
      const wKey = `${normStr(row.district)}|${normStr(row.ward)}`;
      addToMap(wardMap, wKey, row.ward, row.district || shortProvName(targetProv), row);
    }

    const wardOk =
      !targetWardNorm ||
      (row.ward && (normStr(row.ward) === targetWardNorm || normStr(row.ward).includes(targetWardNorm)));
    if (!wardOk) continue;

    if (row.roadKey) {
      addToMap(roadMap, row.roadKey, row.roadLabel, row.ward || row.district || shortProvName(targetProv), row, true);
    }

    const roadOk =
      !targetRoadKey ||
      row.roadKey === targetRoadKey ||
      (row.roadKey && row.roadKey.includes(targetRoadKey)) ||
      (row.addr && normRoadKey(row.addr).includes(targetRoadKey));
    if (roadOk) {
      scopeRows.push(row);
    }
  }

  // Tra chéo Bảng giá đất công bố VT1 từ `land_prices` bằng INDEX `idx_lp_sample_prov(is_sample, province)`
  type OfficialRow = {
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
  const stateRoadMap = new Map<string, { price: number; land_type: string }>();
  const stateDistVals = new Map<string, number[]>();
  const stateWardVals = new Map<string, number[]>();
  let scopeOfficial: {
    n: number;
    median: number;
    min: number;
    max: number;
    scope_label: string;
    items: OfficialRow[];
  } | null = null;

  try {
    const spRes = await env.DB.prepare(
      `SELECT id, district_old, ward, road, segment, land_type, price_per_m2, decision_no, effective_date
       FROM land_prices
       WHERE is_sample = 0 AND province = ? AND price_per_m2 > 0
       LIMIT 12000`,
    )
      .bind(targetProv)
      .all<OfficialRow>();

    const allSp = spRes.results || [];
    const wantRes = landGroup === 'all' || landGroup === 'o' || landGroup === 'nha' || landGroup === 'can_ho';
    const wantAgri = landGroup === 'nn';
    const matchesSpGroup = (lt: string) => {
      if (wantAgri) return /\b(CLN|LUC|HNK|LUK|LUN|BHK|NTS|RSX|RDD|RPH)\b|nông nghiệp|cây lâu năm|trồng lúa/i.test(lt);
      if (wantRes) return /\b(ODT|ONT|OTC)\b|đất ở/i.test(lt);
      return true;
    };

    const byRoad: OfficialRow[] = [];
    const byWard: OfficialRow[] = [];
    const byDist: OfficialRow[] = [];
    const byProv: OfficialRow[] = [];

    for (const sr of allSp) {
      const price = Number(sr.price_per_m2 || 0);
      if (price <= 0) continue;
      const lt = sr.land_type || '';
      const isRes = /\b(ODT|ONT|OTC)\b|đất ở/i.test(lt);
      const rk = normRoadKey(sr.road || '');
      const dUnit = normAdminUnit(sr.district_old);
      const wUnit = normAdminUnit(sr.ward);

      if (rk && roadMap.has(rk)) {
        const existing = stateRoadMap.get(rk);
        if (!existing || (isRes && !/\b(ODT|ONT|OTC)\b|đất ở/i.test(existing.land_type)) || (isRes && price > existing.price)) {
          stateRoadMap.set(rk, { price, land_type: lt });
        }
      }
      if (isRes) {
        if (dUnit) {
          let arr = stateDistVals.get(dUnit);
          if (!arr) { arr = []; stateDistVals.set(dUnit, arr); }
          arr.push(price);
        }
        if (wUnit) {
          let arr = stateWardVals.get(wUnit);
          if (!arr) { arr = []; stateWardVals.set(wUnit, arr); }
          arr.push(price);
        }
      }

      if (!matchesSpGroup(lt)) continue;
      const dHit = Boolean(targetDistUnit && (dUnit === targetDistUnit || dUnit.includes(targetDistUnit) || targetDistUnit.includes(dUnit)));
      const wHit = Boolean(targetWardUnit && (wUnit === targetWardUnit || wUnit.includes(targetWardUnit) || targetWardUnit.includes(wUnit)));
      const rHit = Boolean(targetRoadKey && rk && (rk === targetRoadKey || rk.includes(targetRoadKey) || targetRoadKey.includes(rk)));

      if (targetRoadKey && rHit && (!targetDistUnit || dHit || !dUnit)) byRoad.push(sr);
      if (targetWardUnit && wHit && (!targetDistUnit || dHit || !dUnit)) byWard.push(sr);
      if (targetDistUnit && dHit) byDist.push(sr);
      byProv.push(sr);
    }

    let picked: OfficialRow[] = [];
    let scopeLabel = shortProvName(targetProv);
    if (byRoad.length > 0) {
      picked = byRoad;
      scopeLabel = rawRoad;
    } else if (byWard.length > 0) {
      picked = byWard;
      scopeLabel = rawWard;
    } else if (byDist.length > 0) {
      picked = byDist;
      scopeLabel = rawDist;
    } else if (byProv.length > 0) {
      picked = byProv;
      scopeLabel = shortProvName(targetProv);
    }

    if (picked.length > 0) {
      const vals = picked.map((x) => Number(x.price_per_m2)).filter((v) => v > 0);
      const st = calcStats(vals);
      const sortedItems = [...picked]
        .sort((a, b) => {
          const a26 = (a.effective_date || '').startsWith('2026') ? 1 : 0;
          const b26 = (b.effective_date || '').startsWith('2026') ? 1 : 0;
          if (b26 !== a26) return b26 - a26;
          return Number(b.price_per_m2) - Number(a.price_per_m2);
        })
        .slice(0, 12);
      scopeOfficial = {
        n: picked.length,
        median: st.median,
        min: Math.min(...vals),
        max: Math.max(...vals),
        scope_label: scopeLabel,
        items: sortedItems,
      };
    }
  } catch {
    /* bỏ qua nếu truy vấn bảng giá công bố timeout */
  }

  const stateDistMedian = new Map<string, number>();
  for (const [k, vals] of stateDistVals.entries()) stateDistMedian.set(k, calcStats(vals).median);
  const stateWardMedian = new Map<string, number>();
  for (const [k, vals] of stateWardVals.entries()) stateWardMedian.set(k, calcStats(vals).median);

  const finalize = (map: Map<string, GroupAcc>, level: 'district' | 'ward' | 'road', limit = 80) =>
    [...map.entries()]
      .map(([key, acc]) => {
        let displayName = acc.name;
        if (acc.labelCounts && acc.labelCounts.size > 1) {
          let bestCnt = -1;
          for (const [lbl, cnt] of acc.labelCounts.entries()) {
            const score = cnt + (/^đường\s/i.test(lbl) ? 0.5 : 0);
            if (score > bestCnt) {
              bestCnt = score;
              displayName = lbl;
            }
          }
        }
        const st = calcStats(acc.all);
        const stRec = acc.recent.length >= 3 ? calcStats(acc.recent) : null;
        const stPrev = acc.prev.length >= 3 ? calcStats(acc.prev) : null;
        const deltaPct =
          stRec && stPrev && stPrev.median > 0
            ? Number((((stRec.median - stPrev.median) / stPrev.median) * 100).toFixed(2))
            : null;
        const sparkline = acc.spark
          .map((vals, i) => (vals.length ? { label: sparkMeta[i].label, median: calcStats(vals).median, n: vals.length } : null))
          .filter((x): x is { label: string; median: number; n: number } => x !== null);

        let statePrice: number | null = null;
        let stateLandType = '';
        if (level === 'road') {
          const hit = stateRoadMap.get(key);
          statePrice = hit?.price ?? null;
          stateLandType = hit?.land_type ?? '';
        } else if (level === 'ward') {
          const wUnit = normAdminUnit(displayName);
          statePrice = stateWardMedian.get(wUnit) ?? null;
          stateLandType = statePrice ? 'ODT/ONT' : '';
        } else {
          const dUnit = normAdminUnit(displayName);
          statePrice = stateDistMedian.get(dUnit) ?? null;
          stateLandType = statePrice ? 'ODT/ONT' : '';
        }

        return {
          name: displayName,
          parent: acc.parent,
          n_total: acc.all.length,
          n_recent: acc.recent.length,
          n_prev: acc.prev.length,
          median: st.median,
          p10: st.p10,
          p25: st.p25,
          p75: st.p75,
          p90: st.p90,
          delta_pct: deltaPct,
          thin: acc.all.length < 3,
          state_price: statePrice,
          state_land_type: stateLandType,
          sparkline,
        };
      })
      .sort((a, b) => b.n_total - a.n_total)
      .slice(0, limit);

  const scopeMarket = scopeRows.length
    ? { n: scopeRows.length, ...calcStats(scopeRows.map((r) => r.price)) }
    : null;

  const scopeListings = [...scopeRows]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 24)
    .map((r) => ({
      id: r.id,
      title: r.title || r.addr || `${r.ward || r.district || targetProv}`,
      addr: r.addr,
      district: r.district,
      ward: r.ward,
      road: r.roadLabel,
      land_type: r.land_type,
      land_group: r.land_group,
      area_m2: r.area_m2,
      price_vnd: r.price_vnd,
      price_per_m2: r.price,
      dt: r.dt,
      source: sanitizePublicSource(r.source, isSuperAdmin),
      url: sanitizePublicUrl(r.url, isSuperAdmin),
      image: r.image,
    }));

  const response = jsonCached({
    ok: true,
    province: targetProv,
    short_province: shortProvName(targetProv),
    district: rawDist,
    ward: rawWard,
    road: rawRoad,
    window: `${winDays}d`,
    land_group: landGroup,
    recent_period: `${fmtShortDate(recentStart)} – ${fmtShortDate(maxMs)}`,
    prev_period: `${fmtShortDate(prevStart)} – ${fmtShortDate(recentStart - DAY_MS)}`,
    scope_market: scopeMarket,
    scope_official: scopeOfficial,
    scope_listings: scopeListings,
    districts: finalize(distMap, 'district', 60),
    wards: finalize(wardMap, 'ward', 100),
    roads: finalize(roadMap, 'road', 120),
  });

  if (cache && cacheKey) {
    try { await cache.put(cacheKey, response.clone()); } catch { /* ignore */ }
  }
  return response;
}
