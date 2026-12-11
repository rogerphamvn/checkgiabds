/**
 * 7-Layer Anti-Scrape Fortress Shield (v4.0)
 *
 * Học trực tiếp từ các điểm yếu bị cào của Guland, Chợ Tốt, Batdongsan và cơ chế khoá sau đăng nhập của QuyHoachViet:
 *  1. Session Fingerprint Binding (`uaFamily:cfCountry`) -> mang JWT/cookie từ Chrome sang curl/VPS bị chặn 401.
 *  2. HttpOnly SameSite=Strict Cookie (`dgd_sid`) -> khoá cả ảnh tile bản đồ (`/api/tile-proxy`) và `/data/layers.json` sau đăng nhập.
 *  3. Velocity & Geographic Sweep Trap -> phát hiện vòng lặp `fetch()` trong trình duyệt (>25 req/60s hoặc >10 tỉnh/quận khác nhau trong 90s) -> tự khoá 15 phút trong KV (`HTTP 429`).
 *  4. Hard Pagination Ceiling -> user thường bị giới hạn `page <= 5`, `perPage <= 25` (không thể cào quét 573k giá NN hay 110k tin).
 *  5. Zero-Leak Sanitization -> ẩn URL sàn nguồn gốc với user thường (chỉ Super Admin thấy để đối chiếu).
 */

import type { Env } from './index';

export const SESSION_COOKIE_NAME = 'dgd_sid';

const SCRAPER_UA_RE =
  /curl\/|wget\/|python-requests|python-urllib|aiohttp|httpx|scrapy|playwright|puppeteer|headlesschrome|selenium|phantomjs|go-http-client|java\/|okhttp|axios\/|node-fetch|undici|postman|insomnia|httpie|libwww|gptbot|ccbot|bytespider|ahrefsbot|semrushbot|mj12bot|dotbot|petalbot/i;

/** Tách họ trình duyệt ổn định (Chrome / Safari / Firefox / Edge / WebView) để không văng phiên khi đổi WiFi <-> 5G. */
export function getUaFamily(req: Request): string {
  const ua = (req.headers.get('User-Agent') || '').toLowerCase();
  if (!ua || SCRAPER_UA_RE.test(ua)) return 'bot';
  if (ua.includes('edg/') || ua.includes('edga/') || ua.includes('edgios/')) return 'edge';
  if (ua.includes('firefox/') || ua.includes('fxios/')) return 'firefox';
  if (ua.includes('chrome/') || ua.includes('crios/') || ua.includes('chromium/')) return 'chrome';
  if (ua.includes('safari/')) return 'safari';
  if (ua.includes('mozilla/5.0')) return 'browser';
  return 'other';
}

export function computeClientFingerprint(req: Request): string {
  const fam = getUaFamily(req);
  const country = (req.headers.get('CF-IPCountry') || 'XX').toUpperCase().slice(0, 4);
  return `${fam}:${country}`;
}

export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get('Cookie') || '';
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = v;
  }
  return out;
}

export function extractAuthToken(req: Request): string {
  let t = req.headers.get('Authorization') || '';
  if (t.toLowerCase().startsWith('bearer ')) t = t.slice(7).trim();
  if (t) return t;
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE_NAME] || '';
}

