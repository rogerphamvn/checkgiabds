import { useEffect, useMemo, useState } from 'react';
import { authHeaders } from '../lib/session';
import { useTheme } from '../lib/theme';
import {
  ArrowUpDown,
  Building2,
  ChevronRight,
  Landmark,
  Layers,
  Loader2,
  MapPin,
  Search,
} from 'lucide-react';

export type LandOverviewRow = {
  province: string;
  short_name: string;
  area_name: string;
  parent_name: string;
  n_rows: number;
  n_2026: number;
  pct_2026: number;
  min_price: number;
  p10: number;
  p25: number;
  median_price: number;
  p75: number;
  p90: number;
  max_price: number;
  top_road: string;
};

type LandGroupOverview = {
  key: string;
  label: string;
  short: string;
  n_rows: number;
  n_2026: number;
  share_pct: number;
  min_price: number;
  p25: number;
  median_price: number;
  p75: number;
  max_price: number;
  top_road: string;
};

type OverviewResp = {
  ok: boolean;
  land_group: string;
  period: string;
  selected_province: string;
  updated_at: string;
  summary: {
    total_rows: number;
    total_2026: number;
    pct_2026: number;
    provinces_count: number;
    provinces_with_full_2026: number;
    min_price: number;
    p10: number;
    p25: number;
    median_price: number;
    p75: number;
    p90: number;
    max_price: number;
    top_road: string;
    by_group?: LandGroupOverview[];
  };
  provinces: LandOverviewRow[];
  areas: LandOverviewRow[];
};

type Props = {
  selectedProvince: string;
  period: 'all' | '2026' | '2020-2025';
  onPeriodChange: (p: 'all' | '2026' | '2020-2025') => void;
  onSelectProvince: (province: string) => void;
  onSelectArea: (province: string, areaName: string) => void;
  onSelectLandGroup?: (group: string) => void;
};

const GROUPS = [
  { key: 'all', label: 'Tất cả loại đất' },
  { key: 'o', label: 'Đất ở (ODT/ONT)' },
  { key: 'tmd', label: 'Thương mại (TMD)' },
  { key: 'skc', label: 'SXKD (SKC/SKS)' },
  { key: 'nn', label: 'Nông nghiệp (CLN/LUC)' },
];

const PERIODS: { key: 'all' | '2026' | '2020-2025'; label: string }[] = [
  { key: 'all', label: 'Mọi kỳ' },
  { key: '2026', label: 'Chỉ bản 2026' },
  { key: '2020-2025', label: '2020–2025' },
];

type Rect = { x: number; y: number; w: number; h: number };
type WeightedItem<T> = { item: T; weight: number };
type LaidOut<T> = { item: T; rect: Rect };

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

function fmtCompactPrice(v?: number | null): string {
  if (!v || !Number.isFinite(v)) return '—';
  if (v >= 1e8) return `${(v / 1e6).toFixed(0)} tr/m²`;
  if (v >= 1e7) return `${(v / 1e6).toFixed(1).replace('.', ',')} tr/m²`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2).replace('.', ',')} tr/m²`;
  if (v >= 1e3) return `${Math.round(v / 1e3).toLocaleString('vi-VN')}k/m²`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ/m²`;
}

