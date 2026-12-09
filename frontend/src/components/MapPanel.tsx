import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../lib/geo';
import { BASEMAPS, ZONE_PALETTE, type BaseKey, type ZoneLayer } from '../lib/mapLayers';

export type OverlayState = { layer: ZoneLayer; visible: boolean; opacity: number };

type Props = {
  center: LatLng;
  marker?: LatLng | null;
  radiusKm?: number;
  height?: string;
  onPick?: (p: LatLng) => void;
  zoom?: number;
  className?: string;
  base?: BaseKey;
  overlays?: OverlayState[];
  polygon?: LatLng[] | null;
  showBaseSwitcher?: boolean;
};

function buildTileUrl(l: ZoneLayer): string | null {
  if (!l.url) return null;
  if (l.kind === 'wms' || l.kind === 'geojson') return null;
  if (l.needs_proxy) {
    // Proxy cho lớp HTTP/CORS của cổng nhà nước: truyền URL template qua /api/tile-proxy
    return `/api/tile-proxy?url=${encodeURIComponent(l.url)}&z={z}&x={x}&y={y}`;
  }
  return l.url;
}

/** Tạo lớp ArcGIS MapServer export (dùng Web Mercator bbox cho từng tile 256x256) */
function createArcGisExportLayer(baseUrl: string, opacity: number, maxZoom: number, needsProxy?: boolean): L.GridLayer {
  const clean = baseUrl.replace(/\/+$/, '');
  const Custom = L.TileLayer.extend({
    getTileUrl(coords: L.Coords) {
      const z = coords.z;
      const n = Math.pow(2, z);
      const R = 20037508.342789244;
      const step = (2 * R) / n;
      const minx = -R + coords.x * step;
      const maxx = minx + step;
      const maxy = R - coords.y * step;
      const miny = maxy - step;
      const raw = `${clean}/export?bbox=${minx},${miny},${maxx},${maxy}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&f=image`;
      return needsProxy ? `/api/tile-proxy?raw=${encodeURIComponent(raw)}` : raw;
    },
  });
  return new (Custom as unknown as new (url: string, opts: L.TileLayerOptions) => L.TileLayer)('', {
    opacity,
    maxZoom,
    tileSize: 256,
  });
}

