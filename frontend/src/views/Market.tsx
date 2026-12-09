import { useEffect, useMemo, useState } from 'react';
import { BarChart3, ChevronRight, Loader2, ExternalLink, Info, ArrowUpDown } from 'lucide-react';
import { Panel, Stat, SectionTitle, Empty, Bar, ErrorState, PanelSkeleton } from '../components/Panel';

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
  land_types: { code: string; label: string }[];
  groups: { code: string; label: string }[];
};

const fmtVnd = (v?: number) => {
  if (!v) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(v >= 1e10 ? 0 : 1)} tỷ`;
  if (v >= 1e6) return `${Math.round(v / 1e6)} tr`;
  return v.toLocaleString('vi-VN');
};
const fmtM2 = (v?: number) => (v ? `${Math.round(v).toLocaleString('vi-VN')} đ/m²` : '—');
const fmtDate = (s?: string) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');

export default function Market() {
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
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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
    fetch(`/data/v2/prov/${prov}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ProvFile) => setPf(d))
      .catch(() => setErr('Không tải được dữ liệu tỉnh này.'))
      .finally(() => setBusy(false));
  }, [prov]);

  const districts = pf?.districts || [];
  const rows = useMemo<Ward[]>(() => {
    if (!pf) return [];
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
        out.push({ ...w, n: g.n, median: g.median, name: `${w.name} · ${d.name}` });
      }
    }
    return out.sort((a, b) => (sortBy === 'n' ? b.n - a.n : b.median - a.median));
  }, [pf, districts, district, ward, group, landType, minN, sortBy]);

  const maxN = rows.reduce((m, r) => Math.max(m, r.n), 0);

  const listings = useMemo<ListingRow[]>(() => {
    if (!pf) return [];
    const qn = q.toLowerCase().trim();
    return pf.listings.filter((l) => {
      if (district && l.d !== district) return false;
      if (ward && l.w !== ward) return false;
      if (group && l.g !== group) return false;
      if (landType && l.lt !== landType) return false;
      if (qn && !(`${l.t} ${l.a || ''} ${l.w || ''} ${l.d || ''} ${l.lt || ''}`.toLowerCase().includes(qn))) return false;
      return true;
    }).slice(0, 60);
  }, [pf, district, ward, group, landType, q]);

  const scopeAgg = useMemo(() => {
    if (!pf) return null;
    if (!group && !landType && !district && !ward) return pf.stats;
    const arr = pf.listings
      .filter((l) => (district ? l.d === district : true) && (ward ? l.w === ward : true) && (group ? l.g === group : true) && (landType ? l.lt === landType : true))
      .map((l) => l.pm).filter((v) => v > 0).sort((a, b) => a - b);
    if (!arr.length) return { n: 0, median: 0, p25: 0, p75: 0 };
    const q = (p: number) => {
      const pos = (arr.length - 1) * p;
      const b = Math.floor(pos);
      const r = pos - b;
      return arr[b + 1] !== undefined ? arr[b] + r * (arr[b + 1] - arr[b]) : arr[b];
    };
    return { n: arr.length, median: q(0.5), p25: q(0.25), p75: q(0.75) };
  }, [pf, group, landType, district, ward]);
  if (err) return <Panel><ErrorState title={err} hint="Kiểm tra kết nối rồi thử lại." onRetry={() => window.location.reload()} /></Panel>;
  if (!index) return <PanelSkeleton label="Đang tải kho dữ liệu…" />;

  const provMeta = index.provinces.find((p) => p.slug === prov);

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle kicker="Dữ liệu thị trường thật · chuẩn hoá đ/m²" title="Bảng giá theo xã/phường" />
        <p className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
          Mỗi con số dưới đây là <span className="text-gold-400">trung vị giá rao bán</span> của tin đăng thật trong từng xã/phường,
          đã bỏ trùng, bỏ giá vô lý, quy về đồng/m². Đây là <span className="text-gold-400">giá thị trường</span> —
          không phải bảng giá đất do nhà nước ban hành.
        </p>
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Stat label="Tin đang dùng" value={index.n_posts.toLocaleString('vi-VN')} tone="gold" />
          <Stat label="Xã / phường có dữ liệu" value={index.n_ward.toLocaleString('vi-VN')} />
          <Stat label="Tỉnh / thành" value={index.n_province} />
          <Stat label="Cập nhật" value={fmtDate(index.generated_at)} sub="nguồn tin đăng công khai" />
        </div>
      </Panel>

      <Panel>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <div className="label-xs mb-1">Tỉnh / thành</div>
            <select className="field" value={prov} onChange={(e) => setProv(e.target.value)}>
              {index.provinces.map((p) => (
                <option key={p.slug} value={p.slug}>{p.name} ({p.n})</option>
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
                {index.groups.map((g) => (
                  <option key={g.code} value={`g:${g.code}`}>{g.label}</option>
                ))}
              </optgroup>
              <optgroup label="Theo mã loại đất chi tiết">
                {index.land_types.map((t) => (
                  <option key={t.code} value={`lt:${t.code}`}>{t.label}</option>
                ))}
              </optgroup>
            </select>
          </label>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            className="field flex-1 min-w-[180px]"
            placeholder="Tìm theo đường / tên tin / phường…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="chip hover:bg-white/10" onClick={() => setSortBy(sortBy === 'n' ? 'median' : 'n')}>
            <ArrowUpDown className="w-3 h-3 inline mr-1" />
            {sortBy === 'n' ? 'Theo số tin' : 'Theo giá/m²'}
          </button>
          <button className={`chip ${minN >= 3 ? 'chip-gold' : 'hover:bg-white/10'}`} onClick={() => setMinN(minN >= 3 ? 1 : 3)}>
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
          <Empty title="Chưa có tin cho phạm vi này" hint="Chọn tỉnh khác, bỏ lọc nhóm đất, hoặc tắt lọc ≥ 3 tin." />
        )}

        <div className="mt-3 flex items-start gap-2 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            Đơn vị “ít tin” (&lt; 3 tin) chỉ để tham khảo, không nên dùng làm giá đại diện.
            Giá đã loại ngoại lai theo p2–p98 của từng tỉnh × nhóm đất.
          </span>
        </div>
      </Panel>

      {listings.length > 0 && (
        <Panel>
          <SectionTitle kicker="Tin rao thật" title={`${listings.length} tin khớp bộ lọc`} />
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
              <span className="num text-mist-400">{p.n} tin</span>
              <span className="num text-gold-400" title="Trung vi dat o">{fmtVnd(p.by_group?.o?.median || p.median)}</span>
              <ChevronRight className="w-3.5 h-3.5 text-mist-500" />
            </button>
          ))}
        </div>
      </Panel>
    </div>
  );
}