function tierTone(median: number, maxMedian: number, isLight: boolean) {
  const ratio = maxMedian > 0 ? Math.log10(Math.max(median, 10000) / 10000) / Math.max(0.5, Math.log10(Math.max(maxMedian, 100000) / 10000)) : 0.4;
  if (isLight) {
    if (ratio >= 0.78) {
      return {
        bg: 'linear-gradient(145deg, #FEF5DD, #FBE6B4)',
        border: 'rgba(176, 121, 18, 0.38)',
        accent: '#8D5A04',
      };
    }
    if (ratio >= 0.56) {
      return {
        bg: 'linear-gradient(145deg, #E2F7EC, #C8EEDB)',
        border: 'rgba(11, 122, 75, 0.32)',
        accent: '#06623B',
      };
    }
    if (ratio >= 0.34) {
      return {
        bg: 'linear-gradient(145deg, #EEF9F4, #DAF0E6)',
        border: 'rgba(11, 122, 75, 0.22)',
        accent: '#0B7045',
      };
    }
    return {
      bg: 'linear-gradient(145deg, #F3F4F2, #E6E9E7)',
      border: 'rgba(15, 28, 22, 0.15)',
      accent: '#2D4339',
    };
  }
  if (ratio >= 0.78) {
    return {
      bg: 'linear-gradient(145deg, rgba(84, 62, 20, 0.92), rgba(48, 36, 13, 0.94))',
      border: 'rgba(232, 180, 74, 0.55)',
      accent: '#F6C967',
    };
  }
  if (ratio >= 0.56) {
    return {
      bg: 'linear-gradient(145deg, rgba(16, 68, 48, 0.92), rgba(11, 46, 33, 0.94))',
      border: 'rgba(61, 220, 151, 0.45)',
      accent: '#6BE8B2',
    };
  }
  if (ratio >= 0.34) {
    return {
      bg: 'linear-gradient(145deg, rgba(15, 49, 41, 0.90), rgba(11, 35, 30, 0.92))',
      border: 'rgba(61, 220, 151, 0.25)',
      accent: '#3DDC97',
    };
  }
  return {
    bg: 'linear-gradient(145deg, rgba(22, 34, 31, 0.92), rgba(15, 24, 22, 0.94))',
    border: 'rgba(255, 255, 255, 0.12)',
    accent: '#A9BDB2',
  };
}