export default function MapPanel({
  center,
  marker,
  radiusKm = 1.5,
  height = '420px',
  onPick,
  zoom = 13,
  className,
  base = 'google-roadmap',
  overlays,
  polygon,
  showBaseSwitcher = true,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const overlayRef = useRef<Map<string, L.Layer>>(new Map());
  const baseRef = useRef<Map<BaseKey, L.TileLayer>>(new Map());
  const pendingRef = useRef<Set<string>>(new Set());
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    const map = L.map(boxRef.current, {
      center: [center.lat, center.lng],
      zoom,
      zoomControl: true,
      attributionControl: true,
    });

    const baseLayers: Record<string, L.TileLayer> = {};
    for (const b of BASEMAPS) {
      const tl = L.tileLayer(b.url, {
        maxZoom: b.maxZoom,
        attribution: b.attribution,
        ...(b.subdomains ? { subdomains: b.subdomains } : {}),
      });
      baseLayers[b.label] = tl;
      baseRef.current.set(b.key, tl);
      if (b.key === base) tl.addTo(map);
    }
    if (showBaseSwitcher) L.control.layers(baseLayers, undefined, { position: 'topright' }).addTo(map);

    const group = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    layerRef.current = group;
    setTimeout(() => map.invalidateSize(), 200);
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      overlayRef.current.clear();
      baseRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Đổi nền khi prop base thay đổi (sau khi map đã tạo)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const next = baseRef.current.get(base);
    if (!next) return;
    for (const [key, ly] of baseRef.current.entries()) {
      if (key !== base && map.hasLayer(ly)) map.removeLayer(ly);
    }
    if (!map.hasLayer(next)) next.addTo(map);
  }, [base]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group) return;
    group.clearLayers();
    if (marker) {
      L.marker([marker.lat, marker.lng], {
        icon: L.divIcon({ className: '', html: '<div class="pin-dot"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }),
        keyboard: false,
      }).addTo(group);
      L.circle([marker.lat, marker.lng], {
        radius: radiusKm * 1000,
        color: '#E8B44A',
        weight: 1,
        opacity: 0.55,
        fillColor: '#E8B44A',
        fillOpacity: 0.07,
      }).addTo(group);
      map.flyTo([marker.lat, marker.lng], Math.max(map.getZoom(), zoom), { duration: 0.7 });
    } else {
      map.setView([center.lat, center.lng], zoom);
    }
    if (polygon && polygon.length >= 3) {
      const ring = polygon.map((p) => [p.lat, p.lng]) as [number, number][];
      const shape = L.polygon(ring, {
        color: '#E8B44A',
        weight: 2,
        opacity: 0.9,
        fillColor: '#E8B44A',
        fillOpacity: 0.12,
      }).addTo(group);
      map.fitBounds(shape.getBounds(), { padding: [30, 30] });
    }
  }, [marker, center.lat, center.lng, radiusKm, zoom, polygon]);

  // Lớp phủ quy hoạch: thêm / bớt / đổi độ mờ theo state
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const current = overlayRef.current;
    const wanted = new Set((overlays ?? []).filter((o) => o.visible).map((o) => o.layer.id));

    for (const [id, ly] of current.entries()) {
      if (!wanted.has(id)) {
        map.removeLayer(ly);
        current.delete(id);
      }
      if (!wanted.has(id)) pendingRef.current.delete(id);
    }

    for (const o of overlays ?? []) {
      if (!o.visible) continue;
      const existing = current.get(o.layer.id);
      if (existing) {
        const withOpacity = existing as unknown as { setOpacity?: (v: number) => void };
        withOpacity.setOpacity?.(o.opacity);
        continue;
      }
      const url = buildTileUrl(o.layer);
      let created: L.Layer | null = null;
      if (o.layer.kind === 'wms' && o.layer.url && o.layer.wms_layers) {
        const wmsUrl = o.layer.needs_proxy ? `/api/tile-proxy?raw=${encodeURIComponent(o.layer.url)}` : o.layer.url;
        created = L.tileLayer.wms(wmsUrl, {
          layers: o.layer.wms_layers,
          version: o.layer.wms_version ?? '1.3.0',
          format: o.layer.wms_format ?? 'image/png',
          transparent: true,
          opacity: o.opacity,
          maxZoom: o.layer.maxZoom ?? 21,
          minZoom: o.layer.minZoom ?? 5,
        });
      } else if (o.layer.kind === 'arcgis' && o.layer.url && !o.layer.url.includes('{z}')) {
        created = createArcGisExportLayer(o.layer.url, o.opacity, o.layer.maxZoom ?? 20, o.layer.needs_proxy);
      } else if (url) {
        created = L.tileLayer(url, {
          opacity: o.opacity,
          maxZoom: o.layer.maxZoom ?? 21,
          minZoom: o.layer.minZoom ?? 5,
          tms: Boolean(o.layer.tms),
          ...(o.layer.subdomains && !o.layer.needs_proxy ? { subdomains: o.layer.subdomains } : {}),
        });
      }
      if (!created && o.layer.kind === 'geojson' && o.layer.url && !pendingRef.current.has(o.layer.id)) {
        const id = o.layer.id;
        pendingRef.current.add(id);
        const color = o.layer.color ?? '#E8B44A';
        fetch(o.layer.url)
          .then((r) => (r.ok ? r.json() : null))
          .then((gj) => {
            pendingRef.current.delete(id);
            if (!gj || !mapRef.current) return;
            const gjLayer = L.geoJSON(gj, {
              style: (f) => {
                const props = (f?.properties ?? {}) as Record<string, unknown>;
                const key = o.layer.fill_field;
                const hit = key ? props[key] : undefined;
                const label = typeof hit === 'string' ? hit : '';
                let hash = 0;
                for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) % 997;
                return { color, weight: 1, opacity: o.opacity, fillColor: ZONE_PALETTE[hash % ZONE_PALETTE.length], fillOpacity: o.opacity * 0.35 };
              },
            });
            gjLayer.addTo(map);
            overlayRef.current.set(id, gjLayer);
          })
          .catch(() => {});
      }
      if (created) {
        created.addTo(map);
        current.set(o.layer.id, created);
      }
    }
  }, [overlays]);

  return <div ref={boxRef} className={className} style={{ height, width: '100%', borderRadius: 14, overflow: 'hidden' }} />;
}
