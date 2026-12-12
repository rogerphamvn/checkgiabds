import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Layers, LayoutGrid, Search } from 'lucide-react';
import {
  fmtDeltaPct,
  fmtTrM2,
  type HeatmapDistrict,
  type HeatmapGroupStat,
  type HeatmapProvince,
  type MarketHeatmapData,
} from '../lib/analytics';
import FavoriteHeartButton from './FavoriteHeartButton';
import { useTheme } from '../lib/theme';

type Props = {
  data: MarketHeatmapData | null;
  loading: boolean;
  selectedProvince: string;
  selectedDistrict: string;
  landGroup: string;
  windowKey: '7d' | '14d' | '30d';
  onLandGroupChange: (g: string) => void;
  onWindowChange: (w: '7d' | '14d' | '30d') => void;
  onSelect: (provinceName: string, districtName?: string) => void;
};

type Rect = { x: number; y: number; w: number; h: number };
type WeightedItem<T> = { item: T; weight: number };
type LaidOut<T> = { item: T; rect: Rect };

/** Thuật toán Squarified Treemap thuần (không cần thư viện ngoài, giữ kích thước bundle nhẹ) */
function squarify<T>(items: WeightedItem<T>[], bounds: Rect): LaidOut<T>[] {
  const valid = items.filter((i) => i.weight > 0).sort((a, b) => b.weight - a.weight);
  const total = valid.reduce((s, i) => s + i.weight, 0);
  if (!valid.length || total <= 0 || bounds.w <= 0 || bounds.h <= 0) return [];

  const areaScale = (bounds.w * bounds.h) / total;
  const scaled = valid.map((v) => ({ ...v, area: v.weight * areaScale }));
  const out: LaidOut<T>[] = [];

  let rem = { ...bounds };
  let idx = 0;

  const worst = (row: typeof scaled, side: number) => {
    if (!row.length || side <= 0) return Infinity;
    const sum = row.reduce((s, r) => s + r.area, 0);
    const maxA = Math.max(...row.map((r) => r.area));
    const minA = Math.min(...row.map((r) => r.area));
    if (minA <= 0) return Infinity;
    const s2 = side * side;
    return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * minA));
  };

  while (idx < scaled.length) {
    const shortSide = Math.min(rem.w, rem.h);
    const row: typeof scaled = [scaled[idx]];
    idx += 1;

    while (idx < scaled.length) {
      const next = [...row, scaled[idx]];
      if (worst(next, shortSide) <= worst(row, shortSide)) {
        row.push(scaled[idx]);
        idx += 1;
      } else {
        break;
      }
    }

    const rowArea = row.reduce((s, r) => s + r.area, 0);
    if (rem.w >= rem.h) {
      const stripW = rem.h > 0 ? rowArea / rem.h : 0;
      let curY = rem.y;
      for (const r of row) {
        const h = stripW > 0 ? r.area / stripW : 0;
        out.push({ item: r.item, rect: { x: rem.x, y: curY, w: stripW, h } });
        curY += h;
      }
      rem = { x: rem.x + stripW, y: rem.y, w: Math.max(0, rem.w - stripW), h: rem.h };
    } else {
      const stripH = rem.w > 0 ? rowArea / rem.w : 0;
      let curX = rem.x;
      for (const r of row) {
        const w = stripH > 0 ? r.area / stripH : 0;
        out.push({ item: r.item, rect: { x: curX, y: rem.y, w, h: stripH } });
        curX += w;
      }
      rem = { x: rem.x, y: rem.y + stripH, w: rem.w, h: Math.max(0, rem.h - stripH) };
    }
  }
  return out;
}

