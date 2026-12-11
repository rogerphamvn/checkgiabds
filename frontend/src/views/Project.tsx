import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Building2, Clapperboard, Download, ExternalLink, Loader2, MapPin, Save, Search, Trash2, Wand2 } from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty, Banner } from '../components/Panel';
import EditorialHeroBanner from '../components/EditorialHeroBanner';
import MapPanel from '../components/MapPanel';
import { useStore } from '../lib/store';
import {
  buildProfile,
  classifyProjectInput,
  deleteProject,
  loadProjects,
  resolveInput,
  saveProject,
  type ProjectProfile,
} from '../lib/projects';
import { makeAiFill } from '../lib/projectsAi';
import { downloadBlob, renderProjectVideo, type Aspect } from '../lib/video';
import { formatPerM2 } from '../lib/stats';

const KIND_LABEL: Record<string, string> = {
  coord: 'toạ độ',
  gmaps: 'link Google Maps',
  name: 'tên dự án',
  url: 'trang dự án',
};

const FIELD_ROWS: { key: keyof ProjectProfile; label: string; ph?: string }[] = [
  { key: 'investor', label: 'Chủ đầu tư' },
  { key: 'address', label: 'Địa chỉ' },
  { key: 'area_ha', label: 'Diện tích (ha)', ph: '12.5' },
  { key: 'scale', label: 'Quy mô', ph: 'số block / số căn' },
  { key: 'density', label: 'Mật độ xây dựng', ph: '%' },
  { key: 'floors', label: 'Tầng cao', ph: 'cao tầng / thấp tầng' },
  { key: 'start', label: 'Khởi công', ph: 'YYYY' },
  { key: 'handover', label: 'Bàn giao', ph: 'YYYY' },
  { key: 'legal', label: 'Pháp lý', ph: 'giấy phép / sổ / quy hoạch 1/500' },
];

