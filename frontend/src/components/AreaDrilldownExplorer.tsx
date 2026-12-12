import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  ChevronRight,
  ExternalLink,
  FileText,
  Landmark,
  Loader2,
  MapPin,
  Minus,
  Route,
  Search,
} from 'lucide-react';
import {
  fetchAreaDrilldown,
  fmtDeltaPct,
  fmtTrM2,
  type AreaDrilldownData,
  type DrillItem,
} from '../lib/analytics';
import FavoriteHeartButton from './FavoriteHeartButton';

type LevelTab = 'districts' | 'wards' | 'roads';
type SortKey = 'n' | 'median' | 'delta_desc' | 'delta_asc';

type Props = {
  province: string;
  shortProvince: string;
  district: string;
  ward: string;
  road: string;
  landGroup: string;
  windowKey: '7d' | '14d' | '30d';
  onChangeScope: (next: { district: string; ward: string; road: string }) => void;
};

function InlineSpark({ points, delta }: { points: { label: string; median: number; n: number }[]; delta: number | null }) {
  if (!points || points.length < 2) {
    return <span className="text-mist-500 text-[11px]">{points?.length === 1 ? '1 mốc' : '—'}</span>;
  }
  const W = 86;
  const H = 24;
  const vals = points.map((p) => p.median);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const stroke = delta === null ? '#95A49B' : delta >= 0.5 ? '#3DDC97' : delta <= -0.5 ? '#EF8E6B' : '#E8B44A';
  const pts = vals.map((v, i) => ({
    x: 2 + (i / (vals.length - 1)) * (W - 4),
    y: H - 3 - ((v - min) / span) * (H - 6),
  }));
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-[86px] h-[24px] overflow-visible" aria-hidden>
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.3" fill={stroke} />
    </svg>
  );
}

function fmtVndShort(v?: number | null): string {
  if (!v || !Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2).replace('.', ',')} tỷ`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(0)} tr`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

function landGroupTag(g?: string, lt?: string): { label: string; cls: string } {
  const gg = (g || '').toLowerCase();
  if (gg === 'o') return { label: lt && /^(ODT|ONT|OTC)$/i.test(lt) ? `Đất ở (${lt.toUpperCase()})` : 'Đất ở', cls: 'chip-gold' };
  if (gg === 'nn') return { label: lt ? `Nông nghiệp (${lt.toUpperCase()})` : 'Nông nghiệp / CLN', cls: 'chip-jade' };
  if (gg === 'nha') return { label: 'Nhà phố', cls: '' };
  if (gg === 'can_ho') return { label: 'Căn hộ', cls: '' };
  return { label: lt || 'Đất / BĐS', cls: '' };
}

