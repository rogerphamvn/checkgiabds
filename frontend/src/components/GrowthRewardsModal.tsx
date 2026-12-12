import { useState } from 'react';
import { Check, Copy, Gift, Heart, Share2, Sparkles, Trash2, Users, X } from 'lucide-react';
import { useQuota } from '../lib/quota';
import { useFavorites } from '../lib/favorites';
import { fmtTrM2 } from '../lib/analytics';

export default function GrowthRewardsModal() {
  const { quota, rewardsOpen, closeRewards, claimShare } = useQuota();
  const { items: favs, toggleFav } = useFavorites();
  const [busy, setBusy] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [notice, setNotice] = useState('');

  if (!rewardsOpen) return null;

  const bonus = quota?.bonus;
  const refCode = bonus?.referral_code || '';
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://checkgiabds.online';
  const inviteUrl = refCode ? `${origin}/?ref=${encodeURIComponent(refCode)}` : `${origin}/`;
  const shareText = `Tra nhanh mặt bằng giá đất thị trường & Bảng giá đất công bố 2026 tại một chỗ, đỡ phải mò nhiều trang: ${inviteUrl}`;

  const doShare = async (channel: 'facebook' | 'zalo' | 'copy') => {
    setBusy(true);
    setNotice('');
    try {
      if (channel === 'facebook') {
        const fbUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(inviteUrl)}&quote=${encodeURIComponent(shareText)}`;
        window.open(fbUrl, '_blank', 'noopener,noreferrer,width=640,height=560');
      } else if (channel === 'zalo') {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
          await navigator.share({
            title: 'Định Giá Đất — Tra nhanh giá đất toàn quốc',
            text: shareText,
            url: inviteUrl,
          }).catch(() => {});
        } else {
          await navigator.clipboard.writeText(shareText).catch(() => {});
          setCopiedShare(true);
          setTimeout(() => setCopiedShare(false), 2200);
        }
      } else {
        await navigator.clipboard.writeText(shareText).catch(() => {});
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2200);
      }

      const rawHash = typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '';
      const tabNames: Record<string, string> = {
        '': 'Trang chủ / Tra cứu',
        lookup: 'Trang chủ / Tra cứu',
        zoning: 'Bản đồ quy hoạch',
        market: 'Bảng giá thị trường',
        land: 'Bảng giá đất công bố 2026',
        atlas: 'Toàn cảnh thị trường 34 tỉnh',
        news: 'Tin nóng BĐS',
        project: 'Hồ sơ dự án',
      };
      const curTab = rawHash || 'lookup';
      const curItem = tabNames[rawHash] || `Mục: ${curTab}`;
      const res = await claimShare(channel, {
        shared_item: curItem,
        page_tab: curTab,
        shared_url: inviteUrl,
      });
      setNotice(res.message || (res.added ? 'Đã cộng +10 lượt tra cứu ngay hôm nay!' : 'Đã nhận lượt chia sẻ hôm nay.'));
    } finally {
      setBusy(false);
    }
  };

  const copyInvite = async () => {
    await navigator.clipboard.writeText(inviteUrl).catch(() => {});
    setCopiedInvite(true);
    setTimeout(() => setCopiedInvite(false), 2200);
  };

  return (
    <div
      className="fixed inset-0 z-[1250] flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Nhận thêm lượt tra cứu & Khu vực yêu thích"
      onClick={closeRewards}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto panel p-4 sm:p-6 space-y-4 !border-gold-400/35 shadow-2xl"
        style={{ background: 'var(--surface-raised)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="icon-tile">
              <Gift className="w-4 h-4" />
            </span>
            <div>
              <div className="label-xs text-gold-400">Ưu đãi thành viên · Miễn phí 100%</div>
              <h3 className="font-display font-bold text-mist-50 text-base sm:text-lg leading-tight">
                Nhận thêm +10 lượt &amp; Khu vực yêu thích
              </h3>
            </div>
          </div>
          <button type="button" onClick={closeRewards} className="btn btn-ghost !min-h-[32px] !p-1.5" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Trạng thái lượt thưởng hiện có */}
        <div className="grid grid-cols-3 gap-2">
          <div className="panel-flat p-2.5 text-center">
            <div className="label-xs">Thưởng hôm nay</div>
            <div className="num font-display font-extrabold text-gold-400 text-lg mt-0.5">
              +{bonus?.total_today ?? 0}
            </div>
          </div>
          <div className="panel-flat p-2.5 text-center">
            <div className="label-xs">Đã mời bạn</div>
            <div className="num font-display font-extrabold text-jade-400 text-lg mt-0.5">
              {bonus?.invite_count ?? 0} bạn
            </div>
          </div>
          <div className="panel-flat p-2.5 text-center">
            <div className="label-xs">Đã thả tim</div>
            <div className="num font-display font-extrabold text-rose-500 text-lg mt-0.5">
              {favs.length} khu
            </div>
          </div>
        </div>

        {notice && (
          <div className="rounded-xl px-3.5 py-2.5 bg-jade-500/12 border border-jade-400/35 text-xs font-medium text-jade-400 flex items-center gap-2">
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* 1. SHARE SOCIAL +10 LƯỢT */}
        <div className="panel-flat p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-mist-50 text-sm">
              <Share2 className="w-4 h-4 text-gold-400 shrink-0" />
              <span>Chia sẻ trang lên Mạng xã hội</span>
            </div>
            <span className={`chip !py-0.5 !px-2 text-[11px] ${bonus?.shared_today ? 'chip-jade' : 'chip-gold'}`}>
              {bonus?.shared_today ? 'Đã nhận +10 hôm nay' : '+10 lượt ngay'}
            </span>
          </div>
          <p className="text-mist-400 text-xs leading-relaxed">
            Bấm 1 chạm để chia sẻ <b>checkgiabds.online</b> lên Facebook, Zalo hoặc gửi nhóm bạn bè — hệ thống tự cộng ngay <b>+10 lượt tra cứu</b> hôm nay.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => doShare('facebook')}
              className="btn btn-gold !min-h-[40px] !py-2 !px-3 text-xs"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>Share Facebook</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => doShare('zalo')}
              className="btn !min-h-[40px] !py-2 !px-3 text-xs"
            >
              <Share2 className="w-3.5 h-3.5 text-jade-400 shrink-0" />
              <span>Gửi Zalo / Share</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => doShare('copy')}
              className="btn !min-h-[40px] !py-2 !px-3 text-xs"
            >
              {copiedShare ? <Check className="w-3.5 h-3.5 text-jade-400 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
              <span>{copiedShare ? 'Đã chép +10!' : 'Copy link (+10)'}</span>
            </button>
          </div>
        </div>

        {/* 2. INVITE BẠN BÈ +10 LƯỢT / BẠN */}
        <div className="panel-flat p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-mist-50 text-sm">
              <Users className="w-4 h-4 text-jade-400 shrink-0" />
              <span>Mời bạn bè cùng tra giá đất</span>
            </div>
            <span className="chip chip-jade !py-0.5 !px-2 text-[11px]">+10 lượt / bạn</span>
          </div>
          <p className="text-mist-400 text-xs leading-relaxed">
            Gửi link mời riêng bên dưới cho bạn bè hoặc đồng nghiệp môi giới. Khi bạn của bạn đăng nhập miễn phí qua link này, <b>cả hai đều được cộng thêm +10 lượt/ngày</b> (tối đa +100 lượt/ngày).
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              readOnly
              value={inviteUrl}
              onFocus={(e) => e.currentTarget.select()}
              className="field !min-h-[38px] !py-1.5 !text-xs font-mono flex-1"
            />
            <button
              type="button"
              onClick={copyInvite}
              className="btn btn-gold !min-h-[38px] !py-1.5 !px-3.5 text-xs shrink-0"
            >
              {copiedInvite ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedInvite ? 'Đã copy link mời' : 'Copy link mời'}</span>
            </button>
          </div>
        </div>

        {/* 3. DANH SÁCH KHU VỰC ĐÃ THẢ TIM ❤️ */}
        <div className="panel-flat p-3.5 sm:p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-display font-bold text-mist-50 text-sm">
              <Heart className="w-4 h-4 text-rose-500 fill-rose-500 shrink-0" />
              <span>Khu vực bạn đã thả tim ({favs.length})</span>
            </div>
          </div>
          {favs.length === 0 ? (
            <p className="text-mist-400 text-xs">
              Chưa có khu vực yêu thích nào. Bấm vào biểu tượng trái tim ❤️ ở góc thẻ giá hoặc tên Tỉnh/Quận/Phường/Đường để lưu theo dõi nhanh!
            </p>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {favs.map((f) => (
                <div
                  key={f.target_key}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-black/20 border border-white/[0.08]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-mist-100 truncate">{f.label}</div>
                    <div className="text-[11px] text-mist-400 truncate">
                      {f.province ? `${f.province} · ` : ''}
                      {f.price_m2 ? fmtTrM2(f.price_m2) : 'Đang theo dõi'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFav(f)}
                    className="p-1.5 rounded-lg text-mist-400 hover:text-rose-400 transition-colors shrink-0"
                    title="Bỏ khỏi yêu thích"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
