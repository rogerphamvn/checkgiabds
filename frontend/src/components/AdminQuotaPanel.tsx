import { useCallback, useEffect, useState } from 'react';
import { Crown, Loader2, Save, ShieldAlert, Sliders } from 'lucide-react';
import { Panel, SectionTitle } from './Panel';
import { getSession } from '../lib/session';

type FeatureMeta = { key: string; label: string; desc: string };
type WaitlistRow = { id: string; email: string; source_feat: string; created_at: string };
type TodayUsageRow = { feature_key: string; total_used: number; subjects: number };

type AdminQuotaResp = {
  ok: boolean;
  enforced: boolean;
  waitlist_enabled: boolean;
  date_vn: string;
  features: FeatureMeta[];
  limits: Record<'guest' | 'free' | 'pro', Record<string, number>>;
  today_usage: TodayUsageRow[];
  waitlist: WaitlistRow[];
};

export default function AdminQuotaPanel() {
  const [data, setData] = useState<AdminQuotaResp | null>(null);
  const [enforced, setEnforced] = useState(true);
  const [limits, setLimits] = useState<Record<'guest' | 'free' | 'pro', Record<string, number>>>({
    guest: {},
    free: {},
    pro: {},
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const token = getSession()?.token;
    if (!token) return;
    setLoading(true);
    try {
      const r = await fetch('/api/admin/quota-config', { headers: { Authorization: token } });
      if (r.ok) {
        const d = (await r.json()) as AdminQuotaResp;
        setData(d);
        setEnforced(d.enforced);
        setLimits(d.limits);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save(nextEnforced = enforced) {
    const token = getSession()?.token;
    if (!token || saving) return;
    setSaving(true);
    setMsg('');
    try {
      const r = await fetch('/api/admin/quota-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify({ enforced: nextEnforced, limits }),
      });
      if (r.ok) {
        const d = (await r.json()) as AdminQuotaResp;
        setData(d);
        setEnforced(d.enforced);
        setLimits(d.limits);
        setMsg('Đã lưu cấu hình hạn mức mới (có hiệu lực ngay trên toàn hệ thống).');
      } else {
        setMsg('Không lưu được cấu hình.');
      }
    } finally {
      setSaving(false);
    }
  }

  const updateCell = (plan: 'guest' | 'free' | 'pro', feat: string, raw: string) => {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    setLimits((prev) => ({
      ...prev,
      [plan]: { ...prev[plan], [feat]: Math.round(v) },
    }));
  };

  const todayMap = new Map((data?.today_usage || []).map((x) => [x.feature_key, x]));

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          kicker="Freemium Control · Không cần deploy lại"
          title="Quản lý Hạn mức theo ngày (Daily Quota) & Công tắc Kill-Switch"
          right={
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={enforced}
                onClick={() => {
                  const next = !enforced;
                  setEnforced(next);
                  save(next);
                }}
                className={`chip ${enforced ? 'chip-jade' : 'chip-clay'}`}
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                {enforced ? 'Đang BẬT giới hạn theo ngày' : 'Đang TẮT (Mở free 100%)'}
              </button>
              <button type="button" onClick={() => save()} disabled={saving} className="btn btn-gold !min-h-[34px] !py-1 !px-3 text-xs">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                Lưu hạn mức
              </button>
            </div>
          }
        />

        <p className="text-mist-400 mb-3" style={{ fontSize: 'var(--fs-micro)' }}>
          Nhập số lượt tối đa mỗi ngày (reset 00:00 giờ VN). Nhập <code className="text-gold-400">0</code> để khoá nhẹ yêu cầu đăng nhập/nâng cấp, nhập <code className="text-jade-400">-1</code> để không giới hạn. Tài khoản Super Admin luôn được miễn mọi giới hạn.
        </p>

        {msg && <div className="panel-flat p-2.5 mb-3 text-jade-400 text-xs">{msg}</div>}

        {loading || !data ? (
          <div className="py-6 flex items-center justify-center gap-2 text-mist-400 text-sm">
            <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang tải bảng hạn mức…
          </div>
        ) : (
          <div className="scroller -mx-1">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tính năng</th>
                  <th className="text-center">Khách (Guest)</th>
                  <th className="text-center">Free (Gmail)</th>
                  <th className="text-center">Pro</th>
                  <th className="text-right">Đã dùng hôm nay ({data.date_vn})</th>
                </tr>
              </thead>
              <tbody>
                {data.features.map((f) => {
                  const u = todayMap.get(f.key);
                  return (
                    <tr key={f.key}>
                      <td>
                        <div className="text-mist-100 font-medium">{f.label}</div>
                        <div className="text-mist-500" style={{ fontSize: '11px' }}>{f.desc}</div>
                      </td>
                      {(['guest', 'free', 'pro'] as const).map((plan) => (
                        <td key={plan} className="text-center">
                          <input
                            type="number"
                            min={-1}
                            max={10000}
                            value={limits[plan]?.[f.key] ?? 0}
                            onChange={(e) => updateCell(plan, f.key, e.target.value)}
                            className="field !min-h-[34px] !py-1 !px-2 w-20 text-center num text-sm mx-auto"
                            aria-label={`${f.label} - ${plan}`}
                          />
                        </td>
                      ))}
                      <td className="text-right num text-mist-300 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>
                        {u ? `${u.total_used} lượt (${u.subjects} user)` : '0 lượt'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Danh sách ưu tiên Gói Pro (Waitlist đo nhu cầu trả phí thật) */}
      <Panel>
        <SectionTitle
          kicker="Đo nhu cầu sẵn sàng trả phí (Willingness-to-Pay)"
          title={`Danh sách đăng ký ưu tiên Gói Pro (${data?.waitlist.length ?? 0})`}
          right={<Crown className="w-4 h-4 text-gold-400" />}
        />
        {!data?.waitlist.length ? (
          <div className="text-mist-400 text-xs flex items-center gap-2">
            <Sliders className="w-3.5 h-3.5" /> Chưa có email đăng ký Waitlist — khi thành viên Free dùng hết 10 lượt/ngày và bấm đăng ký ưu tiên Pro, email sẽ xuất hiện tại đây.
          </div>
        ) : (
          <div className="scroller -mx-1 max-h-60 overflow-y-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Tính năng chạm trần</th>
                  <th className="text-right">Thời điểm đăng ký</th>
                </tr>
              </thead>
              <tbody>
                {data.waitlist.map((w) => (
                  <tr key={w.id}>
                    <td className="text-mist-100 font-medium">{w.email}</td>
                    <td><span className="chip chip-gold !py-0 !px-2">{w.source_feat}</span></td>
                    <td className="text-right num text-mist-400" style={{ fontSize: '11px' }}>{w.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