export default function AreaDrilldownExplorer({
  province,
  shortProvince,
  district,
  ward,
  road,
  landGroup,
  windowKey,
  onChangeScope,
}: Props) {
  const [data, setData] = useState<AreaDrilldownData | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LevelTab>('districts');
  const [detailTab, setDetailTab] = useState<'listings' | 'official'>('listings');
  const [showAllListings, setShowAllListings] = useState(false);
  const [q, setQ] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('n');
  const [showAll, setShowAll] = useState(false);

  // Tự chuyển tab tương ứng khi người dùng đào sâu hơn
  useEffect(() => {
    if (ward) setActiveTab('roads');
    else if (district) setActiveTab('wards');
    else setActiveTab('districts');
    setQ('');
    setShowAll(false);
    setShowAllListings(false);
  }, [province, district, ward]);

  useEffect(() => {
    setShowAllListings(false);
  }, [road]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchAreaDrilldown({ province, district, ward, road, landGroup, window: windowKey })
      .then((res) => {
        if (alive) setData(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [province, district, ward, road, landGroup, windowKey]);

  const rawRows: DrillItem[] = useMemo(() => {
    if (!data) return [];
    if (activeTab === 'districts') return data.districts || [];
    if (activeTab === 'wards') return data.wards || [];
    return data.roads || [];
  }, [data, activeTab]);

  const rows = useMemo(() => {
    const query = q.trim().toLowerCase();
    const filtered = query
      ? rawRows.filter((r) => r.name.toLowerCase().includes(query) || r.parent.toLowerCase().includes(query))
      : rawRows;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'median') return b.median - a.median;
      if (sortBy === 'delta_desc') return (b.delta_pct ?? -9999) - (a.delta_pct ?? -9999);
      if (sortBy === 'delta_asc') return (a.delta_pct ?? 9999) - (b.delta_pct ?? 9999);
      return b.n_total - a.n_total;
    });
  }, [rawRows, q, sortBy]);

  const visible = showAll || q.trim() ? rows : rows.slice(0, 12);

  const handleRowClick = (item: DrillItem) => {
    if (activeTab === 'districts') {
      onChangeScope({ district: item.name, ward: '', road: '' });
    } else if (activeTab === 'wards') {
      const nextDist = district || item.parent || '';
      onChangeScope({ district: nextDist, ward: item.name, road: '' });
    } else {
      onChangeScope({ district, ward, road: road === item.name ? '' : item.name });
    }
  };

  return (
    <div className="panel-flat p-3.5 sm:p-4 space-y-3 border border-white/[0.08]">
      {/* Breadcrumb 4 cấp: Tỉnh -> Quận (cũ) -> Phường/Xã (mới) -> Con đường */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
        <nav aria-label="Đường dẫn đào sâu khu vực" className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => onChangeScope({ district: '', ward: '', road: '' })}
            className={`chip !py-0.5 !px-2 ${!district && !ward && !road ? 'chip-gold' : 'hover:bg-white/10'}`}
          >
            {shortProvince}
          </button>
          {district && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-mist-500" aria-hidden />
              <button
                type="button"
                onClick={() => onChangeScope({ district, ward: '', road: '' })}
                className={`chip !py-0.5 !px-2 ${district && !ward && !road ? 'chip-gold' : 'hover:bg-white/10'}`}
              >
                {district}
              </button>
            </>
          )}
          {ward && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-mist-500" aria-hidden />
              <button
                type="button"
                onClick={() => onChangeScope({ district, ward, road: '' })}
                className={`chip !py-0.5 !px-2 ${ward && !road ? 'chip-gold' : 'hover:bg-white/10'}`}
              >
                {ward}
              </button>
            </>
          )}
          {road && (
            <>
              <ChevronRight className="w-3.5 h-3.5 text-mist-500" aria-hidden />
              <button
                type="button"
                onClick={() => onChangeScope({ district, ward, road: '' })}
                className="chip chip-jade !py-0.5 !px-2"
                title="Bấm để bỏ lọc đường"
              >
                {road} ×
              </button>
            </>
          )}
        </nav>

        {data?.recent_period && (
          <span className="text-mist-500 text-[11px] num">
            Kỳ so sánh: {data.recent_period} vs {data.prev_period}
          </span>
        )}
      </div>

      {/* Đối chiếu song song Giá Thị Trường & Bảng Giá Đất Công Bố 2026 tại đúng phạm vi đang chọn */}
      {!loading && (data?.scope_market || data?.scope_official) && (() => {
        const sm = data?.scope_market;
        const so = data?.scope_official;
        const ratio = sm?.median && so?.median && so.median > 0 ? sm.median / so.median : null;
        const scopeTitle = [road, ward, district, shortProvince].filter(Boolean).join(' · ');
        return (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="rounded-xl p-3 bg-gold-500/[0.06] border border-gold-400/25">
              <div className="flex items-center justify-between gap-2 text-[11px] text-mist-300">
                <span className="font-semibold text-gold-300">Giá thị trường trung vị</span>
                <span className="num text-mist-400">{sm?.n ? `${sm.n.toLocaleString('vi-VN')} tin thật` : 'chưa có tin'}</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span className="num font-display font-extrabold text-gold-400 text-lg sm:text-xl">
                  {sm?.median ? fmtTrM2(sm.median) : '—'}
                </span>
                {sm && sm.p25 > 0 && sm.p75 > 0 && (
                  <span className="num text-[11px] text-mist-400">
                    P25–P75: {(sm.p25 / 1e6).toFixed(1).replace('.', ',')}–{(sm.p75 / 1e6).toFixed(1).replace('.', ',')} tr
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-mist-500 truncate">Phạm vi: {scopeTitle}</div>
            </div>

            <div className="rounded-xl p-3 bg-jade-500/[0.06] border border-jade-400/25">
              <div className="flex items-center justify-between gap-2 text-[11px] text-mist-300">
                <span className="font-semibold text-jade-300 inline-flex items-center gap-1">
                  <Landmark className="w-3.5 h-3.5 text-jade-400 shrink-0" /> Giá đất công bố 2026 (VT1)
                </span>
                {ratio !== null && Number.isFinite(ratio) && (
                  <span className="chip chip-gold !py-0 !px-1.5 num text-[10.5px]">
                    TT ≈ {ratio.toFixed(1).replace('.', ',')}×
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-baseline gap-2 flex-wrap">
                <span className="num font-display font-extrabold text-jade-300 text-lg sm:text-xl">
                  {so?.median ? fmtTrM2(so.median) : '—'}
                </span>
                {so && so.min > 0 && so.max > 0 && (
                  <span className="num text-[11px] text-mist-400">
                    {fmtTrM2(so.min)} – {fmtTrM2(so.max)}
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-mist-500 truncate">
                {so ? `${so.n.toLocaleString('vi-VN')} đoạn đường khớp · ${so.scope_label}` : 'Chưa khớp đoạn đường công bố tại phạm vi này'}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Thanh chuyển cấp (Quận/Huyện cũ · Phường/Xã mới · Từng con đường) + Tìm & Sắp xếp */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
        <div className="grid grid-cols-3 sm:inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08] w-full sm:w-auto">
          <button
            type="button"
            onClick={() => {
              setActiveTab('districts');
              setShowAll(false);
            }}
            className={`px-2 sm:px-2.5 py-1.5 rounded-[10px] text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1 transition-[background-color,color] duration-150 ${
              activeTab === 'districts'
                ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                : 'text-mist-400 hover:text-mist-100'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden />
            <span className="truncate">Quận ({data?.districts.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('wards');
              setShowAll(false);
            }}
            className={`px-2 sm:px-2.5 py-1.5 rounded-[10px] text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1 transition-[background-color,color] duration-150 ${
              activeTab === 'wards'
                ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                : 'text-mist-400 hover:text-mist-100'
            }`}
          >
            <MapPin className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden />
            <span className="truncate">Phường ({data?.wards.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('roads');
              setShowAll(false);
            }}
            className={`px-2 sm:px-2.5 py-1.5 rounded-[10px] text-[11px] sm:text-xs font-medium inline-flex items-center justify-center gap-1 transition-[background-color,color] duration-150 ${
              activeTab === 'roads'
                ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                : 'text-mist-400 hover:text-mist-100'
            }`}
          >
            <Route className="w-3.5 h-3.5 shrink-0 hidden sm:inline" aria-hidden />
            <span className="truncate">Đường ({data?.roads.length ?? 0})</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1.5 w-full sm:w-auto">
          <div className="relative w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={
                activeTab === 'districts'
                  ? 'Lọc quận/huyện…'
                  : activeTab === 'wards'
                    ? 'Lọc phường/xã…'
                    : 'Lọc tên đường…'
              }
              className="field !min-h-[34px] !py-1 !pl-8 !pr-2.5 !text-xs w-full sm:w-[160px]"
            />
          </div>
          <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1 pb-0.5 sm:pb-0">
          {(
            [
              ['n', 'Nhiều tin'],
              ['median', 'Giá cao'],
              ['delta_desc', 'Tăng mạnh'],
              ['delta_asc', 'Giảm mạnh'],
            ] as [SortKey, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSortBy(k)}
              className={`chip shrink-0 !py-1 !px-2 text-[11px] ${sortBy === k ? 'chip-gold' : ''}`}
            >
              <ArrowUpDown className="w-3 h-3" aria-hidden /> {lbl}
            </button>
          ))}
          </div>
        </div>
      </div>

      {/* Gợi ý thao tác trực quan */}
      <div className="text-mist-400 text-[11px]">
        {activeTab === 'districts' && 'Bấm vào một Quận/Huyện bất kỳ để xem ngay xu hướng giá từng Phường/Xã và từng con đường bên trong.'}
        {activeTab === 'wards' &&
          `Đang liệt kê Phường/Xã thuộc ${district || shortProvince} · Bấm vào một Phường/Xã để xem mức tăng trưởng & biên độ giá từng con đường.`}
        {activeTab === 'roads' &&
          `Đang liệt kê tuyến đường thuộc ${ward || district || shortProvince} · Bấm vào tên đường để phóng to biểu đồ biên độ 3 đường phía trên.`}
      </div>

      {/* Bảng dữ liệu chi tiết có Sparkline + Biên độ giá + Tăng/Giảm % */}
      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-mist-400 text-xs">
          <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang phân tích xu hướng từng quận / phường / tuyến đường…
        </div>
      ) : visible.length === 0 ? (
        <div className="py-8 text-center text-mist-400 text-xs">
          Chưa có dữ liệu khớp bộ lọc tại phạm vi này. Thử bỏ lọc từ khoá hoặc chọn cấp cao hơn trên thanh đường dẫn.
        </div>
      ) : (
        <>
        {/* MOBILE CARDS (< 640px): 1 chạm đào sâu Quận -> Phường -> Đường, không cần cuộn ngang */}
        <div className="space-y-2 sm:hidden">
          {visible.map((item, idx) => {
            const isSelected =
              (activeTab === 'districts' && district === item.name) ||
              (activeTab === 'wards' && ward === item.name) ||
              (activeTab === 'roads' && road === item.name);
            return (
              <div
                key={`md-${activeTab}-${item.parent}-${item.name}`}
                role="button"
                tabIndex={0}
                onClick={() => handleRowClick(item)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handleRowClick(item); } }}
                className={`cursor-pointer w-full text-left rounded-xl p-3 bg-black/25 border space-y-1.5 active:scale-[0.99] transition-[background-color,border-color,transform] duration-150 ${
                  isSelected ? 'border-gold-400/60 bg-gold-500/[0.12]' : 'border-white/[0.08]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="num text-mist-500 text-[11px] font-semibold shrink-0 whitespace-nowrap">#{idx + 1}</span>
                      <span className={`font-semibold text-sm truncate ${isSelected ? 'text-gold-300' : 'text-mist-50'}`}>
                        {item.name}
                      </span>
                    </div>
                    {item.parent && <div className="text-mist-500 text-[11px] truncate">{item.parent}</div>}
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    {item.delta_pct === null ? (
                      <span className="text-mist-500 text-[10.5px]">ít mẫu</span>
                    ) : item.delta_pct >= 0.5 ? (
                      <span className="chip chip-jade !py-0.5 !px-1.5 num text-[11px]">
                        <ArrowUpRight className="w-3 h-3" /> {fmtDeltaPct(item.delta_pct)}
                      </span>
                    ) : item.delta_pct <= -0.5 ? (
                      <span className="chip chip-clay !py-0.5 !px-1.5 num text-[11px]">
                        <ArrowDownRight className="w-3 h-3" /> {fmtDeltaPct(item.delta_pct)}
                      </span>
                    ) : (
                      <span className="chip !py-0.5 !px-1.5 num text-[11px]">{fmtDeltaPct(item.delta_pct)}</span>
                    )}
                    <FavoriteHeartButton
                      size="xs"
                      targetKey={`${activeTab}:${shortProvince}|${item.parent}|${item.name}`.toLowerCase()}
                      targetType={activeTab === 'districts' ? 'district' : activeTab === 'wards' ? 'ward' : 'road'}
                      label={`${item.name}${item.parent ? ` (${item.parent})` : ''}`}
                      province={shortProvince}
                      priceM2={item.median}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="num font-bold text-gold-400 text-sm">{fmtTrM2(item.median)}</span>
                      {item.state_price ? (
                        <span className="num text-jade-400 text-[11px]">Công bố: {fmtTrM2(item.state_price)}</span>
                      ) : null}
                    </div>
                    <div className="num text-mist-400 text-[11px] truncate">
                      {(item.p10 / 1e6).toFixed(1).replace('.', ',')}–{(item.p90 / 1e6).toFixed(1).replace('.', ',')} tr · {item.n_total} tin
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <InlineSpark points={item.sparkline} delta={item.delta_pct} />
                    <ChevronRight className={`w-4 h-4 ${isSelected ? 'text-gold-400' : 'text-mist-500'}`} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* DESKTOP TABLE (>= 640px) */}
        <div className="hidden sm:block scroller -mx-1">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-8">#</th>
                <th>
                  {activeTab === 'districts' ? 'Quận / Huyện (cũ)' : activeTab === 'wards' ? 'Phường / Xã' : 'Tên con đường'}
                </th>
                <th className="text-right">Trung vị /m²</th>
                <th className="text-right hidden md:table-cell">Biên độ (P10–P90)</th>
                <th className="text-right hidden lg:table-cell">
                  <span className="inline-flex items-center gap-1">
                    <Landmark className="w-3 h-3 text-jade-400" /> Giá công bố VT1
                  </span>
                </th>
                <th className="text-right">Tăng / Giảm</th>
                <th className="hidden sm:table-cell">Xu hướng</th>
                <th className="text-right">Tin</th>
                <th className="w-7" aria-label="Xem sâu" />
              </tr>
            </thead>
            <tbody>
              {visible.map((item, idx) => {
                const isSelected =
                  (activeTab === 'districts' && district === item.name) ||
                  (activeTab === 'wards' && ward === item.name) ||
                  (activeTab === 'roads' && road === item.name);
                return (
                  <tr
                    key={`${activeTab}-${item.parent}-${item.name}`}
                    onClick={() => handleRowClick(item)}
                    className={`cursor-pointer transition-[background-color] duration-150 ${
                      isSelected ? '!bg-gold-500/[0.12]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <td className="num text-mist-400 font-semibold">{idx + 1}</td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <span className={`font-semibold ${isSelected ? 'text-gold-300' : 'text-mist-50'}`}>
                          {item.name}
                        </span>
                        {item.thin && <span className="chip !py-0 !px-1.5 text-[10px]">ít tin</span>}
                      </div>
                      {item.parent && (
                        <div className="text-mist-500 truncate max-w-[200px]" style={{ fontSize: '11px' }}>
                          {item.parent}
                        </div>
                      )}
                    </td>
                    <td className="text-right num font-semibold text-gold-400 whitespace-nowrap">
                      {fmtTrM2(item.median)}
                    </td>
                    <td className="text-right num text-mist-300 whitespace-nowrap hidden md:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                      {fmtTrM2(item.p10)} – {fmtTrM2(item.p90)}
                    </td>
                    <td className="text-right num text-jade-400 whitespace-nowrap hidden lg:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                      {item.state_price ? fmtTrM2(item.state_price) : <span className="text-mist-500">—</span>}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {item.delta_pct === null ? (
                        <span className="text-mist-500 text-[11px]" title="Cần tối thiểu 3 tin mỗi kỳ để tính % biến động">
                          chưa đủ mẫu
                        </span>
                      ) : item.delta_pct >= 0.5 ? (
                        <span className="chip chip-jade !py-0.5 !px-2 num">
                          <ArrowUpRight className="w-3 h-3" /> {fmtDeltaPct(item.delta_pct)}
                        </span>
                      ) : item.delta_pct <= -0.5 ? (
                        <span className="chip chip-clay !py-0.5 !px-2 num">
                          <ArrowDownRight className="w-3 h-3" /> {fmtDeltaPct(item.delta_pct)}
                        </span>
                      ) : (
                        <span className="chip !py-0.5 !px-2 num">
                          <Minus className="w-3 h-3" /> {fmtDeltaPct(item.delta_pct)}
                        </span>
                      )}
                    </td>
                    <td className="hidden sm:table-cell">
                      <InlineSpark points={item.sparkline} delta={item.delta_pct} />
                    </td>
                    <td className="text-right num text-mist-200 whitespace-nowrap">
                      {item.n_total.toLocaleString('vi-VN')}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <FavoriteHeartButton
                          size="xs"
                          targetKey={`${activeTab}:${shortProvince}|${item.parent}|${item.name}`.toLowerCase()}
                          targetType={activeTab === 'districts' ? 'district' : activeTab === 'wards' ? 'ward' : 'road'}
                          label={`${item.name}${item.parent ? ` (${item.parent})` : ''}`}
                          province={shortProvince}
                          priceM2={item.median}
                        />
                        <ChevronRight
                          className={`w-4 h-4 inline transition-transform ${
                            isSelected ? 'text-gold-400 translate-x-0.5' : 'text-mist-500'
                          }`}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {!q.trim() && rows.length > 12 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="btn btn-ghost !min-h-[34px] !py-1 text-xs"
          >
            {showAll
              ? 'Thu gọn danh sách'
              : `Xem toàn bộ ${rows.length} ${activeTab === 'districts' ? 'quận/huyện' : activeTab === 'wards' ? 'phường/xã' : 'tuyến đường'}`}
          </button>
        </div>
      )}

      {/* Khối Chi tiết Tin Rao Thực Tế & Bảng Giá Đất Công Bố cho đúng Tỉnh / Quận / Phường / Tuyến đường đang chọn */}
      {!loading && ((data?.scope_listings && data.scope_listings.length > 0) || (data?.scope_official && data.scope_official.items.length > 0)) && (() => {
        const listings = data?.scope_listings || [];
        const officials = data?.scope_official?.items || [];
        const visibleListings = showAllListings ? listings : listings.slice(0, 6);
        const scopeLabel = [road, ward, district, shortProvince].filter(Boolean).join(' · ');
        return (
          <div className="pt-3 mt-1 border-t border-white/[0.08] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="grid grid-cols-2 sm:inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08] w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setDetailTab('listings')}
                  className={`px-2.5 py-1.5 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-[background-color,color] duration-150 ${
                    detailTab === 'listings'
                      ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                      : 'text-mist-400 hover:text-mist-100'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5 shrink-0" />
                  <span>Tin thị trường ({listings.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('official')}
                  className={`px-2.5 py-1.5 rounded-[10px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-[background-color,color] duration-150 ${
                    detailTab === 'official'
                      ? 'bg-jade-500/20 text-jade-300 shadow-[inset_0_0_0_1px_rgba(61,220,151,0.35)]'
                      : 'text-mist-400 hover:text-mist-100'
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5 shrink-0" />
                  <span>Giá công bố ({data?.scope_official?.n ?? officials.length})</span>
                </button>
              </div>
              <span className="text-[11px] text-mist-400 truncate">
                Dữ liệu khớp tại: <b className="text-mist-200">{scopeLabel}</b>
              </span>
            </div>

            {detailTab === 'listings' ? (
              listings.length === 0 ? (
                <div className="py-5 text-center text-xs text-mist-400">
                  Chưa có tin rao chi tiết khớp đúng bộ lọc tại {scopeLabel}.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {visibleListings.map((it) => {
                      const tag = landGroupTag(it.land_group, it.land_type);
                      return (
                        <div
                          key={it.id || `${it.dt}-${it.price_per_m2}-${it.title}`}
                          className="rounded-xl p-3 bg-black/25 border border-white/[0.08] hover:border-gold-400/30 transition-colors space-y-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="num font-bold text-gold-400 text-sm sm:text-[15px]">
                                {fmtTrM2(it.price_per_m2)}
                              </span>
                              {it.price_vnd > 0 && (
                                <span className="num text-mist-200 text-xs font-semibold">
                                  · {fmtVndShort(it.price_vnd)}
                                </span>
                              )}
                              {it.area_m2 > 0 && (
                                <span className="num text-mist-400 text-[11px]">
                                  · {Math.round(it.area_m2).toLocaleString('vi-VN')} m²
                                </span>
                              )}
                            </div>
                            <span className={`chip !py-0 !px-1.5 text-[10px] shrink-0 ${tag.cls}`}>
                              {tag.label}
                            </span>
                          </div>
                          <div className="text-mist-100 text-xs font-medium leading-snug line-clamp-2">
                            {it.title}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-mist-400 pt-0.5">
                            <span className="truncate">
                              {[it.road, it.ward, it.district].filter(Boolean).join(', ') || it.addr || scopeLabel}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="num text-mist-500">{it.dt}</span>
                              {it.url && (
                                <a
                                  href={it.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-0.5 text-gold-300 hover:underline"
                                >
                                  Nguồn <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  {listings.length > 6 && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => setShowAllListings((v) => !v)}
                        className="btn btn-ghost !min-h-[34px] !py-1 text-xs"
                      >
                        {showAllListings ? 'Thu gọn tin rao' : `Xem thêm ${listings.length - 6} tin rao thật tại ${scopeLabel}`}
                      </button>
                    </div>
                  )}
                </>
              )
            ) : officials.length === 0 ? (
              <div className="py-5 text-center text-xs text-mist-400">
                Chưa có dòng Bảng giá đất công bố khớp trực tiếp tại {scopeLabel}.
              </div>
            ) : (
              <div className="space-y-1.5">
                {officials.map((sp) => (
                  <div
                    key={sp.id || `${sp.road}-${sp.segment}-${sp.land_type}`}
                    className="rounded-xl px-3 py-2.5 bg-jade-500/[0.04] border border-jade-400/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-mist-50 text-xs sm:text-[13px]">{sp.road || sp.ward || sp.district_old}</span>
                        {sp.land_type && (
                          <span className="chip chip-jade !py-0 !px-1.5 text-[10px]">{sp.land_type}</span>
                        )}
                      </div>
                      <div className="text-[11px] text-mist-400 truncate">
                        {[sp.segment, sp.ward, sp.district_old].filter(Boolean).join(' · ')}
                        {sp.decision_no ? ` · ${sp.decision_no}` : ''}
                      </div>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <div className="num font-bold text-jade-300 text-sm">{fmtTrM2(sp.price_per_m2)}</div>
                      <div className="num text-[10.5px] text-mist-500">
                        {Math.round(sp.price_per_m2).toLocaleString('vi-VN')} đ/m²
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
}