/** Tông màu thích ứng Sáng/Tối chuẩn WCAG AA+: Xanh lá tăng · Đỏ san hô giảm · Xám chưa đủ mẫu */
function heatTone(delta: number | null, isLight: boolean) {
  if (isLight) {
    if (delta === null) {
      return {
        bg: 'linear-gradient(145deg, #F3F4F2, #E8EAE8)',
        border: 'rgba(15, 28, 22, 0.15)',
        badge: '#4B6056',
        subBg: 'rgba(255, 255, 255, 0.72)',
      };
    }
    if (delta >= 5) {
      return {
        bg: 'linear-gradient(145deg, #DDF6EA, #C1EDD8)',
        border: 'rgba(11, 122, 75, 0.34)',
        badge: '#06623B',
        subBg: 'rgba(255, 255, 255, 0.68)',
      };
    }
    if (delta >= 0.5) {
      return {
        bg: 'linear-gradient(145deg, #ECF9F3, #D7F1E5)',
        border: 'rgba(11, 122, 75, 0.24)',
        badge: '#0B7A4B',
        subBg: 'rgba(255, 255, 255, 0.68)',
      };
    }
    if (delta <= -5) {
      return {
        bg: 'linear-gradient(145deg, #FEEBE7, #FAD4CC)',
        border: 'rgba(194, 73, 38, 0.34)',
        badge: '#A12F15',
        subBg: 'rgba(255, 255, 255, 0.68)',
      };
    }
    if (delta <= -0.5) {
      return {
        bg: 'linear-gradient(145deg, #FEF4F1, #FCE3DC)',
        border: 'rgba(194, 73, 38, 0.24)',
        badge: '#B43C1B',
        subBg: 'rgba(255, 255, 255, 0.68)',
      };
    }
    return {
      bg: 'linear-gradient(145deg, #FCF7E8, #F6EBC9)',
      border: 'rgba(176, 121, 18, 0.28)',
      badge: '#8A5C08',
      subBg: 'rgba(255, 255, 255, 0.72)',
    };
  }
  if (delta === null) {
    return {
      bg: 'rgba(22, 30, 26, 0.88)',
      border: 'rgba(255, 255, 255, 0.10)',
      badge: '#95A49B',
      subBg: 'rgba(255, 255, 255, 0.03)',
    };
  }
  if (delta >= 5) {
    return {
      bg: 'linear-gradient(145deg, rgba(16, 72, 49, 0.92), rgba(11, 52, 35, 0.92))',
      border: 'rgba(61, 220, 151, 0.45)',
      badge: '#6BE8B2',
      subBg: 'rgba(61, 220, 151, 0.14)',
    };
  }
  if (delta >= 0.5) {
    return {
      bg: 'linear-gradient(145deg, rgba(14, 52, 37, 0.88), rgba(10, 38, 27, 0.9))',
      border: 'rgba(61, 220, 151, 0.28)',
      badge: '#3DDC97',
      subBg: 'rgba(61, 220, 151, 0.09)',
    };
  }
  if (delta <= -5) {
    return {
      bg: 'linear-gradient(145deg, rgba(78, 29, 24, 0.92), rgba(56, 20, 17, 0.92))',
      border: 'rgba(239, 142, 107, 0.48)',
      badge: '#FCA5A5',
      subBg: 'rgba(239, 142, 107, 0.14)',
    };
  }
  if (delta <= -0.5) {
    return {
      bg: 'linear-gradient(145deg, rgba(56, 26, 22, 0.88), rgba(40, 19, 16, 0.9))',
      border: 'rgba(239, 142, 107, 0.30)',
      badge: '#EF8E6B',
      subBg: 'rgba(239, 142, 107, 0.09)',
    };
  }
  return {
    bg: 'rgba(23, 33, 28, 0.9)',
    border: 'rgba(232, 180, 74, 0.22)',
    badge: '#E8B44A',
    subBg: 'rgba(232, 180, 74, 0.07)',
  };
}

