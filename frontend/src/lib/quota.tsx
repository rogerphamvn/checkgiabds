import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { getSession } from './session';
import { useAdmin } from './auth';

export type QuotaFeature =
  | 'valuation'
  | 'parcel_gis'
  | 'market_drilldown'
  | 'price_table'
  | 'video_export'
  | 'saved_projects';

export type FeatureQuota = {
  used: number;
  limit: number; // -1 = unlimited, 0 = locked
  remaining: number; // -1 = unlimited
};

export type BonusInfo = {
  total_today: number;
  shared_today: boolean;
  invite_count: number;
  invite_bonus: number;
  referral_code: string;
};

export type QuotaState = {
  enforced: boolean;
  waitlist_enabled: boolean;
  plan: 'guest' | 'free' | 'pro' | 'super_admin';
  date_vn: string;
  reset_at_vn: string;
  bonus?: BonusInfo;
  features: Record<string, FeatureQuota>;
};

export type SoftWallPayload = {
  feature: QuotaFeature;
  action: 'LOGIN_REQUIRED' | 'WAITLIST';
  plan: 'guest' | 'free' | 'pro' | 'super_admin';
  used: number;
  limit: number;
  reset_at_vn: string;
  reason?: string;
};

type QuotaCtx = {
  quota: QuotaState | null;
  loading: boolean;
  wall: SoftWallPayload | null;
  closeWall: () => void;
  openWall: (payload: SoftWallPayload) => void;
  rewardsOpen: boolean;
  openRewards: () => void;
  closeRewards: () => void;
  rewardToast: string;
  clearRewardToast: () => void;
  claimShare: (
    channel: string,
    detail?: { shared_item?: string; page_tab?: string; shared_url?: string },
  ) => Promise<{ ok: boolean; added: number; message?: string }>;
  refreshQuota: () => Promise<void>;
  /** Kiểm tra & tiêu thụ 1 lượt; trả về true nếu được phép, false nếu đụng trần (tự bật Soft Wall) */
  consume: (feature: QuotaFeature, dedupKey?: string) => Promise<boolean>;
};

const Ctx = createContext<QuotaCtx>({
  quota: null,
  loading: false,
  wall: null,
  closeWall: () => {},
  openWall: () => {},
  rewardsOpen: false,
  openRewards: () => {},
  closeRewards: () => {},
  rewardToast: '',
  clearRewardToast: () => {},
  claimShare: async () => ({ ok: false, added: 0 }),
  refreshQuota: async () => {},
  consume: async () => true,
});

