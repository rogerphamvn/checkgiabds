/**
 * Traffic Analytics (GA4-style first-party trên Cloudflare D1) + Public Changelog API
 */

import type { Env } from './index';

const SEC_NOSTORE: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

function jsonRes(data: unknown, status = 200, cacheSec = 0): Response {
  const headers = { ...SEC_NOSTORE };
  if (cacheSec > 0) headers['Cache-Control'] = `public, max-age=${cacheSec}`;
  return new Response(JSON.stringify(data), { status, headers });
}

function makeId(prefix: string): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const buf = crypto.getRandomValues(new Uint8Array(12));
  return `${prefix}_${Array.from(buf, (b) => chars[b % chars.length]).join('')}`;
}

function nowIso(): string {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

function detectDevice(ua: string): 'mobile' | 'tablet' | 'desktop' {
  const s = ua.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/.test(s)) return 'tablet';
  if (/mobi|iphone|ipod|android|blackberry|iemobile|opera mini/.test(s)) return 'mobile';
  return 'desktop';
}

function cleanReferrer(raw?: string): string {
  const s = (raw || '').trim();
  if (!s) return 'direct';
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    if (
      !host ||
      host.includes('checkgiabds-worker.workers.dev') ||
      host === 'checkgiabds.online' ||
      host.endsWith('.checkgiabds.online') ||
      host === 'localhost'
    ) return 'direct';
    return host.slice(0, 80);
  } catch {
    return s.slice(0, 80) || 'direct';
  }
}

const ALLOWED_EVENTS = new Set([
  'page_view',
  'search_lookup',
  'heatmap_click',
  'market_search',
  'zoning_toggle',
  'auth_login',
  'auth_signup',
  'changelog_open',
  'share_reward',
  'invite_reward',
  'favorite_add',
]);

const TAB_LABELS: Record<string, string> = {
  lookup: 'Tra cứu & Dashboard',
  project: 'Hồ sơ dự án',
  zoning: 'Bản đồ quy hoạch',
  market: 'Bảng giá thị trường',
  atlas: 'Toàn cảnh thị trường',
  news: 'Tin nóng BĐS',
  land: 'Bảng giá đất công bố',
  data: 'Kho bảng giá',
  agents: 'AI Agent & MCP',
  analytics: 'Thống kê Traffic',
  settings: 'Hệ thống',
  growth: 'Share / Mời bạn',
  favorites: 'Khu vực yêu thích',
};

const EVENT_LABELS: Record<string, string> = {
  page_view: 'Xem mục / trang',
  search_lookup: 'Tra cứu toạ độ / địa chỉ',
  heatmap_click: 'Bấm ô Heatmap / Tỉnh',
  market_search: 'Tìm đường / loại đất',
  zoning_toggle: 'Bật lớp quy hoạch',
  auth_login: 'Đăng nhập',
  auth_signup: 'Đăng ký mới',
  changelog_open: 'Mở Nhật ký cập nhật',
  share_reward: 'Chia sẻ nhận +10 lượt',
  invite_reward: 'Mời bạn thành công (+10)',
  favorite_add: 'Thả tim khu vực yêu thích',
};