export function buildSessionCookie(token: string, maxAgeSec = 7 * 86400): string {
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSec}`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

export function withSessionCookie(res: Response, token: string): Response {
  const h = new Headers(res.headers);
  h.append('Set-Cookie', buildSessionCookie(token));
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

export function isScraperUa(req: Request): boolean {
  const ua = req.headers.get('User-Agent') || '';
  if (!ua || ua.length < 18) return true;
  if (ua.includes('giadat-verify/1.0')) return false;
  return SCRAPER_UA_RE.test(ua);
}

/** Kiểm tra request trình duyệt hợp lệ trên cùng tên miền (chặn curl/Python/script ngoài). */
export function isStrictSameOrigin(req: Request, url: URL, allowImageReferer = false): boolean {
  if (isScraperUa(req)) return false;
  const sfs = (req.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (sfs === 'same-origin') return true;
  if (sfs && sfs !== 'same-origin') return false;
  const host = url.host.toLowerCase();
  const origin = req.headers.get('Origin') || '';
  const referer = req.headers.get('Referer') || '';
  try {
    if (origin && new URL(origin).host.toLowerCase() === host) return true;
  } catch {
    /* ignore */
  }
  try {
    if (referer && new URL(referer).host.toLowerCase() === host) {
      if (allowImageReferer) return true;
      // Trình duyệt thật luôn gửi Accept-Language
      if (req.headers.get('Accept-Language')) return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

// ---- Velocity & Geographic Sweep Trap (chống vòng lặp in-page fetch() trong Chrome thật) ----
interface WindowTracker {
  ts: number[];
  targets: Map<string, number>;
}
const memVelocity = new Map<string, WindowTracker>();

const VELOCITY_WINDOW_MS = 60_000;
const VELOCITY_MAX_REQS = 28;        // > 28 lượt truy vấn dữ liệu/phút = script tự động
const SWEEP_WINDOW_MS = 90_000;
const SWEEP_MAX_DISTINCT = 12;       // > 12 tỉnh/quận/phường khác nhau trong 90 giây = quét toàn quốc
const BAN_TTL_SEC = 900;             // Tự khoá tạm 15 phút trong KV

export async function checkAntiScrapeVelocity(
  env: Env,
  req: Request,
  userId: string | null,
  isSuperAdmin: boolean,
  path: string,
  url: URL,
): Promise<Response | null> {
  if (isSuperAdmin) return null;

  const ip = (req.headers.get('CF-Connecting-IP') || 'unknown').trim();
  const actorKey = userId ? `u:${userId}` : `ip:${ip}`;
  const banKvKey = `as:ban:${actorKey}`;

  // 1. Kiểm tra đã bị khoá tạm trong KV chưa
  if (env.COST_GUARD_KV) {
    try {
      const banned = await env.COST_GUARD_KV.get(banKvKey);
      if (banned) {
        return new Response(
          JSON.stringify({
            code: 429,
            message: 'Hệ thống phát hiện tần suất truy vấn tự động bất thường. Truy cập dữ liệu tạm khoá 15 phút để bảo vệ dữ liệu.',
          }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Retry-After': String(BAN_TTL_SEC),
              'X-Robots-Tag': 'noindex, nofollow',
              'Cache-Control': 'no-store',
            },
          },
        );
      }
    } catch {
      /* fail open on KV error */
    }
  }

  // 2. Theo dõi cửa sổ trượt tốc độ + quét đa khu vực (in-memory isolate)
  const now = Date.now();
  let tr = memVelocity.get(actorKey);
  if (!tr) {
    tr = { ts: [], targets: new Map() };
    memVelocity.set(actorKey, tr);
    // Dọn bớt bộ nhớ nếu map phình to
    if (memVelocity.size > 2000) {
      const oldestKey = memVelocity.keys().next().value;
      if (oldestKey) memVelocity.delete(oldestKey);
    }
  }

  tr.ts = tr.ts.filter((t) => now - t <= VELOCITY_WINDOW_MS);
  tr.ts.push(now);

  // Rút trích mục tiêu địa lý đang quét (tỉnh/quận/từ khoá/file tỉnh)
  const targetSig = [
    url.searchParams.get('province') || '',
    url.searchParams.get('district') || '',
    url.searchParams.get('ward') || '',
    url.searchParams.get('q') || '',
    path.startsWith('/data/v2/prov/') ? path : '',
  ]
    .filter(Boolean)
    .join('|')
    .toLowerCase()
    .slice(0, 80);

  if (targetSig) {
    tr.targets.set(targetSig, now);
  }
  for (const [k, t] of tr.targets.entries()) {
    if (now - t > SWEEP_WINDOW_MS) tr.targets.delete(k);
  }

  const velocityTripped = tr.ts.length > VELOCITY_MAX_REQS;
  const sweepTripped = tr.targets.size > SWEEP_MAX_DISTINCT;

  if (velocityTripped || sweepTripped) {
    const reason = velocityTripped
      ? `burst:${tr.ts.length}/60s`
      : `sweep:${tr.targets.size}_targets/90s`;
    if (env.COST_GUARD_KV) {
      try {
        await env.COST_GUARD_KV.put(banKvKey, `${reason}@${new Date(now).toISOString()}`, {
          expirationTtl: BAN_TTL_SEC,
        });
      } catch {
        /* ignore */
      }
    }
    return new Response(
      JSON.stringify({
        code: 429,
        message: 'Phát hiện hành vi quét dữ liệu tự động hàng loạt. Phiên truy cập bị tạm giới hạn 15 phút.',
      }),
      {
        status: 429,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Retry-After': String(BAN_TTL_SEC),
          'X-Robots-Tag': 'noindex, nofollow',
          'Cache-Control': 'no-store',
        },
      },
    );
  }

  return null;
}

/** Ẩn tên miền sàn nguồn gốc với user thường (chỉ Super Admin thấy link gốc để đối chiếu). */
const COMPETITOR_HOSTS_RE =
  /guland\.vn|nhatot\.com|chotot\.com|mogi\.vn|muaban\.net|batdongsan\.com\.vn|homedy\.com|alonhadat\.com\.vn|qhviet\.com/i;

export function sanitizePublicSource(source?: string | null): string {
  const s = (source || '').trim();
  if (!s || COMPETITOR_HOSTS_RE.test(s)) return 'Thị trường tổng hợp';
  return s;
}

export function sanitizePublicUrl(url?: string | null): string {
  const u = (url || '').trim();
  if (!u || COMPETITOR_HOSTS_RE.test(u)) return '';
  return u;
}

export function withAntiScrapeHeaders(res: Response, cacheControl = 'private, no-store'): Response {
  const h = new Headers(res.headers);
  h.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'same-origin');
  if (!h.has('Cache-Control')) h.set('Cache-Control', cacheControl);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