function MiniSparkline({
  points,
  color = '#3DDC97',
  id,
}: {
  points: { label: string; value: number }[];
  color?: string;
  id: string;
}) {
  if (!points || points.length < 2) {
    return <div className="h-9 w-24 rounded bg-white/[0.03]" />;
  }
  const W = 104;
  const H = 36;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;

  const coords = vals.map((v, i) => ({
    x: 2 + (i / (vals.length - 1)) * (W - 4),
    y: H - 4 - ((v - min) / span) * (H - 8),
  }));
  const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const area = `${line} L ${coords[coords.length - 1].x.toFixed(1)} ${H} L ${coords[0].x.toFixed(1)} ${H} Z`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-[104px] h-[36px] shrink-0 overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const GROUP_OPTIONS = [
  { key: 'all', label: 'Tất cả loại đất' },
  { key: 'o', label: 'Đất ở (ODT/ONT)' },
  { key: 'nn', label: 'Nông nghiệp (CLN)' },
  { key: 'nha', label: 'Nhà phố' },
  { key: 'can_ho', label: 'Căn hộ' },
];

const WIN_OPTIONS: { key: '7d' | '14d' | '30d'; label: string }[] = [
  { key: '7d', label: '7 ngày' },
  { key: '14d', label: '14 ngày' },
  { key: '30d', label: '30 ngày' },
];

export default function MarketHeatmap({
  data,
  loading,
  selectedProvince,
  selectedDistrict,
  landGroup,
  windowKey,
  onLandGroupChange,
  onWindowChange,
  onSelect,
}: Props) {
  const { isLight } = useTheme();
  const [nestedMode, setNestedMode] = useState<'types' | 'districts' | 'off'>('types');
  const [query, setQuery] = useState('');
  const [hovered, setHovered] = useState<{
    title: string;
    subtitle: string;
    median: number;
    p25: number;
    p75: number;
    delta: number | null;
    n: number;
    nRecent: number;
    nPrev: number;
    byGroup?: HeatmapGroupStat[];
  } | null>(null);
  const effectiveNested: 'types' | 'districts' | 'off' =
    landGroup === 'all' ? nestedMode : nestedMode === 'types' ? 'districts' : nestedMode;

  const filteredProvinces = useMemo(() => {
    const list = data?.provinces || [];
    const q = query.trim().toLowerCase();
    if (!q) return list.slice(0, 22);
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.short_name.toLowerCase().includes(q) ||
        p.districts.some((d) => d.name.toLowerCase().includes(q)),
    );
  }, [data, query]);

  // Dùng trọng số bậc 0.45 để TP.HCM vẫn lớn nhất nhưng các tỉnh trọng điểm khác đều đọc rõ chữ và bấm mượt
  const layout = useMemo(() => {
    const weighted = filteredProvinces.map((p) => ({
      item: p,
      weight: Math.max(2, Math.pow(p.n_total, 0.46)),
    }));
    return squarify<HeatmapProvince>(weighted, { x: 0, y: 0, w: 100, h: 100 });
  }, [filteredProvinces]);

  const sum = data?.summary;

  return (
    <div className="panel p-4 sm:p-5 space-y-4">
      {/* Thanh tiêu đề & bộ lọc giống Kalodata */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-mist-400">
            <LayoutGrid className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
            <span className="label-xs">Bản đồ nhiệt thị trường · Bấm ô bất kỳ để đào sâu</span>
          </div>
          <h2 className="font-display font-bold text-mist-50 mt-1" style={{ fontSize: 'var(--fs-heading)' }}>
            Tình hình tăng giảm giá đất theo khu vực
          </h2>
          {data && (
            <div className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
              So sánh kỳ gần đây (<span className="text-mist-200">{data.recent_period}</span>) với kỳ trước (<span className="text-mist-200">{data.prev_period}</span>) · Diện tích ô theo quy mô tin rao thật
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Chế độ hiển thị ô con trong tỉnh: Loại đất cụ thể / Quận-huyện / Tắt */}
          <div className="inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08]">
            {landGroup === 'all' && (
              <button
                type="button"
                onClick={() => setNestedMode('types')}
                className={`px-2.5 py-1 rounded-[10px] text-xs font-medium inline-flex items-center gap-1 transition-[background-color,color] duration-150 ${
                  effectiveNested === 'types'
                    ? 'bg-jade-500/20 text-jade-300 shadow-[inset_0_0_0_1px_rgba(61,220,151,0.35)]'
                    : 'text-mist-400 hover:text-mist-100'
                }`}
              >
                <Layers className="w-3 h-3" aria-hidden /> Theo loại đất
              </button>
            )}
            <button
              type="button"
              onClick={() => setNestedMode(effectiveNested === 'districts' ? 'off' : 'districts')}
              className={`px-2.5 py-1 rounded-[10px] text-xs font-medium inline-flex items-center gap-1 transition-[background-color,color] duration-150 ${
                effectiveNested === 'districts'
                  ? 'bg-jade-500/20 text-jade-300 shadow-[inset_0_0_0_1px_rgba(61,220,151,0.35)]'
                  : 'text-mist-400 hover:text-mist-100'
              }`}
            >
              <Layers className="w-3 h-3" aria-hidden /> Theo quận/huyện
            </button>
          </div>

          {/* Chọn cửa sổ thời gian */}
          <div className="inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08]">
            {WIN_OPTIONS.map((w) => (
              <button
                key={w.key}
                type="button"
                onClick={() => onWindowChange(w.key)}
                className={`px-2.5 py-1 rounded-[10px] text-xs font-medium transition-[background-color,color] duration-150 ${
                  windowKey === w.key
                    ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                    : 'text-mist-400 hover:text-mist-100'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bộ lọc nhóm đất + Ô tìm nhanh + Chú giải màu */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5">
        <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-1.5 pb-0.5 sm:pb-0 -mx-0.5 px-0.5">
          {GROUP_OPTIONS.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => onLandGroupChange(g.key)}
              className={`chip shrink-0 ${landGroup === g.key ? 'chip-gold' : ''}`}
            >
              {g.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <div className="relative w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Lọc tỉnh / quận…"
              className="field !min-h-[36px] !py-1 !pl-8 !pr-3 !text-xs w-full sm:w-[200px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-mist-400" style={{ fontSize: '11px' }}>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-jade-400/75" /> Xanh lá tăng
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-clay-400/80" /> Đỏ giảm
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-white/15" /> Chưa đủ mẫu
            </span>
          </div>
        </div>
      </div>

      {/* Khi chọn "Tất cả loại đất": hiển thị ngay 4 thẻ tăng/giảm & trung vị theo TỪNG LOẠI ĐẤT CỤ THỂ */}
      {landGroup === 'all' && sum?.by_group && sum.by_group.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="label-xs text-gold-300/90">
              Cơ cấu &amp; biến động theo từng loại đất cụ thể (bấm thẻ để lọc nhanh)
            </span>
            <span className="text-mist-500" style={{ fontSize: '11px' }}>
              Tách riêng Đất ở · Nhà phố · Căn hộ · Nông nghiệp
            </span>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {sum.by_group.map((g) => {
              const up = g.delta_pct !== null && g.delta_pct >= 0.5;
              const down = g.delta_pct !== null && g.delta_pct <= -0.5;
              return (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => onLandGroupChange(g.key)}
                  className="panel-flat p-3 text-left transition hover:bg-white/[0.06] hover:border-gold-400/35 group"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-mist-100 font-semibold truncate" style={{ fontSize: 'var(--fs-small)' }}>
                      {g.label}
                    </span>
                    <span
                      className={`num font-bold text-[11px] px-1.5 py-0.5 rounded-md shrink-0 ${
                        up
                          ? 'bg-jade-500/20 text-jade-300'
                          : down
                            ? 'bg-clay-400/20 text-clay-300'
                            : 'bg-white/[0.07] text-mist-400'
                      }`}
                    >
                      {g.delta_pct !== null ? fmtDeltaPct(g.delta_pct) : '—'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="num font-display font-extrabold text-gold-400" style={{ fontSize: '1.1rem' }}>
                      {fmtTrM2(g.median)}
                    </span>
                    <span className="num text-mist-400 text-[11px]">
                      {g.n_total.toLocaleString('vi-VN')} tin ({g.share_pct}%)
                    </span>
                  </div>
                  <div className="mt-1 text-mist-400 num truncate" style={{ fontSize: '11px' }}>
                    P25–P75: {fmtTrM2(g.p25)} – {fmtTrM2(g.p75)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Khu vực Treemap Heatmap (Desktop: Squarified Treemap · Mobile: Lưới ô nhiệt 2 cột dễ bấm) */}
      <div className="relative">
        {loading ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 h-[320px] sm:h-[380px]">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
              <div key={i} className="skeleton rounded-xl" />
            ))}
          </div>
        ) : layout.length === 0 ? (
          <div className="h-[220px] rounded-2xl bg-black/25 border border-white/[0.06] flex items-center justify-center text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
            Không có tỉnh/thành nào khớp bộ lọc.
          </div>
        ) : (
          <>
          {/* MOBILE HEATMAP GRID (< 768px): rõ chữ, dễ bấm bằng 1 tay */}
          <div className="grid grid-cols-2 gap-2 md:hidden">
            {filteredProvinces.slice(0, 12).map((prov) => {
              const tone = heatTone(prov.delta_pct, isLight);
              const isSelected = selectedProvince === prov.name;
              return (
                <div
                  key={`m-${prov.slug}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSelect(prov.name)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(prov.name); } }}
                  className={`cursor-pointer rounded-xl p-3 text-left flex flex-col justify-between gap-1.5 min-h-[92px] active:scale-[0.98] transition-[transform,border-color] duration-150 ${
                    isSelected ? 'ring-2 ring-gold-400' : ''
                  }`}
                  style={{
                    background: tone.bg,
                    border: `1px solid ${isSelected ? 'rgba(232,180,74,0.85)' : tone.border}`,
                  }}
                >
                  <div className="flex items-start justify-between gap-1">
                    <span className="font-display font-bold text-mist-50 text-xs leading-tight truncate">
                      {prov.short_name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="num font-bold text-[11px]" style={{ color: tone.badge }}>
                        {prov.delta_pct !== null ? fmtDeltaPct(prov.delta_pct) : '—'}
                      </span>
                      <FavoriteHeartButton
                        size="xs"
                        targetKey={`province:${prov.slug}`}
                        targetType="province"
                        label={prov.short_name}
                        province={prov.short_name}
                        priceM2={prov.median}
                      />
                    </div>
                  </div>
                  <div className="num font-extrabold text-gold-300 text-sm">
                    {fmtTrM2(prov.median)}
                  </div>
                  {landGroup === 'all' && prov.by_group && prov.by_group.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {prov.by_group.slice(0, 2).map((bg) => (
                        <span
                          key={bg.key}
                          className="text-[10px] num px-1.5 py-0.5 rounded bg-black/30 text-mist-200 truncate max-w-full"
                        >
                          {bg.short}: {fmtTrM2(bg.median)}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between text-mist-300/80 num text-[10.5px]">
                    <span>{prov.n_total.toLocaleString('vi-VN')} tin</span>
                    <span>{prov.districts.length} quận ›</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* DESKTOP SQUARIFIED TREEMAP (>= 768px) */}
          <div
            className="hidden md:block relative w-full rounded-2xl overflow-hidden bg-black/30 border border-white/[0.07]"
            style={{ height: 'clamp(360px, 48vh, 470px)' }}
            onMouseLeave={() => setHovered(null)}
          >
            {layout.map(({ item: prov, rect }) => {
              const tone = heatTone(prov.delta_pct, isLight);
              const isSelected = selectedProvince === prov.name;
              const isLarge = rect.w >= 20 && rect.h >= 28;
              const isMedium = rect.w >= 13 && rect.h >= 16;
              const provGroups = prov.by_group || [];
              const showNestedTypes = effectiveNested === 'types' && isLarge && provGroups.length >= 2;
              const showNestedDistricts = effectiveNested === 'districts' && isLarge && prov.districts.length >= 2;
              const topDistricts: HeatmapDistrict[] = showNestedDistricts
                ? prov.districts.slice(0, rect.w >= 32 && rect.h >= 42 ? 6 : 4)
                : [];

              return (
                <div
                  key={prov.slug}
                  style={{
                    position: 'absolute',
                    left: `${rect.x}%`,
                    top: `${rect.y}%`,
                    width: `${rect.w}%`,
                    height: `${rect.h}%`,
                    padding: '3px',
                  }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(prov.name)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(prov.name);
                      }
                    }}
                    onMouseEnter={() =>
                      setHovered({
                        title: prov.short_name,
                        subtitle: prov.name,
                        median: prov.median,
                        p25: prov.p25,
                        p75: prov.p75,
                        delta: prov.delta_pct,
                        n: prov.n_total,
                        nRecent: prov.n_recent,
                        nPrev: prov.n_prev,
                        byGroup: prov.by_group,
                      })
                    }
                    className={`w-full h-full rounded-xl p-2 flex flex-col justify-between overflow-hidden cursor-pointer select-none transition-[transform,border-color,box-shadow] duration-150 hover:z-10 hover:brightness-110 ${
                      isSelected ? 'ring-2 ring-gold-400 shadow-[0_0_24px_rgba(232,180,74,0.28)] z-10' : ''
                    }`}
                    style={{
                      background: tone.bg,
                      border: `1px solid ${isSelected ? 'rgba(232,180,74,0.85)' : tone.border}`,
                    }}
                  >
                    {/* Header của ô tỉnh */}
                    <div className="flex items-start justify-between gap-1 min-w-0">
                      <span
                        className="font-display font-bold text-mist-50 truncate leading-tight"
                        style={{ fontSize: isLarge ? '0.84rem' : isMedium ? '0.75rem' : '0.67rem' }}
                      >
                        {prov.short_name}
                      </span>
                      {(isLarge || isMedium) && (
                        <span
                          className="num font-bold shrink-0 leading-tight"
                          style={{ fontSize: isLarge ? '0.76rem' : '0.68rem', color: tone.badge }}
                        >
                          {prov.delta_pct !== null ? fmtDeltaPct(prov.delta_pct) : '—'}
                        </span>
                      )}
                    </div>

                    {/* Ô con theo LOẠI ĐẤT CỤ THỂ hoặc QUẬN/HUYỆN bên trong tỉnh lớn */}
                    {showNestedTypes ? (
                      <div className="grid grid-cols-2 gap-1.5 my-1.5 flex-1 min-h-0">
                        {provGroups.slice(0, 4).map((bg) => {
                          const gtone = heatTone(bg.delta_pct, isLight);
                          return (
                            <button
                              key={bg.key}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelect(prov.name);
                                onLandGroupChange(bg.key);
                              }}
                              onMouseEnter={(e) => {
                                e.stopPropagation();
                                setHovered({
                                  title: `${bg.label} · ${prov.short_name}`,
                                  subtitle: `Phân khúc cụ thể (${bg.share_pct}% số tin tỉnh)`,
                                  median: bg.median,
                                  p25: bg.p25,
                                  p75: bg.p75,
                                  delta: bg.delta_pct,
                                  n: bg.n_total,
                                  nRecent: bg.n_recent,
                                  nPrev: bg.n_prev,
                                });
                              }}
                              className="rounded-lg px-2 py-1 text-left flex flex-col justify-between overflow-hidden transition-[background-color,border-color] duration-150 hover:brightness-125"
                              style={{
                                background: gtone.subBg,
                                border: `1px solid ${gtone.border}`,
                              }}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="text-mist-50 font-semibold truncate" style={{ fontSize: '0.7rem' }}>
                                  {bg.short}
                                </span>
                                <span className="text-mist-400 num shrink-0" style={{ fontSize: '0.62rem' }}>
                                  {bg.share_pct}%
                                </span>
                              </div>
                              <div className="flex items-baseline justify-between gap-1 mt-0.5">
                                <span className="num text-gold-300 font-semibold truncate" style={{ fontSize: '0.68rem' }}>
                                  {fmtTrM2(bg.median)}
                                </span>
                                <span className="num font-bold shrink-0" style={{ fontSize: '0.66rem', color: gtone.badge }}>
                                  {bg.delta_pct !== null ? fmtDeltaPct(bg.delta_pct) : `${bg.n_total}t`}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : showNestedDistricts ? (
                      <div className="grid grid-cols-2 gap-1.5 my-1.5 flex-1 min-h-0">
                        {topDistricts.map((d) => {
                          const dtone = heatTone(d.delta_pct, isLight);
                          const dSel = isSelected && selectedDistrict === d.name;
                          return (
                            <button
                              key={d.name}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelect(prov.name, d.name);
                              }}
                              onMouseEnter={(e) => {
                                e.stopPropagation();
                                setHovered({
                                  title: `${d.name} · ${prov.short_name}`,
                                  subtitle: 'Quận / huyện con',
                                  median: d.median,
                                  p25: d.p25,
                                  p75: d.p75,
                                  delta: d.delta_pct,
                                  n: d.n_total,
                                  nRecent: d.n_recent,
                                  nPrev: d.n_prev,
                                });
                              }}
                              className={`rounded-lg px-2 py-1 text-left flex flex-col justify-between overflow-hidden transition-[background-color,border-color] duration-150 ${
                                dSel ? 'ring-1 ring-gold-400' : 'hover:brightness-125'
                              }`}
                              style={{
                                background: dtone.subBg,
                                border: `1px solid ${dSel ? 'rgba(232,180,74,0.85)' : dtone.border}`,
                              }}
                            >
                              <div className="text-mist-100 font-medium truncate" style={{ fontSize: '0.7rem' }}>
                                {d.name}
                              </div>
                              <div className="flex items-baseline justify-between gap-1 mt-0.5">
                                <span className="num text-mist-200 truncate" style={{ fontSize: '0.66rem' }}>
                                  {fmtTrM2(d.median)}
                                </span>
                                <span className="num font-semibold shrink-0" style={{ fontSize: '0.66rem', color: dtone.badge }}>
                                  {d.delta_pct !== null ? fmtDeltaPct(d.delta_pct) : `${d.n_total}t`}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="my-auto py-0.5">
                        {rect.h >= 12 && (
                          <div
                            className="num font-semibold text-gold-300 truncate"
                            style={{ fontSize: isMedium ? '0.76rem' : '0.66rem' }}
                          >
                            {fmtTrM2(prov.median)}
                          </div>
                        )}
                        {!isMedium && prov.delta_pct !== null && rect.h >= 16 && (
                          <div className="num font-semibold" style={{ fontSize: '0.64rem', color: tone.badge }}>
                            {fmtDeltaPct(prov.delta_pct)}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Chân ô */}
                    {(isLarge || (isMedium && rect.h >= 19)) && (
                      <div className="flex items-center justify-between gap-1 text-mist-300/90 num" style={{ fontSize: '10.5px' }}>
                        <span className="truncate">{fmtTrM2(prov.median)}</span>
                        <span className="shrink-0 text-mist-400">{prov.n_total.toLocaleString('vi-VN')} tin</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Tooltip nổi khi rê chuột qua ô Treemap */}
            {hovered && (
              <div
                className="pointer-events-none absolute bottom-3 left-3 z-30 rounded-xl px-3.5 py-2.5 border border-gold-400/35 shadow-2xl backdrop-blur-md max-w-[300px]"
                style={{ background: 'rgba(8, 15, 12, 0.94)' }}
              >
                <div className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-small)' }}>
                  {hovered.title}
                </div>
                <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-0.5 num" style={{ fontSize: 'var(--fs-micro)' }}>
                  <span className="text-mist-400">Trung vị:</span>
                  <span className="text-gold-400 font-semibold text-right">{fmtTrM2(hovered.median)}</span>
                  <span className="text-mist-400">Biên độ P25–P75:</span>
                  <span className="text-mist-200 text-right">{fmtTrM2(hovered.p25)} – {fmtTrM2(hovered.p75)}</span>
                  <span className="text-mist-400">Biến động kỳ:</span>
                  <span
                    className={`font-semibold text-right ${
                      hovered.delta === null
                        ? 'text-mist-400'
                        : hovered.delta >= 0
                          ? 'text-jade-400'
                          : 'text-clay-400'
                    }`}
                  >
                    {hovered.delta !== null ? fmtDeltaPct(hovered.delta) : 'chưa đủ mẫu (<3 tin/kỳ)'}
                  </span>
                  <span className="text-mist-400">Số tin thật:</span>
                  <span className="text-mist-300 text-right">
                    {hovered.n.toLocaleString('vi-VN')} ({hovered.nRecent} mới / {hovered.nPrev} cũ)
                  </span>
                </div>
                {landGroup === 'all' && hovered.byGroup && hovered.byGroup.length > 0 && (
                  <div className="mt-2 pt-1.5 border-t border-white/10 space-y-1">
                    <div className="text-mist-400 text-[10px] uppercase tracking-wider">Chi tiết theo loại đất</div>
                    {hovered.byGroup.map((bg) => (
                      <div key={bg.key} className="flex items-center justify-between gap-2 text-[11px] num">
                        <span className="text-mist-200 truncate">{bg.short} ({bg.share_pct}%)</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <span className="text-gold-300 font-semibold">{fmtTrM2(bg.median)}</span>
                          <span
                            className={
                              bg.delta_pct === null
                                ? 'text-mist-500'
                                : bg.delta_pct >= 0
                                  ? 'text-jade-400 font-semibold'
                                  : 'text-clay-400 font-semibold'
                            }
                          >
                            {bg.delta_pct !== null ? fmtDeltaPct(bg.delta_pct) : '—'}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="text-gold-400/90 mt-1.5" style={{ fontSize: '10.5px' }}>
                  Bấm để xem biểu đồ biên độ 3 đường &amp; chi tiết quận/huyện →
                </div>
              </div>
            )}
          </div>
          </>
        )}
      </div>

      {/* 4 thẻ Chỉ số cốt lõi kèm Sparkline mini (đúng cấu trúc Kalodata) */}
      {sum && (
        <div className="pt-1">
          <div className="flex items-center justify-between mb-2">
            <span className="label-xs">Chỉ số cốt lõi toàn quốc</span>
            <span className="text-mist-500" style={{ fontSize: '11px' }}>
              Dữ liệu thật từ {data?.date_from} đến {data?.date_to}
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {/* Card 1: Trung vị toàn quốc */}
            <div className="panel-flat p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="label-xs">Trung vị toàn quốc</div>
                <div className="num font-display font-extrabold text-gold-400 mt-1" style={{ fontSize: '1.22rem' }}>
                  {fmtTrM2(sum.national_median)}
                </div>
                <div className="mt-1 inline-flex items-center gap-1 num" style={{ fontSize: 'var(--fs-micro)' }}>
                  {sum.national_delta_pct !== null ? (
                    <span className={`chip !py-0 !px-1.5 ${sum.national_delta_pct >= 0 ? 'chip-jade' : 'chip-clay'}`}>
                      {sum.national_delta_pct >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                      {fmtDeltaPct(sum.national_delta_pct)}
                    </span>
                  ) : (
                    <span className="text-mist-400">đang tích lũy kỳ</span>
                  )}
                </div>
              </div>
              <MiniSparkline points={sum.spark_price} color="#E8B44A" id="spark-nat-price" />
            </div>

            {/* Card 2: Quy mô tin rao */}
            <div className="panel-flat p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="label-xs">Tin rao bán thật</div>
                <div className="num font-display font-extrabold text-mist-50 mt-1" style={{ fontSize: '1.22rem' }}>
                  {sum.total_listings.toLocaleString('vi-VN')}
                </div>
                <div className="text-mist-400 mt-1 num" style={{ fontSize: 'var(--fs-micro)' }}>
                  {sum.recent_listings.toLocaleString('vi-VN')} tin kỳ gần đây
                </div>
              </div>
              <MiniSparkline points={sum.spark_volume} color="#3DDC97" id="spark-nat-vol" />
            </div>

            {/* Card 3: Độ rộng thị trường */}
            <div className="panel-flat p-3.5 flex flex-col justify-between">
              <div className="label-xs">Độ rộng thị trường</div>
              <div className="flex items-baseline gap-2 mt-1 num">
                <span className="font-display font-extrabold text-jade-400" style={{ fontSize: '1.15rem' }}>
                  {sum.up_count} tăng
                </span>
                <span className="text-mist-500">·</span>
                <span className="font-display font-extrabold text-clay-400" style={{ fontSize: '1.15rem' }}>
                  {sum.down_count} giảm
                </span>
              </div>
              <div className="mt-2 h-2 w-full rounded-full overflow-hidden flex bg-white/[0.06]">
                <div
                  style={{ width: `${(sum.up_count / Math.max(1, sum.provinces_total)) * 100}%` }}
                  className="bg-jade-400"
                  title={`${sum.up_count} tỉnh tăng`}
                />
                <div
                  style={{ width: `${(sum.down_count / Math.max(1, sum.provinces_total)) * 100}%` }}
                  className="bg-clay-400"
                  title={`${sum.down_count} tỉnh giảm`}
                />
              </div>
              <div className="text-mist-400 mt-1" style={{ fontSize: '11px' }}>
                {sum.flat_count} đi ngang · {sum.insufficient_count} ít mẫu
              </div>
            </div>

            {/* Card 4: Biên độ phân hoá */}
            <div className="panel-flat p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="label-xs">Biên độ phân hoá</div>
                <div className="num font-display font-extrabold text-mist-50 mt-1" style={{ fontSize: '1.22rem' }}>
                  {sum.spread_ratio ? `${sum.spread_ratio.toFixed(1).replace('.', ',')}×` : '—'}
                </div>
                <div className="text-mist-400 mt-1 num whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>
                  {(sum.national_p25 / 1e6).toFixed(1).replace('.', ',')} – {(sum.national_p75 / 1e6).toFixed(1).replace('.', ',')} tr/m²
                </div>
              </div>
              <MiniSparkline points={sum.spark_spread} color="#B8A3D1" id="spark-nat-spread" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
