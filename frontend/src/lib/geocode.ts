import type { LatLng } from './geo';

export type GeoPlace = {
  display: string;
  point: LatLng;
  road?: string;
  suburb?: string;
  district?: string;
  city?: string;
  state?: string;
  postcode?: string;
  raw: Record<string, unknown>;
};

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const WARD_RE = /^(xã|phường|thị trấn|phuong|xa|thi tran)\b/i;

export async function geocodeAddress(query: string): Promise<GeoPlace | null> {
  const qs = new URLSearchParams({ q: query, format: 'jsonv2', limit: '1', countrycodes: 'vn', 'accept-language': 'vi', addressdetails: '1' });
  const res = await fetch(`${NOMINATIM}/search?${qs.toString()}`);
  if (!res.ok) return null;
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return null;
  const r = rows[0];
  return {
    display: r.display_name,
    point: { lat: parseFloat(r.lat), lng: parseFloat(r.lon) },
    raw: r,
  };
}

export async function reverseGeocode(point: LatLng): Promise<GeoPlace | null> {
  const qs = new URLSearchParams({
    lat: String(point.lat),
    lon: String(point.lng),
    format: 'jsonv2',
    zoom: '18',
    'accept-language': 'vi',
    addressdetails: '1',
  });
  const res = await fetch(`${NOMINATIM}/reverse?${qs.toString()}`);
  if (!res.ok) return null;
  const r = await res.json();
  const a = (r.address || {}) as Record<string, string | undefined>;

  // OSM sau sáp nhập 2025 đặt Xã/Phường mới vào `county` hoặc `village` (bỏ cấp huyện).
  const countyIsWard = Boolean(a.county && WARD_RE.test(a.county));
  const villageIsWard = Boolean(a.village && WARD_RE.test(a.village));
  const townIsWard = Boolean(a.town && WARD_RE.test(a.town));

  const suburb =
    a.suburb ||
    a.ward ||
    a.quarter ||
    (countyIsWard ? a.county : undefined) ||
    (villageIsWard ? a.village : undefined) ||
    (townIsWard ? a.town : undefined) ||
    a.neighbourhood ||
    a.village;

  const district =
    a.city_district ||
    a.district ||
    (!countyIsWard ? a.county : undefined);

  return {
    display: r.display_name || '',
    point,
    road: a.road || a.pedestrian || a.residential,
    suburb,
    district,
    city: a.city || (!townIsWard ? a.town : undefined) || a.municipality,
    state: a.state || a.province,
    postcode: a.postcode,
    raw: r,
  };
}

/** Bung link Google Maps rút gọn: ưu tiên API của Worker (nhanh, không CORS), fallback r.jina.ai */
export async function expandShortLink(url: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/expand-maps?url=${encodeURIComponent(url)}`);
    if (res.ok) {
      const data = (await res.json()) as { url?: string };
      if (data?.url && /google\.[a-z.]+\/maps|@-?\d/i.test(data.url)) return data.url;
    }
  } catch {
    /* bản tĩnh không có /api -> thử fallback */
  }
  try {
    const res = await fetch(`https://r.jina.ai/${url}`, { headers: { Accept: 'text/plain' } });
    if (!res.ok) return null;
    const text = await res.text();
    const m = text.match(/https:\/\/(?:www\.)?google\.[a-z.]+\/maps[^\s)\]"'<>]+/i);
    return m ? m[0] : null;
  } catch {
    return null;
  }
}
