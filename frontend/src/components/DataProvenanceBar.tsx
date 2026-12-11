import { Clock, RefreshCw, ShieldCheck } from 'lucide-react';

type Props = {
  sourceNote: string;
  updatedAt?: string;
  cadence: string;
  className?: string;
};

/**
 * Thanh ghi chú nguồn gốc & chu kỳ cập nhật dữ liệu (minh bạch căn cứ cho người dùng,
 * tuyệt đối không tiết lộ endpoint kỹ thuật hay thông tin nguồn nhạy cảm).
 */
export default function DataProvenanceBar({ sourceNote, updatedAt, cadence, className = '' }: Props) {
  return (
    <div
      className={`rounded-xl px-3.5 py-2.5 bg-white/[0.025] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${className}`}
      style={{ fontSize: 'var(--fs-micro)' }}
    >
      <div className="flex items-start gap-2 text-mist-300 min-w-0">
        <ShieldCheck className="w-3.5 h-3.5 text-jade-400 shrink-0 mt-0.5" aria-hidden />
        <span className="leading-relaxed">
          <b className="text-mist-100">Căn cứ dữ liệu:</b> {sourceNote}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2 shrink-0 text-mist-400">
        {updatedAt && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/[0.04] border border-white/[0.06] num">
            <Clock className="w-3 h-3 text-gold-400" aria-hidden />
            Cập nhật: <b className="text-mist-100">{updatedAt}</b>
          </span>
        )}
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-jade-500/[0.08] border border-jade-400/20 text-jade-300">
          <RefreshCw className="w-3 h-3" aria-hidden />
          {cadence}
        </span>
      </div>
    </div>
  );
}
