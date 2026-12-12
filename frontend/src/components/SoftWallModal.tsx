import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Crown, Gift, Loader2, Lock, Share2, Sparkles, Users, X } from 'lucide-react';
import { useQuota } from '../lib/quota';
import { useAdmin } from '../lib/auth';
import { getSession } from '../lib/session';

const FEAT_LABELS: Record<string, string> = {
  valuation: 'tra cứu định giá',
  parcel_gis: 'soi thông tin thửa GIS',
  market_drilldown: 'đào sâu biểu đồ 3 đường & quận/huyện',
  price_table: 'lọc sâu bảng giá',
  video_export: 'xuất video hồ sơ dự án',
  saved_projects: 'lưu hồ sơ dự án cá nhân',
};

function formatCountdown(resetIso: string): string {
  if (!resetIso) return '00:00 giờ VN';
  const diff = new Date(resetIso).getTime() - Date.now();
  if (!Number.isFinite(diff) || diff <= 0) return 'sắp làm mới';
  const h = Math.floor(diff / 3600_000);
  const m = Math.floor((diff % 3600_000) / 60_000);
  const s = Math.floor((diff % 60_000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function SoftWallModal() {
  const { wall, closeWall, openRewards } = useQuota();
  const { user, openAuthModal } = useAdmin();
  const [countdown, setCountdown] = useState('');
  const [wlBusy, setWlBusy] = useState(false);
  const [wlDone, setWlDone] = useState('');
  const [wlEmail, setWlEmail] = useState('');

  useEffect(() => {
    if (!wall) return;
    setWlDone('');
    setWlEmail(user?.email || '');
    setCountdown(formatCountdown(wall.reset_at_vn));
    const t = setInterval(() => setCountdown(formatCountdown(wall.reset_at_vn)), 1000);
    return () => clearInterval(t);
  }, [wall, user?.email]);

  if (!wall) return null;

  const isGuest = wall.action === 'LOGIN_REQUIRED' || wall.plan === 'guest';
  const featName = FEAT_LABELS[wall.feature] || wall.feature;

  async function joinWaitlist(e?: React.FormEvent) {
    e?.preventDefault();
    if (wlBusy) return;
    setWlBusy(true);
    try {
      const token = getSession()?.token;
      const r = await fetch('/api/waitlist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: token } : {}),
        },
        body: JSON.stringify({ email: wlEmail || user?.email, source_feat: wall?.feature }),
      });
      const d = (await r.json()) as { ok?: boolean; message?: string; error?: string };
      setWlDone(d.ok ? (d.message || 'Đã ghi nhận vào danh sách ưu tiên Pro!') : (d.error || 'Không gửi được.'));
    } catch {
      setWlDone('Lỗi kết nối, vui lòng thử lại.');
    } finally {
      setWlBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1250] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Thông báo giới hạn lượt miễn phí"
      onClick={closeWall}
    >
      <div
        className="panel w-full max-w-md p-5 sm:p-6 space-y-4 !border-gold-400/35 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="icon-tile">
              {isGuest ? <Lock className="w-4 h-4" /> : <Crown className="w-4 h-4" />}
            </span>
            <div>
              <div className="label-xs text-gold-400">
                {isGuest ? 'Mở khoá miễn phí bằng Gmail' : 'Hạn mức miễn phí hôm nay'}
              </div>
              <h3 className="font-display font-bold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-heading)' }}>
                {isGuest
                  ? wall.limit === 0
                    ? `Đăng nhập để dùng ${featName}`
                    : 'Nhận ngay 10 lượt định giá/ngày — Miễn phí 100%'
                  : `Bạn đã dùng hết ${wall.used}/${wall.limit} lượt ${featName}`}
              </h3>
            </div>
          </div>
          <button type="button" onClick={closeWall} className="btn btn-ghost !min-h-[32px] !p-1.5" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>

        {isGuest ? (
          <>
            <div className="panel-flat p-3.5 space-y-2 border border-jade-400/30">
              <div className="flex items-center gap-1.5 text-xs font-bold text-jade-400">
                <Gift className="w-4 h-4 shrink-0" /> Cần thêm lượt ngay lúc này? (Miễn phí)
              </div>
              <p className="text-[11.5px] text-mist-300 leading-relaxed">
                Chia sẻ trang lên Facebook/Zalo được cộng ngay <b>+10 lượt</b>, hoặc gửi link mời bạn bè để cả hai cùng nhận <b>+10 lượt/bạn</b>!
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    closeWall();
                    openRewards();
                  }}
                  className="btn btn-gold !min-h-[38px] !py-1.5 !px-2.5 text-xs"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" /> Share +10 lượt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeWall();
                    openRewards();
                  }}
                  className="btn !min-h-[38px] !py-1.5 !px-2.5 text-xs"
                >
                  <Users className="w-3.5 h-3.5 text-jade-400 shrink-0" /> Mời bạn +10
                </button>
              </div>
            </div>

            <p className="text-mist-300 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
              {wall.limit === 0
                ? `Tính năng ${featName} dành cho thành viên đã đăng nhập. Tạo tài khoản 1 chạm bằng Google hoàn toàn miễn phí.`
                : `Bạn đã dùng hết ${wall.limit} lượt trải nghiệm nhanh hôm nay. Đăng nhập Gmail để được cấp ngay 10 lượt mới ngay lập tức:`}
            </p>
            <ul className="space-y-2 text-mist-200" style={{ fontSize: 'var(--fs-micro)' }}>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-jade-400 shrink-0" /> <b>10 lượt định giá</b> &amp; <b>15 lượt soi thửa GIS</b> mỗi ngày
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-jade-400 shrink-0" /> Mở đầy đủ <b>5.070 lớp quy hoạch</b> phủ trên Google Vệ tinh
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-jade-400 shrink-0" /> Đào sâu <b>biểu đồ biên độ 3 đường</b> &amp; lưu hồ sơ dự án
              </li>
            </ul>

            <button
              type="button"
              onClick={() => {
                closeWall();
                openAuthModal('login');
              }}
              className="btn btn-gold w-full !min-h-[46px] !whitespace-normal text-center leading-snug !px-4 !py-2.5"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Tiếp tục với Google (Gmail) — Miễn phí</span>
            </button>

            <button
              type="button"
              onClick={() => {
                closeWall();
                openRewards();
              }}
              className="btn w-full !min-h-[42px] !whitespace-normal text-center leading-snug !px-4 !py-2 text-xs"
            >
              <Gift className="w-4 h-4 text-jade-400 shrink-0" />
              <span>Hoặc Share Facebook / Mời bạn bè → Nhận ngay +10 lượt miễn phí</span>
            </button>

            <div className="flex items-center justify-between text-mist-400 pt-1 border-t border-white/[0.07]" style={{ fontSize: '11px' }}>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-gold-400" /> Làm mới lượt sau: <b className="num text-mist-200">{countdown}</b>
              </span>
              <span>Tin nóng &amp; Heatmap 34 tỉnh vẫn mở tự do</span>
            </div>
          </>
        ) : (
          <>
            <div className="panel-flat p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="label-xs">Tự động làm mới lúc 00:00 (giờ VN)</div>
                <div className="num font-display font-bold text-gold-400 text-xl mt-0.5">{countdown}</div>
              </div>
              <Clock className="w-6 h-6 text-gold-400/70" />
            </div>

            <div className="panel-flat p-3.5 space-y-2 border border-jade-400/30">
              <div className="flex items-center gap-1.5 text-xs font-bold text-jade-400">
                <Gift className="w-4 h-4 shrink-0" /> Cần thêm lượt ngay lúc này? (Miễn phí)
              </div>
              <p className="text-[11.5px] text-mist-300 leading-relaxed">
                Chia sẻ trang lên Facebook/Zalo được cộng ngay <b>+10 lượt</b>, hoặc gửi link mời bạn bè để cả hai cùng nhận <b>+10 lượt/bạn</b>!
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    closeWall();
                    openRewards();
                  }}
                  className="btn btn-gold !min-h-[38px] !py-1.5 !px-2.5 text-xs"
                >
                  <Share2 className="w-3.5 h-3.5 shrink-0" /> Share +10 lượt
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closeWall();
                    openRewards();
                  }}
                  className="btn !min-h-[38px] !py-1.5 !px-2.5 text-xs"
                >
                  <Users className="w-3.5 h-3.5 text-jade-400 shrink-0" /> Mời bạn +10
                </button>
              </div>
            </div>

            <p className="text-mist-300 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
              Hiện hệ thống đang trong giai đoạn mở miễn phí (chưa thu phí). Nếu anh/chị là môi giới hoặc nhà đầu tư cần <b>100+ lượt/ngày</b>, đăng ký danh sách ưu tiên Gói Pro để nhận <b>14 ngày trải nghiệm sớm miễn phí</b> khi ra mắt:
            </p>

            {wlDone ? (
              <div className="panel-flat p-3 border border-jade-400/40 text-jade-300 flex items-center gap-2 text-sm">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {wlDone}
              </div>
            ) : (
              <form onSubmit={joinWaitlist} className="space-y-2.5">
                {!user?.email && (
                  <input
                    type="email"
                    required
                    value={wlEmail}
                    onChange={(e) => setWlEmail(e.target.value)}
                    placeholder="Email nhận ưu đãi Gói Pro…"
                    className="field w-full"
                  />
                )}
                <button type="submit" disabled={wlBusy} className="btn btn-gold w-full !min-h-[44px] !whitespace-normal text-center leading-snug !px-4 !py-2.5">
                  {wlBusy ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Crown className="w-4 h-4 shrink-0" />}
                  <span>Đăng ký ưu tiên Gói Pro (tặng 14 ngày)</span>
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
