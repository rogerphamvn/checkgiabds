import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  Building2,
  ChevronRight,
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
  }, [province, district, ward]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchAreaDrilldown({ province, district, ward, landGroup, window: windowKey })
      .then((res) => {
        if (alive) setData(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [province, district, ward, landGroup, windowKey]);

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
              <button
                key={`md-${activeTab}-${item.parent}-${item.name}`}
                type="button"
                onClick={() => handleRowClick(item)}
                className={`w-full text-left rounded-xl p-3 bg-black/25 border space-y-1.5 active:scale-[0.99] transition-[background-color,border-color,transform] duration-150 ${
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
                  <div className="shrink-0">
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
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="num font-bold text-gold-400 text-sm">{fmtTrM2(item.median)}</span>
                      {activeTab === 'roads' && item.state_price && (
                        <span className="num text-jade-400 text-[11px]">NN: {fmtTrM2(item.state_price)}</span>
                      )}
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
              </button>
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
                {activeTab === 'roads' ? (
                  <th className="text-right hidden lg:table-cell">
                    <span className="inline-flex items-center gap-1">
                      <Landmark className="w-3 h-3 text-jade-400" /> Giá công bố VT1
                    </span>
                  </th>
                ) : (
                  <th className="text-right hidden lg:table-cell">Phổ biến (P25–P75)</th>
                )}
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
                    {activeTab === 'roads' ? (
                      <td className="text-right num text-jade-400 whitespace-nowrap hidden lg:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                        {item.state_price ? fmtTrM2(item.state_price) : <span className="text-mist-500">—</span>}
                      </td>
                    ) : (
                      <td className="text-right num text-mist-400 whitespace-nowrap hidden lg:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                        {fmtTrM2(item.p25)} – {fmtTrM2(item.p75)}
                      </td>
                    )}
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
                    <td className="text-right">
                      <ChevronRight
                        className={`w-4 h-4 inline transition-transform ${
                          isSelected ? 'text-gold-400 translate-x-0.5' : 'text-mist-500'
                        }`}
                      />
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
    </div>
  );
}
