import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Power, RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { Panel, SectionTitle } from './Panel';
import { getSession } from '../lib/session';

type CostGuardResp = {
  ok: boolean;
  status: 'ok' | 'warn' | 'killed';
  killed: boolean;
  manual_kill: boolean;
  auto_kill_enabled: boolean;
  kill_reason: string;
  checked_at: string;
  billing_period_start: string;
  d1_rows_read: number;
  d1_rows_written: number;
  d1_read_queries: number;
  d1_write_queries: number;
  workers_requests: number;
  avg_rows_per_read_query: number;
  est_base_usd: number;
  est_overage_usd: number;
  est_bill_usd: number;
  thresholds: {
    warn_d1_reads: number;
    kill_d1_reads: number;
    warn_d1_writes: number;
    kill_d1_writes: number;
    kill_workers_req: number;
    warn_bill_usd: number;
    kill_bill_usd: number;
    hard_cap_usd: number;
  };
  free_tier?: {
    d1_rows_read: number;
    d1_rows_written: number;
    workers_requests: number;
    pct_d1_reads: number;
    pct_d1_writes: number;
    pct_workers_req: number;
  };
  last_error?: string;
};

function fmtCount(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} tỷ`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} tr`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}

export default function AdminCostGuardPanel() {
  const [st, setSt] = useState<CostGuardResp | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async (refresh = false) => {
    const token = getSession()?.token;
    if (!token) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch(refresh ? '/api/admin/cost-guard/refresh' : '/api/admin/cost-guard', {
        method: refresh ? 'POST' : 'GET',
        headers: { Authorization: token },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as CostGuardResp;
      setSt(d);
      if (refresh) setMsg('Đã đo lại trực tiếp từ Cloudflare GraphQL Analytics.');
    } catch {
      setMsg('Không tải được trạng thái Cost-Shield.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    load(false);
  }, [load]);

  const toggleKill = async (nextKill: boolean) => {
    const token = getSession()?.token;
    if (!token) return;
    if (nextKill && !window.confirm('Bật Cầu dao ngắt D1 khẩn cấp? Mọi truy vấn API chạm D1 sẽ trả 503 ngay lập tức để chặn phát sinh chi phí.')) {
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch('/api/admin/cost-guard/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify({
          manual_kill: nextKill,
          reason: nextKill ? 'Super Admin bật cầu dao ngắt D1 khẩn cấp' : '',
        }),
      });
      if (r.ok) {
        await load(false);
        setMsg(nextKill ? 'ĐÃ NGẮT D1 KHẨN CẤP (HTTP 503).' : 'Đã mở lại hoạt động D1 bình thường.');
      }
    } finally {
      setBusy(false);
    }
  };

  const billPct = st ? Math.min(100, Math.round((st.est_bill_usd / (st.thresholds?.hard_cap_usd || 20)) * 100)) : 0;
  const readPct = st ? Math.min(100, Math.round((st.d1_rows_read / 25_000_000_000) * 1000) / 10) : 0;
  const writePct = st ? Math.min(100, Math.round((st.d1_rows_written / 50_000_000) * 1000) / 10) : 0;

  return (
    <Panel className={st?.killed ? 'border-clay-500/60 bg-clay-950/20' : st?.status === 'warn' ? 'border-gold-500/50' : ''}>
      <SectionTitle
        kicker="Cost-Shield Cloudflare · Cron 15 phút"
        title="Bảo vệ ngân sách cứng dưới $20/tháng (KV Kill-Switch)"
        right={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => load(true)}
              disabled={busy}
              className="btn btn-ghost !min-h-[32px] py-1 px-2.5 flex items-center gap-1"
              style={{ fontSize: 'var(--fs-micro)' }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Đo ngay
            </button>
            {st && (
              <button
                type="button"
                onClick={() => toggleKill(!st.killed)}
                disabled={busy}
                className={`btn !min-h-[32px] py-1 px-2.5 flex items-center gap-1 ${st.killed ? 'btn-gold' : 'btn-ghost text-clay-300 border-clay-500/40'}`}
                style={{ fontSize: 'var(--fs-micro)' }}
              >
                <Power className="w-3.5 h-3.5" /> {st.killed ? 'Mở lại D1' : 'Ngắt D1 khẩn cấp'}
              </button>
            )}
          </div>
        }
      />

      {st && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2" style={{ fontSize: 'var(--fs-micro)' }}>
            {st.killed ? (
              <span className="chip chip-clay font-semibold flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5" /> CẦU DAO ĐANG NGẮT (503)
              </span>
            ) : st.status === 'warn' ? (
              <span className="chip chip-gold font-semibold flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" /> CẢNH BÁO TIÊU THỤ
              </span>
            ) : (
              <span className="chip chip-jade font-semibold flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" /> AN TOÀN · TRONG GÓI $5
              </span>
            )}
            <span className="text-mist-400">
              Kỳ từ <b className="text-mist-200">{st.billing_period_start}</b> · Kiểm tra lúc{' '}
              <span className="font-mono text-mist-300">{st.checked_at || '—'} UTC</span>
            </span>
            {st.kill_reason && <span className="text-clay-300 font-medium">Lý do: {st.kill_reason}</span>}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="panel-flat p-3">
              <div className="label-xs">Ước tính hóa đơn tháng</div>
              <div className="num text-xl font-bold text-gold-400 mt-0.5">
                ${st.est_bill_usd.toFixed(2)} <span className="text-xs font-normal text-mist-400">/ $20 cap</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                <div
                  className={`h-full rounded-full ${st.est_bill_usd >= 12 ? 'bg-clay-400' : 'bg-jade-400'}`}
                  style={{ width: `${Math.max(4, billPct)}%` }}
                />
              </div>
              <div className="text-[11px] text-mist-400 mt-1">
                Tự ngắt cứng tại <b>${st.thresholds.kill_bill_usd}</b> (cơ bản $5 + phát sinh ${st.est_overage_usd.toFixed(2)})
              </div>
            </div>

            <div className="panel-flat p-3">
              <div className="label-xs">D1 Rows Read (miễn phí 25 tỷ)</div>
              <div className="num text-xl font-bold text-mist-100 mt-0.5">{fmtCount(st.d1_rows_read)}</div>
              <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                <div
                  className={`h-full rounded-full ${readPct >= 70 ? 'bg-clay-400' : readPct >= 20 ? 'bg-gold-400' : 'bg-jade-400'}`}
                  style={{ width: `${Math.max(2, Math.min(100, readPct))}%` }}
                />
              </div>
              <div className="text-[11px] text-mist-400 mt-1">
                {readPct}% gói free · Tự ngắt ở <b>18 tỷ</b> ($0 overage)
              </div>
            </div>

            <div className="panel-flat p-3">
              <div className="label-xs">D1 Rows Written (miễn phí 50 tr)</div>
              <div className="num text-xl font-bold text-mist-100 mt-0.5">{fmtCount(st.d1_rows_written)}</div>
              <div className="h-1.5 rounded-full bg-white/10 mt-2 overflow-hidden">
                <div
                  className={`h-full rounded-full ${writePct >= 75 ? 'bg-clay-400' : writePct >= 30 ? 'bg-gold-400' : 'bg-jade-400'}`}
                  style={{ width: `${Math.max(2, Math.min(100, writePct))}%` }}
                />
              </div>
              <div className="text-[11px] text-mist-400 mt-1">
                {writePct}% gói free · Tự ngắt ở <b>40 triệu</b>
              </div>
            </div>

            <div className="panel-flat p-3">
              <div className="label-xs">Hiệu suất trung bình / query</div>
              <div className="num text-xl font-bold text-mist-100 mt-0.5">
                {st.avg_rows_per_read_query.toLocaleString('vi-VN')} <span className="text-xs font-normal text-mist-400">dòng/lệnh</span>
              </div>
              <div className="text-[11px] text-mist-400 mt-2">
                {fmtCount(st.d1_read_queries)} lệnh đọc · {fmtCount(st.workers_requests)} req Workers
              </div>
              <div className="text-[11px] text-jade-400 mt-0.5">
                Edge Cache + Rate Limit 15/phút đang bật
              </div>
            </div>
          </div>

          {st.last_error && (
            <div className="text-clay-300 text-xs">Ghi chú đo đạc: {st.last_error}</div>
          )}
          {msg && <div className="text-jade-400 text-xs">{msg}</div>}
        </div>
      )}
    </Panel>
  );
}
