import { useEffect, useMemo, useState } from 'react';
import {
  Layers, Plus, Trash2, Eye, EyeOff, MapPin, RefreshCw, ExternalLink,
  Copy, Check, Compass, Crosshair, ChevronDown, ChevronUp,
} from 'lucide-react';
import { useAdmin } from '../lib/auth';
import MapPanel, { type OverlayState } from '../components/MapPanel';
import ZoningLegend from '../components/ZoningLegend';
import DataProvenanceBar from '../components/DataProvenanceBar';
import { fetchNationalParcel, fetchParcelInfo, type NationalParcelRes, type ParcelInfo } from '../lib/market';
import { reverseGeocode, type GeoPlace } from '../lib/geocode';
import { latLngToVn2000 } from '../lib/geo';
import {
  BASEMAPS,
  GROUP_LABEL,
  loadCustom,
  loadRegistry,
  saveCustom,
  type BaseKey,
  type LayerRegistry,
  type SourceCandidate,
  type ZoneGroup,
  type ZoneLayer,
} from '../lib/mapLayers';

const GROUP_ORDER: ZoneGroup[] = ['sud', 'xaydung', 'phankhu', 'khac'];

const LAND_CODES: { code: string; name: string; color: string; desc: string }[] = [
  { code: 'ODT', name: 'Đất ở tại đô thị', color: '#E85D9E', desc: 'Đất xây dựng nhà ở, công trình phục vụ đời sống trong khu vực đô thị.' },
  { code: 'ONT', name: 'Đất ở tại nông thôn', color: '#F29EC8', desc: 'Đất xây dựng nhà ở, công trình phục vụ đời sống tại khu vực nông thôn.' },
  { code: 'TMD', name: 'Đất thương mại, dịch vụ', color: '#F59E0B', desc: 'Đất xây dựng cơ sở kinh doanh thương mại, dịch vụ, khách sạn, du lịch.' },
  { code: 'CLN', name: 'Đất trồng cây lâu năm', color: '#FDE68A', desc: 'Đất nông nghiệp trồng cây ăn quả, cao su, điều, cà phê… (chưa lên thổ cư).' },
  { code: 'LUC', name: 'Đất chuyên trồng lúa nước', color: '#FEF08A', desc: 'Đất trồng lúa nước (hạn chế chuyển mục đích nếu chưa có trong KHSDĐ).' },
  { code: 'SKC', name: 'Đất cơ sở sản xuất phi nông nghiệp', color: '#FB923C', desc: 'Đất nhà xưởng, kho bãi, khu/cụm công nghiệp sản xuất kinh doanh.' },
  { code: 'TSC', name: 'Đất xây dựng trụ sở cơ quan', color: '#EF4444', desc: 'Đất công trình cơ quan nhà nước, hành chính công.' },
  { code: 'DGT', name: 'Đất giao thông', color: '#F59E0B', desc: 'Đất quy hoạch làm đường giao thông, mở rộng lộ giới (lưu ý rủi ro giải toả).' },
  { code: 'CCC', name: 'Đất công trình công cộng', color: '#FB7185', desc: 'Đất văn hoá, y tế, giáo dục, thể dục thể thao, công viên.' },
  { code: 'RSX', name: 'Đất rừng sản xuất', color: '#4ADE80', desc: 'Đất lâm nghiệp rừng sản xuất.' },
];

const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  live: { label: 'đang chạy', cls: 'chip-jade' },
  'needs-account': { label: 'cần tài khoản', cls: 'chip-clay' },
  blocked: { label: 'bị chặn IP', cls: 'chip-clay' },
  'needs-vn-ip': { label: 'cần IP Việt Nam', cls: 'chip-clay' },
  planned: { label: 'chưa nối', cls: '' },
  'needs-key': { label: 'cần tài khoản', cls: 'chip-clay' },
  offline: { label: 'đang tắt', cls: 'chip-clay' },
};

type Vis = Record<string, { on: boolean; opacity: number }>;
type QuickPriceRes = {
  state_prices: { road: string; ward?: string; land_type: string; price_per_m2: number; source_url: string }[];
  market_stats: { n: number; median: number; p25: number; p75: number; thin: boolean };
};

function fmtM2(v?: number): string {
  if (!v) return '—';
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)} tr/m²`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ/m²`;
}

function fmtVnd(v?: number | null): string {
  if (!v || !Number.isFinite(v)) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} tỷ`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)} tr`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

