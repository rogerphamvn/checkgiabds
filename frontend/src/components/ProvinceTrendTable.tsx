import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpDown, ArrowUpRight, ChevronRight, Minus, Search } from 'lucide-react';
import { fmtDeltaPct, fmtTrM2, type HeatmapProvince } from '../lib/analytics';
import FavoriteHeartButton from './FavoriteHeartButton';

type Props = {
  provinces: HeatmapProvince[];
  loading: boolean;
  selectedProvince: string;
  onSelect: (provinceName: string) => void;
};

type SortKey = 'n' | 'median' | 'delta_desc' | 'delta_asc';

function RowSparkline({
  points,
  delta,
}: {
  points: { label: string; median: number; n: number }[];
  delta: number | null;
}) {
  if (!points || points.length < 2) {
    return (
      <span className="text-mist-500" style={{ fontSize: '11px' }}>
        {points?.length === 1 ? '1 mốc' : '—'}
      </span>
    );
  }
  const W = 92;
  const H = 26;
  const vals = points.map((p) => p.median);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const stroke =
    delta === null ? '#95A49B' : delta >= 0.5 ? '#3DDC97' : delta <= -0.5 ? '#EF8E6B' : '#E8B44A';

  const pts = vals.map((v, i) => ({
    x: 2 + (i / (vals.length - 1)) * (W - 4),
    y: H - 3 - ((v - min) / span) * (H - 6),
  }));
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const last = pts[pts.length - 1];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-[92px] h-[26px] overflow-visible" aria-hidden>
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.5" fill={stroke} />
    </svg>
  );
}

