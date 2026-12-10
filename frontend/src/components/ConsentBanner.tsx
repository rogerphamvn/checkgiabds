import { useEffect, useState } from 'react';
import { Cookie, ShieldCheck } from 'lucide-react';
import { getAnonVisitorId, getSavedConsent, setSavedConsent, trackEvent } from '../lib/tracker';
import { getSession } from '../lib/session';

type Props = {
  onOpenPrivacy: () => void;
};

export default function ConsentBanner({ onOpenPrivacy }: Props) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const saved = getSavedConsent();
    if (!saved) setVisible(true);
  }, []);

  if (!visible) return null;

  const choose = (analytics: boolean) => {
    const c = setSavedConsent(analytics);
    setVisible(false);
    const token = getSession()?.token;
    fetch('/api/consent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: token } : {}),
      },
      body: JSON.stringify({
        visitor_id: getAnonVisitorId(),
        consent_version: c.version,
        analytics_ok: analytics,
      }),
    }).catch(() => {});
    if (analytics) {
      const hash = window.location.hash.replace('#', '') || 'lookup';
      trackEvent('page_view', { tab: hash, userRole: token ? 'user' : 'guest' });
    }
  };

  return (
    <div
      className="fixed bottom-16 md:bottom-4 left-3 right-3 md:left-auto md:right-5 md:max-w-[460px] z-[1100] rounded-2xl p-4 border border-gold-400/30 shadow-2xl backdrop-blur-xl"
      style={{ background: 'rgba(8, 15, 12, 0.96)' }}
      role="region"
      aria-label="Chấp thuận bảo vệ dữ liệu cá nhân và Cookie"
    >
      <div className="flex items-start gap-2.5">
        <span className="icon-tile !w-8 !h-8 shrink-0">
          <Cookie className="w-4 h-4" />
        </span>
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 font-display font-bold text-mist-50 text-sm">
            Quyền riêng tư &amp; Dữ liệu cá nhân
            <ShieldCheck className="w-3.5 h-3.5 text-jade-400" />
          </div>
          <p className="text-mist-300 leading-relaxed" style={{ fontSize: '12px' }}>
            Theo <b>Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15</b> &amp; <b>NĐ 356/2025/NĐ-CP</b>, chúng tôi chỉ dùng cookie thiết yếu cho phiên đăng nhập/hạn mức ngày. Cookie phân tích lượt xem chỉ bật khi bạn chủ động đồng ý.{' '}
            <button type="button" onClick={onOpenPrivacy} className="text-gold-400 underline underline-offset-2">
              Xem chính sách
            </button>
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onClick={() => choose(true)} className="btn btn-gold !min-h-[34px] !py-1 !px-3.5 text-xs">
              Đồng ý tất cả
            </button>
            <button type="button" onClick={() => choose(false)} className="btn btn-ghost !min-h-[34px] !py-1 !px-3 text-xs">
              Chỉ cookie thiết yếu
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
