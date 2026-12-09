// Chuyển đổi & phân tích toạ độ: lat/lng, link Google Maps, VN-2000, DMS

export type LatLng = { lat: number; lng: number };

export type ParseResult =
  | { ok: true; point: LatLng; kind: 'latlng' | 'gmaps' | 'vn2000' | 'dms'; note?: string }
  | { ok: false; error: string; shortLink?: string };

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);
const K0 = 0.9996;

/** Kinh tuyến trục hay dùng trong hệ VN-2000 */
export const MERIDIANS = [102, 102.5, 103, 103.5, 104, 104.5, 105, 105.5, 105.75, 106, 106.25, 106.5, 107, 107.25, 107.5, 107.75, 108];

/** VN-2000 (Transverse Mercator, ellipsoid WGS84) -> WGS84 lat/lng */
export function vn2000ToLatLng(easting: number, northing: number, lon0: number, falseEasting = 500000, falseNorthing = 0): LatLng {
  const x = easting - falseEasting;
  const y = northing - falseNorthing;
  const M = y / K0;
  const mu = M / (A * (1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 * E2 * E2) / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const J1 = (3 * e1) / 2 - (27 * e1 ** 3) / 32;
  const J2 = (21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32;
  const J3 = (151 * e1 ** 3) / 96;
  const J4 = (1097 * e1 ** 4) / 512;
  const fp = mu + J1 * Math.sin(2 * mu) + J2 * Math.sin(4 * mu) + J3 * Math.sin(6 * mu) + J4 * Math.sin(8 * mu);
  const C1 = EP2 * Math.cos(fp) ** 2;
  const T1 = Math.tan(fp) ** 2;
  const N1 = A / Math.sqrt(1 - E2 * Math.sin(fp) ** 2);
  const R1 = (A * (1 - E2)) / Math.pow(1 - E2 * Math.sin(fp) ** 2, 1.5);
  const D = x / (N1 * K0);
  const lat = fp - ((N1 * Math.tan(fp)) / R1) * (D ** 2 / 2 - ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * EP2) * D ** 4) / 24 + ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * EP2 - 3 * C1 ** 2) * D ** 6) / 720);
  const lon = (lon0 * Math.PI) / 180 + (D - ((1 + 2 * T1 + C1) * D ** 3) / 6 + ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * EP2 + 24 * T1 ** 2) * D ** 5) / 120) / Math.cos(fp);
  return { lat: (lat * 180) / Math.PI, lng: (lon * 180) / Math.PI };
}

/** WGS84 -> VN-2000 (dùng để hiển thị toạ độ trên sổ) */
export function latLngToVn2000(point: LatLng, lon0: number, falseEasting = 500000, falseNorthing = 0) {
  const lat = (point.lat * Math.PI) / 180;
  const lon = (point.lng * Math.PI) / 180;
  const lon0r = (lon0 * Math.PI) / 180;
  const N = A / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  const T = Math.tan(lat) ** 2;
  const C = EP2 * Math.cos(lat) ** 2;
  const Aa = Math.cos(lat) * (lon - lon0r);
  const M = A * ((1 - E2 / 4 - (3 * E2 * E2) / 64 - (5 * E2 ** 3) / 256) * lat - ((3 * E2) / 8 + (3 * E2 * E2) / 32 + (45 * E2 ** 3) / 1024) * Math.sin(2 * lat) + ((15 * E2 * E2) / 256 + (45 * E2 ** 3) / 1024) * Math.sin(4 * lat) - ((35 * E2 ** 3) / 3072) * Math.sin(6 * lat));
  const easting = falseEasting + K0 * N * (Aa + ((1 - T + C) * Aa ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5) / 120);
  const northing = falseNorthing + K0 * (M + N * Math.tan(lat) * (Aa ** 2 / 2 + ((5 - T + 9 * C + 4 * C * C) * Aa ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6) / 720));
  return { x: northing, y: easting };
}

function num(s: string): number {
  if (s.includes(',') && s.includes('.')) {
    // 1,234,567.89 -> bỏ dấu phẩy
    return parseFloat(s.replace(/,/g, ''));
  }
  if ((s.match(/,/g) || []).length > 1) return parseFloat(s.replace(/,/g, ''));
  return parseFloat(s.replace(',', '.'));
}

