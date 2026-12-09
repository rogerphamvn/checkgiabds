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
  const a = r.address || {};
  return {
    display: r.display_name || '',
    point,
    road: a.road || a.pedestrian || a.residential,
    suburb: a.suburb || a.ward || a.quarter || a.neighbourhood,
    district: a.city_district || a.district || a.county,
    city: a.city || a.town || a.municipality,
    state: a.state || a.province,
    postcode: a.postcode,
    raw: r,
  };
}

/** Bung link Google Maps rút gọn qua dịch vụ đọc trang (trình duyệt không tự theo redirect được) */
export async function expandShortLink(url: string): Promise<string | null> {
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
