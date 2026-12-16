import { useEffect, useMemo, useState } from 'react';
import { authHeaders } from '../lib/session';
import { BarChart3, ChevronRight, Loader2, ExternalLink, Info, ArrowUpDown, Search, Landmark, Globe } from 'lucide-react';
import { Panel, Stat, SectionTitle, Empty, Bar, ErrorState, PanelSkeleton } from '../components/Panel';
import PriceHistoryChart from '../components/PriceHistoryChart';
import DataProvenanceBar from '../components/DataProvenanceBar';
import { trackEvent } from '../lib/tracker';
import { useAdmin } from '../lib/auth';
import { useStore } from '../lib/store';

type Agg = {
  n: number;
  median: number;
  p25?: number;
  p75?: number;
  min?: number;
  max?: number;
  by_group?: Record<string, { n: number; median: number }>;
  by_type?: Record<string, { n: number; median: number; p25?: number; p75?: number }>;
};
type Ward = Agg & { name: string };
type District = Agg & { name: string; wards: Ward[] };
type ProvFile = { slug: string; province: string; stats: Agg; districts: District[]; listings: ListingRow[] };
type ListingRow = {
  id: string; u: string; t: string; a?: string; w?: string; d?: string;
  lt: string; g: string; ar: number; p: number; pm: number; pt?: string; at?: string; img?: string; src?: string;
};
type IndexFile = {
  generated_at: string; n_posts: number; n_ward: number; n_province: number;
  provinces: { slug: string; name: string; n: number; median: number; n_ward: number; n_district: number; by_group?: Record<string, { n: number; median: number }> }[];
  land_types?: { code: string; label: string }[];
  groups?: { code: string; label: string }[];
};

type ServerStateRow = {
  id: string; province: string; province_old?: string; ward?: string; road: string; segment?: string;
  land_type: string; price_per_m2: number; effective_date?: string; source_url: string; note?: string;
};
type ServerListingRow = {
  id: string; source?: string; url: string; title: string; addr?: string; district?: string; ward?: string;
  province_new?: string; land_type?: string; land_group?: string; area_m2?: number; price_vnd?: number;
  price_per_m2?: number; image?: string; collected_at?: string;
};
type ServerSearchRes = {
  ok: boolean;
  state_prices: ServerStateRow[];
  state_count: number;
  market_listings: ServerListingRow[];
  market_stats: { n: number; median: number; p25: number; p75: number; thin: boolean };
};

const FALLBACK_GROUPS = [
  { code: 'o', label: 'Đất ở (ODT / ONT)' },
  { code: 'nn', label: 'Đất nông nghiệp (CLN / LUC / RSX)' },
  { code: 'nha', label: 'Nhà phố / Biệt thự (NHA)' },
  { code: 'can_ho', label: 'Căn hộ chung cư (CHCC)' },
  { code: 'khac', label: 'Đất thương mại / SX / Khác' },
];
const FALLBACK_TYPES = [
  { code: 'ODT', label: 'ODT · Đất ở tại đô thị' },
  { code: 'ONT', label: 'ONT · Đất ở tại nông thôn' },
  { code: 'NHA', label: 'NHA · Nhà phố / Biệt thự' },
  { code: 'CHCC', label: 'CHCC · Căn hộ chung cư' },
  { code: 'CLN', label: 'CLN · Đất trồng cây lâu năm' },
  { code: 'TMD', label: 'TMD · Thương mại dịch vụ' },
  { code: 'SKC', label: 'SKC · Sản xuất kinh doanh' },
  { code: 'LUC', label: 'LUC · Đất trồng lúa' },
  { code: 'RSX', label: 'RSX · Đất rừng sản xuất' },
  { code: 'OTC', label: 'OTC · Đất ở chung' },
];

