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
  // 1) Ưu tiên Worker /api/geocode (tự fallback Nominatim -> ArcGIS, không lỗi CORS/502)
  try {
    const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
    if (res.ok) {
      const g = (await res.json()) as { ok?: boolean; display?: string; lat?: number; lng?: number };
      if (g?.ok && typeof g.lat === 'number' && typeof g.lng === 'number') {
        return { display: g.display || query, point: { lat: g.lat, lng: g.lng }, raw: g as Record<string, unknown> };
      }
    }
  } catch { /* fallback client */ }

  // 2) Fallback trực tiếp Nominatim -> ArcGIS (cho chế độ tĩnh)
  try {
    const qs = new URLSearchParams({ q: query, format: 'jsonv2', limit: '1', countrycodes: 'vn', 'accept-language': 'vi', addressdetails: '1' });
    const res = await fetch(`${NOMINATIM}/search?${qs.toString()}`);
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length) {
        const r = rows[0];
        return { display: r.display_name, point: { lat: parseFloat(r.lat), lng: parseFloat(r.lon) }, raw: r };
      }
    }
  } catch { /* fallback ArcGIS */ }

  try {
    const qs = new URLSearchParams({ SingleLine: query, countryCode: 'VNM', f: 'pjson', maxLocations: '1', langCode: 'vi' });
    const res = await fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${qs.toString()}`);
    if (res.ok) {
      const d = (await res.json()) as { candidates?: { address?: string; location?: { y: number; x: number } }[] };
      const c = d?.candidates?.[0];
      if (c?.location) {
        return { display: c.address || query, point: { lat: c.location.y, lng: c.location.x }, raw: c as unknown as Record<string, unknown> };
      }
    }
  } catch { /* ignore */ }
  return null;
}

export async function reverseGeocode(point: LatLng): Promise<GeoPlace | null> {
  // 1) Ưu tiên Worker /api/reverse-geocode (Nominatim + BigDataCloud + ArcGIS đa tầng, không bao giờ đứt vì 502)
  try {
    const res = await fetch(`/api/reverse-geocode?lat=${encodeURIComponent(point.lat)}&lng=${encodeURIComponent(point.lng)}`);
    if (res.ok) {
      const d = (await res.json()) as Partial<GeoPlace> & { ok?: boolean };
      if (d?.ok && (d.display || d.state || d.district || d.suburb)) {
        return {
          display: d.display || [d.road, d.suburb, d.district, d.city, d.state].filter(Boolean).join(', '),
          point,
          road: d.road,
          suburb: d.suburb,
          district: d.district,
          city: d.city,
          state: d.state,
          postcode: d.postcode,
          raw: (d.raw as Record<string, unknown>) || (d as Record<string, unknown>),
        };
      }
    }
  } catch { /* fallback trực tiếp từ trình duyệt */ }

  // 2) Fallback BigDataCloud trực tiếp (nhanh, hỗ trợ CORS *, tiếng Việt chuẩn)
  try {
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${point.lat}&longitude=${point.lng}&localityLanguage=vi`,
    );
    if (res.ok) {
      const d = (await res.json()) as {
        principalSubdivision?: string;
        city?: string;
        locality?: string;
        postcode?: string;
        localityInfo?: { administrative?: { adminLevel?: number; name?: string }[] };
      };
      const admins = d.localityInfo?.administrative || [];
      const lvl6 = admins.find((x) => x.adminLevel === 6)?.name;
      const lvl8 = admins.find((x) => x.adminLevel === 8 || x.adminLevel === 7)?.name;
      const state = d.principalSubdivision || admins.find((x) => x.adminLevel === 4)?.name;
      const suburb = lvl8 || (d.locality && WARD_RE.test(d.locality) ? d.locality : undefined) || d.locality;
      const district = lvl6 && lvl6 !== suburb ? lvl6 : (d.city && d.city !== state ? d.city : undefined);
      const display = [suburb, district, state, 'Việt Nam'].filter(Boolean).join(', ');
      if (display) {
        return { display, point, suburb, district, city: d.city, state, postcode: d.postcode, raw: d as Record<string, unknown> };
      }
    }
  } catch { /* fallback Nominatim */ }

  // 3) Fallback Nominatim trực tiếp
  try {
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
    const district = a.city_district || a.district || (!countyIsWard ? a.county : undefined);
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
  } catch {
    return null;
  }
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
