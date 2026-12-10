/**
 * Freemium Daily Quota Engine + Pro Waitlist + Data Privacy Consent (Decree 13 / Luật BVDLCN)
 *
 * - Reset chuẩn 00:00:00 giờ Việt Nam (UTC+7).
 * - User đăng nhập: đếm theo `u:<user_id>` (không chặn oan Wifi công ty).
 * - Khách vãng lai (Guest): Dual-key Cookie HMAC `dg_anon_id` + IP hash mềm (2x).
 * - Deduplication trong ngày: tra lại cùng vị trí / F5 không trừ thêm lượt.
 * - Super Admin: bypass 100% + chỉnh trực tiếp hạn mức & công tắc Kill-Switch ngay trên UI.
 */

import type { Env } from './index';

export type QuotaFeature =
  | 'valuation'
  | 'parcel_gis'
  | 'market_drilldown'
  | 'price_table'
  | 'video_export'
  | 'saved_projects';

export type PlanTier = 'guest' | 'free' | 'pro' | 'super_admin';

export const FEATURE_META: { key: QuotaFeature; label: string; desc: string }[] = [
  { key: 'valuation', label: 'Tra cứu định giá', desc: 'Định vị toạ độ / link Google Maps / địa chỉ' },
  { key: 'parcel_gis', label: 'Soi thông tin thửa GIS', desc: 'Bấm điểm trên bản đồ xem mã đất & diện tích' },
  { key: 'market_drilldown', label: 'Đào sâu Quận & Biểu đồ 3 đường', desc: 'Bấm sâu từ Heatmap / Bảng 34 tỉnh' },
  { key: 'price_table', label: 'Lọc bảng giá sâu', desc: 'Truy vấn 157k dòng giá NN & 33k tin thị trường' },
  { key: 'video_export', label: 'Xuất Video hồ sơ', desc: 'Render video hồ sơ dự án' },
  { key: 'saved_projects', label: 'Lưu hồ sơ dự án', desc: 'Số hồ sơ cá nhân được lưu trữ' },
];

const DEFAULT_LIMITS: Record<'guest' | 'free' | 'pro', Record<QuotaFeature, number>> = {
  guest: { valuation: 3, parcel_gis: 3, market_drilldown: 2, price_table: 5, video_export: 0, saved_projects: 0 },
  free: { valuation: 10, parcel_gis: 15, market_drilldown: 10, price_table: 20, video_export: 1, saved_projects: 3 },
  pro: { valuation: 100, parcel_gis: 300, market_drilldown: 300, price_table: 300, video_export: 15, saved_projects: -1 },
};

const SEC_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

function jsonRes(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...SEC_HEADERS, ...extraHeaders } });
}

