import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Compass,
  Eye,
  Gift,
  Globe,
  Heart,
  Loader2,
  Mail,
  Monitor,
  RefreshCw,
  Search,
  Share2,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Users,
} from 'lucide-react';
import { Bar, Empty, Panel, SectionTitle, Stat } from '../components/Panel';
import { fmtTrM2 } from '../lib/analytics';
import AdminQuotaPanel from '../components/AdminQuotaPanel';
import AdminCostGuardPanel from '../components/AdminCostGuardPanel';
import { getSession } from '../lib/session';

type AnalyticsResp = {
  ok: boolean;
  days: number;
  exclude_admin: boolean;
  online_15m: number;
  totals: {
    pageviews: number;
    unique_visitors: number;
    sessions: number;
    searches: number;
    signups: number;
    total_registered_users: number;
    signed_in_visitors: number;
    guest_visitors: number;
    events_total: number;
    avg_views_per_session: number;
    mobile_pct: number;
  };
  daily: { date: string; label: string; pageviews: number; visitors: number; searches: number }[];
  top_tabs: { tab: string; label: string; views: number; visitors: number; share_pct: number }[];
  top_actions: { event_type: string; label: string; count: number }[];
  top_targets: { target: string; event_type: string; count: number }[];
  top_favorites?: {
    target_key: string;
    target_type: string;
    label: string;
    province: string;
    price_m2: number;
    hearts: number;
    latest: string;
  }[];
  growth_summary?: {
    share_claims: number;
    invite_claims: number;
    total_favorites: number;
    favorite_users: number;
  };
  users_overview?: {
    total: number;
    google_oauth: number;
    gmail_accounts: number;
    password_accounts: number;
    new_in_period: number;
    daily_signups: { date: string; label: string; total: number; gmail: number }[];
  };
  registered_users?: {
    id: string;
    email: string;
    name: string;
    role: string;
    auth_provider: 'google' | 'password';
    is_gmail: boolean;
    created: string;
    favorites: number;
    shares: number;
    invites: number;
  }[];
  share_analytics?: {
    total_events: number;
    by_channel: { channel: string; label: string; count: number; share_pct: number }[];
    by_item: { item: string; count: number; channels: string[] }[];
    recent: {
      id: string;
      channel: string;
      channel_label: string;
      shared_item: string;
      tab: string;
      tab_label: string;
      actor: string;
      user_role: string;
      created_at: string;
    }[];
  };
  referrers: { source: string; count: number; share_pct: number }[];
  devices: { desktop: number; mobile: number; tablet: number };
  cities: { city: string; count: number }[];
  recent_events: {
    id: string;
    event_type: string;
    event_label: string;
    tab: string;
    tab_label: string;
    target: string;
    user_role: string;
    device: string;
    referrer: string;
    city: string;
    created_at: string;
  }[];
};

