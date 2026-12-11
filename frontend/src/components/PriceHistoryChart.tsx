import { useEffect, useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Info, Loader2, Minus, TrendingUp } from 'lucide-react';
import {
  fetchPriceHistory,
  fmtDeltaPct,
  fmtTrAxis,
  fmtTrM2,
  type PriceHistoryData,
} from '../lib/analytics';

type Props = {
  province?: string;
  district?: string;
  ward?: string;
  road?: string;
  initialLandGroup?: string;
  title?: string;
  compact?: boolean;
  onDistrictClear?: () => void;
  onLandGroupChange?: (group: string) => void;
};

const GROUPS = [
  { key: 'all', label: 'Tất cả' },
  { key: 'o', label: 'Đất ở' },
  { key: 'nn', label: 'Nông nghiệp' },
  { key: 'nha', label: 'Nhà phố' },
  { key: 'can_ho', label: 'Căn hộ' },
];

const BUCKETS: { key: 'week' | 'day' | 'month'; label: string }[] = [
  { key: 'week', label: 'Chu kỳ 5 ngày' },
  { key: 'day', label: 'Theo ngày' },
  { key: 'month', label: 'Theo tháng' },
];

export default function PriceHistoryChart({
  province = '',
  district = '',
  ward = '',
  road = '',
  initialLandGroup = 'all',
  title,
  compact = false,
  onDistrictClear,
  onLandGroupChange,
}: Props) {
  const [landGroup, setLandGroup] = useState(initialLandGroup);
  const [bucket, setBucket] = useState<'week' | 'day' | 'month'>('week');
  const [data, setData] = useState<PriceHistoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setLandGroup(initialLandGroup || 'all');
  }, [initialLandGroup]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setHoverIdx(null);
    fetchPriceHistory({ province, district, ward, road, landGroup, bucket })
      .then((res) => {
        if (alive) setData(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [province, district, ward, road, landGroup, bucket]);

  const points = data?.points || [];
  const summary = data?.summary;

  // Cấu hình hệ toạ độ SVG responsive
  const W = 760;
  const H = compact ? 255 : 295;
  const PAD = { top: 22, right: 20, bottom: 34, left: 54 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  const geometry = useMemo(() => {
    if (!points.length) return null;
    const rawMax = Math.max(...points.map((p) => Math.max(p.p90, p.median, p.p10)), 1);
    // Làm tròn trần trục Y đẹp theo bậc 10
    const rawTr = rawMax / 1_000_000;
    const stepTr =
      rawTr > 400 ? 100 : rawTr > 200 ? 50 : rawTr > 80 ? 20 : rawTr > 30 ? 10 : rawTr > 10 ? 5 : rawTr > 3 ? 1 : 0.5;
    const yMaxTr = Math.ceil((rawTr * 1.08) / stepTr) * stepTr;
    const yMax = Math.max(yMaxTr * 1_000_000, rawMax * 1.08);
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMax * t);

    const xOf = (i: number) =>
      points.length === 1 ? PAD.left + plotW / 2 : PAD.left + (i / (points.length - 1)) * plotW;
    const yOf = (v: number) => PAD.top + plotH - (Math.max(0, v) / yMax) * plotH;

    const toPath = (vals: number[]) =>
      vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');

    const highPath = toPath(points.map((p) => p.p90));
    const medPath = toPath(points.map((p) => p.median));
    const lowPath = toPath(points.map((p) => p.p10));

    // Vùng biên độ dao động giữa P10 và P90
    const bandPath =
      points.length >= 2
        ? [
            ...points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(p.p90).toFixed(1)}`),
            ...points
              .slice()
              .reverse()
              .map((p, r) => {
                const i = points.length - 1 - r;
                return `L ${xOf(i).toFixed(1)} ${yOf(p.p10).toFixed(1)}`;
              }),
            'Z',
          ].join(' ')
        : '';

    return { yMax, ticks, xOf, yOf, highPath, medPath, lowPath, bandPath };
  }, [points, plotW, plotH, PAD.left, PAD.top]);

  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const changePct = summary?.change_pct ?? null;
  const vsPeakPct = summary?.vs_peak_pct ?? null;
  const isAtPeak = vsPeakPct !== null && Math.abs(vsPeakPct) < 0.3;

  return (
    <div className="panel p-4 sm:p-5 space-y-4">
      {/* Header + Bộ lọc nhóm đất & chu kỳ */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-mist-400">
            <TrendingUp className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
            <span className="label-xs">Biến động &amp; biên độ dao động giá theo thời gian</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-1">
            <h3
              className="font-display font-bold text-mist-50 truncate"
              style={{ fontSize: 'var(--fs-heading)' }}
            >
              {title || `Lịch sử giá · ${data?.scope || province || 'Toàn quốc'}`}
            </h3>
            {district && onDistrictClear && (
              <button
                type="button"
                onClick={onDistrictClear}
                className="chip chip-gold !py-0.5 !px-2"
                title="Quay lại xem toàn tỉnh"
              >
                {district} ×
              </button>
            )}
            {data?.scope_fallback && (
              <span className="chip !py-0.5 !px-2 text-mist-300" title="Quận/huyện này chưa đủ 6 tin để dựng đường lịch sử">
                tham chiếu toàn tỉnh
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08]">
            {BUCKETS.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setBucket(b.key)}
                className={`px-2.5 py-1 rounded-[10px] text-xs font-medium transition-[background-color,color] duration-150 ${
                  bucket === b.key
                    ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                    : 'text-mist-400 hover:text-mist-100'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Bộ lọc nhóm đất */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {GROUPS.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => {
                setLandGroup(g.key);
                onLandGroupChange?.(g.key);
              }}
              className={`chip ${landGroup === g.key ? 'chip-gold' : ''}`}
            >
              {g.label}
            </button>
          ))}
        </div>
        {data && data.total_listings > 0 && (
          <span className="text-mist-400 num" style={{ fontSize: 'var(--fs-micro)' }}>
            {data.total_listings.toLocaleString('vi-VN')} tin thật · {data.date_from} → {data.date_to}
          </span>
        )}
      </div>

      {/* 3 thẻ KPI chuẩn Batdongsan (Mobile: Giá phổ biến chiếm trọn hàng đầu, 2 thẻ % nằm song song dưới) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        <div className="panel-flat p-3 sm:p-4 col-span-2 sm:col-span-1">
          <div className="num font-display font-extrabold text-mist-50 tracking-tight" style={{ fontSize: 'clamp(1.25rem, 2.2vw, 1.65rem)' }}>
            {loading ? '—' : fmtTrM2(summary?.latest_median)}
          </div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
            Giá bán phổ biến nhất {summary?.latest_label ? `(${summary.latest_label})` : ''}
            {summary?.latest_n ? ` · ${summary.latest_n.toLocaleString('vi-VN')} tin` : ''}
          </div>
        </div>

        <div className="panel-flat p-3.5 sm:p-4">
          <div className="flex items-center gap-2">
            {changePct !== null && changePct > 0.2 ? (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-jade-500/20 text-jade-400 shrink-0">
                <ArrowUpRight className="w-4 h-4" />
              </span>
            ) : changePct !== null && changePct < -0.2 ? (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-clay-400/20 text-clay-400 shrink-0">
                <ArrowDownRight className="w-4 h-4" />
              </span>
            ) : (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white/[0.07] text-mist-400 shrink-0">
                <Minus className="w-3.5 h-3.5" />
              </span>
            )}
            <span
              className={`num font-display font-extrabold tracking-tight ${
                changePct === null
                  ? 'text-mist-400'
                  : changePct > 0.2
                    ? 'text-jade-400'
                    : changePct < -0.2
                      ? 'text-clay-400'
                      : 'text-mist-100'
              }`}
              style={{ fontSize: 'clamp(1.25rem, 2.2vw, 1.65rem)' }}
            >
              {loading ? '—' : fmtDeltaPct(changePct)}
            </span>
          </div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
            {changePct === null
              ? 'Chưa đủ 2 mốc có ≥ 3 tin để tính % biến động'
              : `Giá bán ${changePct >= 0 ? 'đã tăng' : 'đã giảm'} trong kỳ ${summary?.change_from_label} – ${summary?.change_to_label}`}
            {summary?.sample_shift && summary.earliest_n ? (
              <span className="block text-gold-400/85 mt-0.5" style={{ fontSize: '10.5px' }}>
                Lưu ý: quy mô mẫu đổi mạnh ({summary.earliest_n} → {summary.latest_n} tin do bổ sung thêm khu vực/nguồn)
              </span>
            ) : null}
          </div>
        </div>

        <div className="panel-flat p-3.5 sm:p-4">
          <div className="flex items-center gap-2">
            {vsPeakPct !== null && !isAtPeak ? (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-clay-400/20 text-clay-400 shrink-0">
                <ArrowDownRight className="w-4 h-4" />
              </span>
            ) : (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-gold-500/20 text-gold-400 shrink-0">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
            )}
            <span
              className={`num font-display font-extrabold tracking-tight ${
                vsPeakPct === null ? 'text-mist-400' : isAtPeak ? 'text-gold-400' : 'text-clay-400'
              }`}
              style={{ fontSize: 'clamp(1.25rem, 2.2vw, 1.65rem)' }}
            >
              {loading ? '—' : vsPeakPct === null ? '—' : isAtPeak ? 'Đỉnh kỳ' : `${Math.abs(vsPeakPct).toFixed(1).replace('.', ',')}%`}
            </span>
          </div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
            {summary?.peak_median
              ? isAtPeak
                ? `Đang ở mức cao nhất (${fmtTrM2(summary.peak_median)}) kỳ ${summary.peak_label}`
                : `Thấp hơn đỉnh ${fmtTrM2(summary.peak_median)} vào ${summary.peak_label}`
              : 'Chưa có dữ liệu đỉnh'}
          </div>
        </div>
      </div>

      {/* Biểu đồ 3 đường (Cao nhất P90 · Phổ biến nhất Trung vị · Thấp nhất P10) */}
      <div className="relative rounded-2xl bg-black/25 border border-white/[0.07] p-3 sm:p-4">
        {loading ? (
          <div className="h-[240px] flex items-center justify-center gap-2 text-mist-400">
            <Loader2 className="w-4 h-4 animate-spin text-gold-400" />
            <span style={{ fontSize: 'var(--fs-small)' }}>Đang tổng hợp chuỗi lịch sử giá thật…</span>
          </div>
        ) : !geometry || points.length === 0 ? (
          <div className="h-[210px] flex flex-col items-center justify-center text-center px-4">
            <div className="text-mist-200 font-medium" style={{ fontSize: 'var(--fs-small)' }}>
              Chưa có đủ tin thật cho bộ lọc này
            </div>
            <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
              Thử chọn nhóm đất “Tất cả” hoặc mở rộng phạm vi toàn tỉnh để xem biểu đồ biến động.
            </div>
          </div>
        ) : (
          <div className="relative">
            <div className="flex items-center justify-between mb-1">
              <span className="text-mist-400 font-medium" style={{ fontSize: '11px' }}>tr/m² · chạm/rê để xem mốc</span>
              {points.length === 1 && (
                <span className="text-gold-400" style={{ fontSize: '11px' }}>
                  Hiện có 1 mốc thời gian
                </span>
              )}
            </div>

            {/* Thanh đọc số liệu ghim gọn cho Mobile (< 640px) khi chạm vào biểu đồ */}
            {activePoint && (
              <div className="sm:hidden mb-2 rounded-xl px-2.5 py-2 bg-black/50 border border-gold-400/30 grid grid-cols-3 gap-1.5 num text-[11px]">
                <div>
                  <div className="text-mist-400">Cao nhất</div>
                  <div className="text-[#D2C1E6] font-semibold">{fmtTrM2(activePoint.p90)}</div>
                </div>
                <div>
                  <div className="text-mist-400">Phổ biến ({activePoint.label})</div>
                  <div className="text-jade-400 font-bold">{fmtTrM2(activePoint.median)}</div>
                </div>
                <div>
                  <div className="text-mist-400">Thấp nhất</div>
                  <div className="text-gold-400 font-semibold">{fmtTrM2(activePoint.p10)}</div>
                </div>
              </div>
            )}

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-auto select-none overflow-visible"
              role="img"
              aria-label={`Biểu đồ biến động giá đất tại ${data?.scope || 'khu vực'}`}
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="dgd-band-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#B8A3D1" stopOpacity="0.14" />
                  <stop offset="55%" stopColor="#3DDC97" stopOpacity="0.06" />
                  <stop offset="100%" stopColor="#E8B44A" stopOpacity="0.09" />
                </linearGradient>
              </defs>

              {/* Lưới ngang & nhãn trục Y */}
              {geometry.ticks.map((val, idx) => {
                const y = geometry.yOf(val);
                return (
                  <g key={idx}>
                    <line
                      x1={PAD.left}
                      x2={W - PAD.right}
                      y1={y}
                      y2={y}
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray={idx === 0 ? undefined : '3 4'}
                    />
                    <text
                      x={PAD.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill="#95A49B"
                      fontSize="11"
                      fontFamily="var(--font-mono)"
                    >
                      {fmtTrAxis(val)}
                    </text>
                  </g>
                );
              })}

              {/* Dải biên độ P10–P90 */}
              {geometry.bandPath && <path d={geometry.bandPath} fill="url(#dgd-band-fill)" />}

              {/* Đường 1: Giá cao nhất (P90 — Tím oải hương) */}
              {points.length >= 2 && (
                <path
                  d={geometry.highPath}
                  fill="none"
                  stroke="#B8A3D1"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Đường 3: Giá thấp nhất (P10 — Vàng champagne) */}
              {points.length >= 2 && (
                <path
                  d={geometry.lowPath}
                  fill="none"
                  stroke="#E8B44A"
                  strokeWidth="1.9"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Đường 2: Giá phổ biến nhất (Trung vị — Ngọc bích, nhấn mạnh nhất) */}
              {points.length >= 2 && (
                <path
                  d={geometry.medPath}
                  fill="none"
                  stroke="#3DDC97"
                  strokeWidth="2.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Đường gióng dọc khi hover */}
              {hoverIdx !== null && points[hoverIdx] && (
                <line
                  x1={geometry.xOf(hoverIdx)}
                  x2={geometry.xOf(hoverIdx)}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke="rgba(232,180,74,0.45)"
                  strokeDasharray="3 3"
                />
              )}

              {/* Chấm điểm & vùng bắt chuột từng cột */}
              {points.map((p, i) => {
                const cx = geometry.xOf(i);
                const cyMed = geometry.yOf(p.median);
                const cyHi = geometry.yOf(p.p90);
                const cyLo = geometry.yOf(p.p10);
                const active = hoverIdx === i;
                const step = points.length > 10 ? 2 : 1;
                const showLabel = i % step === 0 || i === points.length - 1;
                const colW = points.length > 1 ? plotW / (points.length - 1) : plotW;

                return (
                  <g key={p.key}>
                    {active && (
                      <>
                        <circle cx={cx} cy={cyHi} r="4.5" fill="#B8A3D1" stroke="#0B130F" strokeWidth="2" />
                        <circle cx={cx} cy={cyLo} r="4.5" fill="#E8B44A" stroke="#0B130F" strokeWidth="2" />
                      </>
                    )}
                    <circle
                      cx={cx}
                      cy={cyMed}
                      r={active ? 6 : 4}
                      fill="#3DDC97"
                      stroke="#0B130F"
                      strokeWidth="2"
                    />
                    {showLabel && (
                      <text
                        x={cx}
                        y={H - 10}
                        textAnchor="middle"
                        fill={active ? '#F5F7F5' : '#95A49B'}
                        fontSize="11"
                        fontWeight={active ? 600 : 400}
                        fontFamily="var(--font-mono)"
                      >
                        {p.label}
                      </text>
                    )}
                    <rect
                      x={cx - colW / 2}
                      y={PAD.top}
                      width={colW}
                      height={plotH}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setHoverIdx(i)}
                      onTouchStart={() => setHoverIdx(i)}
                    />
                  </g>
                );
              })}
            </svg>

            {/* Floating Tooltip khi rê chuột (Desktop >= 640px) */}
            {activePoint && hoverIdx !== null && (
              <div
                className="hidden sm:block pointer-events-none absolute top-2 z-20 rounded-xl px-3.5 py-2.5 border border-gold-400/30 shadow-2xl backdrop-blur-md"
                style={{
                  background: 'rgba(10, 17, 14, 0.94)',
                  left: hoverIdx > points.length / 2 ? '12px' : undefined,
                  right: hoverIdx <= points.length / 2 ? '12px' : undefined,
                  minWidth: '215px',
                }}
              >
                <div className="flex items-center justify-between gap-3 pb-1.5 mb-1.5 border-b border-white/10">
                  <span className="font-semibold text-mist-50" style={{ fontSize: 'var(--fs-micro)' }}>
                    Mốc {activePoint.label}
                  </span>
                  <span className="num text-mist-400" style={{ fontSize: '11px' }}>
                    {activePoint.n.toLocaleString('vi-VN')} tin{activePoint.thin ? ' (ít mẫu)' : ''}
                  </span>
                </div>
                <div className="space-y-1 num" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-mist-300">
                      <span className="w-2.5 h-0.5 rounded bg-[#B8A3D1]" /> Cao nhất (P90)
                    </span>
                    <span className="text-[#D2C1E6] font-medium">{fmtTrM2(activePoint.p90)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-mist-100 font-medium">
                      <span className="w-2.5 h-2.5 rounded-full bg-jade-400" /> Phổ biến (Trung vị)
                    </span>
                    <span className="text-jade-400 font-bold">{fmtTrM2(activePoint.median)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="flex items-center gap-1.5 text-mist-300">
                      <span className="w-2.5 h-0.5 rounded bg-gold-400" /> Thấp nhất (P10)
                    </span>
                    <span className="text-gold-400 font-medium">{fmtTrM2(activePoint.p10)}</span>
                  </div>
                  <div className="pt-1 mt-1 border-t border-white/[0.07] flex items-center justify-between text-mist-400" style={{ fontSize: '11px' }}>
                    <span>Biên độ P25–P75</span>
                    <span>{fmtTrM2(activePoint.p25)} – {fmtTrM2(activePoint.p75)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Chú giải 3 đường */}
            <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
              <span className="inline-flex items-center gap-1.5 text-mist-300">
                <span className="w-4 h-[2px] rounded bg-[#B8A3D1]" /> Giá cao nhất (P90)
              </span>
              <span className="inline-flex items-center gap-1.5 text-mist-100 font-medium">
                <span className="w-2.5 h-2.5 rounded-full bg-jade-400" /> Giá phổ biến nhất (Trung vị)
              </span>
              <span className="inline-flex items-center gap-1.5 text-mist-300">
                <span className="w-4 h-[2px] rounded bg-gold-400" /> Giá thấp nhất (P10)
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Ghi chú minh bạch dữ liệu */}
      <div className="flex items-start gap-2 text-mist-400" style={{ fontSize: '11px' }}>
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-mist-500" aria-hidden />
        <span>
          Tính trực tiếp từ tin rao bán thật trong kho dữ liệu theo ngày thu thập (đã loại ngoại lai P2–P98, không nội suy ngày trống). Rada tự động quét tin mới &amp; ghi mốc giá hằng ngày lúc 09:00 VN.
        </span>
      </div>
    </div>
  );
}