export default function Project() {
  const { settings } = useStore();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProjectProfile | null>(null);
  const [saved, setSaved] = useState<ProjectProfile[]>(() => loadProjects());

  const [aspect, setAspect] = useState<Aspect>('16:9');
  const [brand, setBrand] = useState('Định Giá Đất');
  const [rendering, setRendering] = useState(false);
  const [pct, setPct] = useState(0);
  const [scene, setScene] = useState('');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const hasAi = Boolean(settings.api_key);

  async function analyze() {
    if (!input.trim()) return;
    setBusy(true);
    setErr(null);
    setHint(null);
    setProfile(null);
    setVideoUrl(null);
    try {
      const kind = classifyProjectInput(input);
      const aiFill = hasAi ? makeAiFill(settings) : undefined;
      const resolved = await resolveInput(input, { aiFill });
      if (!resolved.ok) {
        setErr(resolved.error);
        return;
      }
      setHint(`Nhận diện: ${KIND_LABEL[kind] || kind}${resolved.name ? ` · ${resolved.name}` : ''}`);
      const built = await buildProfile(input, resolved, { aiFill });
      setProfile(built);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không phân tích được.');
    } finally {
      setBusy(false);
    }
  }

  function patch<K extends keyof ProjectProfile>(key: K, value: ProjectProfile[K]) {
    setProfile((p) => (p ? { ...p, [key]: value } : p));
  }

  function persist() {
    if (!profile) return;
    setSaved(saveProject(profile));
  }

  async function exportVideo() {
    if (!profile || rendering) return;
    setRendering(true);
    setPct(0);
    setScene('');
    setErr(null);
    setVideoUrl(null);
    abortRef.current = new AbortController();
    try {
      const blob = await renderProjectVideo({
        profile,
        aspect,
        brand,
        signal: abortRef.current.signal,
        onProgress: (p, s) => {
          setPct(p);
          setScene(s);
        },
      });
      const url = URL.createObjectURL(blob);
      setVideoUrl(url);
      const safe = profile.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'du-an';
      downloadBlob(blob, `${safe}-${aspect.replace(':', 'x')}.webm`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Xuất video lỗi.');
    } finally {
      setRendering(false);
    }
  }

  const gap =
    profile?.price_state_m2 && profile?.price_market_m2
      ? ((profile.price_market_m2 - profile.price_state_m2) / profile.price_state_m2) * 100
      : null;

  return (
    <div className="space-y-4">
      <EditorialHeroBanner
        imageSrc="/assets/hero-project-maquette.jpg"
        title="Hồ sơ dự án & video thẩm định"
        subtitle="Nhập tên dự án, link Google Maps, toạ độ hoặc trang dự án để dựng nhanh hồ sơ vị trí, đối chiếu giá và xuất video thuyết trình."
        gridOverlay
        right={
          hasAi ? (
            <span className="chip chip-jade">AI đã nối</span>
          ) : (
            <span className="chip">chưa cắm key AI</span>
          )
        }
      >
        <div className="flex flex-col sm:flex-row gap-2 max-w-3xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-mist-400" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') analyze();
              }}
              placeholder="Tên dự án · link Google Maps · lat,lng · link trang dự án"
              className="field field-hero w-full pl-10"
            />
          </div>
          <button onClick={analyze} disabled={busy} className="btn btn-gold !min-h-[54px] !rounded-[15px] px-6 flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
            {busy ? 'Đang phân tích' : 'Phân tích'}
          </button>
        </div>
        {hint && <div className="mt-2.5 chip chip-jade">{hint}</div>}
        {err && (
          <div className="mt-3 max-w-3xl">
            <Banner tone="warn">{err}</Banner>
          </div>
        )}
        {!hasAi && (
          <div className="mt-3 max-w-3xl">
            <Banner tone="info">
              Chưa có key AI: hồ sơ vẫn ra <b className="text-mist-50">vị trí + giá thị trường + tin bán</b>. Chủ đầu tư / quy mô / pháp lý anh điền tay bên dưới (hoặc cắm key ở tab AI Agent để agent tự tra).
            </Banner>
          </div>
        )}
      </EditorialHeroBanner>

      {!profile && (
        <Panel>
          <Empty icon={<Building2 className="w-5 h-5 text-gold-400" />} title="Chưa có hồ sơ" hint="Nhập tên dự án, dán link Maps hoặc toạ độ ở trên rồi bấm Phân tích." />
        </Panel>
      )}

      {profile && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Giá công bố" value={profile.price_state_m2 ? formatPerM2(profile.price_state_m2) : 'chưa nạp'} sub={profile.price_state_decision || 'theo quyết định tỉnh'} tone="gold" />
            <Stat
              label="Giá thị trường (trung vị)"
              value={profile.price_market_m2 ? formatPerM2(profile.price_market_m2) : '—'}
              sub={`${profile.market_level === 'tinh' ? 'toàn tỉnh' : profile.market_scope || profile.market_level}${profile.price_market_p25 ? ` · P25–P75 ${(profile.price_market_p25 / 1e6).toFixed(1)}–${(profile.price_market_p75! / 1e6).toFixed(1)} tr` : ''}`}
              tone="jade"
            />
            <Stat label="Biên thị trường / giá công bố" value={gap === null ? '—' : `${gap >= 0 ? '+' : ''}${gap.toFixed(0)}%`} sub="dương = thị trường cao hơn" />
            <Stat label="Tin đang bán" value={profile.n_listings.toLocaleString('vi-VN')} sub={`${profile.distinct_authors} nguồn đăng`} />
          </div>

          {!profile.market_local && (
            <Banner tone="warn" title={<>Chưa có tin nào tại {profile.ward || profile.district || 'khu vực này'} — số liệu toàn tỉnh (tham chiếu)</>}>
              Các con số giá bên dưới là <b className="text-mist-50">toàn {profile.market_scope || profile.province}</b> — chỉ để tham chiếu, không phải giá tại dự án.
              Muốn có giá đúng khu: chạy bộ cào cho khu vực này rồi đẩy lên kho.
            </Banner>
          )}

          <Panel>
            <SectionTitle kicker="Vị trí" title={profile.name} right={<span className="chip">{profile.province || 'chưa rõ tỉnh'}</span>} />
            <MapPanel
              center={profile.point}
              marker={profile.point}
              polygon={profile.boundary || null}
              radiusKm={0.8}
              height="380px"
              zoom={15}
            />
            <div className="grid sm:grid-cols-2 gap-3 mt-3 text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
              <div className="panel-flat p-3">
                <div className="label-xs mb-1">Toạ độ</div>
                <div className="num text-mist-100">{profile.point.lat.toFixed(6)}, {profile.point.lng.toFixed(6)}</div>
                <a
                  className="text-gold-400 inline-flex items-center gap-1 mt-1"
                  href={`https://www.google.com/maps?q=${profile.point.lat},${profile.point.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  mở Google Maps <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="panel-flat p-3">
                <div className="label-xs mb-1">Địa chính</div>
                <div className="text-mist-100">{[profile.ward, profile.district, profile.province].filter(Boolean).join(' · ') || 'chưa rõ'}</div>
                <div className="text-mist-500 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
                  Ranh dự án: {profile.boundary ? `${profile.boundary.length} điểm (${profile.boundary_source === 'geojson' ? 'từ dữ liệu' : 'vẽ tay'})` : 'chưa có — dán GeoJSON hoặc vẽ trên bản đồ'}
                </div>
              </div>
            </div>
          </Panel>

          <Panel>
            <SectionTitle kicker="Hồ sơ" title="Thông tin dự án" right={<button onClick={persist} className="btn btn-ghost px-3 py-1.5 flex items-center gap-1.5"><Save className="w-3.5 h-3.5" /> Lưu</button>} />
            <div className="grid sm:grid-cols-2 gap-3">
              {FIELD_ROWS.map((f) => (
                <label key={String(f.key)} className="block">
                  <span className="label-xs">{f.label}</span>
                  <input
                    className="input w-full mt-1"
                    value={String(profile[f.key] ?? '')}
                    placeholder={f.ph || 'chưa có dữ liệu'}
                    onChange={(e) => {
                      const v = f.key === 'area_ha' ? (e.target.value ? Number(e.target.value) : undefined) : e.target.value;
                      patch(f.key, v as never);
                    }}
                  />
                </label>
              ))}
            </div>
            {profile.missing.length > 0 && (
              <div className="mt-3 flex items-start gap-2 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 text-gold-400" />
                <span>Thiếu (chưa có nguồn, không bịa): {profile.missing.join(' · ')}</span>
              </div>
            )}
          </Panel>

          <div className="grid lg:grid-cols-2 gap-4">
            <Panel>
              <SectionTitle kicker="Theo loại đất" title="Giá thị trường từng loại" />
              {profile.land_types.length === 0 ? (
                <Empty title="Chưa đủ tin" hint="Khu này chưa có tin đủ giá/m²." />
              ) : (
                <div className="space-y-2">
                  {profile.land_types.slice(0, 8).map((t) => (
                    <div key={t.code} className="flex items-center justify-between panel-flat px-3 py-2">
                      <span className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{t.label}</span>
                      <span className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{t.n} tin</span>
                      <span className="num text-gold-400" style={{ fontSize: 'var(--fs-small)' }}>{formatPerM2(t.median_m2)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel>
              <SectionTitle kicker="Nguồn" title="Đã dùng để lập hồ sơ" />
              <div className="space-y-2">
                {profile.sources.map((s, i) => (
                  <div key={i} className="panel-flat px-3 py-2">
                    <div className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{s.label}</div>
                    {s.note && <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>{s.note}</div>}
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noreferrer" className="text-gold-400 inline-flex items-center gap-1 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
                        {new URL(s.url).hostname} <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <Panel>
            <SectionTitle kicker="Tin đang bán" title={profile.market_local ? `${profile.n_listings} tin cùng khu` : `${profile.n_listings} tin toàn tỉnh (tham chiếu)`} right={<span className="chip">giá/m² đã chuẩn hoá</span>} />
            {profile.listings.length === 0 ? (
              <Empty title="Chưa có tin" hint="Khu vực này chưa có tin trong kho." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
                  <thead>
                    <tr className="text-mist-400 text-left">
                      <th className="py-2">Tiêu đề</th>
                      <th className="py-2">Khu vực</th>
                      <th className="py-2">Loại</th>
                      <th className="py-2 text-right">DT</th>
                      <th className="py-2 text-right">Giá/m²</th>
                      <th className="py-2 text-right">Tổng</th>
                    </tr>
                  </thead>
                  <tbody>
                    {profile.listings.slice(0, 12).map((r) => (
                      <tr key={r.id} className="border-t border-white/5">
                        <td className="py-2 pr-3">
                          <a href={r.u} target="_blank" rel="noreferrer" className="text-mist-200 hover:text-gold-400">
                            {r.t.length > 62 ? `${r.t.slice(0, 62)}…` : r.t}
                          </a>
                        </td>
                        <td className="py-2 text-mist-400">{[r.w, r.d].filter(Boolean).join(', ')}</td>
                        <td className="py-2 text-mist-400">{r.lt}</td>
                        <td className="py-2 text-right num text-mist-300">{r.ar} m²</td>
                        <td className="py-2 text-right num text-gold-400">{(r.pm / 1e6).toFixed(1)} tr</td>
                        <td className="py-2 text-right num text-mist-300">{(r.p / 1e9).toFixed(2)} tỷ</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle kicker="Xuất video" title="Video hồ sơ dự án" right={<Clapperboard className="w-4 h-4 text-gold-400" />} />
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="block">
                <span className="label-xs">Khung hình</span>
                <select className="input w-full mt-1" value={aspect} onChange={(e) => setAspect(e.target.value as Aspect)}>
                  <option value="16:9">16:9 · ngang (web / YouTube)</option>
                  <option value="9:16">9:16 · dọc (TikTok / Reels)</option>
                </select>
              </label>
              <label className="block">
                <span className="label-xs">Tên hiển thị trên video</span>
                <input className="input w-full mt-1" value={brand} onChange={(e) => setBrand(e.target.value)} />
              </label>
              <div className="flex items-end">
                <button onClick={exportVideo} disabled={rendering} className="btn btn-gold w-full py-2.5 flex items-center justify-center gap-2">
                  {rendering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clapperboard className="w-4 h-4" />}
                  {rendering ? `${Math.round(pct * 100)}% · ${scene}` : 'Xuất video'}
                </button>
              </div>
            </div>
            {rendering && (
              <div className="mt-3 h-1.5 rounded-full bg-white/5 overflow-hidden">
                <div className="h-full bg-gold-400 transition-all" style={{ width: `${pct * 100}%` }} />
              </div>
            )}
            <div className="mt-2 text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>
              Render ngay trong trình duyệt: 6 cảnh (tiêu đề → bản đồ → thông tin → mặt bằng giá → tin đang bán → kết luận). Không tốn phí, xuất bao nhiêu lần cũng được.
            </div>
            {videoUrl && (
              <div className="mt-3">
                <video src={videoUrl} controls className="w-full rounded-xl" style={{ maxHeight: 420 }} />
                <a href={videoUrl} download className="btn btn-ghost mt-2 px-3 py-1.5 inline-flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" /> Tải lại video
                </a>
              </div>
            )}
          </Panel>
        </>
      )}

      <Panel>
        <SectionTitle kicker="Đã lưu" title="Dự án gần đây" right={<span className="chip">{saved.length}</span>} />
        {saved.length === 0 ? (
          <Empty title="Chưa lưu dự án nào" hint="Bấm Lưu ở phần thông tin để giữ lại." />
        ) : (
          <div className="space-y-2">
            {saved.map((p) => (
              <div key={p.id} className="flex items-center gap-3 panel-flat px-3.5 py-2.5 hover:border-gold-400/35 hover:-translate-y-[1px] transition-[transform,border-color,background-color] duration-200">
                <Building2 className="w-4 h-4 text-gold-400 shrink-0" />
                <button
                  className="flex-1 text-left min-w-0"
                  onClick={() => {
                    setProfile(p);
                    setInput(p.name);
                  }}
                >
                  <div className="text-mist-100 truncate" style={{ fontSize: 'var(--fs-small)' }}>{p.name}</div>
                  <div className="text-mist-500 truncate" style={{ fontSize: 'var(--fs-micro)' }}>
                    <MapPin className="w-3 h-3 inline mr-1" />
                    {[p.ward, p.province].filter(Boolean).join(' · ')} · {p.n_listings} tin
                  </div>
                </button>
                <button
                  onClick={() => setSaved(deleteProject(p.id))}
                  className="text-mist-500 hover:text-clay-400 p-1"
                  aria-label="xoá"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
