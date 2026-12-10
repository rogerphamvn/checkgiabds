// First-party privacy-friendly event tracker gửi về /api/track trên Cloudflare Worker

const VID_KEY = 'dgd_vid_v1';
const SID_KEY = 'dgd_sid_v1';
export const CONSENT_KEY = 'dgd_consent_v2026';

export type ConsentChoice = {
  version: string;
  analytics: boolean;
  at: string;
};

export function getSavedConsent(): ConsentChoice | null {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ConsentChoice;
  } catch {
    return null;
  }
}

export function setSavedConsent(analytics: boolean): ConsentChoice {
  const c: ConsentChoice = { version: '2026-01', analytics, at: new Date().toISOString() };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(c));
  } catch {
    /* ignore */
  }
  return c;
}

export function getAnonVisitorId(): string {
  return getVisitorId();
}

function randId(prefix: string): string {
  try {
    const arr = new Uint8Array(9);
    crypto.getRandomValues(arr);
    return `${prefix}_${Array.from(arr, (b) => b.toString(36)).join('').slice(0, 14)}`;
  } catch {
    return `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

function getVisitorId(): string {
  try {
    let v = localStorage.getItem(VID_KEY);
    if (!v) {
      v = randId('v');
      localStorage.setItem(VID_KEY, v);
    }
    return v;
  } catch {
    return randId('v');
  }
}

function getSessionId(): string {
  try {
    let s = sessionStorage.getItem(SID_KEY);
    if (!s) {
      s = randId('s');
      sessionStorage.setItem(SID_KEY, s);
    }
    return s;
  } catch {
    return randId('s');
  }
}

export type TrackEventType =
  | 'page_view'
  | 'search_lookup'
  | 'heatmap_click'
  | 'market_search'
  | 'zoning_toggle'
  | 'auth_login'
  | 'auth_signup'
  | 'changelog_open';

export function trackEvent(
  eventType: TrackEventType,
  opts: { tab?: string; target?: string; userRole?: 'guest' | 'user' | 'super_admin' } = {},
): void {
  if (typeof window === 'undefined') return;
  // Tuân thủ Điều 9 Luật 91/2025/QH15: chỉ gửi sự kiện phân tích sau khi người dùng chủ động chấp thuận (hoặc Super Admin đang vận hành)
  const consent = getSavedConsent();
  if (opts.userRole !== 'super_admin' && (!consent || !consent.analytics)) return;
  try {
    const payload = JSON.stringify({
      event_type: eventType,
      tab: opts.tab || '',
      target: (opts.target || '').slice(0, 120),
      visitor_id: getVisitorId(),
      session_id: getSessionId(),
      user_role: opts.userRole || 'guest',
      referrer: document.referrer || '',
    });

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/track', blob);
      return;
    }

    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* không bao giờ làm gián đoạn trải nghiệm người dùng */
  }
}