/** POST /api/track — Ghi nhận sự kiện truy cập (first-party, không chặn trình duyệt) */
export async function trackEventApi(env: Env, req: Request): Promise<Response> {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonRes({ ok: false }, 400);
  }

  const eventType = String(body.event_type || 'page_view').trim();
  if (!ALLOWED_EVENTS.has(eventType)) {
    return jsonRes({ ok: false, error: 'unsupported_event' }, 400);
  }

  const tab = String(body.tab || '').trim().slice(0, 40);
  const target = String(body.target || '').trim().slice(0, 120);
  const visitorId = String(body.visitor_id || '').trim().slice(0, 64) || makeId('v');
  const sessionId = String(body.session_id || '').trim().slice(0, 64) || makeId('s');
  const rawRole = String(body.user_role || 'guest').trim();
  const userRole = ['guest', 'user', 'super_admin'].includes(rawRole) ? rawRole : 'guest';
  const referrer = cleanReferrer(String(body.referrer || ''));
  const device = detectDevice(req.headers.get('User-Agent') || '');
  const cf = (req as Request & { cf?: { country?: string; city?: string } }).cf;
  const country = String(cf?.country || '').slice(0, 8);
  const city = String(cf?.city || '').slice(0, 64);

  await env.DB.prepare(
    `INSERT INTO analytics_events (id, event_type, tab, target, visitor_id, session_id, user_role, device, referrer, country, city, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  )
    .bind(makeId('ev'), eventType, tab, target, visitorId, sessionId, userRole, device, referrer, country, city, nowIso())
    .run();

  return jsonRes({ ok: true }, 200);
}

type EventRow = {
  id: string;
  event_type: string;
  tab: string;
  target: string;
  visitor_id: string;
  session_id: string;
  user_role: string;
  device: string;
  referrer: string;
  country: string;
  city: string;
  created_at: string;
};

/** GET /api/admin/analytics?days=7&exclude_admin=0 — Dashboard Traffic giống Google Analytics (Super Admin only) */
export async function adminAnalyticsApi(env: Env, url: URL): Promise<Response> {
  const daysRaw = Number(url.searchParams.get('days') || '7');
  const days = daysRaw === 1 ? 1 : daysRaw === 30 ? 30 : 7;
  const excludeAdmin = url.searchParams.get('exclude_admin') === '1';

  const nowMs = Date.now();
  const sinceMs = nowMs - (days - 1) * 86_400_000;
  const sinceDate = new Date(sinceMs).toISOString().slice(0, 10) + ' 00:00:00';
  const onlineSince = new Date(nowMs - 15 * 60_000).toISOString().replace('T', ' ').slice(0, 19);

  const sql = excludeAdmin
    ? `SELECT * FROM analytics_events WHERE created_at >= ? AND user_role != 'super_admin' ORDER BY created_at DESC LIMIT 20000`
    : `SELECT * FROM analytics_events WHERE created_at >= ? ORDER BY created_at DESC LIMIT 20000`;

  const res = await env.DB.prepare(sql).bind(sinceDate).all<EventRow>();
  const rows = res.results || [];

  const onlineVisitors = new Set<string>();
  const allVisitors = new Set<string>();
  const allSessions = new Set<string>();
  const signedVisitors = new Set<string>();
  const guestVisitors = new Set<string>();

  let pageviews = 0;
  let searches = 0;
  let signups = 0;

  // Khởi tạo đủ từng ngày trong khoảng chọn để biểu đồ không bị đứt trục X
  const dailyMap = new Map<string, { date: string; label: string; pageviews: number; visitors: Set<string>; searches: number }>();
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(nowMs - i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const label = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    dailyMap.set(iso, { date: iso, label, pageviews: 0, visitors: new Set(), searches: 0 });
  }

  const tabStats = new Map<string, { views: number; visitors: Set<string> }>();
  const actionStats = new Map<string, number>();
  const targetStats = new Map<string, { target: string; event_type: string; count: number }>();
  const refStats = new Map<string, number>();
  const cityStats = new Map<string, number>();
  const devices = { desktop: 0, mobile: 0, tablet: 0 };
  const deviceByVisitor = new Map<string, 'desktop' | 'mobile' | 'tablet'>();

  for (const r of rows) {
    allVisitors.add(r.visitor_id);
    allSessions.add(r.session_id);
    if (r.created_at >= onlineSince) onlineVisitors.add(r.visitor_id);
    if (r.user_role === 'guest') guestVisitors.add(r.visitor_id);
    else signedVisitors.add(r.visitor_id);

    if (!deviceByVisitor.has(r.visitor_id)) {
      const dev = r.device === 'mobile' ? 'mobile' : r.device === 'tablet' ? 'tablet' : 'desktop';
      deviceByVisitor.set(r.visitor_id, dev);
      devices[dev] += 1;
    }

    actionStats.set(r.event_type, (actionStats.get(r.event_type) || 0) + 1);

    const dayKey = r.created_at.slice(0, 10);
    const dBucket = dailyMap.get(dayKey);
    if (dBucket) dBucket.visitors.add(r.visitor_id);

    if (r.event_type === 'page_view') {
      pageviews += 1;
      if (dBucket) dBucket.pageviews += 1;
      const t = r.tab || 'lookup';
      let ts = tabStats.get(t);
      if (!ts) {
        ts = { views: 0, visitors: new Set() };
        tabStats.set(t, ts);
      }
      ts.views += 1;
      ts.visitors.add(r.visitor_id);

      const ref = r.referrer || 'direct';
      refStats.set(ref, (refStats.get(ref) || 0) + 1);

      const cityLabel = r.city ? `${r.city}${r.country ? `, ${r.country}` : ''}` : r.country || 'Không rõ';
      cityStats.set(cityLabel, (cityStats.get(cityLabel) || 0) + 1);
    }

    if (r.event_type === 'search_lookup' || r.event_type === 'market_search' || r.event_type === 'heatmap_click') {
      searches += 1;
      if (dBucket) dBucket.searches += 1;
    }
    if (r.event_type === 'auth_signup') signups += 1;

    if (r.target && r.event_type !== 'page_view') {
      const key = `${r.event_type}|${r.target}`;
      const cur = targetStats.get(key);
      if (cur) cur.count += 1;
      else targetStats.set(key, { target: r.target, event_type: r.event_type, count: 1 });
    }
  }

  // Tổng số tài khoản + Danh sách User (Gmail/Email) + Top Yêu thích + Share chi tiết
  const [usersRes, favTopRes, favPerUserRes, bonusPerUserRes, refPerUserRes, shareEventsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT id, email, name, role, auth_provider, created FROM users ORDER BY created DESC LIMIT 300`,
    )
      .all<{ id: string; email: string; name: string; role: string; auth_provider: string; created: string }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(
      `SELECT target_key, target_type, label, province, MAX(price_m2) AS price_m2, COUNT(*) AS hearts, MAX(created_at) AS latest
       FROM user_favorites
       GROUP BY target_key
       ORDER BY hearts DESC, latest DESC
       LIMIT 20`,
    )
      .all<{ target_key: string; target_type: string; label: string; province: string; price_m2: number; hearts: number; latest: string }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(`SELECT subject_key, COUNT(*) AS n FROM user_favorites GROUP BY subject_key`)
      .all<{ subject_key: string; n: number }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(`SELECT subject_key, bonus_type, COUNT(*) AS n FROM quota_bonuses GROUP BY subject_key, bonus_type`)
      .all<{ subject_key: string; bonus_type: string; n: number }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(`SELECT referrer_key, COUNT(*) AS n FROM referral_claims GROUP BY referrer_key`)
      .all<{ referrer_key: string; n: number }>()
      .catch(() => ({ results: [] })),
    env.DB.prepare(
      `SELECT id, tab, target, visitor_id, session_id, user_role, referrer, created_at
       FROM analytics_events
       WHERE event_type = 'share_reward'
       ORDER BY created_at DESC
       LIMIT 100`,
    )
      .all<{ id: string; tab: string; target: string; visitor_id: string; session_id: string; user_role: string; referrer: string; created_at: string }>()
      .catch(() => ({ results: [] })),
  ]);

  const allUsers = usersRes.results || [];
  const usersRow = { n: allUsers.length };
  const userById = new Map<string, { email: string; name: string; auth_provider: string }>();
  for (const u of allUsers) userById.set(u.id, { email: u.email, name: u.name, auth_provider: u.auth_provider });

  const favBySubj = new Map<string, number>();
  let totalFavorites = 0;
  for (const f of favPerUserRes.results || []) {
    const cnt = Number(f.n || 0);
    favBySubj.set(f.subject_key, cnt);
    totalFavorites += cnt;
  }

  const sharesBySubj = new Map<string, number>();
  let totalShareBonuses = 0;
  for (const b of bonusPerUserRes.results || []) {
    const cnt = Number(b.n || 0);
    if (b.bonus_type === 'share_social') {
      sharesBySubj.set(b.subject_key, (sharesBySubj.get(b.subject_key) || 0) + cnt);
      totalShareBonuses += cnt;
    }
  }

  const invitesBySubj = new Map<string, number>();
  let totalInvites = 0;
  for (const rc of refPerUserRes.results || []) {
    const cnt = Number(rc.n || 0);
    invitesBySubj.set(rc.referrer_key, cnt);
    totalInvites += cnt;
  }

  // Thống kê đăng ký theo ngày + Gmail vs Email/Mật khẩu
  const dailySignupMap = new Map<string, { date: string; label: string; total: number; gmail: number }>();
  for (const [k, d] of dailyMap.entries()) {
    dailySignupMap.set(k, { date: d.date, label: d.label, total: 0, gmail: 0 });
  }
  let googleOauthCount = 0;
  let gmailCount = 0;
  let newInPeriod = 0;
  const registeredUsers = allUsers.map((u) => {
    const em = (u.email || '').trim().toLowerCase();
    const isGoogle = (u.auth_provider || '').toLowerCase() === 'google';
    const isGmail = isGoogle || em.endsWith('@gmail.com');
    if (isGoogle) googleOauthCount += 1;
    if (isGmail) gmailCount += 1;
    const dayKey = (u.created || '').slice(0, 10);
    if ((u.created || '') >= sinceDate) newInPeriod += 1;
    const bucket = dailySignupMap.get(dayKey);
    if (bucket) {
      bucket.total += 1;
      if (isGmail) bucket.gmail += 1;
    }
    const sk = `u:${u.id}`;
    return {
      id: u.id,
      email: u.email,
      name: u.name || '',
      role: u.role || 'user',
      auth_provider: isGoogle ? 'google' : 'password',
      is_gmail: isGmail,
      created: u.created,
      favorites: favBySubj.get(sk) || 0,
      shares: sharesBySubj.get(sk) || 0,
      invites: invitesBySubj.get(sk) || 0,
    };
  });

  const usersOverview = {
    total: allUsers.length,
    google_oauth: googleOauthCount,
    gmail_accounts: gmailCount,
    password_accounts: Math.max(0, allUsers.length - googleOauthCount),
    new_in_period: newInPeriod,
    daily_signups: [...dailySignupMap.values()],
  };

  // Phân tích chi tiết phần nào được Share đi đâu
  const CHANNEL_LABELS: Record<string, string> = {
    facebook: 'Facebook',
    zalo: 'Zalo / Native Share',
    copy: 'Copy Link chia sẻ',
    lookup_share: 'Báo cáo định giá (Zalo/FB)',
    social: 'Mạng xã hội',
  };
  const shareChannelCounts = new Map<string, number>();
  const shareItemCounts = new Map<string, { item: string; count: number; channels: Set<string> }>();
  const recentShares: {
    id: string;
    channel: string;
    channel_label: string;
    shared_item: string;
    tab: string;
    tab_label: string;
    actor: string;
    user_role: string;
    created_at: string;
  }[] = [];

  for (const ev of shareEventsRes.results || []) {
    let channel = (ev.referrer && ev.referrer !== 'direct' ? ev.referrer : '') || 'social';
    let sharedItem = 'Trang chủ checkgiabds.online';
    const rawTarget = (ev.target || '').trim();
    if (rawTarget.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawTarget) as { channel?: string; item?: string };
        if (parsed.channel) channel = parsed.channel;
        if (parsed.item) sharedItem = parsed.item;
      } catch { /* ignore */ }
    } else if (rawTarget) {
      if (rawTarget in CHANNEL_LABELS) channel = rawTarget;
      else sharedItem = rawTarget;
    }
    const chLabel = CHANNEL_LABELS[channel] || channel;
    shareChannelCounts.set(channel, (shareChannelCounts.get(channel) || 0) + 1);

    const curItem = shareItemCounts.get(sharedItem);
    if (curItem) {
      curItem.count += 1;
      curItem.channels.add(chLabel);
    } else {
      shareItemCounts.set(sharedItem, { item: sharedItem, count: 1, channels: new Set([chLabel]) });
    }

    let actor = 'Khách vãng lai';
    if (ev.session_id && ev.session_id.includes('@')) {
      actor = ev.session_id;
    } else if (ev.visitor_id && ev.visitor_id.startsWith('u:')) {
      const uid = ev.visitor_id.slice(2);
      actor = userById.get(uid)?.email || `Thành viên (${uid.slice(0, 6)})`;
    }

    if (recentShares.length < 30) {
      recentShares.push({
        id: ev.id,
        channel,
        channel_label: chLabel,
        shared_item: sharedItem,
        tab: ev.tab || 'lookup',
        tab_label: TAB_LABELS[ev.tab] || ev.tab || 'Tra cứu',
        actor,
        user_role: ev.user_role || 'guest',
        created_at: ev.created_at,
      });
    }
  }

  const totalShareEvents = (shareEventsRes.results || []).length;
  const shareAnalytics = {
    total_events: totalShareEvents,
    by_channel: [...shareChannelCounts.entries()]
      .map(([channel, count]) => ({
        channel,
        label: CHANNEL_LABELS[channel] || channel,
        count,
        share_pct: totalShareEvents > 0 ? Number(((count / totalShareEvents) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.count - a.count),
    by_item: [...shareItemCounts.values()]
      .map((x) => ({ item: x.item, count: x.count, channels: [...x.channels] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 15),
    recent: recentShares,
  };

  const topFavorites = favTopRes.results || [];
  const growthSummary = {
    share_claims: totalShareBonuses,
    invite_claims: totalInvites,
    total_favorites: totalFavorites,
    favorite_users: favBySubj.size,
  };

  const topTabs = [...tabStats.entries()]
    .map(([tab, st]) => ({
      tab,
      label: TAB_LABELS[tab] || tab,
      views: st.views,
      visitors: st.visitors.size,
      share_pct: pageviews > 0 ? Number(((st.views / pageviews) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.views - a.views);

  const topActions = [...actionStats.entries()]
    .map(([event_type, count]) => ({
      event_type,
      label: EVENT_LABELS[event_type] || event_type,
      count,
    }))
    .sort((a, b) => b.count - a.count);

  const topTargets = [...targetStats.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const referrers = [...refStats.entries()]
    .map(([source, count]) => ({
      source: source === 'direct' ? 'Trực tiếp (Direct)' : source,
      count,
      share_pct: pageviews > 0 ? Number(((count / pageviews) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const cities = [...cityStats.entries()]
    .map(([city, count]) => ({ city, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  const daily = [...dailyMap.values()].map((d) => ({
    date: d.date,
    label: d.label,
    pageviews: d.pageviews,
    visitors: d.visitors.size,
    searches: d.searches,
  }));

  const totalDeviceVisitors = devices.desktop + devices.mobile + devices.tablet;

  return jsonRes({
    ok: true,
    days,
    exclude_admin: excludeAdmin,
    online_15m: onlineVisitors.size,
    totals: {
      pageviews,
      unique_visitors: allVisitors.size,
      sessions: allSessions.size,
      searches,
      signups,
      total_registered_users: usersRow?.n ?? 0,
      signed_in_visitors: signedVisitors.size,
      guest_visitors: guestVisitors.size,
      events_total: rows.length,
      avg_views_per_session: allSessions.size > 0 ? Number((pageviews / allSessions.size).toFixed(1)) : 0,
      mobile_pct: totalDeviceVisitors > 0 ? Number((((devices.mobile + devices.tablet) / totalDeviceVisitors) * 100).toFixed(1)) : 0,
    },
    daily,
    top_tabs: topTabs,
    top_actions: topActions,
    top_targets: topTargets,
    top_favorites: topFavorites,
    growth_summary: growthSummary,
    users_overview: usersOverview,
    registered_users: registeredUsers,
    share_analytics: shareAnalytics,
    referrers,
    devices,
    cities,
    recent_events: rows.slice(0, 25).map((r) => ({
      id: r.id,
      event_type: r.event_type,
      event_label: EVENT_LABELS[r.event_type] || r.event_type,
      tab: r.tab,
      tab_label: TAB_LABELS[r.tab] || r.tab,
      target: r.target,
      user_role: r.user_role,
      device: r.device,
      referrer: r.referrer,
      city: r.city ? `${r.city}${r.country ? `, ${r.country}` : ''}` : r.country || '—',
      created_at: r.created_at,
    })),
  });
}

// =========================================================================
// PUBLIC CHANGELOG + SUPER ADMIN PUBLISH
// =========================================================================

type ChangelogRow = {
  id: string;
  version: string;
  release_date: string;
  title: string;
  category: string;
  summary: string;
  highlights_json: string;
  created_at: string;
};

export async function listChangelogApi(env: Env): Promise<Response> {
  const res = await env.DB.prepare(
    'SELECT * FROM changelog_entries ORDER BY release_date DESC, version DESC, created_at DESC LIMIT 50',
  ).all<ChangelogRow>();

  const items = (res.results || []).map((r) => {
    let highlights: string[] = [];
    try {
      const parsed = JSON.parse(r.highlights_json);
      if (Array.isArray(parsed)) highlights = parsed.map((x) => String(x));
    } catch {
      /* ignore */
    }
    return {
      id: r.id,
      version: r.version,
      release_date: r.release_date,
      title: r.title,
      category: r.category,
      summary: r.summary,
      highlights,
      created_at: r.created_at,
    };
  });

  return jsonRes({ ok: true, items }, 200, 60);
}

export async function createChangelogApi(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const version = String(body.version || '').trim().slice(0, 24);
  const title = String(body.title || '').trim().slice(0, 160);
  const summary = String(body.summary || '').trim().slice(0, 600);
  const category = String(body.category || 'feature').trim().slice(0, 24);
  const releaseDate = String(body.release_date || new Date().toISOString().slice(0, 10)).trim().slice(0, 10);
  const highlights = Array.isArray(body.highlights)
    ? body.highlights.map((x) => String(x).trim()).filter(Boolean).slice(0, 12)
    : String(body.highlights || '')
        .split('\n')
        .map((x) => x.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 12);

  if (!version || !title) {
    return jsonRes({ ok: false, error: 'Thiếu phiên bản hoặc tiêu đề cập nhật.' }, 400);
  }

  const id = makeId('cl');
  await env.DB.prepare(
    'INSERT INTO changelog_entries (id, version, release_date, title, category, summary, highlights_json, created_at) VALUES (?,?,?,?,?,?,?,?)',
  )
    .bind(id, version, releaseDate, title, category, summary, JSON.stringify(highlights), nowIso())
    .run();

  return jsonRes({ ok: true, id }, 201);
}

export async function deleteChangelogApi(env: Env, id: string): Promise<Response> {
  await env.DB.prepare('DELETE FROM changelog_entries WHERE id = ?').bind(id).run();
  return jsonRes({ ok: true });
}
