/**
 * Nền bản đồ + lớp quy hoạch.
 *
 * Nền: Google (roadmap / satellite / hybrid) — tile công khai, không cần API key.
 * Lớp quy hoạch: 3 kiểu nguồn
 *   - xyz     : {z}/{x}/{y}.png từ server tile của tỉnh/đơn vị công bố
 *   - wms     : WMS 1.1.1/1.3.0 (GeoServer, MapServer, ArcGIS ...)
 *   - geojson : file GeoJSON (do collector sinh ra, hoặc URL công khai)
 *
 * Registry nằm ở /data/layers.json — thêm nguồn mới không cần build lại.
 */

export type BaseKey = 'google-roadmap' | 'google-satellite' | 'google-hybrid' | 'osm';

export type BaseDef = {
  key: BaseKey;
  label: string;
  url: string;
  subdomains?: string[];
  attribution: string;
  maxZoom: number;
};

export const BASEMAPS: BaseDef[] = [
  {
    key: 'google-roadmap',
    label: 'Google · Đường phố',
    url: 'https://mt{s}.google.com/vt/lyrs=m&hl=vi&gl=vn&scale=2&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps',
    maxZoom: 21,
  },
  {
    key: 'google-satellite',
    label: 'Google · Vệ tinh',
    url: 'https://mt{s}.google.com/vt/lyrs=s&hl=vi&gl=vn&scale=2&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps',
    maxZoom: 21,
  },
  {
    key: 'google-hybrid',
    label: 'Google · Vệ tinh + nhãn',
    url: 'https://mt{s}.google.com/vt/lyrs=y&hl=vi&gl=vn&scale=2&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    attribution: '&copy; Google Maps',
    maxZoom: 21,
  },
  {
    key: 'osm',
    label: 'OpenStreetMap',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
];

export type ZoneGroup = 'sud' | 'xaydung' | 'phankhu' | 'khac';

export const GROUP_LABEL: Record<ZoneGroup, string> = {
  sud: 'Quy hoạch sử dụng đất',
  xaydung: 'Quy hoạch xây dựng',
  phankhu: 'Quy hoạch phân khu',
  khac: 'Lớp khác',
};

export type ZoneLayer = {
  id: string;
  name: string;
  province?: string;
  group: ZoneGroup;
  kind: 'xyz' | 'wms' | 'arcgis' | 'geojson';
  /** xyz / arcgis / geojson: URL template hoặc đường dẫn file */
  url?: string;
  subdomains?: string[];
  tms?: boolean;
  needs_proxy?: boolean;
  /** wms: tên layer trong service */
  wms_layers?: string;
  wms_version?: '1.1.1' | '1.3.0';
  wms_format?: string;
  /** geojson: tên field phân loại để tô màu */
  fill_field?: string;
  color?: string;
  maxZoom?: number;
  minZoom?: number;
  test_point?: { lat: number; lng: number; zoom: number };
  /** thông tin nguồn — bắt buộc để người dùng biết số liệu từ đâu */
  source?: string;
  source_url?: string;
  decision_no?: string;
  effective_from?: string;
  updated?: string;
  status?: 'live' | 'needs-account' | 'offline' | 'planned';
  note?: string;
  default_on?: boolean;
};

export type LayerRegistry = {
  version: number;
  updated?: string;
  layers: ZoneLayer[];
  sources?: SourceCandidate[];
};

export type SourceCandidate = {
  id: string;
  name: string;
  url: string;
  provides: string;
  status: 'live' | 'needs-account' | 'blocked' | 'needs-vn-ip' | 'planned';
  note?: string;
  kind_hint?: 'xyz' | 'wms' | 'geojson';
};

/** Bảng màu cho lớp quy hoạch — dùng chung để legend khớp với bản đồ */
export const ZONE_PALETTE = [
  '#E8B44A', '#4FA3D1', '#7FBF6A', '#D9755A', '#9C7BD6',
  '#5FC2B5', '#D6A6C1', '#C7B25E', '#6E8FB8', '#B8865B',
];

import { authHeaders } from './session';

const LS_KEY = 'dgd.zone.layers.v1';

export async function loadRegistry(): Promise<LayerRegistry> {
  const url = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/data/layers.json`;
  try {
    const r = await fetch(url, {
      cache: 'no-cache',
      credentials: 'same-origin',
      headers: authHeaders(),
    });
    if (!r.ok) throw new Error(String(r.status));
    const j = (await r.json()) as LayerRegistry;
    return { version: j.version ?? 1, updated: j.updated, layers: j.layers ?? [], sources: j.sources ?? [] };
  } catch {
    return { version: 1, layers: [], sources: [] };
  }
}

export function loadCustom(): ZoneLayer[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as ZoneLayer[]) : [];
  } catch {
    return [];
  }
}

export function saveCustom(list: ZoneLayer[]) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
  } catch {
    /* trình duyệt chặn localStorage thì thôi, không làm hỏng app */
  }
}