export default function ProvinceTrendTable({ provinces, loading, selectedProvince, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('n');
  const [showAll, setShowAll] = useState(false);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? provinces.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.short_name.toLowerCase().includes(q) ||
            p.districts.some((d) => d.name.toLowerCase().includes(q)),
        )
      : provinces;

    return [...filtered].sort((a, b) => {
      if (sortBy === 'median') return b.median - a.median;
      if (sortBy === 'delta_desc') return (b.delta_pct ?? -9999) - (a.delta_pct ?? -9999);
      if (sortBy === 'delta_asc') return (a.delta_pct ?? 9999) - (b.delta_pct ?? 9999);
      return b.n_total - a.n_total;
    });
  }, [provinces, query, sortBy]);

  const visible = showAll || query.trim() ? rows : rows.slice(0, 14);

  return (
    <div className="panel p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="label-xs">Bảng xếp hạng tỉnh / thành · Bấm dòng để mở biểu đồ tăng giảm</div>
          <h3 className="font-display font-bold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-heading)' }}>
            Giá đất &amp; xu hướng biến động theo 34 tỉnh/thành
          </h3>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
          <div className="relative w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tỉnh/thành…"
              className="field !min-h-[36px] !py-1 !pl-8 !pr-3 !text-xs w-full sm:w-[175px]"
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
                className={`chip shrink-0 !py-1 !px-2.5 ${sortBy === k ? 'chip-gold' : ''}`}
              >
                <ArrowUpDown className="w-3 h-3" aria-hidden /> {lbl}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="skeleton h-11 rounded-xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="py-8 text-center text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
          Không tìm thấy tỉnh/thành khớp “{query}”.
        </div>
      ) : (
        <>
        {/* MOBILE CARD LIST (< 640px): đọc 1 chạm không cần cuộn ngang */}
        <div className="space-y-2 sm:hidden">
          {visible.map((p, idx) => {
            const active = selectedProvince === p.name;
            return (
              <div
                key={`mp-${p.slug}`}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(p.name)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(p.name); } }}
                className={`cursor-pointer w-full text-left panel-flat p-3 space-y-2 active:scale-[0.99] transition-[background-color,border-color,transform] duration-150 ${
                  active ? '!border-gold-400/60 !bg-gold-500/[0.11]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="num text-mist-500 text-xs font-semibold w-5 shrink-0">#{idx + 1}</span>
                    <div className="min-w-0">
                      <div className={`font-semibold text-sm truncate ${active ? 'text-gold-300' : 'text-mist-50'}`}>
                        {p.short_name}
                      </div>
                      <div className="text-mist-500 text-[11px] truncate">
                        {p.districts.slice(0, 2).map((d) => d.name).join(' · ') || p.name}
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0 flex items-center gap-1.5">
                    {p.delta_pct === null ? (
                      <span className="text-mist-500 text-[11px]">ít mẫu</span>
                    ) : p.delta_pct >= 0.5 ? (
                      <span className="chip chip-jade !py-0.5 !px-2 num text-xs">
                        <ArrowUpRight className="w-3 h-3" /> {fmtDeltaPct(p.delta_pct)}
                      </span>
                    ) : p.delta_pct <= -0.5 ? (
                      <span className="chip chip-clay !py-0.5 !px-2 num text-xs">
                        <ArrowDownRight className="w-3 h-3" /> {fmtDeltaPct(p.delta_pct)}
                      </span>
                    ) : (
                      <span className="chip !py-0.5 !px-2 num text-xs">{fmtDeltaPct(p.delta_pct)}</span>
                    )}
                    <FavoriteHeartButton
                      size="xs"
                      targetKey={`province:${p.slug}`}
                      targetType="province"
                      label={p.short_name}
                      province={p.short_name}
                      priceM2={p.median}
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                  <div className="min-w-0">
                    <div className="num font-bold text-gold-400 text-sm">{fmtTrM2(p.median)}</div>
                    <div className="num text-mist-400 text-[11px] truncate">
                      {(p.p25 / 1e6).toFixed(1).replace('.', ',')}–{(p.p75 / 1e6).toFixed(1).replace('.', ',')} tr · {p.n_total.toLocaleString('vi-VN')} tin
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <RowSparkline points={p.sparkline} delta={p.delta_pct} />
                    <ChevronRight className={`w-4 h-4 ${active ? 'text-gold-400' : 'text-mist-500'}`} />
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
                <th className="w-9">#</th>
                <th>Tỉnh / Thành phố</th>
                <th className="text-right">Trung vị /m²</th>
                <th className="text-right hidden md:table-cell">Biên độ P25–P75</th>
                <th className="text-right">Biến động</th>
                <th className="hidden sm:table-cell">Xu hướng giá</th>
                <th className="text-right hidden lg:table-cell">Đất ở / NN</th>
                <th className="text-right">Số tin</th>
                <th className="w-8" aria-label="Chi tiết" />
              </tr>
            </thead>
            <tbody>
              {visible.map((p, idx) => {
                const active = selectedProvince === p.name;
                return (
                  <tr
                    key={p.slug}
                    onClick={() => onSelect(p.name)}
                    className={`cursor-pointer transition-[background-color] duration-150 ${
                      active ? '!bg-gold-500/[0.11]' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <td className="num text-mist-400 font-semibold">{idx + 1}</td>
                    <td>
                      <div className="flex items-center gap-2">
                        <FavoriteHeartButton
                          size="xs"
                          targetKey={`province:${p.slug}`}
                          targetType="province"
                          label={p.short_name}
                          province={p.short_name}
                          priceM2={p.median}
                        />
                        <span className={`font-semibold ${active ? 'text-gold-300' : 'text-mist-50'}`}>
                          {p.short_name}
                        </span>
                        {p.thin && <span className="chip !py-0 !px-1.5">ít mẫu</span>}
                      </div>
                      <div className="text-mist-500 truncate max-w-[200px]" style={{ fontSize: '11px' }}>
                        {p.districts.slice(0, 2).map((d) => d.name).join(' · ') || p.name}
                      </div>
                    </td>
                    <td className="text-right num font-semibold text-gold-400 whitespace-nowrap">
                      {fmtTrM2(p.median)}
                    </td>
                    <td className="text-right num text-mist-300 whitespace-nowrap hidden md:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                      {fmtTrM2(p.p25)} – {fmtTrM2(p.p75)}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {p.delta_pct === null ? (
                        <span className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }} title="Cần ≥ 3 tin mỗi kỳ">
                          chưa đủ mẫu
                        </span>
                      ) : p.delta_pct >= 0.5 ? (
                        <span className="chip chip-jade !py-0.5 !px-2 num">
                          <ArrowUpRight className="w-3 h-3" /> {fmtDeltaPct(p.delta_pct)}
                        </span>
                      ) : p.delta_pct <= -0.5 ? (
                        <span className="chip chip-clay !py-0.5 !px-2 num">
                          <ArrowDownRight className="w-3 h-3" /> {fmtDeltaPct(p.delta_pct)}
                        </span>
                      ) : (
                        <span className="chip !py-0.5 !px-2 num">
                          <Minus className="w-3 h-3" /> {fmtDeltaPct(p.delta_pct)}
                        </span>
                      )}
                    </td>
                    <td className="hidden sm:table-cell">
                      <RowSparkline points={p.sparkline} delta={p.delta_pct} />
                    </td>
                    <td className="text-right num text-mist-300 whitespace-nowrap hidden lg:table-cell" style={{ fontSize: 'var(--fs-micro)' }}>
                      <div>Ở: <span className="text-mist-100">{fmtTrM2(p.median_o)}</span></div>
                      <div className="text-mist-500">NN: {fmtTrM2(p.median_nn)}</div>
                    </td>
                    <td className="text-right num text-mist-200 whitespace-nowrap">
                      {p.n_total.toLocaleString('vi-VN')}
                    </td>
                    <td className="text-right">
                      <ChevronRight className={`w-4 h-4 inline transition-transform ${active ? 'text-gold-400 translate-x-0.5' : 'text-mist-500'}`} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      {!query.trim() && rows.length > 14 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="btn btn-ghost !min-h-[36px] !py-1.5 text-xs"
          >
            {showAll ? 'Thu gọn danh sách' : `Xem toàn bộ ${rows.length} tỉnh/thành`}
          </button>
        </div>
      )}
    </div>
  );
}
