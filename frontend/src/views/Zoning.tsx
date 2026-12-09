import { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, Trash2, Eye, EyeOff, MapPin, RefreshCw, ExternalLink } from 'lucide-react';
import MapPanel, { type OverlayState } from '../components/MapPanel';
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

export default function Zoning() {
  const [base, setBase] = useState<BaseKey>('google-roadmap');
  const [reg, setReg] = useState<LayerRegistry>({ version: 1, layers: [], sources: [] });
  const [custom, setCustom] = useState<ZoneLayer[]>(() => loadCustom());
  const [vis, setVis] = useState<Vis>({});
  const [loading, setLoading] = useState(true);
  const [center, setCenter] = useState({ lat: 16.05, lng: 106.3 });
  const [marker, setMarker] = useState<{ lat: number; lng: number } | null>(null);
  const [zoom, setZoom] = useState(6);
  const [gotoText, setGotoText] = useState('');
  const [err, setErr] = useState('');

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
        if (!next[l.id]) next[l.id] = { on: Boolean(l.default_on), opacity: 0.75 };
      }
      return next;
    });
  }, [allLayers]);

  const overlays: OverlayState[] = allLayers.map((l) => ({
    layer: l,
    visible: vis[l.id]?.on ?? false,
    opacity: vis[l.id]?.opacity ?? 0.75,
  }));

  const toggle = (id: string) => setVis((v) => ({ ...v, [id]: { on: !(v[id]?.on ?? false), opacity: v[id]?.opacity ?? 0.75 } }));
  const setOpacity = (id: string, opacity: number) => setVis((v) => ({ ...v, [id]: { on: v[id]?.on ?? true, opacity } }));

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
    setVis((v) => ({ ...v, [nl.id]: { on: true, opacity: 0.8 } }));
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
      setErr('Nhập dạng lat,lng — ví dụ 10.9333,108.1015');
      return;
    }
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    setErr('');
    setCenter({ lat, lng });
    setMarker({ lat, lng });
    setZoom(14);
  };

  const grouped = GROUP_ORDER.map((g) => ({ g, list: allLayers.filter((l) => l.group === g) })).filter((x) => x.list.length > 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-display font-extrabold text-mist-100" style={{ fontSize: 'var(--fs-h2)' }}>Bản đồ quy hoạch</h1>
          <div className="label-xs mt-1">Nền Google thật · lớp quy hoạch bật/tắt được · nguồn ghi rõ từng lớp</div>
        </div>
        <button onClick={refresh} className="btn btn-ghost flex items-center gap-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
          <RefreshCw className="w-3.5 h-3.5" /> {loading ? 'đang tải…' : 'nạp lại danh mục'}
        </button>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="panel p-2 overflow-hidden">
          <MapPanel
            center={center}
            marker={marker}
            zoom={zoom}
            base={base}
            overlays={overlays}
            height="min(72vh, 720px)"
            onPick={(p) => {
              setMarker(p);
              setCenter(p);
              setZoom(14);
            }}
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
            <div className="flex items-center gap-1.5 ml-auto">
              <input
                className="field"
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

        <div className="space-y-3">
          <div className="panel p-3.5">
            <div className="flex items-center gap-2 mb-2">
              <Layers className="w-4 h-4 text-gold-400" />
              <div className="label-xs">Lớp quy hoạch</div>
              <span className="chip ml-auto" style={{ fontSize: 'var(--fs-micro)' }}>{allLayers.length} lớp</span>
            </div>

            {allLayers.length === 0 && (
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
                Chưa có lớp nào. Nguồn quy hoạch phải lấy từ cổng tỉnh / bộ — xem danh sách nguồn bên dưới, hoặc dán URL WMS/XYZ của tỉnh vào ô “Thêm lớp”.
              </div>
            )}

            {grouped.map(({ g, list }) => (
              <div key={g} className="mb-3">
                <div className="label-xs mb-1.5 text-mist-400">{GROUP_LABEL[g]}</div>
                <div className="space-y-1.5">
                  {list.map((l) => {
                    const st = vis[l.id] ?? { on: false, opacity: 0.75 };
                    return (
                      <div key={l.id} className="panel-flat p-2.5">
                        <div className="flex items-start gap-2">
                          <button onClick={() => toggle(l.id)} className="mt-0.5 shrink-0">
                            {st.on ? <Eye className="w-4 h-4 text-gold-400" /> : <EyeOff className="w-4 h-4 text-mist-500" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="text-mist-100 truncate" style={{ fontSize: 'var(--fs-small)' }}>{l.name}</div>
                            <div className="text-mist-500 truncate" style={{ fontSize: 'var(--fs-micro)' }}>
                              {l.source ?? 'chưa rõ nguồn'}{l.decision_no ? ` · QĐ ${l.decision_no}` : ''}
                            </div>
                          </div>
                          {l.id.startsWith('custom-') && (
                            <button onClick={() => removeLayer(l.id)} className="shrink-0" title="Xoá lớp">
                              <Trash2 className="w-3.5 h-3.5 text-mist-500" />
                            </button>
                          )}
                        </div>
                        {st.on && (
                          <input
                            type="range" min={0} max={100} value={Math.round(st.opacity * 100)}
                            onChange={(e) => setOpacity(l.id, Number(e.target.value) / 100)}
                            className="w-full mt-2"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="panel p-3.5">
            <div className="flex items-center gap-2 mb-2">
              <Plus className="w-4 h-4 text-gold-400" />
              <div className="label-xs">Thêm lớp</div>
            </div>
            <div className="space-y-2">
              <input className="field" placeholder="Tên lớp (VD: QHSDD Phan Thiết 2025)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <select className="field" value={form.group} onChange={(e) => setForm({ ...form, group: e.target.value as ZoneGroup })}>
                  {GROUP_ORDER.map((g) => <option key={g} value={g}>{GROUP_LABEL[g]}</option>)}
                </select>
                <select className="field" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as ZoneLayer['kind'] })}>
                  <option value="wms">WMS</option>
                  <option value="xyz">XYZ tile</option>
                  <option value="geojson">GeoJSON</option>
                </select>
              </div>
              <input
                className="field"
                placeholder={form.kind === 'xyz' ? 'https://host/{z}/{x}/{y}.png' : 'https://host/geoserver/wms  hoặc  /data/qh.geojson'}
                value={form.url}
                onChange={(e) => setForm({ ...form, url: e.target.value })}
              />
              {form.kind === 'wms' && (
                <input className="field" placeholder="tên layer trong WMS (VD: qh:qhsdd_2025)" value={form.wms_layers} onChange={(e) => setForm({ ...form, wms_layers: e.target.value })} />
              )}
              <input className="field" placeholder="Nguồn (VD: QĐ 123/QĐ-UBND tỉnh…)" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} />
              <button onClick={addLayer} className="btn btn-gold w-full">Thêm lớp</button>
            </div>
          </div>

          <div className="panel p-3.5">
            <div className="label-xs mb-2">Nguồn quy hoạch</div>
            {(reg.sources ?? []).length === 0 && <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>Chưa khai báo nguồn.</div>}
            <div className="space-y-2">
              {(reg.sources ?? []).map((s: SourceCandidate) => {
                const st = STATUS_TEXT[s.status] ?? STATUS_TEXT.planned;
                return (
                  <div key={s.id} className="panel-flat p-2.5">
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-mist-100 truncate" style={{ fontSize: 'var(--fs-small)' }}>{s.name}</div>
                        <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>{s.provides}</div>
                        {s.note && <div className="text-mist-500 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>{s.note}</div>}
                      </div>
                      <span className={`chip ${st.cls} shrink-0`} style={{ fontSize: 'var(--fs-micro)' }}>{st.label}</span>
                    </div>
                    <a href={s.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-gold-400" style={{ fontSize: 'var(--fs-micro)' }}>
                      <ExternalLink className="w-3 h-3" /> mở nguồn
                    </a>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="panel-flat p-3 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
        Lớp quy hoạch tải trực tiếp từ server của đơn vị công bố về trình duyệt (không qua máy chủ app), nên WMS/XYZ mở được là hiện được.
        Nguồn nào cần đăng nhập hoặc chặn IP thì phải cào bằng bộ thu thập chạy trên máy anh / VPS Việt Nam rồi nạp vào.
      </div>
    </div>
  );
}