export default function StateLandOverview({
  selectedProvince,
  period,
  onPeriodChange,
  onSelectProvince,
  onSelectArea,
  onSelectLandGroup,
}: Props) {
  const { isLight } = useTheme();
  const [landGroup, setLandGroup] = useState('all');
  const [data, setData] = useState<OverviewResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [tableTab, setTableTab] = useState<'areas' | 'provinces'>('areas');
  const [sortBy, setSortBy] = useState<'median' | 'max' | 'rows' | 'min'>('median');
  const [hovered, setHovered] = useState<LandOverviewRow | null>(null);
  const [showAllRows, setShowAllRows] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const qs = new URLSearchParams({
      land_group: landGroup,
      period,
      province: selectedProvince || 'Thành phố Hồ Chí Minh',
      _v: '35',
    });
    fetch(`/api/land-prices/overview?${qs.toString()}`, { credentials: 'same-origin', headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: OverviewResp | null) => {
        if (alive && d?.ok) setData(d);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [landGroup, period, selectedProvince]);

  const provinces = data?.provinces || [];
  const areas = data?.areas || [];
  const sum = data?.summary;

  const maxProvMedian = useMemo(
    () => provinces.reduce((m, p) => Math.max(m, p.median_price), 1),
    [provinces],
  );

  const treemapProvs = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? provinces.filter((p) => p.province.toLowerCase().includes(q) || p.short_name.toLowerCase().includes(q))
      : provinces.slice(0, 24);
    return list;
  }, [provinces, query]);

  const layout = useMemo(() => {
    const weighted = treemapProvs.map((p) => ({
      item: p,
      weight: Math.max(2, Math.pow(Math.max(p.n_rows, 10), 0.44)),
    }));
    return squarify<LandOverviewRow>(weighted, { x: 0, y: 0, w: 100, h: 100 });
  }, [treemapProvs]);

  const tableRows = useMemo(() => {
    const src = tableTab === 'areas' && areas.length > 0 ? areas : provinces;
    const q = query.trim().toLowerCase();
    const filtered = q
      ? src.filter(
          (r) =>
            r.area_name.toLowerCase().includes(q) ||
            r.province.toLowerCase().includes(q) ||
            r.parent_name.toLowerCase().includes(q),
        )
      : src;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'max') return b.max_price - a.max_price;
      if (sortBy === 'rows') return b.n_rows - a.n_rows;
      if (sortBy === 'min') return a.median_price - b.median_price;
      return b.median_price - a.median_price;
    });
  }, [tableTab, areas, provinces, query, sortBy]);

  const visibleRows = showAllRows ? tableRows : tableRows.slice(0, 12);
  const selectedShort = (selectedProvince || '').replace(/^(Thành phố|Tỉnh|TP\.?)\s+/i, '').trim() || 'Toàn quốc';

  return (
    <div className="space-y-4">
      {/* BẢN ĐỒ NHIỆT KHUNG GIÁ ĐẤT NHÀ NƯỚC 34 TỈNH/THÀNH */}
      <div className="panel p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-gold-400">
              <Landmark className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span className="label-xs">Chỉ số giá tổng quan · Bảng giá đất công bố 34/34 tỉnh</span>
            </div>
            <h2 className="font-display font-bold text-mist-50 mt-1" style={{ fontSize: 'var(--fs-heading)' }}>
              Mặt bằng Bảng giá đất công bố theo khu vực
            </h2>
            <p className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
              Tính chuẩn xác Trung vị VT1 &amp; biên độ P10–P90 trên 100% kho văn bản thật · Bấm tỉnh hoặc khu vực để đào sâu xuống từng tuyến đường
            </p>
          </div>

          <div className="inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08]">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => onPeriodChange(p.key)}
                className={`px-2.5 py-1 rounded-[10px] text-xs font-medium transition ${
                  period === p.key
                    ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                    : 'text-mist-400 hover:text-mist-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Bộ lọc nhóm đất & tìm nhanh */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {GROUPS.map((g) => (
              <button
                key={g.key}
                type="button"
                onClick={() => {
                  setLandGroup(g.key);
                  onSelectLandGroup?.(g.key);
                }}
                className={`chip ${landGroup === g.key ? 'chip-gold font-semibold' : ''}`}
                style={{ fontSize: 'var(--fs-micro)' }}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-mist-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              className="input w-full !py-1.5 !pl-8 text-xs"
              placeholder="Lọc tỉnh / phường / quận…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        {/* Khi đang chọn "Tất cả loại đất": hiện 4 thẻ phân tách cụ thể Đất ở / TMD / SXKD / Nông nghiệp */}
        {landGroup === 'all' && sum?.by_group && sum.by_group.length > 0 && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="label-xs text-gold-300/90">
                Mặt bằng bảng giá đất công bố theo từng loại đất cụ thể (bấm thẻ để lọc)
              </span>
              <span className="text-mist-500" style={{ fontSize: '11px' }}>
                Đất ở · Thương mại (TMD) · SXKD (SKC/SKS) · Nông nghiệp
              </span>
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {sum.by_group.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setLandGroup(g.key);
                    onSelectLandGroup?.(g.key);
                  }}
                  className="panel-flat p-3 text-left transition hover:bg-white/[0.06] hover:border-gold-400/35"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-mist-100 font-semibold truncate" style={{ fontSize: 'var(--fs-small)' }}>
                      {g.label}
                    </span>
                    <span className="num text-mist-400 text-[11px] shrink-0">{g.share_pct}%</span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="num font-display font-extrabold text-gold-400" style={{ fontSize: '1.08rem' }}>
                      {fmtCompactPrice(g.median_price)}
                    </span>
                    <span className="num text-jade-400 text-[11px] font-semibold">
                      Trần {fmtCompactPrice(g.max_price)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-1 text-mist-400 num" style={{ fontSize: '11px' }}>
                    <span className="truncate">P25–P75: {fmtCompactPrice(g.p25)} – {fmtCompactPrice(g.p75)}</span>
                    <span className="shrink-0">{g.n_rows.toLocaleString('vi-VN')}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Treemap 34 tỉnh/thành */}
        <div className="relative">
          {loading && !provinces.length ? (
            <div className="h-[310px] rounded-2xl bg-white/[0.02] border border-white/[0.07] flex items-center justify-center gap-2 text-mist-400">
              <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang tải chỉ số bảng giá đất công bố toàn quốc…
            </div>
          ) : (
            <div
              className="relative w-full rounded-2xl overflow-hidden bg-black/25 border border-white/[0.08]"
              style={{ height: 'clamp(280px, 38vw, 370px)' }}
              onMouseLeave={() => setHovered(null)}
            >
              {layout.map(({ item, rect }) => {
                const tone = tierTone(item.median_price, maxProvMedian, isLight);
                const isSel = item.province === selectedProvince;
                const big = rect.w >= 14 && rect.h >= 18;
                const med = rect.w >= 9 && rect.h >= 12;
                return (
                  <button
                    key={item.province}
                    type="button"
                    onClick={() => {
                      onSelectProvince(item.province);
                      setTableTab('areas');
                      setShowAllRows(false);
                    }}
                    onMouseEnter={() => setHovered(item)}
                    className="absolute text-left p-2 transition-all duration-150 overflow-hidden group focus:outline-none"
                    style={{
                      left: `${rect.x}%`,
                      top: `${rect.y}%`,
                      width: `${rect.w}%`,
                      height: `${rect.h}%`,
                      padding: '2px',
                    }}
                  >
                    <div
                      className="w-full h-full rounded-xl p-2 flex flex-col justify-between transition-all duration-150 group-hover:brightness-[1.03]"
                      style={{
                        background: tone.bg,
                        border: isSel ? (isLight ? '2px solid #B07912' : '1.5px solid #F6C967') : `1px solid ${tone.border}`,
                        boxShadow: isSel
                          ? isLight
                            ? '0 4px 14px rgba(176, 121, 18, 0.22)'
                            : '0 0 0 1px rgba(246,201,103,0.35), inset 0 0 18px rgba(246,201,103,0.14)'
                          : 'none',
                      }}
                    >
                      <div className="flex items-start justify-between gap-1 min-w-0">
                        <span className="font-semibold text-mist-50 truncate leading-tight" style={{ fontSize: big ? '13px' : '11px' }}>
                          {item.short_name}
                        </span>
                        {item.n_2026 >= 100 && big && (
                          <span
                            className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold shrink-0 border"
                            style={{
                              background: isLight ? 'rgba(11, 122, 75, 0.12)' : 'rgba(61, 220, 151, 0.20)',
                              borderColor: isLight ? 'rgba(11, 122, 75, 0.28)' : 'rgba(61, 220, 151, 0.25)',
                              color: isLight ? '#06623B' : '#6BE8B2',
                            }}
                          >
                            2026
                          </span>
                        )}
                      </div>

                      {med && (
                        <div className="min-w-0">
                          <div className="num font-display font-extrabold leading-tight truncate" style={{ color: tone.accent, fontSize: big ? '15px' : '12px' }}>
                            {fmtCompactPrice(item.median_price)}
                          </div>
                          {big && (
                            <div
                              className="flex items-center justify-between gap-1 mt-0.5 text-[10px] num truncate"
                              style={{ color: isLight ? '#465D52' : 'rgba(210, 226, 218, 0.82)' }}
                            >
                              <span>Trần {fmtCompactPrice(item.max_price)}</span>
                              <span>{item.n_rows.toLocaleString('vi-VN')}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}

              {/* Hover Tooltip */}
              {hovered && (
                <div className="pointer-events-none hidden sm:block absolute bottom-3 left-3 z-20 w-[290px] rounded-2xl bg-[#0B1411]/95 backdrop-blur-md border border-gold-400/35 p-3 shadow-2xl space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-display font-bold text-mist-50 text-sm truncate">{hovered.province}</div>
                    {hovered.n_2026 >= 100 && <span className="chip chip-jade !py-0 !px-1.5 text-[10px]">Bản 2026</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-xs">
                    <span className="text-mist-400">Trung vị VT1:</span>
                    <span className="num text-gold-400 font-bold text-right">{fmtCompactPrice(hovered.median_price)}</span>
                    <span className="text-mist-400">Phổ biến P25–P75:</span>
                    <span className="num text-mist-100 text-right">{fmtCompactPrice(hovered.p25)} – {fmtCompactPrice(hovered.p75)}</span>
                    <span className="text-mist-400">Biên độ P10–P90:</span>
                    <span className="num text-mist-200 text-right">{fmtCompactPrice(hovered.p10)} – {fmtCompactPrice(hovered.p90)}</span>
                    <span className="text-mist-400">Trần VT1 cao nhất:</span>
                    <span className="num text-jade-400 font-semibold text-right">{fmtCompactPrice(hovered.max_price)}</span>
                    <span className="text-mist-400">Số đoạn đường:</span>
                    <span className="num text-mist-100 text-right">
                      {hovered.n_rows.toLocaleString('vi-VN')} ({hovered.n_2026.toLocaleString('vi-VN')} bản 2026)
                    </span>
                  </div>
                  <div className="text-[11px] text-gold-300/90 pt-1 border-t border-white/10">
                    Bấm để xem chỉ số từng phường/xã/quận của {hovered.short_name} →
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 4 THẺ CHỈ SỐ CỐT LÕI BẢNG GIÁ NHÀ NƯỚC TOÀN QUỐC */}
        {sum && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="panel-flat p-3.5">
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Trung vị VT1 toàn quốc</div>
              <div className="num font-display font-extrabold text-gold-400 mt-1" style={{ fontSize: 'clamp(1.15rem, 2vw, 1.45rem)' }}>
                {fmtCompactPrice(sum.median_price)}
              </div>
              <div className="text-mist-400 mt-0.5 num" style={{ fontSize: '11px' }}>
                P25–P75: {fmtCompactPrice(sum.p25)} – {fmtCompactPrice(sum.p75)}
              </div>
            </div>

            <div className="panel-flat p-3.5">
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Đoạn đường quy định</div>
              <div className="num font-display font-extrabold text-mist-50 mt-1" style={{ fontSize: 'clamp(1.15rem, 2vw, 1.45rem)' }}>
                {sum.total_rows.toLocaleString('vi-VN')}
              </div>
              <div className="text-jade-400 mt-0.5 num" style={{ fontSize: '11px' }}>
                {sum.total_2026.toLocaleString('vi-VN')} dòng 2026 ({sum.pct_2026}%)
              </div>
            </div>

            <div className="panel-flat p-3.5">
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Trần giá VT1 cao nhất</div>
              <div className="num font-display font-extrabold text-jade-400 mt-1" style={{ fontSize: 'clamp(1.15rem, 2vw, 1.45rem)' }}>
                {fmtCompactPrice(sum.max_price)}
              </div>
              <div className="text-mist-400 mt-0.5 truncate" style={{ fontSize: '11px' }} title={sum.top_road}>
                {sum.top_road || 'Khu trung tâm lõi'}
              </div>
            </div>

            <div className="panel-flat p-3.5">
              <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Biên độ phân hóa P10–P90</div>
              <div className="num font-display font-extrabold text-mist-50 mt-1" style={{ fontSize: 'clamp(1.05rem, 1.8vw, 1.35rem)' }}>
                {fmtCompactPrice(sum.p10)} – {fmtCompactPrice(sum.p90)}
              </div>
              <div className="text-mist-400 mt-0.5" style={{ fontSize: '11px' }}>
                Phủ {sum.provinces_count}/34 tỉnh · {sum.provinces_with_full_2026} tỉnh đủ bộ 2026
              </div>
            </div>
          </div>
        )}
      </div>

      {/* BẢNG XẾP HẠNG & ĐÀO SÂU CHỈ SỐ KHU VỰC (GIỐNG HÌNH 3: TỈNH -> PHƯỜNG/XÃ/QUẬN -> ĐƯỜNG) */}
      <div className="panel p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setTableTab('areas');
                setShowAllRows(false);
              }}
              className={`chip ${tableTab === 'areas' ? 'chip-gold font-semibold' : ''}`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Khu vực tại {selectedShort} ({areas.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setTableTab('provinces');
                setShowAllRows(false);
              }}
              className={`chip ${tableTab === 'provinces' ? 'chip-gold font-semibold' : ''}`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Toàn quốc 34 tỉnh/thành ({provinces.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['median', 'Trung vị cao'],
                ['max', 'Trần VT1 cao'],
                ['rows', 'Nhiều đoạn'],
                ['min', 'Giá thấp'],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSortBy(k)}
                className={`chip !py-1 !px-2 text-[11px] ${sortBy === k ? 'chip-gold' : ''}`}
              >
                <ArrowUpDown className="w-3 h-3" /> {lbl}
              </button>
            ))}
          </div>
        </div>

        <p className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
          {tableTab === 'areas'
            ? `Bấm vào bất kỳ Phường/Xã/Quận nào tại ${selectedShort} để lọc ngay bảng chi tiết từng tuyến đường bên dưới.`
            : 'Bấm vào bất kỳ Tỉnh/Thành nào để xem chỉ số chi tiết các Phường/Xã/Quận trực thuộc và tra tuyến đường.'}
        </p>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
            <thead>
              <tr className="text-mist-400 text-left border-b border-white/10">
                <th className="py-2 pr-2 w-8">#</th>
                <th className="py-2 pr-3">{tableTab === 'areas' ? 'Phường / Xã / Quận' : 'Tỉnh / Thành phố'}</th>
                <th className="py-2 pr-3 text-right">Trung vị VT1</th>
                <th className="py-2 pr-3 text-right">Biên độ (P10–P90)</th>
                <th className="py-2 pr-3 text-right">Phổ biến (P25–P75)</th>
                <th className="py-2 pr-3 text-right">Trần VT1</th>
                <th className="py-2 text-right">Số đoạn / 2026</th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((r, i) => {
                const isSelectedProv = tableTab === 'provinces' && r.province === selectedProvince;
                return (
                  <tr
                    key={`${r.province}-${r.area_name}-${i}`}
                    onClick={() => {
                      if (tableTab === 'provinces') {
                        onSelectProvince(r.province);
                        setTableTab('areas');
                        setShowAllRows(false);
                      } else {
                        onSelectArea(r.province, r.area_name);
                      }
                    }}
                    className={`border-t border-white/[0.06] cursor-pointer transition-colors hover:bg-white/[0.04] ${
                      isSelectedProv ? 'bg-gold-500/[0.08]' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-2 text-mist-500 num">{i + 1}</td>
                    <td className="py-2.5 pr-3">
                      <div className="text-mist-50 font-semibold flex items-center gap-1.5">
                        <span>{tableTab === 'provinces' ? r.short_name : r.area_name}</span>
                        {r.n_2026 > 0 && (
                          <span className="chip chip-jade !py-0 !px-1.5 text-[10px]">
                            {r.pct_2026 >= 95 ? '2026' : `${r.pct_2026}% 2026`}
                          </span>
                        )}
                      </div>
                      <div className="text-mist-400 text-[11px] truncate max-w-[280px]">
                        {tableTab === 'areas' ? r.parent_name || r.short_name : r.top_road || r.province}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right num font-bold text-gold-400 whitespace-nowrap">
                      {fmtCompactPrice(r.median_price)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-mist-300 whitespace-nowrap">
                      {fmtCompactPrice(r.p10)} – {fmtCompactPrice(r.p90)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-mist-200 whitespace-nowrap">
                      {fmtCompactPrice(r.p25)} – {fmtCompactPrice(r.p75)}
                    </td>
                    <td className="py-2.5 pr-3 text-right num text-jade-400 font-semibold whitespace-nowrap">
                      {fmtCompactPrice(r.max_price)}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <span className="num text-mist-100">{r.n_rows.toLocaleString('vi-VN')}</span>
                      <ChevronRight className="w-3.5 h-3.5 text-mist-500 inline ml-1.5" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden space-y-2">
          {visibleRows.map((r, i) => (
            <button
              key={`m-${r.province}-${r.area_name}-${i}`}
              type="button"
              onClick={() => {
                if (tableTab === 'provinces') {
                  onSelectProvince(r.province);
                  setTableTab('areas');
                  setShowAllRows(false);
                } else {
                  onSelectArea(r.province, r.area_name);
                }
              }}
              className="w-full text-left panel-flat p-3 space-y-1.5 hover:bg-white/[0.04]"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-mist-50 font-semibold text-sm truncate">
                    {i + 1}. {tableTab === 'provinces' ? r.short_name : r.area_name}
                  </div>
                  <div className="text-mist-400 text-[11px] truncate">
                    {r.n_rows.toLocaleString('vi-VN')} đoạn · {r.n_2026 > 0 ? `${r.pct_2026}% bản 2026` : '2020–2025'}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="num font-bold text-gold-400 text-sm">{fmtCompactPrice(r.median_price)}</div>
                  <div className="num text-jade-400 text-[11px]">Trần {fmtCompactPrice(r.max_price)}</div>
                </div>
              </div>
              <div className="flex items-center justify-between text-[11px] text-mist-300 num pt-1 border-t border-white/[0.06]">
                <span>P25–P75: {fmtCompactPrice(r.p25)} – {fmtCompactPrice(r.p75)}</span>
                <ChevronRight className="w-3.5 h-3.5 text-mist-500" />
              </div>
            </button>
          ))}
        </div>

        {tableRows.length > 12 && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllRows((v) => !v)}
              className="btn btn-ghost !min-h-[34px] text-xs px-4"
            >
              <Layers className="w-3.5 h-3.5" />
              {showAllRows ? 'Thu gọn danh sách' : `Xem toàn bộ ${tableRows.length} khu vực`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