function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function makeId(prefix: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const buf = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${Array.from(buf, (b) => chars[b % chars.length]).join('')}`;
}

/** Ngày hiện tại theo múi giờ Việt Nam (UTC+7): YYYY-MM-DD */
export function getDateVn(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}

/** Mốc reset kế tiếp 00:00:00+07:00 của ngày mai */
export function getResetAtVn(): string {
  const tomorrow = new Date(Date.now() + 7 * 3600_000 + 86_400_000).toISOString().slice(0, 10);
  return `${tomorrow}T00:00:00+07:00`;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = req.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

async function resolveAnonCookie(req: Request, env: Env): Promise<{ anonId: string; setCookie?: string }> {
  const cookies = parseCookies(req);
  const raw = cookies.dg_anon_id || '';
  const secret = env.AUTH_SECRET || 'dgd_fallback_secret';
  if (raw.includes('.')) {
    const [id, sig] = raw.split('.');
    if (id && sig) {
      const expected = (await sha256Hex(`${id}:${secret}`)).slice(0, 16);
      if (sig === expected) return { anonId: id };
    }
  }
  const newAnon = makeId('a');
  const sig = (await sha256Hex(`${newAnon}:${secret}`)).slice(0, 16);
  const val = `${newAnon}.${sig}`;
  return {
    anonId: newAnon,
    setCookie: `dg_anon_id=${val}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`,
  };
}

// Cache cấu hình 45 giây trên isolate để giảm D1 read
let cfgCache: {
  at: number;
  enforced: boolean;
  waitlistEnabled: boolean;
  limits: Record<'guest' | 'free' | 'pro', Record<QuotaFeature, number>>;
} | null = null;

export function invalidateQuotaCache() {
  cfgCache = null;
}

async function loadQuotaConfig(env: Env) {
  if (cfgCache && Date.now() - cfgCache.at < 45_000) return cfgCache;
  const limits: Record<'guest' | 'free' | 'pro', Record<QuotaFeature, number>> = {
    guest: { ...DEFAULT_LIMITS.guest },
    free: { ...DEFAULT_LIMITS.free },
    pro: { ...DEFAULT_LIMITS.pro },
  };
  let enforced = true;
  let waitlistEnabled = true;

  try {
    const [qRes, sRes] = await Promise.all([
      env.DB.prepare('SELECT plan, feature_key, daily_limit FROM quota_configs').all<{ plan: string; feature_key: string; daily_limit: number }>(),
      env.DB.prepare('SELECT key, value FROM app_settings').all<{ key: string; value: string }>(),
    ]);
    for (const r of qRes.results || []) {
      if ((r.plan === 'guest' || r.plan === 'free' || r.plan === 'pro') && r.feature_key in limits[r.plan]) {
        limits[r.plan][r.feature_key as QuotaFeature] = Number(r.daily_limit);
      }
    }
    for (const s of sRes.results || []) {
      if (s.key === 'quota_enforced') enforced = s.value !== '0';
      if (s.key === 'pro_waitlist_enabled') waitlistEnabled = s.value !== '0';
    }
  } catch {
    /* bảng chưa migrate -> dùng mặc định */
  }

  cfgCache = { at: Date.now(), enforced, waitlistEnabled, limits };
  return cfgCache;
}

type AuthIdentity = { id: string; email: string; role?: string } | null;

async function resolvePlan(env: Env, user: AuthIdentity, isSuperAdmin: boolean): Promise<PlanTier> {
  if (isSuperAdmin) return 'super_admin';
  if (!user) return 'guest';
  try {
    const row = await env.DB.prepare('SELECT plan, expires_at FROM user_plans WHERE user_id = ?')
      .bind(user.id)
      .first<{ plan: string; expires_at: string }>();
    if (row?.plan === 'pro') {
      if (!row.expires_at || row.expires_at >= getDateVn()) return 'pro';
    }
  } catch {
    /* ignore */
  }
  return 'free';
}

async function getUsedMap(env: Env, dateVn: string, subjectKey: string): Promise<Map<string, { used: number; dedup: string[] }>> {
  const out = new Map<string, { used: number; dedup: string[] }>();
  try {
    const res = await env.DB.prepare('SELECT feature_key, used_count, dedup_keys FROM daily_usage WHERE date_vn = ? AND subject_key = ?')
      .bind(dateVn, subjectKey)
      .all<{ feature_key: string; used_count: number; dedup_keys: string }>();
    for (const r of res.results || []) {
      let dedup: string[] = [];
      try {
        const parsed = JSON.parse(r.dedup_keys || '[]');
        if (Array.isArray(parsed)) dedup = parsed.map(String);
      } catch {
        /* ignore */
      }
      out.set(r.feature_key, { used: Number(r.used_count || 0), dedup });
    }
  } catch {
    /* ignore */
  }
  return out;
}

/** GET /api/me/quota — Trả toàn bộ trạng thái hạn mức hôm nay cho UI Quota Pill */
export async function getMyQuotaApi(env: Env, req: Request, user: AuthIdentity, isSuperAdmin: boolean): Promise<Response> {
  const cfg = await loadQuotaConfig(env);
  const plan = await resolvePlan(env, user, isSuperAdmin);
  const dateVn = getDateVn();
  const resetAtVn = getResetAtVn();

  let subjectKey = user ? `u:${user.id}` : '';
  const extraHeaders: Record<string, string> = {};
  if (!user) {
    const { anonId, setCookie } = await resolveAnonCookie(req, env);
    subjectKey = `c:${anonId}`;
    if (setCookie) extraHeaders['Set-Cookie'] = setCookie;
  }

  const usedMap = plan === 'super_admin' ? new Map() : await getUsedMap(env, dateVn, subjectKey);
  const features: Record<string, { used: number; limit: number; remaining: number }> = {};

  for (const fm of FEATURE_META) {
    if (plan === 'super_admin' || !cfg.enforced) {
      features[fm.key] = { used: usedMap.get(fm.key)?.used ?? 0, limit: -1, remaining: -1 };
    } else {
      const lim = cfg.limits[plan][fm.key];
      const used = usedMap.get(fm.key)?.used ?? 0;
      const remaining = lim < 0 ? -1 : Math.max(0, lim - used);
      features[fm.key] = { used, limit: lim, remaining };
    }
  }

  return jsonRes(
    {
      ok: true,
      enforced: cfg.enforced,
      waitlist_enabled: cfg.waitlistEnabled,
      plan,
      date_vn: dateVn,
      reset_at_vn: resetAtVn,
      features,
    },
    200,
    extraHeaders,
  );
}

/** POST /api/quota/consume — Kiểm tra & trừ 1 lượt (có chống trừ oan khi tra cùng vị trí trong ngày) */
export async function consumeQuotaApi(env: Env, req: Request, user: AuthIdentity, isSuperAdmin: boolean): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const feature = String(body.feature_key || '').trim() as QuotaFeature;
  const dedupKey = String(body.dedup_key || '').trim().slice(0, 120);

  if (!FEATURE_META.some((f) => f.key === feature)) {
    return jsonRes({ ok: false, error: 'invalid_feature' }, 400);
  }

  const cfg = await loadQuotaConfig(env);
  const plan = await resolvePlan(env, user, isSuperAdmin);
  const dateVn = getDateVn();
  const resetAtVn = getResetAtVn();

  if (plan === 'super_admin' || !cfg.enforced) {
    return jsonRes({ ok: true, plan, feature, used: 0, limit: -1, remaining: -1, reset_at_vn: resetAtVn });
  }

  const limit = cfg.limits[plan][feature];
  if (limit < 0) {
    return jsonRes({ ok: true, plan, feature, used: 0, limit: -1, remaining: -1, reset_at_vn: resetAtVn });
  }

  const extraHeaders: Record<string, string> = {};
  let primaryKey = '';
  let ipSoftKey = '';

  if (user) {
    primaryKey = `u:${user.id}`;
  } else {
    const { anonId, setCookie } = await resolveAnonCookie(req, env);
    if (setCookie) extraHeaders['Set-Cookie'] = setCookie;
    primaryKey = `c:${anonId}`;
    const rawIp = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || '';
    if (rawIp) {
      const h = (await sha256Hex(`${rawIp}:${dateVn}:${env.AUTH_SECRET || 'dgd'}`)).slice(0, 16);
      ipSoftKey = `ip:${h}`;
    }
  }

  if (limit === 0) {
    return jsonRes(
      {
        ok: false,
        error: 'QUOTA_EXCEEDED',
        action: plan === 'guest' ? 'LOGIN_REQUIRED' : 'WAITLIST',
        feature,
        plan,
        used: 0,
        limit: 0,
        remaining: 0,
        reset_at_vn: resetAtVn,
      },
      429,
      extraHeaders,
    );
  }

  const curRow = await env.DB.prepare('SELECT used_count, dedup_keys FROM daily_usage WHERE date_vn = ? AND subject_key = ? AND feature_key = ?')
    .bind(dateVn, primaryKey, feature)
    .first<{ used_count: number; dedup_keys: string }>();

  const curUsed = Number(curRow?.used_count || 0);
  let dedupList: string[] = [];
  try {
    const p = JSON.parse(curRow?.dedup_keys || '[]');
    if (Array.isArray(p)) dedupList = p.map(String);
  } catch {
    /* ignore */
  }

  // Không trừ lượt oan nếu tra lại cùng toạ độ / tỉnh trong cùng ngày VN
  if (dedupKey && dedupList.includes(dedupKey)) {
    return jsonRes(
      {
        ok: true,
        deduped: true,
        plan,
        feature,
        used: curUsed,
        limit,
        remaining: Math.max(0, limit - curUsed),
        reset_at_vn: resetAtVn,
      },
      200,
      extraHeaders,
    );
  }

  // Kiểm tra trần mềm IP cho Guest (2x limit) để hạn chế mở nhiều tab ẩn danh mà không chặn Wifi chung
  if (plan === 'guest' && ipSoftKey) {
    const ipRow = await env.DB.prepare('SELECT used_count FROM daily_usage WHERE date_vn = ? AND subject_key = ? AND feature_key = ?')
      .bind(dateVn, ipSoftKey, feature)
      .first<{ used_count: number }>();
    const ipUsed = Number(ipRow?.used_count || 0);
    if (ipUsed >= limit * 2) {
      return jsonRes(
        {
          ok: false,
          error: 'QUOTA_EXCEEDED',
          action: 'LOGIN_REQUIRED',
          reason: 'ip_soft_cap',
          feature,
          plan,
          used: Math.max(curUsed, limit),
          limit,
          remaining: 0,
          reset_at_vn: resetAtVn,
        },
        429,
        extraHeaders,
      );
    }
  }

  if (curUsed >= limit) {
    return jsonRes(
      {
        ok: false,
        error: 'QUOTA_EXCEEDED',
        action: plan === 'guest' ? 'LOGIN_REQUIRED' : 'WAITLIST',
        feature,
        plan,
        used: curUsed,
        limit,
        remaining: 0,
        reset_at_vn: resetAtVn,
      },
      429,
      extraHeaders,
    );
  }

  const nextUsed = curUsed + 1;
  const nextDedup = dedupKey ? [...dedupList, dedupKey].slice(-50) : dedupList;
  const ts = nowIso();

  const batch: D1PreparedStatement[] = [
    env.DB.prepare(
      `INSERT INTO daily_usage (date_vn, subject_key, feature_key, used_count, dedup_keys, updated_at)
       VALUES (?,?,?,?,?,?)
       ON CONFLICT(date_vn, subject_key, feature_key) DO UPDATE SET
         used_count = used_count + 1,
         dedup_keys = excluded.dedup_keys,
         updated_at = excluded.updated_at`,
    ).bind(dateVn, primaryKey, feature, 1, JSON.stringify(nextDedup), ts),
  ];

  if (plan === 'guest' && ipSoftKey) {
    batch.push(
      env.DB.prepare(
        `INSERT INTO daily_usage (date_vn, subject_key, feature_key, used_count, dedup_keys, updated_at)
         VALUES (?,?,?,?,?,?)
         ON CONFLICT(date_vn, subject_key, feature_key) DO UPDATE SET
           used_count = used_count + 1,
           updated_at = excluded.updated_at`,
      ).bind(dateVn, ipSoftKey, feature, 1, '[]', ts),
    );
  }

  await env.DB.batch(batch);

  return jsonRes(
    {
      ok: true,
      plan,
      feature,
      used: nextUsed,
      limit,
      remaining: Math.max(0, limit - nextUsed),
      reset_at_vn: resetAtVn,
    },
    200,
    extraHeaders,
  );
}

/** POST /api/waitlist — Đăng ký danh sách ưu tiên Gói Pro (1 chạm) */
export async function joinWaitlistApi(env: Env, req: Request, user: AuthIdentity): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const email = (user?.email || String(body.email || '')).trim().toLowerCase();
  const sourceFeat = String(body.source_feat || 'valuation').trim().slice(0, 40);
  if (!email || !email.includes('@')) {
    return jsonRes({ ok: false, error: 'Email không hợp lệ.' }, 400);
  }
  await env.DB.prepare(
    'INSERT OR IGNORE INTO pro_waitlist (id, user_id, email, source_feat, created_at) VALUES (?,?,?,?,?)',
  )
    .bind(makeId('wl'), user?.id || '', email, sourceFeat, nowIso())
    .run();
  return jsonRes({ ok: true, email, message: 'Đã ghi nhận vào danh sách ưu tiên Gói Pro (tặng 14 ngày trải nghiệm khi ra mắt).' });
}

/** POST /api/consent — Lưu dấu vết chấp thuận xử lý dữ liệu cá nhân theo Luật BVDLCN / NĐ 13 */
export async function saveConsentApi(env: Env, req: Request, user: AuthIdentity): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const visitorId = String(body.visitor_id || '').trim().slice(0, 64) || makeId('v');
  const analyticsOk = body.analytics_ok ? 1 : 0;
  const version = String(body.consent_version || '2026-01').slice(0, 24);
  await env.DB.prepare(
    'INSERT INTO user_consents (id, visitor_id, user_id, consent_version, analytics_ok, created_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(makeId('cs'), visitorId, user?.id || '', version, analyticsOk, nowIso())
    .run();
  return jsonRes({ ok: true, analytics_ok: Boolean(analyticsOk), consent_version: version });
}

/** GET /api/me/export-data — Quyền truy cập & trích xuất dữ liệu cá nhân của chủ thể dữ liệu */
export async function exportMyDataApi(env: Env, user: AuthIdentity): Promise<Response> {
  if (!user) return jsonRes({ ok: false, error: 'Cần đăng nhập để trích xuất dữ liệu cá nhân.' }, 401);
  const [uRow, usageRes, wlRow, csRes] = await Promise.all([
    env.DB.prepare('SELECT id, email, name, role, auth_provider, created, updated FROM users WHERE id = ?').bind(user.id).first(),
    env.DB.prepare('SELECT date_vn, feature_key, used_count, updated_at FROM daily_usage WHERE subject_key = ? ORDER BY date_vn DESC LIMIT 100')
      .bind(`u:${user.id}`)
      .all(),
    env.DB.prepare('SELECT email, source_feat, created_at FROM pro_waitlist WHERE email = ?').bind(user.email).first(),
    env.DB.prepare('SELECT consent_version, analytics_ok, created_at FROM user_consents WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .bind(user.id)
      .all(),
  ]);
  return jsonRes({
    ok: true,
    exported_at: nowIso(),
    legal_basis: 'Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 & Nghị định số 356/2025/NĐ-CP',
    profile: uRow,
    usage_history: usageRes.results || [],
    pro_waitlist: wlRow || null,
    consent_records: csRes.results || [],
  });
}

/** DELETE /api/me/delete-data — Quyền yêu cầu xoá dữ liệu cá nhân (thực thi ngay < 72h) */
export async function deleteMyDataApi(env: Env, user: AuthIdentity, isSuperAdmin: boolean): Promise<Response> {
  if (!user) return jsonRes({ ok: false, error: 'Cần đăng nhập.' }, 401);
  if (isSuperAdmin) return jsonRes({ ok: false, error: 'Không thể tự xoá tài khoản Super Admin tại đây.' }, 400);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM daily_usage WHERE subject_key = ?').bind(`u:${user.id}`),
    env.DB.prepare('DELETE FROM user_plans WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM pro_waitlist WHERE email = ? OR user_id = ?').bind(user.email, user.id),
    env.DB.prepare('DELETE FROM user_consents WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
  ]);
  return jsonRes({ ok: true, message: 'Toàn bộ tài khoản và dữ liệu cá nhân của bạn đã được xoá vĩnh viễn.' });
}

// =========================================================================
// SUPER ADMIN QUOTA & WAITLIST CONTROL
// =========================================================================

export async function adminGetQuotaConfigApi(env: Env): Promise<Response> {
  const cfg = await loadQuotaConfig(env);
  const today = getDateVn();
  const [usageRes, wlRes] = await Promise.all([
    env.DB.prepare(
      'SELECT feature_key, SUM(used_count) AS total_used, COUNT(*) AS subjects FROM daily_usage WHERE date_vn = ? GROUP BY feature_key',
    )
      .bind(today)
      .all<{ feature_key: string; total_used: number; subjects: number }>(),
    env.DB.prepare('SELECT id, email, source_feat, created_at FROM pro_waitlist ORDER BY created_at DESC LIMIT 100').all(),
  ]);

  return jsonRes({
    ok: true,
    enforced: cfg.enforced,
    waitlist_enabled: cfg.waitlistEnabled,
    date_vn: today,
    features: FEATURE_META,
    limits: cfg.limits,
    today_usage: usageRes.results || [],
    waitlist: wlRes.results || [],
  });
}

export async function adminUpdateQuotaConfigApi(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const ts = nowIso();
  const stmts: D1PreparedStatement[] = [];

  if (typeof body.enforced === 'boolean') {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
      ).bind('quota_enforced', body.enforced ? '1' : '0', ts),
    );
  }
  if (typeof body.waitlist_enabled === 'boolean') {
    stmts.push(
      env.DB.prepare(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
      ).bind('pro_waitlist_enabled', body.waitlist_enabled ? '1' : '0', ts),
    );
  }

  const limits = body.limits as Record<string, Record<string, number>> | undefined;
  if (limits && typeof limits === 'object') {
    for (const plan of ['guest', 'free', 'pro'] as const) {
      const pMap = limits[plan];
      if (!pMap || typeof pMap !== 'object') continue;
      for (const fm of FEATURE_META) {
        if (fm.key in pMap) {
          const val = Math.max(-1, Math.min(10000, Math.round(Number(pMap[fm.key]))));
          if (Number.isFinite(val)) {
            stmts.push(
              env.DB.prepare(
                'INSERT INTO quota_configs (plan, feature_key, daily_limit, updated_at) VALUES (?,?,?,?) ON CONFLICT(plan, feature_key) DO UPDATE SET daily_limit=excluded.daily_limit, updated_at=excluded.updated_at',
              ).bind(plan, fm.key, val, ts),
            );
          }
        }
      }
    }
  }

  if (stmts.length) await env.DB.batch(stmts);
  invalidateQuotaCache();
  return adminGetQuotaConfigApi(env);
}

/** Dọn bản ghi daily_usage cũ hơn 30 ngày trong Daily Cron */
export async function cleanupOldUsage(env: Env): Promise<void> {
  try {
    const cutoff = new Date(Date.now() + 7 * 3600_000 - 30 * 86_400_000).toISOString().slice(0, 10);
    await env.DB.prepare('DELETE FROM daily_usage WHERE date_vn < ?').bind(cutoff).run();
  } catch {
    /* ignore */
  }
}