export function QuotaProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAdmin();
  const [quota, setQuota] = useState<QuotaState | null>(null);
  const [loading, setLoading] = useState(false);
  const [wall, setWall] = useState<SoftWallPayload | null>(null);
  const [rewardsOpen, setRewardsOpen] = useState(false);
  const [rewardToast, setRewardToast] = useState('');

  // Bắt tham số ?ref=<code> khi người dùng mở link mời từ bạn bè
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const ref = (sp.get('ref') || '').trim();
      if (ref && /^[uc]_[a-zA-Z0-9_-]{3,48}$/.test(ref)) {
        localStorage.setItem('dgd_pending_ref', ref);
      }
    } catch {
      /* ignore */
    }
  }, []);

  const refreshQuota = useCallback(async () => {
    setLoading(true);
    try {
      const token = getSession()?.token;
      const r = await fetch('/api/me/quota', {
        credentials: 'same-origin',
        headers: token ? { Authorization: token } : {},
      });
      if (r.ok) {
        const d = (await r.json()) as QuotaState & { ok?: boolean };
        if (d.ok) setQuota(d);
      }
    } catch {
      /* bỏ qua lỗi mạng tạm thời */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    refreshQuota();
  }, [ready, user?.id, refreshQuota]);

  // Tự động cộng +10 lượt cho cả người mời & người được mời ngay khi đăng nhập qua ?ref=
  useEffect(() => {
    if (!ready || !user?.id) return;
    let pending = '';
    try {
      pending = localStorage.getItem('dgd_pending_ref') || '';
    } catch {
      return;
    }
    if (!pending) return;
    const token = getSession()?.token;
    if (!token) return;
    fetch('/api/rewards/claim-invite', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Authorization: token },
      body: JSON.stringify({ ref_code: pending }),
    })
      .then((r) => r.json())
      .then((d: { ok?: boolean; added?: number; message?: string }) => {
        try {
          localStorage.removeItem('dgd_pending_ref');
        } catch { /* ignore */ }
        if (d.ok && (d.added || 0) > 0) {
          setRewardToast(d.message || '🎉 Bạn vừa nhận +10 lượt tra cứu thưởng từ lời mời bạn bè!');
          refreshQuota();
        }
      })
      .catch(() => {});
  }, [ready, user?.id, refreshQuota]);

  const claimShare = useCallback(
    async (channel: string, detail?: { shared_item?: string; page_tab?: string; shared_url?: string }) => {
      try {
        const token = getSession()?.token;
        const r = await fetch('/api/rewards/share', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: token } : {}),
          },
          body: JSON.stringify({
            channel,
            shared_item: detail?.shared_item || '',
            page_tab: detail?.page_tab || '',
            shared_url: detail?.shared_url || '',
          }),
        });
        const d = (await r.json().catch(() => ({}))) as { ok?: boolean; added?: number; message?: string };
        await refreshQuota();
        if (d.ok && (d.added || 0) > 0) {
          setWall(null);
          setRewardToast(d.message || '🎉 Đã cộng ngay +10 lượt tra cứu từ chia sẻ!');
        }
        return { ok: Boolean(d.ok), added: Number(d.added || 0), message: d.message };
      } catch {
        return { ok: false, added: 0, message: 'Không thể kết nối máy chủ, thử lại sau.' };
      }
    },
    [refreshQuota],
  );

  const consume = useCallback(
    async (feature: QuotaFeature, dedupKey?: string): Promise<boolean> => {
      // Super Admin hoặc đang tắt enforcement -> cho qua tức thì
      if (quota?.plan === 'super_admin' || (quota && !quota.enforced)) return true;
      try {
        const token = getSession()?.token;
        const r = await fetch('/api/quota/consume', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: token } : {}),
          },
          body: JSON.stringify({ feature_key: feature, dedup_key: dedupKey || '' }),
        });
        const d = (await r.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          action?: 'LOGIN_REQUIRED' | 'WAITLIST';
          plan?: QuotaState['plan'];
          used?: number;
          limit?: number;
          remaining?: number;
          reset_at_vn?: string;
          reason?: string;
        };

        if (r.status === 429 || d.error === 'QUOTA_EXCEEDED') {
          setWall({
            feature,
            action: d.action || (user ? 'WAITLIST' : 'LOGIN_REQUIRED'),
            plan: d.plan || quota?.plan || (user ? 'free' : 'guest'),
            used: d.used ?? 0,
            limit: d.limit ?? 0,
            reset_at_vn: d.reset_at_vn || quota?.reset_at_vn || '',
            reason: d.reason,
          });
          refreshQuota();
          return false;
        }

        if (r.ok && d.ok) {
          setQuota((prev) =>
            prev
              ? {
                  ...prev,
                  features: {
                    ...prev.features,
                    [feature]: {
                      used: d.used ?? (prev.features[feature]?.used ?? 0),
                      limit: d.limit ?? (prev.features[feature]?.limit ?? -1),
                      remaining: d.remaining ?? -1,
                    },
                  },
                }
              : prev,
          );
          return true;
        }
        return true;
      } catch {
        return true;
      }
    },
    [quota, user, refreshQuota],
  );

  return (
    <Ctx.Provider
      value={{
        quota,
        loading,
        wall,
        closeWall: () => setWall(null),
        openWall: setWall,
        rewardsOpen,
        openRewards: () => setRewardsOpen(true),
        closeRewards: () => setRewardsOpen(false),
        rewardToast,
        clearRewardToast: () => setRewardToast(''),
        claimShare,
        refreshQuota,
        consume,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useQuota() {
  return useContext(Ctx);
}