const DMS_RE = /(\d{1,3})\s*[°ºd:]\s*(\d{1,2})?\s*['′m:]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*["″s]?\s*([NSEW])/gi;

function parseDms(input: string): LatLng | null {
  const parts = [...input.matchAll(DMS_RE)];
  if (parts.length < 2) return null;
  let lat: number | null = null;
  let lng: number | null = null;
  for (const p of parts) {
    const deg = parseInt(p[1], 10);
    const min = p[2] ? parseInt(p[2], 10) : 0;
    const sec = p[3] ? parseFloat(p[3].replace(',', '.')) : 0;
    const hemi = p[4].toUpperCase();
    let val = deg + min / 60 + sec / 3600;
    if (hemi === 'S' || hemi === 'W') val = -val;
    if (hemi === 'N' || hemi === 'S') lat = val;
    if (hemi === 'E' || hemi === 'W') lng = val;
  }
  if (lat === null || lng === null) return null;
  return { lat, lng };
}

function parseGoogleMapsUrl(raw: string): LatLng | null {
  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|center|destination|daddr|sll|query)=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /\/place\/(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
    /[?\s](-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})/,
  ];
  for (const re of patterns) {
    const m = raw.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

export function isShortMapsLink(raw: string): boolean {
  return /(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.com\/\?|bit\.ly)/i.test(raw) && !parseGoogleMapsUrl(raw);
}

export function parseCoordInput(raw: string, lon0 = 105): ParseResult {
  const input = (raw || '').trim();
  if (!input) return { ok: false, error: 'Chưa nhập gì.' };

  if (/https?:\/\//i.test(input) || /google\.[a-z.]+\/maps/i.test(input)) {
    if (isShortMapsLink(input)) {
      return { ok: false, error: 'Link rút gọn chưa bung được ở trình duyệt này (bị chặn CORS).', shortLink: input.trim() };
    }
    const p = parseGoogleMapsUrl(input);
    if (p) return { ok: true, point: p, kind: 'gmaps', note: 'Bóc từ link Google Maps' };
    return { ok: false, error: 'Link này không chứa toạ độ dạng số.' };
  }

  const dms = parseDms(input);
  if (dms && Math.abs(dms.lat) > 0.1 && Math.abs(dms.lng) > 0.1) {
    return { ok: true, point: dms, kind: 'dms', note: 'Toạ độ độ-phút-giây' };
  }

  // Hai số bất kỳ (cách nhau bởi dấu phẩy, chấm phẩy, khoảng trắng)
  const nums = (input.match(/-?\d[\d.,]*/g) || []).map((s) => s);
  if (nums.length >= 2) {
    const a = num(nums[0]);
    const b = num(nums[1]);
    if (!isFinite(a) || !isFinite(b)) return { ok: false, error: 'Không đọc được số.' };

    // 1) lat/lng Việt Nam
    if (Math.abs(a) >= 7 && Math.abs(a) <= 24.5 && Math.abs(b) >= 101 && Math.abs(b) <= 111.5) {
      return { ok: true, point: { lat: a, lng: b }, kind: 'latlng', note: 'Độ thập phân (WGS84)' };
    }
    // 2) VN-2000: northing 1.0–2.4tr, easting 0.4–0.9tr (thứ tự có thể đảo)
    let N: number | null = null;
    let E: number | null = null;
    if (a > 800000 && b > 300000 && b < 950000 && a < 2600000) { N = a; E = b; }
    else if (b > 800000 && a > 300000 && a < 950000 && b < 2600000) { N = b; E = a; }
    if (N !== null && E !== null) {
      const pt = vn2000ToLatLng(E, N, lon0);
      if (pt.lat > 5 && pt.lat < 25 && pt.lng > 100 && pt.lng < 112.5) {
        return { ok: true, point: pt, kind: 'vn2000', note: `VN-2000, kinh tuyến trục ${lon0}°` };
      }
      return { ok: false, error: 'Toạ độ VN-2000 ra ngoài lãnh thổ VN — kiểm tra lại kinh tuyến trục hoặc thứ tự X/Y.' };
    }
    return { ok: false, error: 'Hai số này không nhận dạng được là lat/lng hay VN-2000.' };
  }

  return { ok: false, error: 'Chưa nhận ra toạ độ. Dán lat,lng · link Google Maps · hoặc cặp VN-2000.' };
}

export function haversine(a: LatLng, b: LatLng): number {
  const R = 6371008.8;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function roundCoord(p: LatLng, digits = 6): string {
  return `${p.lat.toFixed(digits)}, ${p.lng.toFixed(digits)}`;
}
