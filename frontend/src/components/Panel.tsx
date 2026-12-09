import type { CSSProperties, ReactNode } from 'react';
import { Inbox, AlertTriangle, Info, CheckCircle2, RotateCw } from 'lucide-react';
import { formatPct } from '../lib/stats';

export function Panel({ children, className = '', pad = true }: { children: ReactNode; className?: string; pad?: boolean }) {
  return <div className={`panel ${pad ? 'p-4 sm:p-6' : ''} ${className}`}>{children}</div>;
}

export function SectionTitle({ kicker, title, right }: { kicker?: string; title: string; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 mb-4">
      <div className="min-w-0">
        {kicker && (
          <div className="label-xs mb-1 flex items-center gap-1.5">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-gold-500" aria-hidden />
            {kicker}
          </div>
        )}
        <h2 className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-heading)' }}>{title}</h2>
      </div>
      {right && <div className="shrink-0 max-w-full">{right}</div>}
    </div>
  );
}

const TONE_TEXT = {
  default: 'text-mist-50',
  gold: 'text-gold-400',
  jade: 'text-jade-400',
  clay: 'text-clay-400',
} as const;

const TONE_BAR = {
  default: 'bg-white/10',
  gold: 'bg-gold-500',
  jade: 'bg-jade-500',
  clay: 'bg-clay-500',
} as const;

export function Stat({ label, value, sub, tone = 'default' }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'default' | 'gold' | 'jade' | 'clay' }) {
  return (
    <div className="panel-flat relative overflow-hidden p-3.5 sm:p-4 min-w-0">
      <span className={`absolute left-0 top-3 bottom-3 w-[3px] rounded-r ${TONE_BAR[tone]}`} aria-hidden />
      <div className="label-xs mb-1.5 leading-snug" title={label}>{label}</div>
      <div className={`num font-semibold leading-tight ${TONE_TEXT[tone]} break-words`} style={{ fontSize: 'clamp(1.05rem, 1.55vw, 1.42rem)' }}>{value}</div>
      {sub && <div className="text-mist-400 mt-1.5 leading-snug" style={{ fontSize: 'var(--fs-micro)' }}>{sub}</div>}
    </div>
  );
}

export function DeltaBadge({ pct }: { pct: number | null }) {
  if (pct === null || !isFinite(pct)) return <span className="chip">—</span>;
  const tone = pct > 0.15 ? 'chip-clay' : pct >= -0.1 ? 'chip-jade' : 'chip-gold';
  return <span className={`chip ${tone}`}>{formatPct(pct * 100)}</span>;
}

export function Bar({ value, max, tone = '#E8B44A' }: { value: number; max: number; tone?: string }) {
  const w = max > 0 ? Math.max(3, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden" role="presentation">
      <div className="h-full rounded-full transition-all duration-500" style={{ width: `${w}%`, background: tone }} />
    </div>
  );
}

export function Empty({ title, hint, icon, action }: { title: string; hint?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-10 sm:py-12 px-4">
      <div className="mx-auto mb-4 h-12 w-12 rounded-2xl icon-tile-mist flex items-center justify-center" aria-hidden>
        {icon || <Inbox className="w-5 h-5" />}
      </div>
      <div className="text-mist-100 font-semibold" style={{ fontSize: 'var(--fs-subheading)' }}>{title}</div>
      {hint && <div className="text-mist-400 mt-1.5 mx-auto max-w-md leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>{hint}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function ErrorState({ title, hint, onRetry }: { title: string; hint?: string; onRetry?: () => void }) {
  return (
    <Empty
      title={title}
      hint={hint}
      icon={<AlertTriangle className="w-5 h-5 text-clay-400" />}
      action={
        onRetry ? (
          <button type="button" className="btn" onClick={onRetry}>
            <RotateCw className="w-4 h-4" /> Thử lại
          </button>
        ) : undefined
      }
    />
  );
}

export function Banner({ tone = 'info', title, children, icon }: { tone?: 'warn' | 'info' | 'gold' | 'ok'; title?: ReactNode; children?: ReactNode; icon?: ReactNode }) {
  const Ico = tone === 'warn' ? AlertTriangle : tone === 'ok' ? CheckCircle2 : Info;
  const color = tone === 'warn' ? 'text-clay-400' : tone === 'ok' ? 'text-jade-400' : tone === 'gold' ? 'text-gold-400' : 'text-azure-400';
  return (
    <div className={`alert alert-${tone}`} role={tone === 'warn' ? 'alert' : 'status'}>
      <span className={`shrink-0 mt-0.5 ${color}`} aria-hidden>{icon || <Ico className="w-4 h-4" />}</span>
      <div className="min-w-0 leading-relaxed">
        {title && <div className={`font-semibold ${color}`}>{title}</div>}
        {children && <div className="text-mist-200">{children}</div>}
      </div>
    </div>
  );
}

export function Skeleton({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return <div className={`skeleton ${className}`} style={style} aria-hidden />;
}

export function PanelSkeleton({ rows = 4, stats = 4, label = 'Đang tải…' }: { rows?: number; stats?: number; label?: string }) {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="panel p-4 sm:p-6">
        <Skeleton className="h-3 w-40 mb-3" />
        <Skeleton className="h-6 w-72 max-w-full mb-5" />
        {stats > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {Array.from({ length: stats }).map((_, i) => (
              <div key={i} className="panel-flat p-4">
                <Skeleton className="h-2.5 w-20 mb-3" />
                <Skeleton className="h-6 w-24" />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="panel p-4 sm:p-6 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="h-9 w-9 rounded-xl shrink-0" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3" style={{ width: `${70 - i * 8}%` }} />
              <Skeleton className="h-2.5 w-1/3" />
            </div>
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}
