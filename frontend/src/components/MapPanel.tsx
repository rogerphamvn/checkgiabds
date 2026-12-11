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
  parcelCentroid?: LatLng | null;
  parcelPopupHtml?: string | null;
  showBaseSwitcher?: boolean;
  onOverlayOpacityChange?: (opacity: number) => void;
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
function createArcGisExportLayer(baseUrl: string, opacity: number, maxNativeZoom: number, zIndex: number, needsProxy?: boolean): L.GridLayer {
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
    maxNativeZoom,
    maxZoom: 21,
    tileSize: 256,
    pane: 'zoningPane',
    zIndex,
  });
}

const OPACITY_PRESETS = [
  { label: '0%', value: 0, title: 'Xem nền Google thật 100%' },
  { label: '50%', value: 0.5, title: 'Chồng mờ 50% để đối chiếu vị trí chính xác' },
  { label: '75%', value: 0.75, title: 'Quy hoạch rõ nét, vẫn thấy nền Google' },
  { label: '100%', value: 1, title: 'Hiện lớp quy hoạch rõ nhất' },
];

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
  parcelCentroid,
  parcelPopupHtml,
  showBaseSwitcher = true,
  onOverlayOpacityChange,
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

    // Pane riêng cho lớp quy hoạch: LUÔN nằm trên nền Google (tilePane z=200), dưới polygon/marker (overlayPane z=400)
    const zoningPane = map.createPane('zoningPane');
    zoningPane.style.zIndex = '350';
    zoningPane.style.pointerEvents = 'none';

    const baseLayers: Record<string, L.TileLayer> = {};
    for (const b of BASEMAPS) {
      const tl = L.tileLayer(b.url, {
        maxZoom: b.maxZoom,
        attribution: b.attribution,
        zIndex: 1,
        ...(b.subdomains ? { subdomains: b.subdomains } : {}),
      });
      baseLayers[b.label] = tl;
      baseRef.current.set(b.key, tl);
      if (b.key === base) {
        tl.addTo(map);
        tl.bringToBack();
      }
    }
    map.on('baselayerchange', (e: L.LayersControlEvent) => {
      const ly = e.layer as L.TileLayer;
      ly.setZIndex?.(1);
      ly.bringToBack?.();
    });
    if (showBaseSwitcher) L.control.layers(baseLayers, undefined, { position: 'topright' }).addTo(map);

    const group = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    layerRef.current = group;
    const t1 = setTimeout(() => map.invalidateSize(), 200);
    const t2 = setTimeout(() => map.invalidateSize(), 700);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && boxRef.current) {
      ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(boxRef.current);
    }
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      overlayRef.current.clear();
      baseRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Đổi nền khi prop base thay đổi (luôn giữ nền Google nằm DƯỚI mọi lớp quy hoạch)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const next = baseRef.current.get(base);
    if (!next) return;
    for (const [key, ly] of baseRef.current.entries()) {
      if (key !== base && map.hasLayer(ly)) map.removeLayer(ly);
    }
    if (!map.hasLayer(next)) next.addTo(map);
    next.setZIndex(1);
    next.bringToBack();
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
        color: '#FFD400',
        weight: 2.2,
        opacity: 0.95,
        fillColor: '#FFD400',
        fillOpacity: 0.16,
      }).addTo(group);
      if (parcelPopupHtml) {
        shape.bindPopup(parcelPopupHtml, { maxWidth: 280 });
      }
      map.fitBounds(shape.getBounds(), { padding: [48, 48], maxZoom: 18 });
    }
    if (parcelCentroid) {
      const cm = L.circleMarker([parcelCentroid.lat, parcelCentroid.lng], {
        radius: 6,
        color: '#FFD400',
        weight: 2,
        fillColor: '#0A0B0A',
        fillOpacity: 0.85,
      }).addTo(group);
      if (parcelPopupHtml) {
        cm.bindPopup(parcelPopupHtml, { maxWidth: 280 }).openPopup();
      }
    }
  }, [marker, center.lat, center.lng, radiusKm, zoom, polygon, parcelCentroid, parcelPopupHtml]);

  // Lớp phủ quy hoạch: luôn nằm trong zoningPane (trên Google Vệ tinh/Đường phố) + hỗ trợ maxNativeZoom để zoom sát không biến mất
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

    let zIdx = 10;
    for (const o of overlays ?? []) {
      if (!o.visible) continue;
      zIdx += 1;
      const existing = current.get(o.layer.id);
      if (existing) {
        const withOpacity = existing as unknown as { setOpacity?: (v: number) => void; setStyle?: (s: L.PathOptions) => void };
        if (withOpacity.setOpacity) {
          withOpacity.setOpacity(o.opacity);
        } else if (withOpacity.setStyle) {
          withOpacity.setStyle({ opacity: o.opacity, fillOpacity: o.opacity * 0.35 });
        }
        continue;
      }
      const url = buildTileUrl(o.layer);
      let created: L.Layer | null = null;
      const nativeMax = o.layer.maxZoom ?? 18;
      if (o.layer.kind === 'wms' && o.layer.url && o.layer.wms_layers) {
        const wmsUrl = o.layer.needs_proxy ? `/api/tile-proxy?raw=${encodeURIComponent(o.layer.url)}` : o.layer.url;
        created = L.tileLayer.wms(wmsUrl, {
          layers: o.layer.wms_layers,
          version: o.layer.wms_version ?? '1.3.0',
          format: o.layer.wms_format ?? 'image/png',
          transparent: true,
          opacity: o.opacity,
          maxNativeZoom: nativeMax,
          maxZoom: 21,
          minZoom: o.layer.minZoom ?? 5,
          pane: 'zoningPane',
          zIndex: zIdx,
        });
      } else if (o.layer.kind === 'arcgis' && o.layer.url && !o.layer.url.includes('{z}')) {
        created = createArcGisExportLayer(o.layer.url, o.opacity, nativeMax, zIdx, o.layer.needs_proxy);
      } else if (url) {
        created = L.tileLayer(url, {
          opacity: o.opacity,
          maxNativeZoom: nativeMax,
          maxZoom: 21,
          minZoom: o.layer.minZoom ?? 5,
          tms: Boolean(o.layer.tms),
          pane: 'zoningPane',
          zIndex: zIdx,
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
              pane: 'zoningPane',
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

  const activeOverlays = (overlays ?? []).filter((o) => o.visible);
  const currentOpacity = activeOverlays.length ? activeOverlays[0].opacity : 0.72;
  const pct = Math.round(currentOpacity * 100);

  const applyQuickOpacity = (val: number) => {
    const clamped = Math.max(0, Math.min(1, val));
    // Cập nhật ngay trên Leaflet layer để kéo mượt 60fps
    for (const ly of overlayRef.current.values()) {
      const withOpacity = ly as unknown as { setOpacity?: (v: number) => void; setStyle?: (s: L.PathOptions) => void };
      if (withOpacity.setOpacity) withOpacity.setOpacity(clamped);
      else if (withOpacity.setStyle) withOpacity.setStyle({ opacity: clamped, fillOpacity: clamped * 0.35 });
    }
    onOverlayOpacityChange?.(clamped);
  };

  return (
    <div className={`relative ${className ?? ''}`} style={{ height, width: '100%', borderRadius: 14, overflow: 'hidden' }}>
      <div ref={boxRef} style={{ height: '100%', width: '100%' }} />

      {/* Thanh kéo độ mờ quy hoạch nổi ngay trên bản đồ khi có lớp quy hoạch đang bật */}
      {activeOverlays.length > 0 && onOverlayOpacityChange && (
        <div
          className="absolute bottom-3 left-1/2 -translate-x-1/2 z-[500] w-[min(94%,440px)] rounded-xl px-3 py-2 border border-gold-500/35 shadow-2xl backdrop-blur-md"
          style={{ background: 'rgba(12, 18, 15, 0.86)' }}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-mist-100 font-semibold tracking-tight truncate" style={{ fontSize: '12px' }}>
              Độ mờ quy hoạch trên nền Google
              {activeOverlays.length > 1 ? ` (${activeOverlays.length} lớp)` : ''}
            </span>
            <span className="num text-gold-400 font-bold shrink-0" style={{ fontSize: '12px' }}>
              {pct}%
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-mist-400 shrink-0" style={{ fontSize: '10px' }}>Vệ tinh</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={pct}
              aria-label="Độ mờ lớp quy hoạch trên nền Google Map"
              onChange={(e) => applyQuickOpacity(Number(e.target.value) / 100)}
              className="flex-1 accent-gold-500 cursor-pointer"
            />
            <span className="text-mist-400 shrink-0" style={{ fontSize: '10px' }}>Quy hoạch</span>
          </div>
          <div className="flex items-center justify-between gap-1 mt-1.5">
            <span className="text-mist-500 truncate" style={{ fontSize: '10px' }}>
              Kéo qua lại để soi đúng nhà/đường trên ảnh thật
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {OPACITY_PRESETS.map((pr) => (
                <button
                  key={pr.label}
                  type="button"
                  title={pr.title}
                  onClick={() => applyQuickOpacity(pr.value)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                    Math.abs(pct - pr.value * 100) <= 3
                      ? 'bg-gold-500 text-black font-bold'
                      : 'bg-white/[0.08] text-mist-300 hover:bg-white/[0.15]'
                  }`}
                >
                  {pr.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