const fmtVnd = (v?: number) => {
  if (!v) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)} tỷ`;
  if (v >= 1e6) return `${Math.round(v / 1e6)} tr`;
  return v.toLocaleString('vi-VN');
};
const fmtM2 = (v?: number) => (v ? `${Math.round(v).toLocaleString('vi-VN')} đ/m²` : '—');
const fmtDate = (s?: string) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');
const fold = (s?: string) =>
  (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

export default function Market() {
  const { user, isSuperAdmin } = useAdmin();
  const { listingsTotal, latestMarketDate } = useStore();
  const [index, setIndex] = useState<IndexFile | null>(null);
  const [prov, setProv] = useState('');
  const [pf, setPf] = useState<ProvFile | null>(null);
  const [district, setDistrict] = useState('');
  const [ward, setWard] = useState('');
  const [group, setGroup] = useState('');
  const [landType, setLandType] = useState('');
  const [minN, setMinN] = useState(1);
  const [sortBy, setSortBy] = useState<'n' | 'median'>('n');
  const [q, setQ] = useState('');
  const [searchNationwide, setSearchNationwide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Tìm kiếm trực tiếp trên toàn bộ kho D1 (521k+ bảng giá công bố + 66.5k+ tin rao)
  const [srvBusy, setSrvBusy] = useState(false);
  const [srvRes, setSrvRes] = useState<ServerSearchRes | null>(null);
  // Tin rao gần nhất truy vấn trực tiếp D1 theo đúng nhóm đất đã chuẩn hoá (tách riêng Đất ở / Nông nghiệp / Nhà phố / Căn hộ)
  const [liveRecent, setLiveRecent] = useState<ListingRow[] | null>(null);
  const [recentBusy, setRecentBusy] = useState(false);

  useEffect(() => {
    fetch('/data/v2/index.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: IndexFile) => {
        setIndex(d);
        if (d.provinces.length) setProv(d.provinces[0].slug);
      })
      .catch(() => setErr('Chưa tải được kho dữ liệu thị trường.'));
  }, []);

  useEffect(() => {
    if (!prov) return;
    setBusy(true);
    setPf(null);
    setDistrict('');
    setWard('');
    fetch(`/data/v2/prov/${prov}.json`, { credentials: 'same-origin', headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ProvFile) => setPf(d))
      .catch(() => setErr('Không tải được dữ liệu tỉnh này.'))
      .finally(() => setBusy(false));
  }, [prov]);

  const provMeta = index?.provinces.find((p) => p.slug === prov);

  // Khi người dùng gõ tên đường / loại đất / phường hoặc chọn loại đất -> gọi /api/search truy vấn D1 toàn bộ 155k+ bảng giá & 28.5k+ tin
  useEffect(() => {
    const qTrim = q.trim();
    if (!qTrim && !landType) {
      setSrvRes(null);
      return;
    }
    const timer = setTimeout(async () => {
      setSrvBusy(true);
      try {
        const qs = new URLSearchParams({ limit: '50' });
        if (qTrim) qs.set('q', qTrim);
        if (!searchNationwide && provMeta?.name) qs.set('province', provMeta.name);
        if (!searchNationwide && district) qs.set('district', district);
        if (!searchNationwide && ward) qs.set('ward', ward);
        if (landType) qs.set('land_type', landType);
        if (group) qs.set('land_group', group);
        const r = await fetch(`/api/search?${qs.toString()}`);
        if (r.ok) {
          setSrvRes(await r.json());
          trackEvent('market_search', {
            tab: 'market',
            target: [qTrim, landType, provMeta?.name].filter(Boolean).join(' · '),
            userRole: isSuperAdmin ? 'super_admin' : user ? 'user' : 'guest',
          });
        }
      } catch {
        setSrvRes(null);
      } finally {
        setSrvBusy(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [q, provMeta?.name, district, ward, landType, group, searchNationwide]);

  const districts = pf?.districts || [];
  const rows = useMemo<Ward[]>(() => {
    if (!pf) return [];
    const qf = fold(q.trim());
    const pick = (a: Agg) => {
      if (landType) return a.by_type?.[landType] || { n: 0, median: 0 };
      if (group) return a.by_group?.[group] || { n: 0, median: 0 };
      return { n: a.n, median: a.median };
    };
    const out: Ward[] = [];
    if (ward) {
      const d = districts.find((x) => x.name === district);
      const w = d?.wards.find((x) => x.name === ward);
      if (!w) return [];
      const gw = pick(w);
      return [{ ...w, n: gw.n, median: gw.median }];
    }
    for (const d of districts) {
      if (district && d.name !== district) continue;
      for (const w of d.wards) {
        const g = pick(w);
        if ((group || landType) && g.n === 0) continue;
        if (g.n < minN) continue;
        const fullName = `${w.name} · ${d.name}`;
        if (qf && !fold(fullName).includes(qf)) continue;
        out.push({ ...w, n: g.n, median: g.median, name: fullName });
      }
    }
    return out.sort((a, b) => (sortBy === 'n' ? b.n - a.n : b.median - a.median));
  }, [pf, districts, district, ward, group, landType, minN, sortBy, q]);

  const maxN = rows.reduce((m, r) => Math.max(m, r.n), 0);

  // Tải danh sách tin gần nhất chuẩn hoá từ /api/market/recent để khớp 100% với nhóm đất đang chọn (không lẫn Căn hộ vào Đất ở)
  useEffect(() => {
    if (!provMeta?.name) return;
    let alive = true;
    setRecentBusy(true);
    const qs = new URLSearchParams({ province: provMeta.name, limit: '24' });
    if (district) qs.set('district', district);
    if (ward) qs.set('ward', ward);
    if (group) qs.set('land_group', group);
    if (landType) qs.set('land_type', landType);
    fetch(`/api/market/recent?${qs.toString()}`, { credentials: 'same-origin', headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ok?: boolean; items?: ServerListingRow[] } | null) => {
        if (!alive) return;
        if (d?.ok && Array.isArray(d.items)) {
          setLiveRecent(
            d.items.map((x) => ({
              id: x.id,
              u: x.url,
              t: x.title,
              a: x.addr || [x.ward, x.district, x.province_new].filter(Boolean).join(', '),
              w: x.ward,
              d: x.district,
              lt: x.land_type || 'KHAC',
              g: x.land_group || 'khac',
              ar: Number(x.area_m2 || 0),
              p: Number(x.price_vnd || 0),
              pm: Number(x.price_per_m2 || 0),
              at: x.collected_at,
              img: x.image,
              src: x.source,
            })),
          );
        } else {
          setLiveRecent(null);
        }
      })
      .catch(() => {
        if (alive) setLiveRecent(null);
      })
      .finally(() => {
        if (alive) setRecentBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [provMeta?.name, district, ward, group, landType]);

  const listings = useMemo<ListingRow[]>(() => {
    if (liveRecent !== null && !q.trim()) return liveRecent;
    if (!pf) return [];
    const qf = fold(q.trim());
    return pf.listings
      .filter((l) => {
        if (district && l.d !== district) return false;
        if (ward && l.w !== ward) return false;
        if (group && l.g !== group) return false;
        if (landType && l.lt !== landType) return false;
        if (qf && !fold(`${l.t} ${l.a || ''} ${l.w || ''} ${l.d || ''} ${l.lt || ''}`).includes(qf)) return false;
        return true;
      })
      .slice(0, 60);
  }, [liveRecent, pf, district, ward, group, landType, q]);

  const scopeAgg = useMemo(() => {
    if (!pf) return null;
    if (!group && !landType && !district && !ward) return pf.stats;
    const arr = pf.listings
      .filter((l) => (district ? l.d === district : true) && (ward ? l.w === ward : true) && (group ? l.g === group : true) && (landType ? l.lt === landType : true))
      .map((l) => l.pm)
      .filter((v) => v > 0)
      .sort((a, b) => a - b);
    if (!arr.length) return { n: 0, median: 0, p25: 0, p75: 0 };
    const pct = (p: number) => {
      const pos = (arr.length - 1) * p;
      const b = Math.floor(pos);
      const r = pos - b;
      return arr[b + 1] !== undefined ? arr[b] + r * (arr[b + 1] - arr[b]) : arr[b];
    };
    return { n: arr.length, median: pct(0.5), p25: pct(0.25), p75: pct(0.75) };
  }, [pf, group, landType, district, ward]);

  if (err) return <Panel><ErrorState title={err} hint="Kiểm tra kết nối rồi thử lại." onRetry={() => window.location.reload()} /></Panel>;
  if (!index) return <PanelSkeleton label="Đang tải kho dữ liệu…" />;

  const groupsList = index.groups?.length ? index.groups : FALLBACK_GROUPS;
  const typesList = index.land_types?.length ? index.land_types : FALLBACK_TYPES;
  const isSearching = Boolean(q.trim() || landType);

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle kicker="Dữ liệu thị trường thật · chuẩn hoá đ/m²" title="Bảng giá theo xã/phường & Tra cứu đường / loại đất" />
        <p className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
          Mỗi con số dưới đây là <span className="text-gold-400">trung vị giá rao bán</span> của tin đăng thật trong từng xã/phường,
          đã bỏ trùng, loại ngoại lai P2–P98, quy về đồng/m² và tách riêng <b>Đất ở · Nông nghiệp · Nhà phố · Căn hộ</b>. Khi gõ tên đường hoặc mã loại đất (VD: <code className="text-gold-400">ODT</code>, <code className="text-gold-400">Nguyễn Văn Linh</code>, <code className="text-gold-400">Lê Lợi</code>), hệ thống đồng thời tra kho tin thị trường và kho bảng giá đất công bố (tách 2 thẻ riêng biệt).
        </p>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Stat label="Tin rao thực tế" value={(listingsTotal || index.n_posts).toLocaleString('vi-VN')} tone="gold" />
          <Stat label="Xã / phường có dữ liệu" value={index.n_ward.toLocaleString('vi-VN')} />
          <Stat label="Tỉnh / thành" value={index.n_province} />
          <Stat label="Cập nhật gần nhất" value={fmtDate(latestMarketDate || index.generated_at)} sub="tự làm mới mỗi 3 ngày" />
        </div>
        <DataProvenanceBar
          className="mt-3"
          sourceNote="Tổng hợp & đối chiếu từ các sàn bất động sản công khai phổ biến tại Việt Nam, chuẩn hoá đơn giá/m² và lọc tin ảo."
          updatedAt={fmtDate(latestMarketDate || index.generated_at)}
          cadence="Tự động cập nhật mỗi 3 ngày"
        />
      </Panel>

      <Panel>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <div className="label-xs mb-1">Tỉnh / thành</div>
            <select className="field" value={prov} onChange={(e) => { setProv(e.target.value); setSearchNationwide(false); }}>
              {index.provinces.map((p) => (
                <option key={p.slug} value={p.slug}>{p.name} ({p.n.toLocaleString('vi-VN')})</option>
              ))}
            </select>
          </label>
          <label className="block">
            <div className="label-xs mb-1">Quận / huyện (địa chính cũ)</div>
            <select className="field" value={district} onChange={(e) => { setDistrict(e.target.value); setWard(''); }} disabled={!pf}>
              <option value="">Tất cả quận/huyện</option>
              {districts.map((d) => (
                <option key={d.name} value={d.name}>{d.name} ({d.n})</option>
              ))}
            </select>
          </label>
          <label className="block">
            <div className="label-xs mb-1">Phường / xã</div>
            <select className="field" value={ward} onChange={(e) => setWard(e.target.value)} disabled={!district}>
              <option value="">Tất cả phường/xã</option>
              {(districts.find((d) => d.name === district)?.wards || []).map((w) => (
                <option key={w.name} value={w.name}>{w.name} ({w.n})</option>
              ))}
            </select>
          </label>
          <label className="block">
            <div className="label-xs mb-1">Loại đất (Thổ cư / CLN / …)</div>
            <select
              className="field"
              value={landType ? `lt:${landType}` : group ? `g:${group}` : ''}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('lt:')) { setLandType(v.slice(3)); setGroup(''); }
                else if (v.startsWith('g:')) { setGroup(v.slice(2)); setLandType(''); }
                else { setGroup(''); setLandType(''); }
              }}
            >
              <option value="">Tất cả loại đất</option>
              <optgroup label="Theo nhóm">
                {groupsList.map((g) => (
                  <option key={g.code} value={`g:${g.code}`}>{g.label}</option>
                ))}
              </optgroup>
              <optgroup label="Theo mã loại đất chi tiết">
                {typesList.map((t) => (
                  <option key={t.code} value={`lt:${t.code}`}>{t.label}</option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              className="field pl-9 w-full"
              placeholder="Gõ tên đường, mã đất (VD: ODT, CLN, Nguyễn Văn Linh, Lê Lợi, Mũi Né)…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <button
            type="button"
            className={`chip ${searchNationwide ? 'chip-gold' : 'hover:bg-white/10'}`}
            onClick={() => setSearchNationwide((v) => !v)}
            title="Tìm trên toàn bộ kho 155k+ đường và 28.5k+ tin toàn quốc"
          >
            <Globe className="w-3 h-3" /> {searchNationwide ? 'Phạm vi: Toàn quốc' : `Phạm vi: ${provMeta?.name || 'Tỉnh đang chọn'}`}
          </button>
          <button type="button" className="chip hover:bg-white/10" onClick={() => setSortBy(sortBy === 'n' ? 'median' : 'n')}>
            <ArrowUpDown className="w-3 h-3 inline mr-1" />
            {sortBy === 'n' ? 'Theo số tin' : 'Theo giá/m²'}
          </button>
          <button type="button" className={`chip ${minN >= 3 ? 'chip-gold' : 'hover:bg-white/10'}`} onClick={() => setMinN(minN >= 3 ? 1 : 3)}>
            {minN >= 3 ? 'Chỉ đơn vị ≥ 3 tin: BẬT' : 'Chỉ đơn vị ≥ 3 tin'}
          </button>
        </div>

        {scopeAgg && (
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Stat label={ward ? 'Tin trong xã/phường' : district ? 'Tin trong quận/huyện' : 'Tin trong tỉnh'} value={scopeAgg.n.toLocaleString('vi-VN')} />
            <Stat label="Trung vị giá" value={fmtM2(scopeAgg.median)} tone="gold" />
            <Stat label="Khoảng p25 – p75" value={`${fmtVnd(scopeAgg.p25)} – ${fmtVnd(scopeAgg.p75)}`} sub="đ/m²" />
            <Stat label="Quận/huyện có dữ liệu" value={districts.length} />
          </div>
        )}
      </Panel>

      {/* Biểu đồ biên độ dao động & biến động giá theo thời gian cho tỉnh / quận đang chọn */}
      {provMeta && (
        <PriceHistoryChart
          province={provMeta.name}
          district={district}
          initialLandGroup={group || 'all'}
          compact
          onDistrictClear={district ? () => { setDistrict(''); setWard(''); } : undefined}
          onLandGroupChange={(g) => {
            setGroup(g === 'all' ? '' : g);
            setLandType('');
          }}
        />
      )}

      {/* KẾT QUẢ TÌM KIẾM SERVER D1 KHI NHẬP TÊN ĐƯỜNG / LOẠI ĐẤT (Sửa dứt điểm Hình 4 — tách 2 khối rõ ràng) */}
      {isSearching && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle
              kicker="Kết quả tìm kiếm trực tiếp trên kho 28.500+ tin D1"
              title={`Tin rao thị trường khớp “${q.trim() || landType}”`}
              right={
                srvBusy ? (
                  <span className="chip"><Loader2 className="w-3 h-3 animate-spin" /> Đang tìm…</span>
                ) : (
                  <span className="chip chip-gold">{srvRes?.market_listings.length ?? 0} tin khớp</span>
                )
              }
            />
            {srvBusy ? (
              <div className="flex items-center gap-2 text-mist-300 py-3"><Loader2 className="w-4 h-4 animate-spin" /> Đang truy vấn toàn bộ kho tin rao…</div>
            ) : srvRes && srvRes.market_listings.length > 0 ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 mb-3">
                  <Stat label="Tin khớp" value={srvRes.market_stats.n} />
                  <Stat label="Trung vị khớp" value={fmtM2(srvRes.market_stats.median)} tone="gold" sub={srvRes.market_stats.thin ? '< 3 tin (chỉ tham khảo)' : 'giá rao bán'} />
                  <Stat label="Khoảng P25 – P75" value={`${fmtVnd(srvRes.market_stats.p25)} – ${fmtVnd(srvRes.market_stats.p75)}`} sub="đ/m²" />
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {srvRes.market_listings.slice(0, 30).map((l) => (
                    <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className="panel-flat p-3 flex gap-3 hover:bg-white/5 transition">
                      {l.image ? (
                        <img src={l.image} alt="" loading="lazy" className="w-16 h-16 rounded-lg object-cover shrink-0" />
                      ) : (
                        <div className="w-16 h-16 rounded-lg bg-white/5 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-mist-100 font-semibold truncate" style={{ fontSize: 'var(--fs-small)' }}>{l.title}</div>
                        <div className="text-mist-400 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{l.addr || [l.ward, l.district, l.province_new].filter(Boolean).join(', ')}</div>
                        <div className="flex flex-wrap gap-1.5 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
                          <span className="text-gold-400 num font-semibold">{fmtM2(l.price_per_m2)}</span>
                          {l.area_m2 ? <span className="text-mist-300 num">{l.area_m2} m²</span> : null}
                          {l.land_type && <span className="chip !py-0 !px-1.5">{l.land_type}</span>}
                          <span className="text-mist-500">{l.source}</span>
                        </div>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-mist-500 shrink-0" />
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Empty
                  title={`Không thấy tin rao khớp “${q.trim() || landType}” trong ${searchNationwide ? 'toàn quốc' : (district || provMeta?.name || 'khu vực đang chọn')}`}
                  hint="Thử bỏ lọc quận/huyện hoặc mở rộng tìm toàn quốc để kiểm tra dữ liệu ở các tỉnh khác."
                />
                {!searchNationwide && (
                  <div className="flex flex-wrap gap-2 justify-center">
                    {district && (
                      <button type="button" className="btn btn-ghost" onClick={() => { setDistrict(''); setWard(''); }}>
                        Mở rộng ra toàn tỉnh {provMeta?.name}
                      </button>
                    )}
                    <button type="button" className="btn btn-gold" onClick={() => setSearchNationwide(true)}>
                      <Globe className="w-4 h-4" /> Tìm trên toàn quốc
                    </button>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle
              kicker="Bảng giá đất công bố · Tách riêng hoàn toàn với giá thị trường"
              title={`Đoạn đường bảng giá công bố khớp “${q.trim() || landType}”`}
              right={<span className="chip chip-jade"><Landmark className="w-3 h-3" /> {srvRes?.state_count ?? 0} dòng</span>}
            />
            {srvBusy ? (
              <div className="flex items-center gap-2 text-mist-300 py-3"><Loader2 className="w-4 h-4 animate-spin" /> Đang tra 155.000+ dòng bảng giá đất công bố…</div>
            ) : srvRes && srvRes.state_prices.length > 0 ? (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
                  <thead>
                    <tr className="text-mist-400 text-left">
                      <th className="py-2 px-2 font-medium">Đường / Đoạn đường</th>
                      <th className="py-2 px-2 font-medium">Khu vực</th>
                      <th className="py-2 px-2 font-medium">Loại đất</th>
                      <th className="py-2 px-2 font-medium text-right">Giá VT1 (đ/m²)</th>
                      <th className="py-2 px-2 font-medium hidden md:table-cell">VT2–VT4 / Ghi chú</th>
                      <th className="py-2 px-2 font-medium text-right">Nguồn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {srvRes.state_prices.map((r) => (
                      <tr key={r.id} className="border-t border-white/5 hover:bg-white/[0.03]">
                        <td className="py-2 px-2 text-mist-100 font-medium">
                          {r.road}{r.segment ? <span className="text-mist-400 font-normal"> · {r.segment}</span> : null}
                        </td>
                        <td className="py-2 px-2 text-mist-300">{[r.ward, r.province_old || r.province].filter(Boolean).join(', ')}</td>
                        <td className="py-2 px-2"><span className="chip font-mono !py-0 !px-1.5">{r.land_type}</span></td>
                        <td className="py-2 px-2 text-right num text-jade-400 font-semibold whitespace-nowrap">{fmtM2(r.price_per_m2)}</td>
                        <td className="py-2 px-2 text-mist-400 hidden md:table-cell max-w-[260px] truncate" title={r.note}>{r.note || '—'}</td>
                        <td className="py-2 px-2 text-right whitespace-nowrap">
                          {r.source_url ? (
                            <a href={r.source_url} target="_blank" rel="noreferrer" className="text-gold-400 inline-flex items-center gap-1 hover:underline">
                              {r.effective_date || '2026'} <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
                Chưa có dòng bảng giá đất công bố khớp trực tiếp trong phạm vi này. {!searchNationwide && (
                  <button type="button" className="text-gold-400 underline ml-1" onClick={() => setSearchNationwide(true)}>
                    Thử tìm trên toàn bộ 155k+ dòng toàn quốc →
                  </button>
                )}
              </div>
            )}
          </Panel>
        </div>
      )}

      <Panel>
        <SectionTitle
          kicker={ward ? `${district} · ${ward}` : district || provMeta?.name || ''}
          title={ward ? 'Tin trong phường/xã đã chọn' : 'Xếp hạng phường/xã theo giá/m²'}
          right={<span className="chip">{rows.length} đơn vị</span>}
        />

        {busy && <div className="flex items-center gap-2 text-mist-300"><Loader2 className="w-4 h-4 animate-spin" /> Đang tải…</div>}

        {!busy && rows.length > 0 && (
          <div className="overflow-x-auto -mx-1">
            <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
              <thead>
                <tr className="text-mist-400 text-left">
                  <th className="py-2 px-2 font-medium">Phường / xã</th>
                  <th className="py-2 px-2 font-medium text-right">Tin</th>
                  <th className="py-2 px-2 font-medium text-right">Trung vị</th>
                  <th className="py-2 px-2 font-medium text-right hidden sm:table-cell">Đất ở</th>
                  <th className="py-2 px-2 font-medium text-right hidden sm:table-cell">Đất NN</th>
                  <th className="py-2 px-2 font-medium w-24 hidden md:table-cell">Tỷ trọng</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 60).map((r) => {
                  const thin = r.n < 3;
                  return (
                    <tr
                      key={r.name}
                      className={`border-t border-white/5 cursor-pointer hover:bg-white/5 ${thin ? 'opacity-70' : ''}`}
                      onClick={() => {
                        const [w, d] = r.name.split(' · ');
                        if (!ward && d) { setDistrict(d); setWard(w); }
                      }}
                    >
                      <td className="py-2 px-2 text-mist-100">
                        {r.name}
                        {thin && <span className="chip ml-2" title="ít tin, chưa đại diện">ít tin</span>}
                      </td>
                      <td className="py-2 px-2 text-right num text-mist-200">{r.n}</td>
                      <td className="py-2 px-2 text-right num text-gold-400 font-semibold">{fmtM2(r.median)}</td>
                      <td className="py-2 px-2 text-right num text-mist-300 hidden sm:table-cell">
                        {fmtVnd(r.by_group?.o?.median)}
                      </td>
                      <td className="py-2 px-2 text-right num text-mist-300 hidden sm:table-cell">
                        {fmtVnd(r.by_group?.nn?.median)}
                      </td>
                      <td className="py-2 px-2 hidden md:table-cell">
                        <Bar value={r.n} max={maxN} tone={thin ? '#8a8a8a' : '#E8B44A'} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!busy && rows.length === 0 && (
          <Empty title="Chưa có phường/xã khớp bộ lọc" hint="Chọn tỉnh khác, bỏ lọc nhóm đất, hoặc tắt lọc ≥ 3 tin." />
        )}

        <div className="mt-3 flex items-start gap-2 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            Đơn vị “ít tin” (&lt; 3 tin) chỉ để tham khảo, không nên dùng làm giá đại diện.
            Giá đã loại ngoại lai theo p2–p98 của từng tỉnh × nhóm đất. Giá rao bán ≠ giá chốt giao dịch.
          </span>
        </div>
      </Panel>

      {!isSearching && (recentBusy || listings.length > 0) && (
        <Panel>
          <SectionTitle
            kicker={`Tin rao thật chuẩn hoá · ${group === 'o' ? 'Chỉ Đất ở (ODT/ONT)' : group === 'nn' ? 'Chỉ Đất nông nghiệp' : group === 'nha' ? 'Chỉ Nhà phố / Biệt thự' : group === 'can_ho' ? 'Chỉ Căn hộ chung cư' : 'Tất cả loại BĐS'}`}
            title={recentBusy ? 'Đang lọc tin gần nhất…' : `${listings.length} tin gần nhất`}
          />
          {recentBusy && listings.length === 0 ? (
            <div className="flex items-center gap-2 text-mist-300 py-3"><Loader2 className="w-4 h-4 animate-spin" /> Đang tải tin rao chuẩn hoá…</div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {listings.map((l) => (
                <a
                  key={l.id || l.u}
                  href={l.u}
                  target="_blank"
                  rel="noreferrer"
                  className="panel-flat p-3 flex gap-3 hover:bg-white/5 transition"
                >
                  {l.img ? (
                    <img src={l.img} alt="" loading="lazy" className="w-16 h-16 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-16 h-16 rounded-lg bg-white/5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-mist-100 font-semibold truncate" style={{ fontSize: 'var(--fs-small)' }}>{l.t}</div>
                    <div className="text-mist-400 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{l.a}</div>
                    <div className="flex flex-wrap gap-2 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
                      <span className="text-gold-400 num">{fmtM2(l.pm)}</span>
                      <span className="text-mist-300 num">{l.ar} m²</span>
                      <span className="text-mist-300">{fmtVnd(l.p)}</span>
                      <span className="chip">{l.lt}</span>
                      <span className="text-mist-500">{fmtDate(l.at)}</span>
                    </div>
                  </div>
                  <ExternalLink className="w-3.5 h-3.5 text-mist-500 ml-auto shrink-0" />
                </a>
              ))}
            </div>
          )}
        </Panel>
      )}

      <Panel>
        <SectionTitle kicker="Toàn quốc" title="Tỉnh/thành có dữ liệu" right={<BarChart3 className="w-4 h-4 text-gold-400" />} />
        <div className="grid gap-1.5 sm:grid-cols-2">
          {index.provinces.map((p) => (
            <button
              key={p.slug}
              onClick={() => setProv(p.slug)}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left transition ${p.slug === prov ? 'bg-white/10' : 'hover:bg-white/5'}`}
              style={{ fontSize: 'var(--fs-small)' }}
            >
              <span className="text-mist-100 truncate flex-1">{p.name}</span>
              <span className="num text-mist-400">{p.n.toLocaleString('vi-VN')} tin</span>
              <span className="num text-gold-400" title="Trung vị đất ở">{fmtVnd(p.by_group?.o?.median || p.median)}</span>
              <ChevronRight className="w-3.5 h-3.5 text-mist-500" />
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}