export default function Analytics() {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [excludeAdmin, setExcludeAdmin] = useState(false);
  const [data, setData] = useState<AnalyticsResp | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [userQuery, setUserQuery] = useState('');
  const [userFilter, setUserFilter] = useState<'all' | 'gmail' | 'google'>('all');

  const load = useCallback(async () => {
    const token = getSession()?.token;
    if (!token) return;
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams({ days: String(days), exclude_admin: excludeAdmin ? '1' : '0' });
      const r = await fetch(`/api/admin/analytics?${qs.toString()}`, {
        headers: { Authorization: token },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setData((await r.json()) as AnalyticsResp);
    } catch {
      setErr('Không tải được dữ liệu thống kê Traffic.');
    } finally {
      setLoading(false);
    }
  }, [days, excludeAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const daily = data?.daily || [];
  const chart = useMemo(() => {
    if (!daily.length) return null;
    const W = 760;
    const H = 230;
    const PAD = { top: 18, right: 18, bottom: 30, left: 42 };
    const plotW = W - PAD.left - PAD.right;
    const plotH = H - PAD.top - PAD.bottom;
    const maxVal = Math.max(4, ...daily.map((d) => Math.max(d.pageviews, d.visitors, d.searches)));
    const yMax = Math.ceil((maxVal * 1.15) / 2) * 2;
    const xOf = (i: number) =>
      daily.length === 1 ? PAD.left + plotW / 2 : PAD.left + (i / (daily.length - 1)) * plotW;
    const yOf = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
    const line = (vals: number[]) =>
      vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
    const pvLine = line(daily.map((d) => d.pageviews));
    const visLine = line(daily.map((d) => d.visitors));
    const srchLine = line(daily.map((d) => d.searches));
    const pvArea =
      daily.length >= 2
        ? `${pvLine} L ${xOf(daily.length - 1).toFixed(1)} ${(PAD.top + plotH).toFixed(1)} L ${xOf(0).toFixed(1)} ${(PAD.top + plotH).toFixed(1)} Z`
        : '';
    return { W, H, PAD, plotW, plotH, yMax, ticks: [0, 0.5, 1].map((t) => Math.round(yMax * t)), xOf, yOf, pvLine, visLine, srchLine, pvArea };
  }, [daily]);

  const t = data?.totals;
  const totalDev = (data?.devices.desktop || 0) + (data?.devices.mobile || 0) + (data?.devices.tablet || 0);

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5" aria-hidden>
                <span className="absolute inline-flex h-full w-full rounded-full bg-jade-400 opacity-75 animate-ping" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-jade-400" />
              </span>
              <span className="label-xs text-jade-400">
                {data ? `${data.online_15m} người đang online (15 phút qua)` : 'Đang đo realtime…'}
              </span>
            </div>
            <h2 className="font-display font-bold text-mist-50 mt-1" style={{ fontSize: 'var(--fs-heading)' }}>
              Thống kê Traffic &amp; Hành vi người dùng (Super Admin)
            </h2>
            <p className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
              Đo trực tiếp từ hạ tầng Cloudflare Workers + D1 (không bị chặn quảng cáo). Theo dõi lượt vào web, tính năng được xem nhiều nhất và khu vực người dùng quan tâm.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="chip cursor-pointer select-none">
              <input
                type="checkbox"
                checked={excludeAdmin}
                onChange={(e) => setExcludeAdmin(e.target.checked)}
                className="accent-gold-500"
              />
              Ẩn lượt của Super Admin
            </label>

            <div className="inline-flex rounded-xl p-0.5 bg-white/[0.04] border border-white/[0.08]">
              {(
                [
                  [1, 'Hôm nay'],
                  [7, '7 ngày'],
                  [30, '30 ngày'],
                ] as [1 | 7 | 30, string][]
              ).map(([d, lbl]) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`px-2.5 py-1 rounded-[10px] text-xs font-medium transition-[background-color,color] duration-150 ${
                    days === d
                      ? 'bg-gold-500/20 text-gold-300 shadow-[inset_0_0_0_1px_rgba(232,180,74,0.35)]'
                      : 'text-mist-400 hover:text-mist-100'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button type="button" onClick={load} disabled={loading} className="btn btn-ghost !min-h-[34px] !py-1 !px-2.5 text-xs">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Làm mới
            </button>
          </div>
        </div>

        {err && <div className="mt-3 text-clay-400 text-sm">{err}</div>}

        <div className="mt-4 grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          <Stat
            label="Lượt xem trang"
            value={(t?.pageviews ?? 0).toLocaleString('vi-VN')}
            sub={t ? `TB ${t.avg_views_per_session} trang / phiên` : '—'}
            tone="jade"
          />
          <Stat
            label="Người dùng duy nhất"
            value={(t?.unique_visitors ?? 0).toLocaleString('vi-VN')}
            sub={t ? `${t.guest_visitors} khách · ${t.signed_in_visitors} đã login` : '—'}
            tone="gold"
          />
          <Stat
            label="Phiên truy cập"
            value={(t?.sessions ?? 0).toLocaleString('vi-VN')}
            sub={`${(t?.events_total ?? 0).toLocaleString('vi-VN')} tổng sự kiện`}
          />
          <Stat
            label="Lượt tra cứu & click"
            value={(t?.searches ?? 0).toLocaleString('vi-VN')}
            sub="toạ độ · đường · heatmap"
            tone="gold"
          />
          <Stat
            label="Tài khoản đăng ký"
            value={(t?.total_registered_users ?? 0).toLocaleString('vi-VN')}
            sub={t ? `+${t.signups} đăng ký trong kỳ` : '—'}
            tone="jade"
          />
        </div>
      </Panel>

      {/* Biểu đồ lưu lượng theo ngày */}
      <Panel>
        <SectionTitle
          kicker="Lưu lượng theo ngày"
          title={`Biến động Traffic ${days === 1 ? 'hôm nay' : `${days} ngày qua`}`}
          right={
            <div className="flex flex-wrap items-center gap-3 text-xs text-mist-300">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-jade-400" /> Lượt xem</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-gold-400" /> Người dùng</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#B8A3D1]" /> Lượt tra cứu</span>
            </div>
          }
        />

        {loading && !data ? (
          <div className="h-[220px] flex items-center justify-center gap-2 text-mist-400">
            <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang tải biểu đồ Traffic…
          </div>
        ) : !chart ? (
          <Empty title="Chưa có sự kiện truy cập" hint="Dữ liệu sẽ tự ghi nhận ngay khi có người mở web." />
        ) : (
          <div className="relative rounded-2xl bg-black/25 border border-white/[0.06] p-3">
            <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="w-full h-auto select-none overflow-visible" onMouseLeave={() => setHoverIdx(null)}>
              <defs>
                <linearGradient id="ga-pv-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3DDC97" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#3DDC97" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {chart.ticks.map((v, idx) => (
                <g key={idx}>
                  <line x1={chart.PAD.left} x2={chart.W - chart.PAD.right} y1={chart.yOf(v)} y2={chart.yOf(v)} stroke="rgba(255,255,255,0.08)" strokeDasharray={idx === 0 ? undefined : '3 4'} />
                  <text x={chart.PAD.left - 8} y={chart.yOf(v) + 4} textAnchor="end" fill="#95A49B" fontSize="11" fontFamily="var(--font-mono)">
                    {v}
                  </text>
                </g>
              ))}
              {chart.pvArea && <path d={chart.pvArea} fill="url(#ga-pv-area)" />}
              {daily.length >= 2 && (
                <>
                  <path d={chart.pvLine} fill="none" stroke="#3DDC97" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                  <path d={chart.visLine} fill="none" stroke="#E8B44A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d={chart.srchLine} fill="none" stroke="#B8A3D1" strokeWidth="1.8" strokeDasharray="4 3" strokeLinecap="round" />
                </>
              )}
              {daily.map((d, i) => {
                const cx = chart.xOf(i);
                const step = daily.length > 14 ? 4 : daily.length > 8 ? 2 : 1;
                const showLbl = i % step === 0 || i === daily.length - 1;
                const colW = daily.length > 1 ? chart.plotW / (daily.length - 1) : chart.plotW;
                return (
                  <g key={d.date}>
                    <circle cx={cx} cy={chart.yOf(d.pageviews)} r={hoverIdx === i ? 5 : 3} fill="#3DDC97" stroke="#0B130F" strokeWidth="1.5" />
                    <circle cx={cx} cy={chart.yOf(d.visitors)} r={hoverIdx === i ? 4.5 : 2.5} fill="#E8B44A" stroke="#0B130F" strokeWidth="1.5" />
                    {showLbl && (
                      <text x={cx} y={chart.H - 8} textAnchor="middle" fill={hoverIdx === i ? '#F5F7F5' : '#95A49B'} fontSize="11" fontFamily="var(--font-mono)">
                        {d.label}
                      </text>
                    )}
                    <rect x={cx - colW / 2} y={chart.PAD.top} width={colW} height={chart.plotH} fill="transparent" className="cursor-crosshair" onMouseEnter={() => setHoverIdx(i)} />
                  </g>
                );
              })}
            </svg>
            {hoverIdx !== null && daily[hoverIdx] && (
              <div
                className="pointer-events-none absolute top-3 right-3 rounded-xl px-3 py-2 border border-gold-400/30 text-xs num space-y-0.5 backdrop-blur-md"
                style={{ background: 'rgba(8, 15, 12, 0.94)' }}
              >
                <div className="font-semibold text-mist-50 mb-1">Ngày {daily[hoverIdx].date}</div>
                <div className="text-jade-400">Lượt xem: {daily[hoverIdx].pageviews}</div>
                <div className="text-gold-400">Người dùng: {daily[hoverIdx].visitors}</div>
                <div className="text-[#D2C1E6]">Lượt tra cứu: {daily[hoverIdx].searches}</div>
              </div>
            )}
          </div>
        )}
      </Panel>

      {/* User thích xem phần nào + Khu vực được tìm nhiều nhất */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <SectionTitle
            kicker="Mức độ quan tâm theo tính năng"
            title="Mục người dùng xem nhiều nhất"
            right={<Eye className="w-4 h-4 text-gold-400" />}
          />
          {!data?.top_tabs.length ? (
            <Empty title="Chưa có lượt xem trang" hint="Mở vài tab trên web để thấy biểu đồ xếp hạng ngay lập tức." />
          ) : (
            <div className="space-y-2.5">
              {data.top_tabs.map((item) => (
                <div key={item.tab} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-mist-100 font-medium truncate">{item.label}</span>
                    <span className="num text-mist-300 shrink-0 text-xs">
                      <b className="text-gold-400">{item.views}</b> lượt ({item.share_pct}%) · {item.visitors} người
                    </span>
                  </div>
                  <Bar value={item.views} max={data.top_tabs[0].views || 1} tone="#3DDC97" />
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <SectionTitle
            kicker="Nhu cầu tìm kiếm thật"
            title="Tỉnh / khu vực / từ khoá được quan tâm nhất"
            right={<Search className="w-4 h-4 text-jade-400" />}
          />
          {!data?.top_targets.length ? (
            <Empty title="Chưa có lượt tra cứu chi tiết" hint="Khi user tìm địa chỉ, bấm Heatmap hoặc bật lớp quy hoạch, từ khoá hot sẽ hiện tại đây." />
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {data.top_targets.map((tg, i) => (
                <div key={`${tg.event_type}-${tg.target}-${i}`} className="panel-flat px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-mist-100 font-medium truncate">{tg.target}</div>
                    <div className="text-mist-500">{tg.event_type}</div>
                  </div>
                  <span className="chip chip-gold num shrink-0">{tg.count} lượt</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Khu vực khách thả tim yêu thích nhiều nhất (❤️) & Hiệu quả Viral Share / Mời bạn (+10 lượt) */}
      <Panel>
        <SectionTitle
          kicker="Đo lường nhu cầu thật & Tăng trưởng Viral"
          title="Khu vực khách thả tim nhiều nhất (❤️) & Share / Mời bạn"
          right={<Heart className="w-4 h-4 text-rose-500 fill-rose-500" />}
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4">
          <div className="panel-flat p-3">
            <div className="label-xs inline-flex items-center gap-1"><Share2 className="w-3 h-3 text-gold-400" /> Lượt Share (+10)</div>
            <div className="num font-display font-extrabold text-gold-400 text-xl mt-0.5">
              {(data?.growth_summary?.share_claims ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">+{((data?.growth_summary?.share_claims ?? 0) * 10).toLocaleString('vi-VN')} lượt thưởng</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs inline-flex items-center gap-1"><Gift className="w-3 h-3 text-jade-400" /> Mời bạn thành công</div>
            <div className="num font-display font-extrabold text-jade-400 text-xl mt-0.5">
              {(data?.growth_summary?.invite_claims ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">bạn mới qua link ?ref=</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs inline-flex items-center gap-1"><Heart className="w-3 h-3 text-rose-500 fill-rose-500" /> Tổng lượt thả tim</div>
            <div className="num font-display font-extrabold text-rose-500 text-xl mt-0.5">
              {(data?.growth_summary?.total_favorites ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">{data?.growth_summary?.favorite_users ?? 0} khách đang lưu</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs">Khu vực hot nhất</div>
            <div className="font-display font-bold text-mist-50 text-sm mt-1 truncate">
              {data?.top_favorites?.[0]?.label || 'Chưa có dữ liệu'}
            </div>
            <div className="text-[11px] text-mist-400">
              {data?.top_favorites?.[0] ? `${data.top_favorites[0].hearts} lượt tim ❤️` : 'Đợi khách bấm tim'}
            </div>
          </div>
        </div>

        {!data?.top_favorites?.length ? (
          <Empty
            title="Chưa có khu vực nào được khách thả tim"
            hint="Khi khách bấm biểu tượng ❤️ ở góc thẻ giá / Tỉnh / Quận / Phường / Đường, bảng xếp hạng khu vực khách quan tâm nhất sẽ tự hiện tại đây."
          />
        ) : (
          <div className="scroller">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="w-8">#</th>
                  <th>Khu vực / Mức giá khách quan tâm</th>
                  <th>Phân cấp</th>
                  <th className="text-right">Giá tham chiếu</th>
                  <th className="text-right">Số tim ❤️</th>
                  <th className="text-right hidden sm:table-cell">Gần nhất</th>
                </tr>
              </thead>
              <tbody>
                {data.top_favorites.map((fav, idx) => (
                  <tr key={fav.target_key}>
                    <td className="num text-mist-400 font-semibold">{idx + 1}</td>
                    <td>
                      <div className="font-semibold text-mist-100 text-xs sm:text-sm">{fav.label}</div>
                      {fav.province && <div className="text-[11px] text-mist-500">{fav.province}</div>}
                    </td>
                    <td>
                      <span className="chip !py-0 !px-1.5 text-[10.5px]">{fav.target_type}</span>
                    </td>
                    <td className="text-right num text-gold-400 font-semibold whitespace-nowrap">
                      {fav.price_m2 ? fmtTrM2(fav.price_m2) : '—'}
                    </td>
                    <td className="text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-500 num text-xs font-bold">
                        <Heart className="w-3 h-3 fill-rose-500" /> {fav.hearts}
                      </span>
                    </td>
                    <td className="text-right num text-mist-400 text-[11px] hidden sm:table-cell whitespace-nowrap">
                      {(fav.latest || '').slice(0, 16)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {/* Quản lý User đăng ký Gmail & Thống kê lượt đăng ký tài khoản */}
      <Panel>
        <SectionTitle
          kicker="Quản trị tài khoản (Super Admin)"
          title="User đã đăng ký (Google / Gmail) & Thống kê đăng ký mới"
          right={<UserCheck className="w-4 h-4 text-jade-400" />}
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4">
          <div className="panel-flat p-3">
            <div className="label-xs">Tổng tài khoản</div>
            <div className="num font-display font-extrabold text-mist-50 text-xl mt-0.5">
              {(data?.users_overview?.total ?? data?.totals.total_registered_users ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">toàn hệ thống</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs inline-flex items-center gap-1"><Mail className="w-3 h-3 text-jade-400" /> Tài khoản Gmail</div>
            <div className="num font-display font-extrabold text-jade-400 text-xl mt-0.5">
              {(data?.users_overview?.gmail_accounts ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">
              {data?.users_overview?.google_oauth ?? 0} đăng nhập Google 1 chạm
            </div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs">Đăng ký mới ({days} ngày)</div>
            <div className="num font-display font-extrabold text-gold-400 text-xl mt-0.5">
              +{(data?.users_overview?.new_in_period ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">tài khoản mới trong kỳ</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs">Đăng ký Email / Mật khẩu</div>
            <div className="num font-display font-extrabold text-mist-100 text-xl mt-0.5">
              {(data?.users_overview?.password_accounts ?? 0).toLocaleString('vi-VN')}
            </div>
            <div className="text-[11px] text-mist-400">tạo trực tiếp trên web</div>
          </div>
        </div>

        {/* Biểu đồ cột mini lượt đăng ký theo từng ngày */}
        {data?.users_overview?.daily_signups && data.users_overview.daily_signups.length > 0 && (() => {
          const ds = data.users_overview!.daily_signups;
          const maxD = Math.max(1, ...ds.map((x) => x.total));
          return (
            <div className="panel-flat p-3 mb-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-mist-400">
                <span>Biểu đồ đăng ký tài khoản theo ngày ({days} ngày gần nhất)</span>
                <span className="num text-jade-400">Xanh: Gmail · Vàng: Tổng</span>
              </div>
              <div className="flex items-end gap-1.5 h-16 pt-2">
                {ds.map((d) => {
                  const hPct = d.total > 0 ? Math.max(14, Math.round((d.total / maxD) * 100)) : 4;
                  return (
                    <div key={d.date} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${d.label}: ${d.total} đăng ký (${d.gmail} Gmail)`}>
                      <div className="w-full flex items-end justify-center h-11">
                        <div
                          className={`w-full max-w-[26px] rounded-t transition-all ${d.total > 0 ? 'bg-jade-400/80' : 'bg-white/[0.06]'}`}
                          style={{ height: `${hPct}%` }}
                        />
                      </div>
                      <span className="num text-[9.5px] text-mist-500 truncate w-full text-center">
                        {ds.length <= 10 ? d.label : d.label.slice(0, 2)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Lọc & tìm kiếm user */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['all', `Tất cả (${data?.registered_users?.length ?? 0})`],
                ['gmail', `Chỉ Gmail (${data?.users_overview?.gmail_accounts ?? 0})`],
                ['google', `Google 1 chạm (${data?.users_overview?.google_oauth ?? 0})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setUserFilter(k)}
                className={`chip !py-1 !px-2.5 text-xs ${userFilter === k ? 'chip-gold' : ''}`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              type="text"
              value={userQuery}
              onChange={(e) => setUserQuery(e.target.value)}
              placeholder="Tìm email hoặc tên khách…"
              className="field !min-h-[34px] !py-1 !pl-8 !pr-2.5 !text-xs w-full"
            />
          </div>
        </div>

        {(() => {
          const q = userQuery.trim().toLowerCase();
          const list = (data?.registered_users || []).filter((u) => {
            if (userFilter === 'gmail' && !u.is_gmail) return false;
            if (userFilter === 'google' && u.auth_provider !== 'google') return false;
            if (q && !u.email.toLowerCase().includes(q) && !(u.name || '').toLowerCase().includes(q)) return false;
            return true;
          });
          if (!list.length) {
            return <Empty title="Không có tài khoản khớp bộ lọc" hint="Thử bỏ từ khoá hoặc chọn tab Tất cả." />;
          }
          return (
            <div className="scroller max-h-[340px] overflow-y-auto">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="w-8">#</th>
                    <th>Email / Tên khách</th>
                    <th>Kênh đăng ký</th>
                    <th>Vai trò</th>
                    <th className="text-right">Tương tác (❤️ · Share · Mời)</th>
                    <th className="text-right">Ngày đăng ký</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((u, idx) => (
                    <tr key={u.id}>
                      <td className="num text-mist-400 font-semibold">{idx + 1}</td>
                      <td>
                        <div className="font-semibold text-mist-100 text-xs sm:text-sm font-mono">{u.email}</div>
                        {u.name && <div className="text-[11px] text-mist-400">{u.name}</div>}
                      </td>
                      <td className="whitespace-nowrap">
                        {u.auth_provider === 'google' ? (
                          <span className="chip chip-jade !py-0.5 !px-2 text-[10.5px]">Google 1 chạm</span>
                        ) : u.is_gmail ? (
                          <span className="chip chip-gold !py-0.5 !px-2 text-[10.5px]">Gmail</span>
                        ) : (
                          <span className="chip !py-0.5 !px-2 text-[10.5px]">Email</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap">
                        {u.role === 'super_admin' ? (
                          <span className="chip chip-gold !py-0.5 !px-2 text-[10.5px] inline-flex items-center gap-1">
                            <ShieldCheck className="w-3 h-3" /> Super Admin
                          </span>
                        ) : (
                          <span className="text-xs text-mist-400">Thành viên</span>
                        )}
                      </td>
                      <td className="text-right num text-xs whitespace-nowrap">
                        <span className="text-rose-500 font-semibold">❤️ {u.favorites}</span>
                        <span className="text-mist-500 mx-1">·</span>
                        <span className="text-gold-400">{u.shares} share</span>
                        <span className="text-mist-500 mx-1">·</span>
                        <span className="text-jade-400">{u.invites} mời</span>
                      </td>
                      <td className="text-right num text-[11px] text-mist-400 whitespace-nowrap">
                        {(u.created || '').slice(0, 16)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })()}
      </Panel>

      {/* Theo dõi Chia sẻ chi tiết: Phần nào được Share đi đâu? */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel>
          <SectionTitle
            kicker="Đo lường kênh lan truyền"
            title="Kênh được Share đi đâu & Phần nào hay được Share nhất"
            right={<Share2 className="w-4 h-4 text-gold-400" />}
          />
          {!data?.share_analytics?.total_events ? (
            <Empty
              title="Chưa có lượt Share nào được ghi nhận"
              hint="Khi khách bấm Share Facebook, Zalo hoặc Copy báo cáo (+10 lượt), hệ thống sẽ thống kê rõ kênh đích và nội dung được share tại đây."
            />
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="label-xs">Phân bổ theo kênh chia sẻ (Share đi đâu)</div>
                {data.share_analytics.by_channel.map((ch) => (
                  <div key={ch.channel} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-mist-100">{ch.label}</span>
                      <span className="num text-gold-400">
                        <b>{ch.count}</b> lượt ({ch.share_pct}%)
                      </span>
                    </div>
                    <Bar value={ch.count} max={data.share_analytics!.by_channel[0]?.count || 1} tone="#E8B44A" />
                  </div>
                ))}
              </div>

              <div className="space-y-2 pt-2 border-t border-white/[0.08]">
                <div className="label-xs">Phần / Nội dung được Share nhiều nhất</div>
                {data.share_analytics.by_item.map((it) => (
                  <div key={it.item} className="panel-flat px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-mist-100 truncate">{it.item}</div>
                      <div className="text-[11px] text-mist-400 truncate">Qua: {it.channels.join(', ')}</div>
                    </div>
                    <span className="chip chip-jade num shrink-0">{it.count} lượt</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel>
          <SectionTitle
            kicker="Nhật ký chi tiết theo thời gian thực"
            title="Lịch sử Share (Ai share · Phần nào · Đi đâu)"
            right={<Gift className="w-4 h-4 text-jade-400" />}
          />
          {!data?.share_analytics?.recent?.length ? (
            <Empty
              title="Chưa có nhật ký Share"
              hint="Mọi thao tác Share Facebook / Zalo / Copy link định giá đều tự động ghi vào đây."
            />
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {data.share_analytics.recent.map((sh) => (
                <div key={sh.id} className="panel-flat px-3 py-2.5 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="chip chip-gold !py-0 !px-2 text-[10.5px]">{sh.channel_label}</span>
                    <span className="num text-[10.5px] text-mist-500">{(sh.created_at || '').slice(0, 16)}</span>
                  </div>
                  <div className="font-semibold text-mist-100 leading-snug">{sh.shared_item}</div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-mist-400">
                    <span className="truncate">Người share: <b className="text-mist-200 font-mono">{sh.actor}</b></span>
                    <span className="shrink-0">Mục: {sh.tab_label}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Nguồn truy cập + Thiết bị + Thành phố */}
      <div className="grid gap-4 md:grid-cols-3">
        <Panel>
          <SectionTitle kicker="Kênh kéo Traffic" title="Nguồn truy cập (Referrer)" right={<Globe className="w-4 h-4 text-gold-400" />} />
          {!data?.referrers.length ? (
            <div className="text-mist-400 text-xs">Chưa có dữ liệu nguồn.</div>
          ) : (
            <div className="space-y-2">
              {data.referrers.map((r) => (
                <div key={r.source} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-mist-200 truncate">{r.source}</span>
                  <span className="num text-gold-400 shrink-0">{r.count} ({r.share_pct}%)</span>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel>
          <SectionTitle kicker="Nền tảng" title="Thiết bị người dùng" right={<Users className="w-4 h-4 text-jade-400" />} />
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="panel-flat p-3">
                <div className="flex items-center gap-1.5 text-mist-400 text-xs"><Monitor className="w-3.5 h-3.5" /> Desktop</div>
                <div className="num text-lg font-bold text-mist-50 mt-1">{data?.devices.desktop ?? 0}</div>
              </div>
              <div className="panel-flat p-3">
                <div className="flex items-center gap-1.5 text-mist-400 text-xs"><Smartphone className="w-3.5 h-3.5" /> Mobile</div>
                <div className="num text-lg font-bold text-jade-400 mt-1">{(data?.devices.mobile ?? 0) + (data?.devices.tablet ?? 0)}</div>
              </div>
            </div>
            <div className="h-2.5 rounded-full overflow-hidden flex bg-white/[0.06]">
              <div style={{ width: `${totalDev ? ((data?.devices.desktop || 0) / totalDev) * 100 : 50}%` }} className="bg-gold-400" />
              <div style={{ width: `${totalDev ? (((data?.devices.mobile || 0) + (data?.devices.tablet || 0)) / totalDev) * 100 : 50}%` }} className="bg-jade-400" />
            </div>
            <div className="text-mist-400 text-xs num">
              Tỷ lệ di động: <b className="text-mist-100">{t?.mobile_pct ?? 0}%</b>
            </div>
          </div>
        </Panel>

        <Panel>
          <SectionTitle kicker="Cloudflare Edge Geo" title="Thành phố truy cập" right={<Compass className="w-4 h-4 text-gold-400" />} />
          {!data?.cities.length ? (
            <div className="text-mist-400 text-xs">Chưa có dữ liệu địa lý.</div>
          ) : (
            <div className="space-y-2">
              {data.cities.map((c) => (
                <div key={c.city} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-mist-200 truncate">{c.city}</span>
                  <span className="num text-jade-400 shrink-0">{c.count} lượt</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {/* Luồng sự kiện gần nhất */}
      <Panel>
        <SectionTitle
          kicker="Realtime Feed"
          title="25 hoạt động truy cập gần nhất"
          right={<Activity className="w-4 h-4 text-jade-400" />}
        />
        {!data?.recent_events.length ? (
          <Empty title="Chưa có hoạt động nào" hint="Các thao tác xem tab, tìm kiếm, bấm bản đồ sẽ hiện tại đây theo thời gian thực." />
        ) : (
          <div className="scroller -mx-1 max-h-[340px] overflow-y-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Thời gian (UTC)</th>
                  <th>Hành động</th>
                  <th>Mục / Đối tượng</th>
                  <th>Vai trò</th>
                  <th>Thiết bị</th>
                  <th>Khu vực</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_events.map((ev) => (
                  <tr key={ev.id}>
                    <td className="num text-mist-400 whitespace-nowrap" style={{ fontSize: '11px' }}>{ev.created_at}</td>
                    <td className="text-mist-100 whitespace-nowrap">{ev.event_label}</td>
                    <td className="text-mist-300 max-w-[240px] truncate" title={ev.target || ev.tab_label}>
                      {ev.tab_label}{ev.target ? ` · ${ev.target}` : ''}
                    </td>
                    <td>
                      <span className={`chip !py-0 !px-1.5 ${ev.user_role === 'super_admin' ? 'chip-gold' : ev.user_role === 'user' ? 'chip-jade' : ''}`}>
                        {ev.user_role === 'super_admin' ? 'Admin' : ev.user_role === 'user' ? 'Member' : 'Khách'}
                      </span>
                    </td>
                    <td className="text-mist-400">{ev.device}</td>
                    <td className="text-mist-400 whitespace-nowrap">{ev.city}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      {/* Bảo vệ ngân sách cứng Cloudflare < $20/tháng (Cron 15p + KV Kill-Switch) */}
      <AdminCostGuardPanel />
      {/* Quản lý Hạn mức theo ngày (Daily Quota), Công tắc Kill-Switch & Pro Waitlist */}
      <AdminQuotaPanel />
    </div>
  );
}