export default function Zoning() {
  const { isSuperAdmin } = useAdmin();
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [base, setBase] = useState<BaseKey>('google-roadmap');
  const [reg, setReg] = useState<LayerRegistry>({ version: 1, layers: [], sources: [] });
  const [custom, setCustom] = useState<ZoneLayer[]>(() => loadCustom());
  const [vis, setVis] = useState<Vis>({});
  const [loading, setLoading] = useState(true);
  const [center, setCenter] = useState({ lat: 10.9333, lng: 108.2833 });
  const [marker, setMarker] = useState<{ lat: number; lng: number } | null>(null);
  const [zoom, setZoom] = useState(13);
  const [gotoText, setGotoText] = useState('');
  const [err, setErr] = useState('');
  const [provFilter, setProvFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState<'' | ZoneGroup>('');
  const [layerQuery, setLayerQuery] = useState('');
  const [visibleCap, setVisibleCap] = useState(40);

  // Thông tin tại điểm click (Ghép 3 khối: Thửa đất 32,8M · Quy hoạch · Giá thị trường)
  const [parcel, setParcel] = useState<ParcelInfo | null>(null);
  const [natParcel, setNatParcel] = useState<NationalParcelRes | null>(null);
  const [parcelBusy, setParcelBusy] = useState(false);
  const [pickedPlace, setPickedPlace] = useState<GeoPlace | null>(null);
  const [selectedCode, setSelectedCode] = useState<string>('');
  const [quickPrice, setQuickPrice] = useState<QuickPriceRes | null>(null);
  const [copiedCoord, setCopiedCoord] = useState(false);

  const [form, setForm] = useState({
    name: '',
    group: 'sud' as ZoneGroup,
    kind: 'wms' as ZoneLayer['kind'],
    url: '',
    wms_layers: '',
    source: '',
    color: '#E8B44A',
  });

  const refresh = () => {
    setLoading(true);
    loadRegistry().then((r) => {
      setReg(r);
      setLoading(false);
    });
  };

  useEffect(() => {
    refresh();
  }, []);

  const allLayers = useMemo(() => [...reg.layers, ...custom], [reg.layers, custom]);

  useEffect(() => {
    setVis((prev) => {
      const next: Vis = { ...prev };
      for (const l of allLayers) {
        if (!next[l.id]) next[l.id] = { on: Boolean(l.default_on), opacity: 0.72 };
      }
      return next;
    });
  }, [allLayers]);

  const overlays: OverlayState[] = useMemo(
    () =>
      allLayers
        .filter((l) => vis[l.id]?.on)
        .map((l) => ({
          layer: l,
          visible: true,
          opacity: vis[l.id]?.opacity ?? 0.72,
        })),
    [allLayers, vis],
  );

  const toggle = (id: string) => setVis((v) => ({ ...v, [id]: { on: !(v[id]?.on ?? false), opacity: v[id]?.opacity ?? 0.72 } }));
  const setOpacity = (id: string, opacity: number) => setVis((v) => ({ ...v, [id]: { on: v[id]?.on ?? true, opacity } }));
  const clearAllOverlays = () =>
    setVis((prev) => {
      const next: Vis = { ...prev };
      for (const id of Object.keys(next)) next[id] = { ...next[id], on: false };
      return next;
    });

  const inspectPoint = async (p: { lat: number; lng: number }, codeOverride?: string) => {
    setMarker(p);
    setCenter(p);
    setZoom((z) => Math.max(z, 16));
    setParcel(null);
    setNatParcel(null);
    setPickedPlace(null);
    setQuickPrice(null);
    setParcelBusy(true);
    try {
      const [pi, pl] = await Promise.all([
        fetchParcelInfo(p.lat, p.lng).catch(() => null),
        reverseGeocode(p).catch(() => null),
      ]);
      setParcel(pi);
      setPickedPlace(pl);
      const np = await fetchNationalParcel(p.lat, p.lng, pl?.state || undefined).catch(() => null);
      setNatParcel(np);
      const effCode = codeOverride || (pi?.available && pi.code && pi.code !== 'QHXD' ? pi.code : '');
      if (pi?.available && pi.code && pi.code !== 'QHXD' && !codeOverride) setSelectedCode(pi.code);
      if (pl?.state || pl?.suburb || pl?.road) {
        const qs = new URLSearchParams({ limit: '12' });
        if (pl.state) qs.set('province', pl.state);
        if (pl.district) qs.set('district', pl.district);
        if (pl.road) qs.set('q', pl.road);
        else if (pl.suburb) qs.set('ward', pl.suburb);
        if (effCode) qs.set('land_type', effCode);
        const r = await fetch(`/api/search?${qs.toString()}`);
        if (r.ok) setQuickPrice(await r.json());
      }
    } finally {
      setParcelBusy(false);
    }
  };

  // Khi user chọn ký hiệu đất thấy trên bản đồ (VD: ODT) -> lọc lại giá tại điểm vừa bấm
  const pickLandCode = async (code: string) => {
    const next = selectedCode === code ? '' : code;
    setSelectedCode(next);
    if (!pickedPlace) return;
    const qs = new URLSearchParams({ limit: '12' });
    if (pickedPlace.state) qs.set('province', pickedPlace.state);
    if (pickedPlace.district) qs.set('district', pickedPlace.district);
    if (pickedPlace.road) qs.set('q', pickedPlace.road);
    else if (pickedPlace.suburb) qs.set('ward', pickedPlace.suburb);
    if (next) qs.set('land_type', next);
    const r = await fetch(`/api/search?${qs.toString()}`);
    if (r.ok) setQuickPrice(await r.json());
  };

  const addLayer = () => {
    setErr('');
    const name = form.name.trim();
    const url = form.url.trim();
    if (!name || !url) {
      setErr('Cần tên lớp và URL nguồn.');
      return;
    }
    if (form.kind === 'wms' && !form.wms_layers.trim()) {
      setErr('WMS cần tên layer trong service (ví dụ: quyhoach:qhsdd_2025).');
      return;
    }
    const nl: ZoneLayer = {
      id: `custom-${Date.now().toString(36)}`,
      name,
      group: form.group,
      kind: form.kind,
      url,
      color: form.color,
      source: form.source.trim() || 'nguồn tự thêm',
      status: 'live',
      ...(form.kind === 'wms' ? { wms_layers: form.wms_layers.trim(), wms_version: '1.3.0' as const } : {}),
      ...(form.kind === 'xyz' ? { subdomains: ['a', 'b', 'c'] } : {}),
    };
    const next = [...custom, nl];
    setCustom(next);
    saveCustom(next);
    setVis((v) => ({ ...v, [nl.id]: { on: true, opacity: 0.75 } }));
    setForm({ ...form, name: '', url: '', wms_layers: '', source: '' });
  };

  const removeLayer = (id: string) => {
    const next = custom.filter((l) => l.id !== id);
    setCustom(next);
    saveCustom(next);
  };

  const goto = () => {
    const m = gotoText.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
    if (!m) {
      setErr('Nhập dạng lat,lng — ví dụ 10.9333,108.2833');
      return;
    }
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    setErr('');
    inspectPoint({ lat, lng });
  };

  // Đếm chính xác số lớp theo từng tỉnh (Hình 3: chọn Bình Thuận / bất kỳ tỉnh nào thấy ĐỦ số quy hoạch!)
  const provinceCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of allLayers) {
      const lp = l.province || l.name.split('·')[0].trim() || 'Khác / chưa xác định';
      m.set(lp, (m.get(lp) || 0) + 1);
    }
    return [...m.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [allLayers]);

  const filteredLayers = useMemo(() => {
    const q = layerQuery.trim().toLowerCase();
    return allLayers.filter((l) => {
      const lp = l.province || l.name.split('·')[0].trim() || 'Khác / chưa xác định';
      if (provFilter && lp !== provFilter) return false;
      if (groupFilter && l.group !== groupFilter) return false;
      if (q && !`${l.name} ${lp} ${l.source || ''} ${l.note || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allLayers, provFilter, groupFilter, layerQuery]);

  const activeCount = overlays.length;
  const activeLayerNames = overlays.map((o) => o.layer.name);

  const flyToLayer = (l: ZoneLayer) => {
    setVis((v) => ({ ...v, [l.id]: { on: true, opacity: v[l.id]?.opacity ?? 0.72 } }));
    if (l.test_point) {
      setCenter({ lat: l.test_point.lat, lng: l.test_point.lng });
      setMarker({ lat: l.test_point.lat, lng: l.test_point.lng });
      setZoom(l.test_point.zoom);
    }
  };

  const grouped = GROUP_ORDER.map((g) => ({ g, list: filteredLayers.filter((l) => l.group === g) })).filter((x) => x.list.length > 0);
  const vn2000 = marker ? latLngToVn2000(marker, 105) : null;
  const activeLandCodeObj = LAND_CODES.find((x) => x.code === (selectedCode || (parcel?.available ? parcel.code : '')));

  const activePolygon = parcel?.polygon || natParcel?.polygon || null;
  const parcelCentroid = natParcel?.found && typeof natParcel.lat === 'number' && typeof natParcel.lng === 'number'
    ? { lat: natParcel.lat, lng: natParcel.lng }
    : parcel?.centroid || null;
  const parcelPopupHtml = useMemo(() => {
    if (!natParcel?.found) return null;
    const areaStr = natParcel.area_m2 ? `${natParcel.area_m2.toLocaleString('vi-VN')} m²` : 'Chưa rõ m²';
    const provStr = escapeHtml(natParcel.province_label || pickedPlace?.state || natParcel.province_slug || 'Việt Nam');
    const qhStr = natParcel.in_qhxd ? '<span style="color:#34d399;font-weight:700">Có (trong QHXD)</span>' : '<span style="color:#94a3b8">Ngoài vùng QHXD</span>';
    const est = natParcel.valuation?.est_total_median_vnd
      ? `<div style="margin-top:4px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.12)">Ước tính trung vị: <b style="color:#E8B44A">${fmtVnd(natParcel.valuation.est_total_median_vnd)}</b></div>`
      : '';
    return `<div style="font-size:12px;line-height:1.45;color:#0f172a">
      <div style="font-weight:800;font-size:13px">${areaStr}</div>
      <div>${provStr} · cách ${natParcel.distance_m ?? 0} m</div>
      <div>QHXD: ${qhStr}</div>${est}
      <div style="font-size:10px;color:#64748b;margin-top:4px">Tâm thửa tham khảo (không có số tờ/thửa/chủ)</div>
    </div>`;
  }, [natParcel, pickedPlace]);

  return (
    <div className="space-y-3 min-w-0 max-w-full overflow-x-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display font-extrabold text-mist-100" style={{ fontSize: 'var(--fs-h2)' }}>Bản đồ quy hoạch &amp; Thửa đất</h1>
          <div className="label-xs mt-1">
            Nền Google thật · {allLayers.length.toLocaleString('vi-VN')} lớp quy hoạch · 14.440 phường · 32,8 triệu thửa (59 tỉnh)
          </div>
        </div>
        <div className="flex items-center gap-2">
          {activeCount > 0 && (
            <button onClick={clearAllOverlays} className="btn btn-ghost" style={{ fontSize: 'var(--fs-micro)' }}>
              Tắt {activeCount} lớp đang bật
            </button>
          )}
          <button onClick={refresh} className="btn btn-ghost flex items-center gap-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
            <RefreshCw className="w-3.5 h-3.5" /> {loading ? 'đang tải…' : 'nạp lại danh mục'}
          </button>
        </div>
      </div>

      <DataProvenanceBar
        sourceNote="Tổng hợp các lớp quy hoạch sử dụng đất, quy hoạch chung & phân khu công khai của địa phương (5.070 lớp · 14.440 phường) kết hợp bản đồ nền vệ tinh & dữ liệu địa chính tham khảo."
        updatedAt="11/12/2026"
        cadence="Rà soát & cập nhật lớp quy hoạch định kỳ hằng tháng"
      />

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_390px] lg:items-start min-w-0 max-w-full">
        <div className="space-y-3 lg:sticky lg:top-[76px] min-w-0 max-w-full">
        <div className="panel p-2 overflow-hidden min-w-0 max-w-full">
          <MapPanel
            center={center}
            marker={marker}
            polygon={activePolygon}
            parcelCentroid={parcelCentroid}
            parcelPopupHtml={parcelPopupHtml}
            zoom={zoom}
            base={base}
            overlays={overlays}
            onOverlayOpacityChange={(opacity) =>
              setVis((prev) => {
                const next: Vis = { ...prev };
                for (const id of Object.keys(next)) {
                  if (next[id]?.on) next[id] = { ...next[id], opacity };
                }
                return next;
              })
            }
            height="min(68vh, 640px)"
            onPick={(p) => inspectPoint(p)}
          />
          <div className="flex flex-wrap items-center gap-2 mt-2 px-1">
            {BASEMAPS.filter((b) => b.key !== 'osm').map((b) => (
              <button
                key={b.key}
                onClick={() => setBase(b.key)}
                className={`chip ${base === b.key ? 'chip-gold' : ''}`}
                style={{ fontSize: 'var(--fs-micro)' }}
              >
                {b.label}
              </button>
            ))}
            <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto min-w-0">
              <input
                className="field flex-1 sm:flex-none min-w-0"
                style={{ maxWidth: 200, fontSize: 'var(--fs-micro)' }}
                placeholder="lat,lng để bay tới"
                value={gotoText}
                onChange={(e) => setGotoText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && goto()}
              />
              <button onClick={goto} className="btn btn-ghost flex items-center gap-1" style={{ fontSize: 'var(--fs-micro)' }}>
                <MapPin className="w-3.5 h-3.5" /> Tới
              </button>
            </div>
          </div>
          {err && <div className="mt-2 text-clay-300 px-1" style={{ fontSize: 'var(--fs-micro)' }}>{err}</div>}
        </div>
        <div className="panel p-3 min-w-0 max-w-full">
          <ZoningLegend />
        </div>
        </div>

        <div className="space-y-3 min-w-0 max-w-full">
          {/* THẺ THÔNG TIN ĐIỂM CLICK (Hình 2): Toạ độ WGS84 + VN-2000 + Địa chỉ + Loại đất / Thửa + Giá tham chiếu */}
          {(marker || parcelBusy || parcel) && (
            <div className="panel p-3.5 border border-gold-500/30 space-y-2.5">
              <div className="flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-gold-400 shrink-0" />
                <div className="label-xs text-gold-400">Thông tin điểm &amp; ô quy hoạch vừa bấm</div>
                {(parcel?.available && parcel.code) || selectedCode ? (
                  <span className="chip chip-gold ml-auto font-mono">{selectedCode || parcel?.code}</span>
                ) : null}
              </div>

              {marker && (
                <div className="panel-flat p-2.5 space-y-1" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-mist-400">Toạ độ WGS84:</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-mist-100">{marker.lat.toFixed(6)}, {marker.lng.toFixed(6)}</span>
                      <button
                        type="button"
                        className="text-gold-400 hover:text-gold-300"
                        title="Copy toạ độ"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${marker.lat.toFixed(6)}, ${marker.lng.toFixed(6)}`).catch(() => {});
                          setCopiedCoord(true);
                          setTimeout(() => setCopiedCoord(false), 1500);
                        }}
                      >
                        {copiedCoord ? <Check className="w-3.5 h-3.5 text-jade-400" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  {vn2000 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-mist-400">VN-2000 (105°):</span>
                      <span className="font-mono text-mist-300">X {Math.round(vn2000.x)} · Y {Math.round(vn2000.y)}</span>
                    </div>
                  )}
                  {pickedPlace && (
                    <div className="text-mist-200 pt-1 border-t border-white/[0.06]">
                      <span className="text-mist-400">Vị trí: </span>
                      {[pickedPlace.road, pickedPlace.suburb, pickedPlace.district, pickedPlace.state].filter(Boolean).join(', ') || pickedPlace.display}
                    </div>
                  )}
                </div>
              )}

              {parcelBusy ? (
                <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Đang tra cổng GIS địa chính &amp; bảng giá tại vị trí này…</div>
              ) : parcel?.available ? (
                <div className="space-y-1" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="text-mist-100 font-semibold">
                    {parcel.code ? `[${parcel.code}] ` : ''}{parcel.land_name || 'Ô quy hoạch công khai'}
                  </div>
                  {parcel.area_m2 && <div className="text-mist-200">Diện tích lô/thửa: <span className="num text-gold-400">{parcel.area_m2.toLocaleString('vi-VN')} m²</span></div>}
                  {(parcel.sheet_no || parcel.parcel_no) && <div className="text-mist-200">Tờ bản đồ: <b>{parcel.sheet_no || '—'}</b> · Số thửa: <b>{parcel.parcel_no || '—'}</b></div>}
                  {parcel.decision && <div className="text-mist-300">{parcel.decision}</div>}
                  {parcel.note && <div className="text-mist-400">{parcel.note}</div>}
                  <div className="text-jade-400">Nguồn GIS: {parcel.source}</div>
                  <div className="text-mist-500">{parcel.owner_note}</div>
                </div>
              ) : (
                <div className="space-y-2" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="text-mist-300">
                    Khu vực này hiện dùng <b>lớp bản đồ quy hoạch dạng ảnh tile PNG</b> (chưa có cổng GIS vector tách ranh thửa công khai).
                    {activeLayerNames.length > 0 && (
                      <div className="text-mist-400 mt-1">Đang chồng: <span className="text-gold-400">{activeLayerNames.slice(0, 2).join(' · ')}</span></div>
                    )}
                  </div>
                  <div>
                    <div className="text-mist-400 mb-1">Chọn ký hiệu đất thấy trên bản đồ để xem giải nghĩa &amp; lọc giá:</div>
                    <div className="flex flex-wrap gap-1">
                      {LAND_CODES.map((c) => (
                        <button
                          key={c.code}
                          type="button"
                          onClick={() => pickLandCode(c.code)}
                          className={`px-2 py-0.5 rounded font-mono text-[11px] border transition ${
                            selectedCode === c.code
                              ? 'bg-gold-500 text-black font-bold border-gold-400'
                              : 'bg-white/[0.04] text-mist-200 border-white/10 hover:border-gold-500/40'
                          }`}
                        >
                          <span className="inline-block w-2 h-2 rounded-full mr-1" style={{ background: c.color }} />
                          {c.code}
                        </button>
                      ))}
                    </div>
                  </div>
                  {activeLandCodeObj && (
                    <div className="panel-flat p-2 border-l-2" style={{ borderLeftColor: activeLandCodeObj.color }}>
                      <div className="text-mist-100 font-semibold">{activeLandCodeObj.code} — {activeLandCodeObj.name}</div>
                      <div className="text-mist-400 mt-0.5">{activeLandCodeObj.desc}</div>
                    </div>
                  )}
                  <div className="text-mist-500">{parcel?.owner_note}</div>
                </div>
              )}

              {/* Ghép 3 khối: Thửa đất 32,8M · Quy hoạch · Ước tính giá trị (Trung vị + P25–P75) */}
              {natParcel?.found && (
                <div className="panel-flat p-2.5 border border-gold-500/25 space-y-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-gold-400">Báo cáo 3 khối tại thửa</span>
                    <span className={`chip ${natParcel.in_qhxd ? 'chip-jade' : ''}`}>
                      {natParcel.in_qhxd ? 'Trong QHXD' : 'Ngoài QHXD số hóa'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <div className="text-mist-400 text-[10px]">Diện tích thửa (tâm)</div>
                      <div className="num text-mist-100 font-bold">
                        {natParcel.area_m2 ? `${natParcel.area_m2.toLocaleString('vi-VN')} m²` : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-mist-400 text-[10px]">Độ khớp vị trí</div>
                      <div className="num text-mist-200">
                        {natParcel.inside_polygon ? 'Đúng trong thửa' : `Cách ${natParcel.distance_m} m`}
                        {typeof natParcel.latency_ms === 'number' ? ` · ${natParcel.latency_ms}ms` : ''}
                      </div>
                    </div>
                  </div>
                  {natParcel.valuation && (
                    <div className="pt-1.5 border-t border-white/[0.06] space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-mist-400">Trung vị tỉnh ({natParcel.valuation.sample_n.toLocaleString('vi-VN')} tin):</span>
                        <span className="num text-gold-400 font-semibold">{fmtM2(natParcel.valuation.median_vnd_per_m2)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-mist-400">Biên độ P25–P75:</span>
                        <span className="num text-mist-300">
                          {fmtM2(natParcel.valuation.p25_vnd_per_m2)} – {fmtM2(natParcel.valuation.p75_vnd_per_m2)}
                        </span>
                      </div>
                      {natParcel.valuation.est_total_median_vnd ? (
                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                          <span className="text-mist-200 font-medium">Ước tính thửa (trung vị):</span>
                          <span className="num text-jade-400 font-bold">
                            {fmtVnd(natParcel.valuation.est_total_median_vnd)}
                          </span>
                        </div>
                      ) : natParcel.valuation.area_outlier_warning ? (
                        <div className="text-clay-300 text-[11px]">{natParcel.valuation.area_outlier_warning}</div>
                      ) : null}
                    </div>
                  )}
                  <div className="text-mist-500 text-[10px] leading-snug pt-1 border-t border-white/[0.06]">
                    {natParcel.accuracy_note} {natParcel.legal_disclaimer}
                  </div>
                </div>
              )}

              {/* Giá công bố & thị trường khớp nhanh tại điểm click */}
              {quickPrice && (quickPrice.state_prices.length > 0 || quickPrice.market_stats.n > 0) && (
                <div className="pt-2 border-t border-white/[0.06] space-y-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
                  {quickPrice.state_prices.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-mist-400">Giá công bố khớp ({quickPrice.state_prices[0].land_type}):</span>
                      <span className="num text-jade-400 font-semibold">{fmtM2(quickPrice.state_prices[0].price_per_m2)}</span>
                    </div>
                  )}
                  {quickPrice.market_stats.n > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-mist-400">Trung vị rao bán ({quickPrice.market_stats.n} tin):</span>
                      <span className="num text-gold-400 font-semibold">{fmtM2(quickPrice.market_stats.median)}</span>
                    </div>
                  )}
                </div>
              )}

              {marker && (
                <button
                  type="button"
                  className="btn btn-gold w-full !min-h-[36px] py-1.5"
                  style={{ fontSize: 'var(--fs-micro)' }}
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('dgd:jump-lookup', { detail: { lat: marker.lat, lng: marker.lng } }));
                  }}
                >
                  <Compass className="w-3.5 h-3.5" /> Định giá đầy đủ tại điểm này →
                </button>
              )}
            </div>
          )}

          {/* DANH MỤC 3.680+ LỚP QUY HOẠCH THEO TỈNH (Hình 3) */}
          <div className="panel p-3.5">
            <div className="flex items-center gap-2 mb-2">
              <Layers className="w-4 h-4 text-gold-400" />
              <div className="label-xs">Lớp quy hoạch</div>
              <span className="chip chip-jade ml-auto" style={{ fontSize: 'var(--fs-micro)' }}>
                {activeCount} bật / {allLayers.length.toLocaleString('vi-VN')} lớp
              </span>
            </div>

            {allLayers.length > 0 && (
              <div className="space-y-1.5 mb-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 min-w-0">
                  <select
                    className="field w-full min-w-0 max-w-full !py-1.5 !min-h-[36px]"
                    style={{ fontSize: 'var(--fs-micro)' }}
                    value={provFilter}
                    onChange={(e) => { setProvFilter(e.target.value); setVisibleCap(40); }}
                    aria-label="Lọc tỉnh"
                  >
                    <option value="">Tất cả tỉnh ({provinceCounts.length} · {allLayers.length.toLocaleString('vi-VN')} lớp)</option>
                    {provinceCounts.map((p) => (
                      <option key={p.name} value={p.name}>{p.name} ({p.count} lớp)</option>
                    ))}
                  </select>
                  <select
                    className="field w-full min-w-0 max-w-full !py-1.5 !min-h-[36px]"
                    style={{ fontSize: 'var(--fs-micro)' }}
                    value={groupFilter}
                    onChange={(e) => { setGroupFilter(e.target.value as '' | ZoneGroup); setVisibleCap(40); }}
                    aria-label="Lọc loại quy hoạch"
                  >
                    <option value="">Tất cả nhóm QH ({filteredLayers.length})</option>
                    {GROUP_ORDER.map((g) => (
                      <option key={g} value={g}>{GROUP_LABEL[g]}</option>
                    ))}
                  </select>
                </div>
                <input
                  className="field w-full min-w-0 max-w-full !py-1.5 !min-h-[36px]"
                  style={{ fontSize: 'var(--fs-micro)' }}
                  placeholder="Tìm lớp (VD: Bình Thuận, Phan Thiết, Mũi Né, Xuân Lộc, phân khu…)"
                  value={layerQuery}
                  onChange={(e) => { setLayerQuery(e.target.value); setVisibleCap(40); }}
                />
                {(provFilter || layerQuery || groupFilter) && (
                  <div className="flex flex-wrap items-center gap-1.5 text-mist-300 pt-0.5" style={{ fontSize: '11px' }}>
                    <span>Tìm thấy <b className="text-gold-400">{filteredLayers.length}</b> lớp quy hoạch</span>
                    {grouped.map((gr) => (
                      <span key={gr.g} className="chip !py-0 !px-1.5" style={{ fontSize: '10px' }}>
                        {GROUP_LABEL[gr.g]}: {gr.list.length}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="max-h-[460px] overflow-y-auto pr-1">
              {grouped.length === 0 ? (
                <div className="text-mist-400 py-4 text-center" style={{ fontSize: 'var(--fs-small)' }}>
                  Không có lớp quy hoạch nào khớp bộ lọc.
                </div>
              ) : (
                grouped.map(({ g, list }) => (
                  <div key={g} className="mb-3">
                    <div className="label-xs mb-1.5 text-mist-400">{GROUP_LABEL[g]} ({list.length})</div>
                    <div className="space-y-1.5">
                      {list.slice(0, visibleCap).map((l) => {
                        const st = vis[l.id] ?? { on: false, opacity: 0.72 };
                        return (
                          <div key={l.id} className="panel-flat p-2.5">
                            <div className="flex items-start gap-2">
                              <button onClick={() => toggle(l.id)} className="mt-0.5 shrink-0" aria-label={st.on ? `Tắt ${l.name}` : `Bật ${l.name}`}>
                                {st.on ? <Eye className="w-4 h-4 text-gold-400" /> : <EyeOff className="w-4 h-4 text-mist-500" />}
                              </button>
                              <div className="min-w-0 flex-1">
                                <div className="text-mist-100 truncate font-medium" style={{ fontSize: 'var(--fs-small)' }} title={l.name}>{l.name}</div>
                                <div className="text-mist-400 truncate" style={{ fontSize: 'var(--fs-micro)' }}>
                                  {(isSuperAdmin ? l.source : (l.source || '').replace(/guland\.vn/ig, 'Kho QH quốc gia')) || 'Quy hoạch địa phương'}{l.decision_no ? ` · QĐ ${l.decision_no}` : ''}
                                </div>
                              </div>
                              {l.test_point && (
                                <button onClick={() => flyToLayer(l)} className="chip !py-0.5 !px-2 shrink-0" title="Bật lớp và bay tới khu vực">
                                  Bay tới
                                </button>
                              )}
                              {l.id.startsWith('custom-') && (
                                <button onClick={() => removeLayer(l.id)} className="shrink-0" title="Xoá lớp">
                                  <Trash2 className="w-3.5 h-3.5 text-mist-500" />
                                </button>
                              )}
                            </div>
                            {st.on && (
                              <div className="flex items-center gap-2 mt-2 pl-6">
                                <span className="text-mist-400" style={{ fontSize: '11px' }}>Độ mờ</span>
                                <input
                                  type="range" min={0} max={100} value={Math.round(st.opacity * 100)}
                                  onChange={(e) => setOpacity(l.id, Number(e.target.value) / 100)}
                                  className="flex-1 accent-gold-500"
                                />
                                <span className="num text-mist-300" style={{ fontSize: '11px' }}>{Math.round(st.opacity * 100)}%</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {list.length > visibleCap && (
                        <button
                          type="button"
                          onClick={() => setVisibleCap((c) => c + 60)}
                          className="btn btn-ghost w-full !min-h-[34px] py-1"
                          style={{ fontSize: 'var(--fs-micro)' }}
                        >
                          Xem thêm ({list.length - visibleCap} lớp nữa)
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="panel p-3.5">
            <button
              type="button"
              onClick={() => setShowCustomForm((v) => !v)}
              className="flex items-center gap-2 w-full text-left cursor-pointer"
            >
              <Plus className="w-4 h-4 text-gold-400 shrink-0" />
              <div className="label-xs flex-1">Thêm lớp quy hoạch riêng (WMS / XYZ / GeoJSON)</div>
              {showCustomForm ? <ChevronUp className="w-4 h-4 text-mist-400" /> : <ChevronDown className="w-4 h-4 text-mist-400" />}
            </button>
            {showCustomForm && (
              <div className="space-y-2 min-w-0 mt-3 pt-2.5 border-t border-white/[0.06]">
                <input className="field w-full min-w-0" placeholder="Tên lớp (VD: QHSDD Phan Thiết 2025)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                  <select className="field w-full min-w-0" value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value as ZoneGroup })}>
                    {GROUP_ORDER.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
                  </select>
                  <select className="field w-full min-w-0" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ZoneLayer['kind'] })}>
                    <option value="wms">WMS</option>
                    <option value="xyz">XYZ tile</option>
                    <option value="arcgis">ArcGIS MapServer</option>
                    <option value="geojson">GeoJSON</option>
                  </select>
                </div>
                <input
                  className="field w-full min-w-0"
                  placeholder={form.kind === 'xyz' ? 'https://host/{z}/{x}/{y}.png' : 'https://host/geoserver/wms  hoặc  /data/qh.geojson'}
                  value={form.url}
                  onChange={(e) => setForm({ ...form, url: e.target.value })}
                />
                {form.kind === 'wms' && (
                  <input className="field w-full min-w-0" placeholder="tên layer trong WMS (VD: qh:qhsdd_2025)" value={form.wms_layers} onChange={(e) => setForm({ ...form, wms_layers: e.target.value })} />
                )}
                <input className="field w-full min-w-0" placeholder="Nguồn (VD: QĐ 123/QĐ-UBND tỉnh…)" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
                <button onClick={addLayer} className="btn btn-gold w-full">Thêm lớp</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* KHU VỰC THAM CHIẾU TRÀN CHIỀU NGANG (KHÔNG ĐỂ TRỐNG CỘT TRÁI KHI CUỘN) */}
      <div className="panel p-4 min-w-0 max-w-full">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <div className="label-xs text-gold-400">Tra cứu nhanh ký hiệu màu đất quy hoạch</div>
            <div className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
              10 nhóm ký hiệu đất phổ biến trên bản đồ quy hoạch sử dụng đất toàn quốc — bấm vào từng mã để đối chiếu nhanh.
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {LAND_CODES.map((c) => (
            <button
              key={c.code}
              type="button"
              onClick={() => pickLandCode(c.code)}
              className={`panel-flat p-2.5 text-left transition border ${
                selectedCode === c.code ? 'border-gold-400/60 bg-gold-500/10' : 'border-white/[0.06] hover:border-white/15'
              }`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: c.color }} />
                <span className="font-mono font-bold text-mist-100" style={{ fontSize: '12px' }}>{c.code}</span>
              </div>
              <div className="text-mist-200 font-medium leading-snug" style={{ fontSize: '11.5px' }}>{c.name}</div>
              <div className="text-mist-500 mt-0.5 leading-snug line-clamp-2" style={{ fontSize: '10.5px' }}>{c.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {(reg.sources ?? []).length > 0 && (
        <div className="panel p-4 min-w-0 max-w-full">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <div className="label-xs">Nguồn quy hoạch &amp; Cổng GIS công khai</div>
              <div className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
                Các cổng thông tin quy hoạch và dịch vụ bản đồ địa phương được đối chiếu dữ liệu.
              </div>
            </div>
            <span className="chip" style={{ fontSize: 'var(--fs-micro)' }}>{(reg.sources ?? []).length} nguồn</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {(reg.sources ?? []).map((s: SourceCandidate) => {
              const st = STATUS_TEXT[s.status] ?? STATUS_TEXT.planned;
              return (
                <div key={s.id} className="panel-flat p-3 flex flex-col justify-between gap-2">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-mist-100 font-medium leading-snug" style={{ fontSize: 'var(--fs-small)' }}>{s.name}</div>
                      <span className={`chip ${st.cls} shrink-0`} style={{ fontSize: '10.5px' }}>{st.label}</span>
                    </div>
                    <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>{s.provides}</div>
                    {s.note && <div className="text-mist-500 mt-1 leading-snug" style={{ fontSize: '11px' }}>{s.note}</div>}
                  </div>
                  {isSuperAdmin && s.url && (
                    <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-gold-400 hover:text-gold-300" style={{ fontSize: 'var(--fs-micro)' }}>
                      <ExternalLink className="w-3 h-3" /> mở nguồn đối chiếu
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
