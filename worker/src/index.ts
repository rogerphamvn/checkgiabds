/**
 * Định Giá Đất — Cloudflare Worker
 *
 * - Phục vụ SPA tĩnh (frontend/dist) qua Workers Static Assets.
 * - /api/* : lớp API tương thích PocketBase 0.23 (đúng hợp đồng PRD §7.2) chạy trên D1,
 *   để frontend, collector/push.py và tools/verify-live.sh dùng nguyên vẹn, không sửa.
 *
 * Không hardcode domain/key (I1): ADMIN_EMAIL, AUTH_SECRET là secret của Worker.
 */

import {
  activateProviderApi,
  adminChatApi,
  adminChatHistoryApi,
  createMcpTokenApi,
  deleteMcpTokenApi,
  deleteProviderApi,
  handleMcpApi,
  landPricesLookupApi,
  listMcpTokensApi,
  listNewsApi,
  listProvidersApi,
  recentListingsApi,
  refreshHotNews,
  runDeepResearchApi,
  saveProviderApi,
  searchAllApi,
  testProviderApi,
} from './hub';
import { areaDrilldownApi, canonicalProvince, marketHeatmapApi, priceHistoryApi } from './analytics';
import { landPricesOverviewApi } from './landOverview';
import {
  adminAnalyticsApi,
  createChangelogApi,
  deleteChangelogApi,
  listChangelogApi,
  trackEventApi,
} from './telemetry';
import {
  adminGetQuotaConfigApi,
  adminUpdateQuotaConfigApi,
  claimInviteRewardApi,
  claimShareRewardApi,
  cleanupOldUsage,
  consumeQuotaApi,
  deleteMyDataApi,
  exportMyDataApi,
  getMyQuotaApi,
  joinWaitlistApi,
  listFavoritesApi,
  saveConsentApi,
  toggleFavoriteApi,
} from './quota';
import {
  lookupNationalParcel,
  parcelEndpointApi,
  parcelStatsApi,
  wardZoningSearchApi,
} from './parcels';
import {
  adminGetCostGuardApi,
  adminRefreshCostGuardApi,
  adminToggleCostGuardApi,
  checkBotShield,
  checkKillSwitchResponse,
  runCostGuardAudit,
} from './costGuard';
import {
  checkAntiScrapeVelocity,
  clearSessionCookie,
  computeClientFingerprint,
  extractAuthToken,
  isStrictSameOrigin,
  withAntiScrapeHeaders,
  withSessionCookie,
} from './antiscrape';
import {
  serveAiPluginJson,
  serveFaqAeoPage,
  serveLlmsTxt,
  serveProvinceDirectorySeo,
  serveProvinceSeoPage,
  serveSeoSitemap,
} from './seo';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  COST_GUARD_KV?: KVNamespace;
  AUTH_SECRET: string;
  ADMIN_EMAIL: string;
  GOOGLE_CLIENT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
  CF_ACCOUNT_ID?: string;
  LOGIN_LIMITER?: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
  API_LIMITER?: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
  HEAVY_LIMITER?: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
}

type FieldType = 'text' | 'number' | 'bool' | 'date';
type Schema = Record<string, FieldType>;

const COLLECTIONS: Record<string, Schema> = {
  listings: {
    source: 'text', url: 'text', title: 'text', addr: 'text', district: 'text', province: 'text',
    province_new: 'text', ward: 'text', land_type: 'text', land_group: 'text',
    area_m2: 'number', price_vnd: 'number', price_per_m2: 'number', price_kind: 'text',
    posted_text: 'text', image: 'text', kind: 'text', collected_at: 'text', lat: 'number', lng: 'number',
  },
  land_prices: {
    province: 'text', province_old: 'text', ward: 'text', district_old: 'text', road: 'text', segment: 'text',
    land_type: 'text', price_per_m2: 'number', decision_no: 'text', effective_date: 'text',
    source_url: 'text', note: 'text', is_sample: 'bool',
  },
  agent_runs: {
    query: 'text', provider: 'text', model: 'text', status: 'text', duration_ms: 'number', result: 'text',
  },
  saved_points: {
    name: 'text', lat: 'number', lng: 'number', addr: 'text', province: 'text', note: 'text',
  },
};
const SYSTEM_FIELDS: Schema = { id: 'text', created: 'date', updated: 'date' };
const MAX_TEXT: Record<string, number> = { result: 30000 };
const TOKEN_TTL = 7 * 24 * 3600; // 7 ngày

// ---------------------------------------------------------------- helpers
const SEC_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

function isSameOriginBrowser(req: Request, url: URL): boolean {
  const sfs = (req.headers.get('Sec-Fetch-Site') || '').toLowerCase();
  if (sfs === 'same-origin') return true;
  if (sfs && sfs !== 'same-origin') return false;
  const host = url.host.toLowerCase();
  const origin = req.headers.get('Origin') || '';
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() === host) return true;
    } catch { /* ignore */ }
  }
  const ref = req.headers.get('Referer') || '';
  if (ref) {
    try {
      if (new URL(ref).host.toLowerCase() === host) return true;
    } catch { /* ignore */ }
  }
  return false;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SEC_HEADERS },
  });
}
function err(status: number, message: string, data: Record<string, unknown> = {}): Response {
  return json({ code: status, message, data }, status);
}

function nowPB(): string {
  // PocketBase 0.23: "2026-12-09 03:00:00.000Z"
  return new Date().toISOString().replace('T', ' ');
}
function newId(): string {
  const a = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const b = crypto.getRandomValues(new Uint8Array(15));
  return Array.from(b, (x) => a[x % a.length]).join('');
}
const enc = new TextEncoder();
function b64u(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  u.forEach((c) => { s += String.fromCharCode(c); });
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64u(s: string): Uint8Array {
  const p = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  return Uint8Array.from(atob(p), (c) => c.charCodeAt(0));
}
function safeEq(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i += 1) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------------------------------------------------------------- password + token
export async function hashPassword(password: string, saltB64?: string, iterations = 100000): Promise<string> {
  const salt = saltB64 ? unb64u(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
  return `pbkdf2$${iterations}$${b64u(salt)}$${b64u(bits)}`;
}
async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, it, salt] = stored.split('$');
  if (alg !== 'pbkdf2' || !it || !salt) return false;
  const again = await hashPassword(password, salt, Number(it));
  return safeEq(again, stored);
}
async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function signToken(env: Env, u: { id: string; email: string; token_key: string }, req?: Request): Promise<string> {
  const head = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const fp = req ? computeClientFingerprint(req) : undefined;
  const body = b64u(enc.encode(JSON.stringify({
    id: u.id, email: u.email, tk: u.token_key, type: 'auth', collectionId: 'users',
    ...(fp ? { fp } : {}),
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL,
  })));
  return `${head}.${body}.${await hmac(env.AUTH_SECRET, `${head}.${body}`)}`;
}
type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  token_key: string;
  name?: string;
  role?: string;
  picture?: string;
  auth_provider?: string;
  created: string;
  updated: string;
};

async function authUser(req: Request, env: Env): Promise<UserRow | null> {
  const t = extractAuthToken(req);
  const parts = t.split('.');
  if (parts.length !== 3 || !env.AUTH_SECRET) return null;
  const sig = await hmac(env.AUTH_SECRET, `${parts[0]}.${parts[1]}`);
  if (!safeEq(sig, parts[2])) return null;
  let p: { id?: string; tk?: string; fp?: string; exp?: number };
  try { p = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))); } catch { return null; }
  if (!p.id || !p.exp || p.exp < Date.now() / 1000) return null;
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(p.id).first<UserRow>();
  if (!u || !p.tk || !safeEq(u.token_key, p.tk)) return null;
  // Chống đánh cắp & chạy lại JWT/cookie từ Chrome sang curl/Python/VPS khác quốc gia (miễn cho Super Admin automation)
  if (p.fp && !isAdmin(u, env)) {
    const curFp = computeClientFingerprint(req);
    if (curFp !== p.fp) return null;
  }
  return u;
}
function isAdmin(u: UserRow | null, env: Env): boolean {
  if (!u) return false;
  const want = (env.ADMIN_EMAIL || '').trim().toLowerCase();
  return (!!want && u.email.toLowerCase() === want) || u.role === 'super_admin';
}
function userRecord(u: UserRow, env?: Env) {
  const superAdmin = env ? isAdmin(u, env) : u.role === 'super_admin';
  return {
    id: u.id,
    email: u.email,
    name: u.name || '',
    role: superAdmin ? 'super_admin' : (u.role || 'user'),
    picture: u.picture || '',
    auth_provider: u.auth_provider || 'password',
    verified: true,
    emailVisibility: false,
    collectionId: 'users',
    collectionName: 'users',
    created: u.created,
    updated: u.updated,
  };
}

// ---------------------------------------------------------------- record (de)serialization
function toRecord(collection: string, row: Record<string, unknown>, fields?: Set<string>) {
  const schema = COLLECTIONS[collection];
  const out: Record<string, unknown> = { collectionId: collection, collectionName: collection };
  for (const k of ['id', ...Object.keys(schema), 'created', 'updated']) {
    if (fields && !fields.has(k)) continue;
    const t = schema[k] || SYSTEM_FIELDS[k];
    const v = row[k];
    if (t === 'bool') out[k] = !!v;
    else if (t === 'number') out[k] = v === null || v === undefined ? 0 : Number(v);
    else out[k] = v === null || v === undefined ? '' : String(v);
  }
  return out;
}
function sanitize(collection: string, body: Record<string, unknown>, partial: boolean) {
  const schema = COLLECTIONS[collection];
  const out: Record<string, unknown> = {};
  const bad: Record<string, unknown> = {};
  for (const [k, t] of Object.entries(schema)) {
    if (!(k in body)) { if (!partial) out[k] = t === 'bool' ? 0 : null; continue; }
    const v = body[k];
    if (v === null || v === undefined || v === '') { out[k] = t === 'bool' ? 0 : null; continue; }
    if (t === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n)) { bad[k] = { code: 'validation_invalid_number', message: 'Không phải số.' }; continue; }
      out[k] = n;
    } else if (t === 'bool') {
      out[k] = v === true || v === 1 || v === 'true' || v === '1' ? 1 : 0;
    } else {
      const s = typeof v === 'string' ? v : JSON.stringify(v);
      const max = MAX_TEXT[k] ?? 20000;
      if (s.length > max) { bad[k] = { code: 'validation_max_text_constraint', message: `Tối đa ${max} ký tự.` }; continue; }
      out[k] = s;
    }
  }
  return { out, bad };
}

// ---------------------------------------------------------------- filter parser (tập con cú pháp PocketBase)
type Tok = { t: 'id' | 'str' | 'num' | 'op' | 'lp' | 'rp' | 'and' | 'or' | 'kw'; v: string };
function lex(s: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === '(') { out.push({ t: 'lp', v: c }); i += 1; continue; }
    if (c === ')') { out.push({ t: 'rp', v: c }); i += 1; continue; }
    if (s.startsWith('&&', i)) { out.push({ t: 'and', v: '&&' }); i += 2; continue; }
    if (s.startsWith('||', i)) { out.push({ t: 'or', v: '||' }); i += 2; continue; }
    const op = ['!=', '>=', '<=', '!~', '=', '>', '<', '~'].find((o) => s.startsWith(o, i));
    if (op) { out.push({ t: 'op', v: op }); i += op.length; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1; let v = '';
      while (j < s.length && s[j] !== c) { if (s[j] === '\\' && j + 1 < s.length) { j += 1; } v += s[j]; j += 1; }
      if (j >= s.length) throw new Error('chuỗi chưa đóng');
      out.push({ t: 'str', v }); i = j + 1; continue;
    }
    const m = /^-?\d+(\.\d+)?/.exec(s.slice(i));
    if (m) { out.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
    const w = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(s.slice(i));
    if (w) {
      const v = w[0];
      out.push({ t: ['true', 'false', 'null'].includes(v) ? 'kw' : 'id', v }); i += v.length; continue;
    }
    throw new Error(`ký tự không hợp lệ: ${c}`);
  }
  return out;
}
function compileFilter(filter: string, schema: Schema): { sql: string; params: unknown[] } {
  const toks = lex(filter);
  let p = 0;
  const params: unknown[] = [];
  const all = { ...schema, ...SYSTEM_FIELDS };
  const peek = () => toks[p];
  const expr = (): string => {
    let left = term();
    while (peek()?.t === 'or') { p += 1; left = `(${left} OR ${term()})`; }
    return left;
  };
  const term = (): string => {
    let left = factor();
    while (peek()?.t === 'and') { p += 1; left = `(${left} AND ${factor()})`; }
    return left;
  };
  const value = (ft: FieldType): { sql: string } => {
    const t = toks[p++];
    if (!t) throw new Error('thiếu giá trị');
    if (t.t === 'kw') {
      if (t.v === 'null') return { sql: 'NULL' };
      params.push(t.v === 'true' ? 1 : 0); return { sql: '?' };
    }
    if (t.t === 'num') { params.push(Number(t.v)); return { sql: '?' }; }
    if (t.t === 'str') {
      if (ft === 'bool') { params.push(t.v === 'true' || t.v === '1' ? 1 : 0); return { sql: '?' }; }
      if (ft === 'number' && t.v !== '' && Number.isFinite(Number(t.v))) { params.push(Number(t.v)); return { sql: '?' }; }
      params.push(t.v); return { sql: '?' };
    }
    throw new Error('giá trị không hợp lệ');
  };
  const factor = (): string => {
    const t = peek();
    if (!t) throw new Error('biểu thức rỗng');
    if (t.t === 'lp') { p += 1; const e = expr(); if (toks[p++]?.t !== 'rp') throw new Error('thiếu )'); return e; }
    if (t.t !== 'id' || !(t.v in all)) throw new Error(`trường không hợp lệ: ${t.v}`);
    p += 1;
    const ft = all[t.v];
    const col = `"${t.v}"`;
    const op = toks[p++];
    if (!op || op.t !== 'op') throw new Error('thiếu toán tử');
    const valTok = peek();
    if (op.v === '~' || op.v === '!~') {
      if (!valTok || (valTok.t !== 'str' && valTok.t !== 'num')) throw new Error('~ cần chuỗi');
      p += 1;
      const raw = valTok.v.includes('%') ? valTok.v : `%${valTok.v}%`;
      params.push(raw);
      return op.v === '~' ? `${col} LIKE ? ESCAPE '\\'` : `(${col} IS NULL OR ${col} NOT LIKE ? ESCAPE '\\')`;
    }
    const v = value(ft);
    // PocketBase coi text rỗng == null, số null == 0, bool null == false
    const lhs = ft === 'text' || ft === 'date' ? `COALESCE(${col},'')` : `COALESCE(${col},0)`;
    if (v.sql === 'NULL') {
      if (op.v === '=') return ft === 'text' || ft === 'date' ? `${lhs} = ''` : `${col} IS NULL`;
      if (op.v === '!=') return ft === 'text' || ft === 'date' ? `${lhs} != ''` : `${col} IS NOT NULL`;
      throw new Error('so sánh null không hợp lệ');
    }
    return `${lhs} ${op.v} ${v.sql}`;
  };
  const sql = expr();
  if (p !== toks.length) throw new Error('dư token cuối biểu thức');
  return { sql, params };
}
function compileSort(sort: string | null, schema: Schema): string {
  if (!sort) return '';
  const all = { ...schema, ...SYSTEM_FIELDS };
  const parts: string[] = [];
  for (const raw of sort.split(',').map((x) => x.trim()).filter(Boolean)) {
    const desc = raw.startsWith('-');
    const f = raw.replace(/^[-+]/, '');
    if (f === '@random') { parts.push('RANDOM()'); continue; }
    if (!(f in all)) throw new Error(`sort không hợp lệ: ${f}`);
    parts.push(`"${f}" ${desc ? 'DESC' : 'ASC'}`);
  }
  return parts.length ? ` ORDER BY ${parts.join(', ')}, rowid ${sort.trim().startsWith('-') ? 'DESC' : 'ASC'}` : '';
}

// ---------------------------------------------------------------- handlers
async function listRecords(env: Env, collection: string, url: URL, req?: Request): Promise<Response> {
  const isAuthed = Boolean(req?.headers.get('Authorization'));
  const cache = !isAuthed ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = cache ? new Request(url.toString(), { method: 'GET' }) : null;
  if (cache && cacheKey) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  const schema = COLLECTIONS[collection];
  const rawPage = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const rawPerPage = Math.max(1, parseInt(url.searchParams.get('perPage') || '30', 10) || 30);
  // Chặn crawler đào phân trang sâu trên bảng 157k dòng khi không đăng nhập
  const page = isAuthed ? rawPage : Math.min(30, rawPage);
  const perPage = isAuthed ? Math.min(500, rawPerPage) : Math.min(100, rawPerPage);
  const skipTotal = ['1', 'true'].includes(url.searchParams.get('skipTotal') || '');
  let where = '';
  let params: unknown[] = [];
  let order = '';
  try {
    const f = url.searchParams.get('filter');
    if (f && f.trim()) { const c = compileFilter(f, schema); where = ` WHERE ${c.sql}`; params = c.params; }
    order = compileSort(url.searchParams.get('sort'), schema);
  } catch (e) {
    return err(400, 'Something went wrong while processing your request. Invalid filter parameters.', { detail: (e as Error).message });
  }
  const fieldsParam = url.searchParams.get('fields');
  const fields = fieldsParam ? new Set(fieldsParam.split(',').map((x) => x.trim()).filter(Boolean)) : undefined;
  if (fields?.has('*')) fields.clear();
  const rows = await env.DB.prepare(`SELECT * FROM ${collection}${where}${order} LIMIT ? OFFSET ?`)
    .bind(...params, perPage, (page - 1) * perPage).all<Record<string, unknown>>();
  let totalItems = -1;
  if (!skipTotal) {
    const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${collection}${where}`).bind(...params).first<{ n: number }>();
    totalItems = c?.n ?? 0;
  }
  const fset = fields && fields.size ? fields : undefined;
  const body = {
    page, perPage, totalItems,
    totalPages: totalItems < 0 ? -1 : Math.ceil(totalItems / perPage),
    items: (rows.results || []).map((r) => toRecord(collection, r, fset)),
  };
  if (cache && cacheKey) {
    const resp = new Response(JSON.stringify(body), {
      status: 200,
      headers: { ...SEC_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300, s-maxage=600' },
    });
    try { await cache.put(cacheKey, resp.clone()); } catch { /* ignore */ }
    return resp;
  }
  return json(body);
}
async function getRecord(env: Env, collection: string, id: string): Promise<Response> {
  const row = await env.DB.prepare(`SELECT * FROM ${collection} WHERE id = ?`).bind(id).first<Record<string, unknown>>();
  if (!row) return err(404, "The requested resource wasn't found.");
  return json(toRecord(collection, row));
}
async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null;
  } catch { return null; }
}
async function createRecord(env: Env, collection: string, req: Request): Promise<Response> {
  const body = await readBody(req);
  if (!body) return err(400, 'Failed to load the submitted data due to invalid formatting.');
  const { out, bad } = sanitize(collection, body, false);
  if (Object.keys(bad).length) return err(400, 'Failed to create record.', bad);
  const id = typeof body.id === 'string' && /^[a-z0-9]{15}$/.test(body.id) ? body.id : newId();
  const ts = nowPB();
  const cols = ['id', ...Object.keys(out), 'created', 'updated'];
  const vals = [id, ...Object.values(out), ts, ts];
  await env.DB.prepare(`INSERT INTO ${collection} (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map(() => '?').join(',')})`)
    .bind(...vals).run();
  return getRecord(env, collection, id);
}
async function updateRecord(env: Env, collection: string, id: string, req: Request): Promise<Response> {
  const body = await readBody(req);
  if (!body) return err(400, 'Failed to load the submitted data due to invalid formatting.');
  const exists = await env.DB.prepare(`SELECT id FROM ${collection} WHERE id = ?`).bind(id).first();
  if (!exists) return err(404, "The requested resource wasn't found.");
  const { out, bad } = sanitize(collection, body, true);
  if (Object.keys(bad).length) return err(400, 'Failed to update record.', bad);
  const keys = Object.keys(out);
  const sets = [...keys.map((k) => `"${k}" = ?`), 'updated = ?'];
  await env.DB.prepare(`UPDATE ${collection} SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...keys.map((k) => out[k]), nowPB(), id).run();
  return getRecord(env, collection, id);
}
async function deleteRecord(env: Env, collection: string, id: string): Promise<Response> {
  const r = await env.DB.prepare(`DELETE FROM ${collection} WHERE id = ?`).bind(id).run();
  if (!r.meta.changes) return err(404, "The requested resource wasn't found.");
  return new Response(null, { status: 204, headers: SEC_HEADERS });
}

// ---- users (auth)
async function login(env: Env, req: Request): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.LOGIN_LIMITER) {
    const { success } = await env.LOGIN_LIMITER.limit({ key: `login:${ip}` });
    if (!success) return err(429, 'Too Many Requests.');
  }
  const body = await readBody(req);
  const identity = String(body?.identity ?? body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  if (!identity || !password) return err(400, 'Failed to authenticate.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?').bind(identity).first<UserRow>();
  if (!u || !(await verifyPassword(password, u.password_hash))) return err(400, 'Failed to authenticate.');
  const tok = await signToken(env, u, req);
  return withSessionCookie(json({ token: tok, record: userRecord(u, env) }), tok);
}
async function refresh(env: Env, req: Request): Promise<Response> {
  const u = await authUser(req, env);
  if (!u) return err(401, 'The request requires valid record authorization token.');
  const tok = await signToken(env, u, req);
  return withSessionCookie(json({ token: tok, record: userRecord(u, env) }), tok);
}
async function registerUser(env: Env, req: Request): Promise<Response> {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.LOGIN_LIMITER) {
    const { success } = await env.LOGIN_LIMITER.limit({ key: `reg:${ip}` });
    if (!success) return err(429, 'Thử quá nhiều lần, vui lòng chờ một phút.');
  }
  const body = await readBody(req);
  const email = String(body?.email ?? '').trim().toLowerCase();
  const password = String(body?.password ?? '');
  const name = String(body?.name ?? '').trim().slice(0, 80);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(400, 'Email không hợp lệ.');
  if (password.length < 8) return err(400, 'Mật khẩu tối thiểu 8 ký tự.');
  const exists = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first();
  if (exists) return err(409, 'Email này đã được đăng ký. Vui lòng đăng nhập.');
  const id = newId();
  const tk = newId() + newId();
  const ts = nowPB();
  const role = (env.ADMIN_EMAIL || '').trim().toLowerCase() === email ? 'super_admin' : 'user';
  // Không cho phép tự đăng ký chiếm quyền Super Admin
  if (role === 'super_admin') return err(403, 'Tài khoản quản trị không thể tự đăng ký qua form này.');
  await env.DB.prepare(
    'INSERT INTO users (id, email, password_hash, token_key, name, role, picture, auth_provider, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
  ).bind(id, email, await hashPassword(password), tk, name || email.split('@')[0], 'user', '', 'password', ts, ts).run();
  const u: UserRow = { id, email, password_hash: '', token_key: tk, name: name || email.split('@')[0], role: 'user', picture: '', auth_provider: 'password', created: ts, updated: ts };
  const tok = await signToken(env, u, req);
  return withSessionCookie(json({ token: tok, record: userRecord(u, env) }, 201), tok);
}
async function googleAuth(env: Env, req: Request): Promise<Response> {
  const clientId = (env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) return err(503, 'Đăng nhập Google chưa được cấu hình GOOGLE_CLIENT_ID trên máy chủ.');
  const body = await readBody(req);
  const credential = String(body?.credential ?? '').trim();
  if (!credential) return err(400, 'Thiếu mã xác thực Google.');
  const vr = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!vr.ok) return err(401, 'Mã xác thực Google không hợp lệ hoặc đã hết hạn.');
  const info = (await vr.json()) as { aud?: string; email?: string; email_verified?: string | boolean; name?: string; picture?: string; exp?: string };
  if (info.aud !== clientId) return err(401, 'Google Client ID không khớp.');
  if (!(info.email_verified === true || info.email_verified === 'true')) return err(401, 'Email Google chưa được xác minh.');
  const email = (info.email || '').trim().toLowerCase();
  if (!email) return err(400, 'Không đọc được email từ Google.');
  const wantAdmin = (env.ADMIN_EMAIL || '').trim().toLowerCase();
  const role = wantAdmin && email === wantAdmin ? 'super_admin' : 'user';
  const name = (info.name || email.split('@')[0]).slice(0, 80);
  const picture = (info.picture || '').slice(0, 500);
  const ts = nowPB();
  const existing = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?').bind(email).first<UserRow>();
  let u: UserRow;
  if (existing) {
    const nextRole = existing.role === 'super_admin' || role === 'super_admin' ? 'super_admin' : 'user';
    await env.DB.prepare('UPDATE users SET name = ?, picture = ?, role = ?, updated = ? WHERE id = ?')
      .bind(name || existing.name || '', picture || existing.picture || '', nextRole, ts, existing.id).run();
    u = { ...existing, name: name || existing.name, picture: picture || existing.picture, role: nextRole, updated: ts };
  } else {
    const id = newId();
    const tk = newId() + newId();
    const randPw = await hashPassword(newId() + newId() + newId());
    await env.DB.prepare(
      'INSERT INTO users (id, email, password_hash, token_key, name, role, picture, auth_provider, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
    ).bind(id, email, randPw, tk, name, role, picture, 'google', ts, ts).run();
    u = { id, email, password_hash: '', token_key: tk, name, role, picture, auth_provider: 'google', created: ts, updated: ts };
  }
  const tok = await signToken(env, u, req);
  return withSessionCookie(json({ token: tok, record: userRecord(u, env) }), tok);
}
async function changePassword(env: Env, req: Request, id: string): Promise<Response> {
  const u = await authUser(req, env);
  if (!u) return err(401, 'The request requires valid record authorization token.');
  if (u.id !== id) return err(403, 'Only the owner can perform this action.');
  const body = await readBody(req);
  const oldPassword = String(body?.oldPassword ?? '');
  const password = String(body?.password ?? '');
  if (password !== String(body?.passwordConfirm ?? '')) return err(400, 'Failed to update record.', { passwordConfirm: { code: 'validation_values_mismatch', message: 'mismatch' } });
  if (!(await verifyPassword(oldPassword, u.password_hash))) return err(400, 'Failed to update record.', { oldPassword: { code: 'validation_invalid_old_password', message: 'invalid' } });
  if (password.length < 12) return err(400, 'Failed to update record.', { password: { code: 'validation_length_out_of_range', message: 'Tối thiểu 12 ký tự.' } });
  const ts = nowPB();
  await env.DB.prepare('UPDATE users SET password_hash = ?, token_key = ?, updated = ? WHERE id = ?')
    .bind(await hashPassword(password), newId() + newId(), ts, u.id).run();
  return json(userRecord({ ...u, updated: ts }, env));
}

// ---- mở rộng: bung link Google Maps, tìm tin rao bán live (Nhà Tốt công khai), tile-proxy cho cổng GIS .gov.vn
const MAPS_HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'www.google.com', 'google.com', 'google.com.vn']);
const TILE_PROXY_HOSTS = new Set([
  'sqhkt-qlqh.tphcm.gov.vn',
  'geodata-stnmt.tphcm.gov.vn',
  'bando.tphcm.gov.vn',
  'qhkhsdd.hanoi.gov.vn',
  'thongtinquyhoachxaydung.danang.gov.vn',
  'gis.khanhhoa.gov.vn',
  'quyhoach-gis.tayninh.gov.vn',
  'datacdn2.guland.vn',
  'tiles.guland.vn',
  'guland.vn',
]);

async function expandMapsLink(url: URL): Promise<Response> {
  const target = (url.searchParams.get('url') || '').trim();
  let cur = target;
  for (let hop = 0; hop < 4; hop += 1) {
    let parsed: URL;
    try { parsed = new URL(cur); } catch { return err(400, 'URL không hợp lệ.'); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !MAPS_HOSTS.has(parsed.hostname.toLowerCase())) {
      return err(400, 'Chỉ hỗ trợ link Google Maps.');
    }
    if (/@-?\d{1,2}\.\d+,-?\d{1,3}\.\d+|!3d-?\d{1,2}\.\d+!4d-?\d{1,3}\.\d+/.test(cur)) {
      return json({ url: cur });
    }
    const r = await fetch(cur, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
    const loc = r.headers.get('Location');
    if (loc && r.status >= 300 && r.status < 400) {
      cur = new URL(loc, cur).toString();
      continue;
    }
    break;
  }
  return json({ url: cur });
}

async function tileProxy(url: URL): Promise<Response> {
  let targetStr = '';
  const tpl = url.searchParams.get('url');
  const raw = url.searchParams.get('raw');
  if (tpl) {
    const z = url.searchParams.get('z') || '';
    const x = url.searchParams.get('x') || '';
    const y = url.searchParams.get('y') || '';
    if (!/^\d+$/.test(z) || !/^\d+$/.test(x) || !/^\d+$/.test(y)) return err(400, 'z/x/y không hợp lệ.');
    targetStr = tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  } else if (raw) {
    const t = new URL(raw);
    for (const [k, v] of url.searchParams.entries()) {
      if (k !== 'raw' && !t.searchParams.has(k)) t.searchParams.set(k, v);
    }
    targetStr = t.toString();
  } else {
    return err(400, 'Thiếu tham số url/raw.');
  }
  let parsed: URL;
  try { parsed = new URL(targetStr); } catch { return err(400, 'URL tile không hợp lệ.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || !TILE_PROXY_HOSTS.has(parsed.hostname.toLowerCase())) {
    return err(403, 'Host không nằm trong danh sách cổng quy hoạch công khai được phép.');
  }
  const isGuland = parsed.hostname.toLowerCase().endsWith('guland.vn');
  const upstream = await fetch(parsed.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      ...(isGuland ? { Referer: 'https://guland.vn/' } : {}),
    },
  });
  if (!upstream.ok) return new Response(null, { status: upstream.status });
  return new Response(upstream.body, {
    status: 200,
    headers: {
      'Content-Type': upstream.headers.get('Content-Type') || 'image/png',
      'Cache-Control': 'public, max-age=86400',
      'Access-Control-Allow-Origin': '*',
    },
  });
}

function vnNorm(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(tp|tinh|thanh pho|quan|huyen|thi xa|thi tran|phuong|xa)\b\.?/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function vnSlug(s: string): string {
  return (s || '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}
function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
function classifyChototLand(subject: string, body: string, ctLandType?: number, wardName?: string): { code: string; group: string } {
  const blob = vnNorm(`${subject} ${body}`).slice(0, 2000);
  const up = `${subject} ${body}`.toUpperCase();
  const isPhuong = /^phường\b/i.test((wardName || '').trim());
  const m = /\b(ODT|ONT|CLN|LUC|HNK|NTS|RSX|SKC|TMD)\b/.exec(up);
  if (m) {
    const code = m[1];
    const group = ['ODT', 'ONT'].includes(code) ? 'o' : ['TMD', 'SKC'].includes(code) ? 'pnn' : 'nn';
    return { code, group };
  }
  if (/dat lua|trong lua|ruong lua/.test(blob)) return { code: 'LUC', group: 'nn' };
  if (/cay lau nam|lau nam|ca phe|cao su|sau rieng|cay an trai|dat vuon|nha vuon|dat ray|trang trai|xoai|buoi|chom chom|mit\b/.test(blob)) return { code: 'CLN', group: 'nn' };
  if (/cay hang nam|hoa mau|rau mau/.test(blob)) return { code: 'HNK', group: 'nn' };
  if (/thuy san|ao ca|nuoi tom|nuoi ca/.test(blob)) return { code: 'NTS', group: 'nn' };
  if (/rung san xuat|lam nghiep/.test(blob)) return { code: 'RSX', group: 'nn' };
  if (/kho xuong|nha xuong|dat cong nghiep|san xuat kinh doanh|sxkd/.test(blob)) return { code: 'SKC', group: 'pnn' };
  if (/thuong mai|dich vu|shophouse|khach san/.test(blob)) return { code: 'TMD', group: 'pnn' };
  if (ctLandType === 4 || /nong nghiep|dat ruong/.test(blob)) return { code: 'DAT_NN', group: 'nn' };
  if (ctLandType === 3) return { code: 'SKC', group: 'pnn' };
  if (ctLandType === 1 || /tho cu|dat o\b|dat nen/.test(blob)) return { code: isPhuong ? 'ODT' : 'ONT', group: 'o' };
  return { code: 'DAT', group: 'dat' };
}

type CtRegions = Record<string, { name: string; area?: Record<string, { name: string }> }>;
let ctRegionsCache: { at: number; regs: CtRegions } | null = null;
async function loadChototRegions(): Promise<CtRegions> {
  if (ctRegionsCache && Date.now() - ctRegionsCache.at < 12 * 3600 * 1000) return ctRegionsCache.regs;
  const r = await fetch('https://gateway.chotot.com/v1/public/web-proxy-api/loadRegions', { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return {};
  const j = (await r.json()) as { regionFollowId?: { entities?: { regions?: CtRegions } } };
  const regs = j?.regionFollowId?.entities?.regions || {};
  ctRegionsCache = { at: Date.now(), regs };
  return regs;
}

async function liveSearch(url: URL): Promise<Response> {
  const province = (url.searchParams.get('province') || '').trim();
  const provinceOld = (url.searchParams.get('province_old') || '').trim();
  const district = (url.searchParams.get('district') || '').trim();
  const ward = (url.searchParams.get('ward') || '').trim();
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  const hasCoord = Number.isFinite(lat) && Number.isFinite(lng) && lat > 5 && lat < 25;

  const regs = await loadChototRegions();
  const provCandidates = [provinceOld, province].map(vnNorm).filter(Boolean);
  let regionId = '';
  let regionName = '';
  let areaId = '';
  let areaName = '';

  for (const want of provCandidates) {
    for (const [rk, rv] of Object.entries(regs)) {
      if (vnNorm(rv.name) === want) {
        regionId = rk;
        regionName = rv.name;
        if (district && rv.area) {
          const wantD = vnNorm(district);
          for (const [ak, av] of Object.entries(rv.area)) {
            if (vnNorm(av.name) === wantD) { areaId = ak; areaName = av.name; break; }
          }
        }
        break;
      }
    }
    if (regionId) break;
  }

  if (!regionId) {
    return json({ ok: false, source: 'nhatot.com', scope: '', items: [], note: 'Không khớp mã tỉnh/huyện.' });
  }

  type CtAd = {
    list_id?: number; subject?: string; body?: string; price?: number; size?: number; size_unit?: number;
    price_million_per_m2?: number; land_type?: number; area_name?: string; region_name?: string;
    ward_name?: string; street_name?: string; date?: string; image?: string; latitude?: number; longitude?: number;
  };
  const fetchAds = async (extra: Record<string, string>): Promise<CtAd[]> => {
    const qs = new URLSearchParams({ cg: '1040', st: 's,k', region_v2: regionId, ...extra });
    if (areaId) qs.set('area_v2', areaId);
    const r = await fetch(`https://gateway.chotot.com/v1/public/ad-listing?${qs.toString()}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
    });
    if (!r.ok) return [];
    const j = (await r.json()) as { ads?: CtAd[] };
    return Array.isArray(j.ads) ? j.ads : [];
  };

  // Lấy đồng thời: tổng hợp mới nhất + đất nông nghiệp/CLN (land_type=4) + đất thổ cư (land_type=1)
  const [generalAds, agriAds, resAds] = await Promise.all([
    fetchAds({ limit: '45' }),
    fetchAds({ limit: '25', land_type: '4' }),
    fetchAds({ limit: '25', land_type: '1' }),
  ]);

  const seen = new Set<number>();
  const items: Record<string, unknown>[] = [];
  for (const ad of [...generalAds, ...agriAds, ...resAds]) {
    if (!ad.list_id || seen.has(ad.list_id)) continue;
    seen.add(ad.list_id);
    const rawSize = Number(ad.size || 0);
    const areaM2 = ad.size_unit === 2 ? rawSize * 10000 : rawSize;
    const priceVnd = Number(ad.price || 0);
    let ppm2 = areaM2 > 0 && priceVnd > 0 ? Math.round(priceVnd / areaM2) : 0;
    if (!ppm2 && ad.price_million_per_m2) ppm2 = Math.round(Number(ad.price_million_per_m2) * 1_000_000);
    if (areaM2 < 10 || areaM2 > 2_000_000 || ppm2 < 20_000 || ppm2 > 3_000_000_000) continue;

    const lt = classifyChototLand(ad.subject || '', ad.body || '', ad.land_type, ad.ward_name);
    const aSlug = vnSlug(ad.area_name || areaName || '');
    const rSlug = vnSlug(ad.region_name || regionName || '');
    const link = aSlug && rSlug
      ? `https://www.nhatot.com/mua-ban-dat-${aSlug}-${rSlug}/${ad.list_id}.htm`
      : `https://www.nhatot.com/${ad.list_id}.htm`;
    const adLat = typeof ad.latitude === 'number' ? ad.latitude : null;
    const adLng = typeof ad.longitude === 'number' ? ad.longitude : null;
    const distKm = hasCoord && adLat && adLng ? Number(haversineKm(lat, lng, adLat, adLng).toFixed(2)) : null;

    items.push({
      id: `live-nt-${ad.list_id}`,
      source: 'nhatot.com',
      url: link,
      title: ad.subject || '',
      addr: [ad.street_name, ad.ward_name, ad.area_name, ad.region_name].filter(Boolean).join(', '),
      ward: ad.ward_name || '',
      district: ad.area_name || areaName || '',
      province: ad.region_name || regionName || '',
      province_new: province || ad.region_name || '',
      land_type: lt.code,
      land_group: lt.group,
      area_m2: Math.round(areaM2 * 10) / 10,
      price_vnd: priceVnd,
      price_per_m2: ppm2,
      price_kind: 'total',
      posted_text: ad.date || '',
      image: ad.image || '',
      kind: lt.code,
      collected_at: new Date().toISOString().slice(0, 10),
      lat: adLat,
      lng: adLng,
      distance_km: distKm,
    });
  }

  // Sắp xếp ưu tiên cùng xã -> gần nhất
  const wantWard = vnNorm(ward);
  items.sort((a, b) => {
    const aw = wantWard && vnNorm(String(a.ward || '')) === wantWard ? 1 : 0;
    const bw = wantWard && vnNorm(String(b.ward || '')) === wantWard ? 1 : 0;
    if (aw !== bw) return bw - aw;
    const ad = typeof a.distance_km === 'number' ? a.distance_km : 9999;
    const bd = typeof b.distance_km === 'number' ? b.distance_km : 9999;
    return ad - bd;
  });

  return json({
    ok: true,
    source: 'nhatot.com',
    scope: areaName ? `${areaName}, ${regionName}` : regionName,
    items,
  });
}

const WARD_RE = /^(xã|phường|thị trấn|phuong|xa|thi tran)\b/i;

async function reverseGeocodeApi(url: URL): Promise<Response> {
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return err(400, 'Toạ độ không hợp lệ.');
  }
  // 1) Thử Nominatim (chi tiết tên đường + xã/phường, timeout ngắn 3.5s)
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3500);
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=jsonv2&zoom=18&accept-language=vi&addressdetails=1`,
      { signal: ac.signal, headers: { 'User-Agent': 'DinhGiaDatApp/2.0 (https://checkgiabds.checkgiabds-worker.workers.dev)' } },
    );
    clearTimeout(timer);
    if (r.ok) {
      const d = (await r.json()) as { display_name?: string; address?: Record<string, string | undefined> };
      const a = d.address || {};
      const countyIsWard = Boolean(a.county && WARD_RE.test(a.county));
      const villageIsWard = Boolean(a.village && WARD_RE.test(a.village));
      const townIsWard = Boolean(a.town && WARD_RE.test(a.town));
      const suburb = a.suburb || a.ward || a.quarter || (countyIsWard ? a.county : undefined) || (villageIsWard ? a.village : undefined) || (townIsWard ? a.town : undefined) || a.neighbourhood || a.village;
      const district = a.city_district || a.district || (!countyIsWard ? a.county : undefined);
      const state = a.state || a.province;
      if (d.display_name || state || suburb) {
        return json({
          ok: true, provider: 'nominatim', display: d.display_name || '',
          road: a.road || a.pedestrian || a.residential, suburb, district,
          city: a.city || (!townIsWard ? a.town : undefined) || a.municipality, state, postcode: a.postcode,
        });
      }
    }
  } catch { /* fallback BigDataCloud + ArcGIS */ }

  // 2) Fallback song song BigDataCloud + ArcGIS World Geocoder (siêu nhanh, 99.99% uptime)
  const [bdc, arc] = await Promise.all([
    fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=vi`, {
      headers: { 'User-Agent': 'DinhGiaDatApp/2.0' },
    }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{
      principalSubdivision?: string; city?: string; locality?: string; postcode?: string;
      localityInfo?: { administrative?: { adminLevel?: number; name?: string }[] };
    } | null>,
    fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?location=${lng},${lat}&f=pjson&langCode=vi`, {
      headers: { 'User-Agent': 'DinhGiaDatApp/2.0' },
    }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{
      address?: { Match_addr?: string; LongLabel?: string; Address?: string; Neighborhood?: string; District?: string; Subregion?: string; City?: string; Region?: string; Postal?: string };
    } | null>,
  ]);

  const admins = bdc?.localityInfo?.administrative || [];
  const state = bdc?.principalSubdivision || admins.find((x) => x.adminLevel === 4)?.name || arc?.address?.Region || '';
  const lvl6 = admins.find((x) => x.adminLevel === 6)?.name || '';
  const lvl8 = admins.find((x) => x.adminLevel === 8 || x.adminLevel === 7)?.name || '';
  const road = arc?.address?.Address || '';
  const suburb = lvl8 || (WARD_RE.test(bdc?.locality || '') ? bdc?.locality : '') || arc?.address?.Neighborhood || bdc?.locality || '';
  const district = (lvl6 && lvl6 !== suburb ? lvl6 : '') || arc?.address?.District || arc?.address?.Subregion || (arc?.address?.City && arc.address.City !== state ? arc.address.City : '') || (bdc?.city && bdc.city !== state ? bdc.city : '');
  const display = [road, suburb, district, state, 'Việt Nam'].filter(Boolean).join(', ') || arc?.address?.LongLabel || '';
  if (display || state) {
    return json({ ok: true, provider: 'bigdatacloud+arcgis', display, road, suburb, district, city: bdc?.city || arc?.address?.City, state, postcode: bdc?.postcode || arc?.address?.Postal });
  }
  return json({ ok: false, display: '' });
}

async function geocodeApi(url: URL): Promise<Response> {
  const q = (url.searchParams.get('q') || '').trim();
  if (!q) return err(400, 'Thiếu địa chỉ.');
  // 1) Nominatim (timeout 3.5s)
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 3500);
    const qs = new URLSearchParams({ q, format: 'jsonv2', limit: '1', countrycodes: 'vn', 'accept-language': 'vi' });
    const r = await fetch(`https://nominatim.openstreetmap.org/search?${qs.toString()}`, {
      signal: ac.signal,
      headers: { 'User-Agent': 'DinhGiaDatApp/2.0' },
    });
    clearTimeout(timer);
    if (r.ok) {
      const rows = (await r.json()) as { display_name?: string; lat?: string; lon?: string }[];
      if (rows?.[0]?.lat && rows?.[0]?.lon) {
        return json({ ok: true, display: rows[0].display_name || q, lat: parseFloat(rows[0].lat), lng: parseFloat(rows[0].lon) });
      }
    }
  } catch { /* fallback ArcGIS */ }

  // 2) ArcGIS findAddressCandidates
  try {
    const qs = new URLSearchParams({ SingleLine: q, countryCode: 'VNM', f: 'pjson', maxLocations: '1', langCode: 'vi' });
    const r = await fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?${qs.toString()}`, {
      headers: { 'User-Agent': 'DinhGiaDatApp/2.0' },
    });
    if (r.ok) {
      const d = (await r.json()) as { candidates?: { address?: string; location?: { y: number; x: number } }[] };
      const c = d?.candidates?.[0];
      if (c?.location) {
        return json({ ok: true, display: c.address || q, lat: c.location.y, lng: c.location.x });
      }
    }
  } catch { /* ignore */ }
  return json({ ok: false });
}

// ---- Tra cứu thông tin thửa / ô quy hoạch công khai từ cổng GIS .gov.vn (WMS GetFeatureInfo / ArcGIS Identify)
const MERC_R = 6378137.0;
function lngLatTo3857(lng: number, lat: number): [number, number] {
  const x = ((lng * Math.PI) / 180) * MERC_R;
  const y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * MERC_R;
  return [x, y];
}
function mercToLngLat(x: number, y: number): { lat: number; lng: number } {
  const lng = (x / MERC_R) * (180 / Math.PI);
  const lat = (2 * Math.atan(Math.exp(y / MERC_R)) - Math.PI / 2) * (180 / Math.PI);
  return { lat, lng };
}
function extractRing(geom: { type?: string; coordinates?: unknown; rings?: unknown } | null | undefined, is3857: boolean): { lat: number; lng: number }[] | null {
  if (!geom) return null;
  let pts: number[][] | null = null;
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates) && Array.isArray(geom.coordinates[0])) {
    pts = geom.coordinates[0] as number[][];
  } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    const first = (geom.coordinates as number[][][][])[0]?.[0];
    if (Array.isArray(first)) pts = first;
  } else if (Array.isArray(geom.rings) && Array.isArray(geom.rings[0])) {
    pts = geom.rings[0] as number[][];
  }
  if (!pts || pts.length < 3) return null;
  // Giảm mật độ nhẹ nếu polygon quá nhiều đỉnh (giữ <= 160 đỉnh để vẽ mượt)
  const step = Math.max(1, Math.ceil(pts.length / 160));
  const out: { lat: number; lng: number }[] = [];
  for (let i = 0; i < pts.length; i += step) {
    const [x, y] = pts[i];
    if (typeof x !== 'number' || typeof y !== 'number') continue;
    const p = is3857 || Math.abs(x) > 180 ? mercToLngLat(x, y) : { lat: y, lng: x };
    if (p.lat > 5 && p.lat < 25 && p.lng > 100 && p.lng < 112) out.push(p);
  }
  return out.length >= 3 ? out : null;
}

const OWNER_PRIVACY_NOTE =
  'Thông tin tên chủ sử dụng đất thuộc dữ liệu cá nhân được bảo mật theo Nghị định 13/2023/NĐ-CP và không công khai trên các cổng GIS nhà nước; cần tra trích lục chính thức tại Văn phòng Đăng ký đất đai.';

async function fetchWithTimeout(u: string, ms = 6000): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(u, { signal: ac.signal, headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' } });
  } finally {
    clearTimeout(t);
  }
}

async function parcelInfoApi(url: URL): Promise<Response> {
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6 || lat > 25 || lng < 100 || lng > 112) {
    return err(400, 'Toạ độ ngoài phạm vi Việt Nam.');
  }

  const [mx, my] = lngLatTo3857(lng, lat);
  const d3857 = 45;
  const bbox3857 = `${mx - d3857},${my - d3857},${mx + d3857},${my + d3857}`;

  // 1) TP. Hồ Chí Minh — Sở TN&MT GeoServer WMS GetFeatureInfo
  if (lat >= 10.35 && lat <= 11.2 && lng >= 106.35 && lng <= 107.05) {
    const queryLayer = async (layer: string) => {
      const u = `https://geodata-stnmt.tphcm.gov.vn/geoserver/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=${encodeURIComponent(layer)}&QUERY_LAYERS=${encodeURIComponent(layer)}&INFO_FORMAT=application/json&SRS=EPSG:3857&BBOX=${bbox3857}&WIDTH=101&HEIGHT=101&X=50&Y=50&FEATURE_COUNT=5`;
      const r = await fetchWithTimeout(u, 6500);
      if (!r.ok) return null;
      return (await r.json()) as { features?: { id?: string; geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[] };
    };
    const [qh, rt] = await Promise.all([
      queryLayer('tnmt:qhsdd2020').catch(() => null),
      queryLayer('tnmt:Ranhthua_Quyhoach').catch(() => null),
    ]);
    const pickFeature = (fc: { features?: { id?: string; geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[] } | null) =>
      fc?.features?.find((f) => {
        const p = f.properties || {};
        return Boolean(p.kyhieu || p.masdd || p.tenloaidat || p.loaidat || p.sohieuthua || p.soto);
      }) || fc?.features?.[0];
    const f1 = pickFeature(qh);
    const f2 = pickFeature(rt);
    const best = f1 || f2;
    if (best) {
      const p1 = f1?.properties || {};
      const p2 = f2?.properties || {};
      const code = String(p1.kyhieu || p2.masdd || '').trim();
      const landName = String(p1.tenloaidat || p2.tenloaidat || p2.loaidat || '').trim();
      const areaRaw = Number(p2.dientich || p1.shape_area || 0);
      const polygon = extractRing(f1?.geometry || f2?.geometry, true);
      return json({
        ok: true,
        available: true,
        source: 'Sở Tài nguyên & Môi trường TP.HCM (geodata-stnmt.tphcm.gov.vn)',
        source_url: 'https://geodata-stnmt.tphcm.gov.vn/geoserver/wms',
        code,
        land_name: landName,
        area_m2: areaRaw > 0 ? Math.round(areaRaw * 10) / 10 : null,
        sheet_no: String(p2.soto || p2.shbando || ''),
        parcel_no: String(p2.sothua || p2.sohieuthua || ''),
        decision: p1.namquyhoac ? `Quy hoạch SDĐ (${p1.namquyhoac})` : 'Bản đồ Quy hoạch SDĐ TP.HCM',
        note: String(p1.ghichu || p2.layer || '').trim(),
        color: String(p1.mamauhex || p2.color || ''),
        polygon,
        owner_note: OWNER_PRIVACY_NOTE,
      });
    }
  }

  // 2) TP. Đà Nẵng — Sở Xây dựng ArcGIS Identify (chỉ truy vấn lớp Polygon + Kiến trúc + Ranh giới để phản hồi nhanh)
  if (lat >= 15.85 && lat <= 16.25 && lng >= 107.8 && lng <= 108.45) {
    const ext = `${lng - 0.008},${lat - 0.008},${lng + 0.008},${lat + 0.008}`;
    const u = `https://thongtinquyhoachxaydung.danang.gov.vn/arcgis/rest/services/SoXayDung/QuyHoachDoThi/MapServer/identify?geometry=${lng},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all:4,5,6,3,7,8&tolerance=2&mapExtent=${ext}&imageDisplay=400,400,96&returnGeometry=true&f=json`;
    try {
      const r = await fetchWithTimeout(u, 9000);
      if (r.ok) {
        const j = (await r.json()) as { results?: { layerId?: number; layerName?: string; value?: string; attributes?: Record<string, string>; geometry?: { rings?: unknown } }[] };
        const hits = j.results || [];
        if (hits.length) {
          const polyHit = hits.find((h) => [4, 5, 6].includes(h.layerId ?? -1)) || hits[0];
          const archHit = hits.find((h) => h.layerId === 3)?.attributes || {};
          const pk = hits.find((h) => h.attributes?.TenPhanKhu || h.attributes?.QuyetDinhPhapLy)?.attributes || {};
          const a0 = polyHit.attributes || {};
          const clean = (v?: string) => (v && v !== 'Null' && v.trim() ? v.trim() : '');
          const areaRaw = Number(a0.DienTich || a0.SHAPE_Area || 0);
          const archNote = [
            clean(archHit.TenKhuVuc) ? `Khu vực: ${clean(archHit.TenKhuVuc)}` : '',
            clean(archHit.TangCaoXD) ? `Tầng cao: ${clean(archHit.TangCaoXD)}` : '',
            clean(archHit.ChiGioiXD) ? `Chỉ giới: ${clean(archHit.ChiGioiXD)}` : '',
          ].filter(Boolean).join(' · ');
          return json({
            ok: true,
            available: true,
            source: 'Sở Xây dựng TP. Đà Nẵng (thongtinquyhoachxaydung.danang.gov.vn)',
            source_url: 'https://thongtinquyhoachxaydung.danang.gov.vn',
            code: clean(a0.MaLoaiPolygon) || clean(a0.KyHieu) || (polyHit.layerId === 3 ? 'KT' : ''),
            land_name: clean(a0.MoTa) || clean(archHit.TenKhuVuc) || clean(polyHit.value) || polyHit.layerName || '',
            area_m2: areaRaw > 0 ? Math.round(areaRaw * 10) / 10 : null,
            sheet_no: '',
            parcel_no: clean(a0.OQuyHoach),
            decision: clean(pk.QuyetDinhPhapLy) ? `QĐ ${clean(pk.QuyetDinhPhapLy)} (${clean(pk.CoQuanpheDuyet) || 'Sở Xây dựng TPĐN'})` : clean(pk.TenPhanKhu) || polyHit.layerName || '',
            note: [clean(pk.TenPhanKhu), clean(pk.ViTri), archNote].filter(Boolean).join(' · '),
            polygon: extractRing(polyHit.geometry, false),
            owner_note: OWNER_PRIVACY_NOTE,
          });
        }
      }
    } catch { /* fallback */ }
  }

  // 3) Khánh Hòa — GIS Khánh Hòa ArcGIS Identify
  if (lat >= 11.7 && lat <= 12.95 && lng >= 108.65 && lng <= 109.5) {
    const ext = `${lng - 0.01},${lat - 0.01},${lng + 0.01},${lat + 0.01}`;
    for (const svc of ['Portal/QHSDDNhaTrang', 'Portal/KhanhHoa_SDD']) {
      const u = `https://gis.khanhhoa.gov.vn/arcgis/rest/services/${svc}/MapServer/identify?geometry=${lng},${lat}&geometryType=esriGeometryPoint&sr=4326&layers=all&tolerance=4&mapExtent=${ext}&imageDisplay=400,400,96&returnGeometry=true&f=json`;
      try {
        const r = await fetchWithTimeout(u, 6000);
        if (!r.ok) continue;
        const j = (await r.json()) as { results?: { layerName?: string; value?: string; attributes?: Record<string, string>; geometry?: { rings?: unknown } }[] };
        const h = j.results?.[0];
        if (h) {
          const a = h.attributes || {};
          const areaRaw = Number(a.DienTich || a.DIENTICH || a.SHAPE_Area || 0);
          return json({
            ok: true,
            available: true,
            source: 'Cổng GIS tỉnh Khánh Hòa (gis.khanhhoa.gov.vn)',
            source_url: 'https://gis.khanhhoa.gov.vn',
            code: a.MaLoaiDat || a.MALOAIDAT || a.KyHieu || a.KYHIEU || '',
            land_name: a.TenLoaiDat || a.TENLOAIDAT || a.MoTa || h.value || h.layerName || '',
            area_m2: areaRaw > 0 ? Math.round(areaRaw * 10) / 10 : null,
            sheet_no: a.SoTo || a.SOTO || '',
            parcel_no: a.SoThua || a.SOTHUA || '',
            decision: h.layerName || 'Quy hoạch SDĐ Khánh Hòa',
            note: a.GhiChu || a.GHICHU || '',
            polygon: extractRing(h.geometry, false),
            owner_note: OWNER_PRIVACY_NOTE,
          });
        }
      } catch { /* next */ }
    }
  }

  // 4) Tây Ninh — Sở TN&MT GeoServer WMS (có cả tờ bản đồ, số thửa địa chính & diện tích pháp lý!)
  if (lat >= 10.9 && lat <= 11.8 && lng >= 105.8 && lng <= 106.45) {
    const bbox4326 = `${lng - 0.0005},${lat - 0.0005},${lng + 0.0005},${lat + 0.0005}`;
    const tnLayers = [
      'tnh_ilis_portal:tnh_thuadat_tptayninh',
      'tnh_ilis_portal:tnh_thuadat_txtrangbang',
      'tnh_ilis_portal:tnh_thuadat_godau',
      'tnh_ilis_portal:tnh_thuadat_hoathanh',
    ];
    const queryTn = async (layer: string) => {
      const u = `https://quyhoach-gis.tayninh.gov.vn/geoserver/tnh_ilis_portal/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=${encodeURIComponent(layer)}&QUERY_LAYERS=${encodeURIComponent(layer)}&INFO_FORMAT=application/json&SRS=EPSG:4326&BBOX=${bbox4326}&WIDTH=101&HEIGHT=101&X=50&Y=50&FEATURE_COUNT=2`;
      const r = await fetchWithTimeout(u, 6500);
      if (!r.ok) return null;
      const txt = await r.text();
      if (!txt.startsWith('{')) return null;
      const j = JSON.parse(txt) as { features?: { geometry?: { type?: string; coordinates?: unknown }; properties?: Record<string, unknown> }[] };
      return j.features?.[0] || null;
    };
    const results = await Promise.all(tnLayers.map((l) => queryTn(l).catch(() => null)));
    const f = results.find(Boolean);
    if (f?.properties) {
      const p = f.properties;
      const areaRaw = Number(p.dientichpl || p.dientich || p.dien_tich || p.shape_area || 0);
      const code = String(p.loaidat || p.maloaidat || p.kyhieu || '').trim();
      return json({
        ok: true,
        available: true,
        source: 'Sở TN&MT Tây Ninh (quyhoach-gis.tayninh.gov.vn)',
        source_url: 'https://quyhoach-gis.tayninh.gov.vn',
        code,
        land_name: String(p.tenloaidat || p.mucdich || code || 'Thửa đất địa chính').trim(),
        area_m2: areaRaw > 0 ? Math.round(areaRaw * 10) / 10 : null,
        sheet_no: String(p.tobandoso || p.shbando || p.soto || ''),
        parcel_no: String(p.sothututhua || p.shthua || p.sothua || ''),
        decision: 'Bản đồ địa chính & QHSDĐ Tây Ninh',
        note: [p.tendvhc ? String(p.tendvhc) : '', p.tenduong ? String(p.tenduong) : '', p.diachithua ? String(p.diachithua) : ''].filter(Boolean).join(' · '),
        polygon: extractRing(f.geometry, false),
        owner_note: OWNER_PRIVACY_NOTE,
      });
    }
  }

  // 5) Toàn quốc (59 tỉnh · 32.816.287 thửa đất vector tile công khai — tâm + diện tích + in_qhxd + ranh giới)
  try {
    const { hit } = await lookupNationalParcel(lat, lng);
    if (hit) {
      return json({
        ok: true,
        available: true,
        source: 'Kho 32,8 triệu thửa đất toàn quốc (Vector Tile công khai — ranhthua_tq)',
        source_url: 'https://thua-dat.web.zaka.live',
        code: hit.in_qhxd ? 'QHXD' : '',
        land_name: hit.in_qhxd ? 'Thửa đất nằm trong vùng Quy hoạch xây dựng đã số hóa' : 'Thửa đất ngoài vùng QHXD đã số hóa',
        area_m2: hit.area_m2 > 0 ? hit.area_m2 : null,
        in_qhxd: hit.in_qhxd,
        distance_m: hit.distance_m,
        centroid: { lat: hit.lat, lng: hit.lng },
        sheet_no: '',
        parcel_no: '',
        decision: hit.in_qhxd ? 'Cờ QHXD = Có (trong phạm vi quy hoạch xây dựng)' : 'Cờ QHXD = Không (ngoài vùng QHXD đã số hóa)',
        note: `Tâm thửa (${hit.lat.toFixed(6)}, ${hit.lng.toFixed(6)}) · cách điểm bấm ${hit.distance_m} m · sai số vài mét so với ranh thực địa.`,
        polygon: hit.polygon,
        owner_note: 'Bộ dữ liệu vector công khai chỉ có tâm thửa, diện tích và cờ QHXD — không có số tờ, số thửa, tên chủ sở hữu và không dùng làm căn cứ pháp lý.',
      });
    }
  } catch { /* fallback below */ }

  return json({
    ok: true,
    available: false,
    source: '',
    code: '',
    land_name: '',
    area_m2: null,
    sheet_no: '',
    parcel_no: '',
    decision: '',
    note: 'Không có thửa đất số hóa trong bán kính 60 m tại toạ độ này (khu vực rừng, biển hoặc chưa số hóa ranh thửa). Hãy bật lớp quy hoạch bên trên để đối chiếu trực tiếp trên nền Google Vệ tinh.',
    polygon: null,
    owner_note: OWNER_PRIVACY_NOTE,
  });
}

// ---- Rada tự động mỗi 5 ngày + Lịch sử biến động giá (price_snapshots & radar_runs)
function calcQuantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const b = Math.floor(pos);
  const r = pos - b;
  return sorted[b + 1] !== undefined ? sorted[b] + r * (sorted[b + 1] - sorted[b]) : sorted[b];
}

async function computeAndSaveSnapshots(env: Env): Promise<{ snapshots: number; changes: number; date: string }> {
  const today = new Date().toISOString().slice(0, 10);
  const ts = nowPB();
  const rows = await env.DB.prepare(
    'SELECT province_new, province, district, land_group, price_per_m2 FROM listings WHERE price_per_m2 >= 20000 AND price_per_m2 <= 3000000000',
  ).all<{ province_new?: string; province?: string; district?: string; land_group?: string; price_per_m2: number }>();

  const buckets = new Map<string, { province: string; district: string; land_group: string; vals: number[] }>();
  const pushVal = (province: string, district: string, land_group: string, val: number) => {
    const k = `${province}|${district}|${land_group}`;
    let b = buckets.get(k);
    if (!b) { b = { province, district, land_group, vals: [] }; buckets.set(k, b); }
    b.vals.push(val);
  };

  for (const r of rows.results || []) {
    const prov = (r.province_new || r.province || '').trim();
    const dist = (r.district || '').trim();
    const grp = (r.land_group || 'all').trim() || 'all';
    if (!prov) continue;
    pushVal(prov, '', 'all', r.price_per_m2);
    pushVal(prov, '', grp, r.price_per_m2);
    if (dist) {
      pushVal(prov, dist, 'all', r.price_per_m2);
      pushVal(prov, dist, grp, r.price_per_m2);
    }
  }

  // Đọc mốc trước gần nhất để đếm số khu vực có biến động giá >= 0.5%
  const prevRows = await env.DB.prepare(
    'SELECT province, district, land_group, median_price FROM price_snapshots WHERE snapshot_date < ? ORDER BY snapshot_date DESC LIMIT 3000',
  ).bind(today).all<{ province: string; district: string; land_group: string; median_price: number }>();
  const prevMap = new Map<string, number>();
  for (const pr of prevRows.results || []) {
    const k = `${pr.province}|${pr.district}|${pr.land_group}`;
    if (!prevMap.has(k)) prevMap.set(k, pr.median_price);
  }

  const stmts: D1PreparedStatement[] = [];
  let changes = 0;
  for (const b of buckets.values()) {
    if (b.vals.length < 2) continue;
    b.vals.sort((a, c) => a - c);
    const med = Math.round(calcQuantile(b.vals, 0.5));
    const p25 = Math.round(calcQuantile(b.vals, 0.25));
    const p75 = Math.round(calcQuantile(b.vals, 0.75));
    const k = `${b.province}|${b.district}|${b.land_group}`;
    const prev = prevMap.get(k);
    if (prev && prev > 0 && Math.abs((med - prev) / prev) >= 0.005) changes += 1;
    const sid = `${today}_${vnSlug(b.province).slice(0, 18)}_${vnSlug(b.district).slice(0, 16)}_${b.land_group}`;
    stmts.push(
      env.DB.prepare(
        'INSERT OR REPLACE INTO price_snapshots (id, snapshot_date, province, district, ward, land_group, median_price, p25, p75, n_listings, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      ).bind(sid, today, b.province, b.district, '', b.land_group, med, p25, p75, b.vals.length, ts),
    );
  }

  // Batch tối đa 100 lệnh/lần trên D1
  for (let i = 0; i < stmts.length; i += 100) {
    await env.DB.batch(stmts.slice(i, i + 100));
  }
  return { snapshots: stmts.length, changes, date: today };
}

// Danh sách 20 vùng thanh khoản cao quét HẰNG NGÀY + tự động xoay vòng các tỉnh còn lại qua loadChototRegions()
const CRON_CORE_REGIONS: { id: string; name: string }[] = [
  { id: '13000', name: 'Thành phố Hồ Chí Minh' },
  { id: '2011', name: 'Bình Dương' },
  { id: '2012', name: 'Bà Rịa - Vũng Tàu' },
  { id: '12000', name: 'Thành phố Hà Nội' },
  { id: '3017', name: 'Thành phố Đà Nẵng' },
  { id: '2013', name: 'Tỉnh Đồng Nai' },
  { id: '2014', name: 'Tỉnh Bình Phước' },
  { id: '2015', name: 'Tỉnh Tây Ninh' },
  { id: '5033', name: 'Tỉnh Long An' },
  { id: '9057', name: 'Tỉnh Lâm Đồng' },
  { id: '7042', name: 'Tỉnh Bình Thuận' },
  { id: '7046', name: 'Tỉnh Khánh Hòa' },
  { id: '5027', name: 'Thành phố Cần Thơ' },
  { id: '4022', name: 'Thành phố Hải Phòng' },
  { id: '4024', name: 'Tỉnh Quảng Ninh' },
  { id: '9055', name: 'Tỉnh Đắk Lắk' },
  { id: '5029', name: 'Tỉnh Đồng Tháp' },
  { id: '5036', name: 'Tỉnh Vĩnh Long' },
  { id: '5024', name: 'Tỉnh An Giang' },
  { id: '6038', name: 'Tỉnh Thanh Hóa' },
];

async function runRadarSweep(env: Env, triggerType: string) {
  const runId = newId();
  const started = nowPB();
  await env.DB.prepare(
    'INSERT INTO radar_runs (id, trigger_type, started_at, sources, status, summary) VALUES (?,?,?,?,?,?)',
  ).bind(runId, triggerType, started, 'nhatot.com', 'running', 'Đang quét tin mới nhất toàn quốc...').run();

  let inserted = 0;
  const ts = nowPB();
  try {
    // Ghép 20 vùng trọng điểm hằng ngày + 10 vùng xoay vòng từ các tỉnh còn lại -> phủ đều 34/34 tỉnh mà vẫn gọn nhẹ
    const coreIds = new Set(CRON_CORE_REGIONS.map((r) => r.id));
    const sweepList: { id: string; name: string }[] = [...CRON_CORE_REGIONS];
    try {
      const allRegs = await loadChototRegions();
      const extra = Object.entries(allRegs)
        .filter(([id]) => !coreIds.has(id))
        .map(([id, v]) => ({ id, name: v.name }))
        .sort((a, b) => a.id.localeCompare(b.id));
      if (extra.length) {
        const dayIndex = Math.floor(Date.now() / 86_400_000);
        const batchSize = 10;
        const start = (dayIndex * batchSize) % extra.length;
        for (let k = 0; k < Math.min(batchSize, extra.length); k += 1) {
          sweepList.push(extra[(start + k) % extra.length]);
        }
      }
    } catch { /* dùng danh sách core nếu không tải được loadRegions */ }

    // Chỉ kiểm tra trùng bằng index `idx_listings_url` (KHÔNG kéo sạch 66k dòng `SELECT url FROM listings`!)
    const haveUrls = new Set<string>();
    const inserts: D1PreparedStatement[] = [];

    // Quét song song từng nhóm 5 vùng (đất ở + đất nông nghiệp/CLN) để hoàn tất trong ~8-12 giây
    for (let i = 0; i < sweepList.length; i += 5) {
      const chunk = sweepList.slice(i, i + 5);
      await Promise.all(
        chunk.map(async (reg) => {
          for (const lt of ['1', '4']) {
            try {
              const r = await fetch(`https://gateway.chotot.com/v1/public/ad-listing?cg=1040&st=s,k&region_v2=${reg.id}&land_type=${lt}&limit=25`, {
                headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
              });
              if (!r.ok) continue;
              const j = (await r.json()) as { ads?: { list_id?: number; subject?: string; body?: string; price?: number; size?: number; size_unit?: number; price_million_per_m2?: number; land_type?: number; area_name?: string; region_name?: string; ward_name?: string; street_name?: string; date?: string; image?: string; latitude?: number; longitude?: number }[] };
              for (const ad of j.ads || []) {
                if (!ad.list_id) continue;
                const aSlug = vnSlug(ad.area_name || '');
                const rSlug = vnSlug(ad.region_name || reg.name);
                const link = aSlug && rSlug ? `https://www.nhatot.com/mua-ban-dat-${aSlug}-${rSlug}/${ad.list_id}.htm` : `https://www.nhatot.com/${ad.list_id}.htm`;
                if (haveUrls.has(link)) continue;
                const dupCheck = await env.DB.prepare('SELECT 1 FROM listings WHERE url = ? LIMIT 1').bind(link).first();
                if (dupCheck) { haveUrls.add(link); continue; }
                const rawSize = Number(ad.size || 0);
                const areaM2 = ad.size_unit === 2 ? rawSize * 10000 : rawSize;
                const priceVnd = Number(ad.price || 0);
                let ppm2 = areaM2 > 0 && priceVnd > 0 ? Math.round(priceVnd / areaM2) : 0;
                if (!ppm2 && ad.price_million_per_m2) ppm2 = Math.round(Number(ad.price_million_per_m2) * 1_000_000);
                if (areaM2 < 10 || areaM2 > 2_000_000 || ppm2 < 20_000 || ppm2 > 3_000_000_000) continue;
                haveUrls.add(link);
                const cls = classifyChototLand(ad.subject || '', ad.body || '', ad.land_type, ad.ward_name);
                const provCanon = canonicalProvince(ad.region_name || reg.name, reg.name);
                inserts.push(
                  env.DB.prepare(
                    'INSERT OR IGNORE INTO listings (id,source,url,title,addr,district,province,province_new,ward,land_type,land_group,area_m2,price_vnd,price_per_m2,price_kind,posted_text,image,kind,collected_at,lat,lng,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  ).bind(
                    newId(), 'nhatot.com', link, ad.subject || '',
                    [ad.street_name, ad.ward_name, ad.area_name, ad.region_name].filter(Boolean).join(', '),
                    ad.area_name || '', ad.region_name || reg.name, provCanon, ad.ward_name || '',
                    cls.code, cls.group, Math.round(areaM2 * 10) / 10, priceVnd, ppm2, 'total',
                    ad.date || '', ad.image || '', 'dat', ts.slice(0, 10),
                    typeof ad.latitude === 'number' ? ad.latitude : null,
                    typeof ad.longitude === 'number' ? ad.longitude : null, ts, ts,
                  ),
                );
              }
            } catch { /* bỏ qua vùng lỗi tạm thời */ }
          }
        }),
      );
    }

    for (let i = 0; i < inserts.length; i += 80) {
      await env.DB.batch(inserts.slice(i, i + 80));
    }
    inserted = inserts.length;

    const snap = await computeAndSaveSnapshots(env);
    const totalRow = await env.DB.prepare('SELECT COUNT(*) AS n FROM listings').first<{ n: number }>();
    const totalListings = totalRow?.n ?? 0;
    const summary = `Quét hằng ngày ${sweepList.length} vùng (20 trọng điểm + 10 xoay vòng): +${inserted} tin mới (tổng ${totalListings}), lưu ${snap.snapshots} mốc giá (${snap.changes} khu vực biến động ≥0.5%).`;
    await env.DB.prepare(
      'UPDATE radar_runs SET finished_at=?, new_listings=?, total_listings=?, snapshots_written=?, changes_detected=?, status=?, summary=? WHERE id=?',
    ).bind(nowPB(), inserted, totalListings, snap.snapshots, snap.changes, 'ok', summary, runId).run();
    return { ok: true, id: runId, new_listings: inserted, total_listings: totalListings, ...snap, summary };
  } catch (e) {
    const msg = (e as Error).message || 'Lỗi không rõ';
    await env.DB.prepare('UPDATE radar_runs SET finished_at=?, status=?, summary=? WHERE id=?')
      .bind(nowPB(), 'error', msg.slice(0, 400), runId).run();
    return { ok: false, error: msg };
  }
}

async function priceTrendApi(env: Env, url: URL): Promise<Response> {
  const province = (url.searchParams.get('province') || '').trim();
  const district = (url.searchParams.get('district') || '').trim();
  const landGroup = (url.searchParams.get('land_group') || 'all').trim() || 'all';
  if (!province) return json({ ok: false, history: [] });

  const provNorm = vnNorm(province);
  const distNorm = vnNorm(district);
  const res = await env.DB.prepare(
    'SELECT snapshot_date, province, district, land_group, median_price, p25, p75, n_listings FROM price_snapshots WHERE land_group = ? ORDER BY snapshot_date DESC LIMIT 500',
  ).bind(landGroup).all<{ snapshot_date: string; province: string; district: string; land_group: string; median_price: number; p25: number; p75: number; n_listings: number }>();

  const all = res.results || [];
  let matched = distNorm
    ? all.filter((r) => vnNorm(r.province) === provNorm && vnNorm(r.district) === distNorm)
    : [];
  let scope = district;
  if (!matched.length) {
    matched = all.filter((r) => vnNorm(r.province) === provNorm && !r.district);
    scope = province;
  }
  const current = matched[0] || null;
  const previous = matched[1] || null;
  const deltaVnd = current && previous ? Math.round(current.median_price - previous.median_price) : null;
  const deltaPct = current && previous && previous.median_price > 0
    ? Number((((current.median_price - previous.median_price) / previous.median_price) * 100).toFixed(2))
    : null;

  return json({
    ok: true,
    scope,
    land_group: landGroup,
    current,
    previous,
    delta_vnd: deltaVnd,
    delta_pct: deltaPct,
    history: matched.slice(0, 12).reverse(),
  });
}

async function radarStatusApi(env: Env): Promise<Response> {
  const runs = await env.DB.prepare('SELECT * FROM radar_runs ORDER BY started_at DESC LIMIT 10').all();
  const snapCount = await env.DB.prepare('SELECT COUNT(*) AS n, MAX(snapshot_date) AS latest FROM price_snapshots').first<{ n: number; latest: string | null }>();
  return json({
    ok: true,
    schedule: 'Hằng ngày lúc 09:00 sáng VN (Cloudflare Cron: 0 2 * * *)',
    snapshots_total: snapCount?.n ?? 0,
    latest_snapshot_date: snapCount?.latest ?? null,
    runs: runs.results || [],
  });
}

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method.toUpperCase();

  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: SEC_HEADERS });
  if (path === '/api/health') {
    return json({ message: 'API is healthy.', code: 200, data: {} });
  }

  // ---- COST-SHIELD LAYER 1: Chặn bot/crawler rác TRƯỚC KHI chạm D1 (0 rows read)
  const botBlocked = checkBotShield(req, path);
  if (botBlocked) return botBlocked;

  // ---- COST-SHIELD LAYER 2: Cầu dao cứng KV (< $20/tháng) — trả 503 TRƯỚC KHI chạm D1
  const killRes = await checkKillSwitchResponse(env, path);
  if (killRes) return killRes;

  // ---- COST-SHIELD LAYER 3: Rate limit toàn cục + giới hạn chặt endpoint đọc D1 nặng
  const clientIp = req.headers.get('CF-Connecting-IP') || 'unknown';
  if (env.API_LIMITER && !path.startsWith('/api/admin/')) {
    const { success } = await env.API_LIMITER.limit({ key: `api:${clientIp}` });
    if (!success) return err(429, 'Quá nhiều yêu cầu trong 1 phút. Vui lòng thử lại sau giây lát.');
  }
  const isHeavyRead =
    path === '/api/search' ||
    path === '/api/land-prices/lookup' ||
    path === '/api/market/recent' ||
    path === '/api/area-drilldown' ||
    path === '/api/price-history' ||
    path === '/api/market-heatmap' ||
    path === '/api/wards' ||
    (m === 'GET' && path.startsWith('/api/collections/') && !req.headers.get('Authorization'));
  if (isHeavyRead && env.HEAVY_LIMITER) {
    const { success } = await env.HEAVY_LIMITER.limit({ key: `heavy:${clientIp}` });
    if (!success) return err(429, 'Giới hạn 15 lượt truy vấn dữ liệu/phút để bảo vệ hệ thống. Vui lòng chờ vài giây.');
  }

  // ---- ANTI-SCRAPE FORTRESS SHIELD v4.0 (7 lớp: Same-Origin + Login Gate + Cookie Fingerprint + Velocity/Sweep Auto-Ban) ----
  if (path === '/api/auth/logout' && m === 'POST') {
    const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    h.append('Set-Cookie', clearSessionCookie());
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: h });
  }

  const isProtectedDataApi =
    path === '/api/land-prices/lookup' ||
    path === '/api/land-prices/overview' ||
    path === '/api/search' ||
    path === '/api/market/recent' ||
    path === '/api/area-drilldown' ||
    path === '/api/price-history' ||
    path === '/api/price-trend' ||
    path === '/api/wards' ||
    path === '/api/parcel' ||
    path === '/parcel' ||
    path === '/api/parcel-info' ||
    path === '/api/live-search' ||
    path === '/api/tile-proxy';

  const isLoginRequiredApi =
    path === '/api/land-prices/lookup' ||
    path === '/api/wards' ||
    path === '/api/area-drilldown' ||
    path === '/api/parcel' ||
    path === '/parcel' ||
    path === '/api/tile-proxy';

  if (isProtectedDataApi && m === 'GET') {
    const uCheck = await authUser(req, env);
    const adminOk = isAdmin(uCheck, env);
    if (!adminOk) {
      if (!isStrictSameOrigin(req, url, path === '/api/tile-proxy')) {
        return err(403, 'Truy cập dữ liệu trực tiếp từ bên ngoài bị từ chối. Vui lòng sử dụng giao diện chính thức.');
      }
      if (isLoginRequiredApi && !uCheck) {
        return err(401, 'Vui lòng đăng nhập tài khoản để truy cập dữ liệu quy hoạch & giá chi tiết.');
      }
      if (path !== '/api/tile-proxy') {
        const velBlocked = await checkAntiScrapeVelocity(env, req, uCheck?.id || null, false, path, url);
        if (velBlocked) return velBlocked;
      }
    }
  }

  if (path === '/api/expand-maps' && m === 'GET') return expandMapsLink(url);
  if (path === '/api/live-search' && m === 'GET') return liveSearch(url);
  if (path === '/api/tile-proxy' && m === 'GET') return tileProxy(url);
  if (path === '/api/reverse-geocode' && m === 'GET') return reverseGeocodeApi(url);
  if (path === '/api/geocode' && m === 'GET') return geocodeApi(url);
  if (path === '/api/parcel-info' && m === 'GET') return parcelInfoApi(url);
  if ((path === '/api/parcel' || path === '/parcel') && m === 'GET') return parcelEndpointApi(env, url);
  if (path === '/api/parcels/stats' && m === 'GET') return parcelStatsApi(env);
  if (path === '/api/wards' && m === 'GET') return wardZoningSearchApi(env, url);
  if (path === '/api/search' && m === 'GET') {
    const u = await authUser(req, env);
    return searchAllApi(env, url, isAdmin(u, env));
  }
  if (path === '/api/land-prices/lookup' && m === 'GET') {
    const u = await authUser(req, env);
    return landPricesLookupApi(env, url, isAdmin(u, env));
  }
  if (path === '/api/land-prices/overview' && m === 'GET') return landPricesOverviewApi(env, url, req);
  if (path === '/api/market/recent' && m === 'GET') {
    const u = await authUser(req, env);
    return recentListingsApi(env, url, isAdmin(u, env));
  }
  if (path === '/api/news' && m === 'GET') return listNewsApi(env, url);
  if (path === '/api/changelog' && m === 'GET') return listChangelogApi(env);
  if (path === '/api/track' && m === 'POST') return trackEventApi(env, req);
  if (path === '/api/me/quota' && m === 'GET') {
    const u = await authUser(req, env);
    return getMyQuotaApi(env, req, u, isAdmin(u, env));
  }
  if (path === '/api/quota/consume' && m === 'POST') {
    const u = await authUser(req, env);
    return consumeQuotaApi(env, req, u, isAdmin(u, env));
  }
  if (path === '/api/rewards/share' && m === 'POST') {
    const u = await authUser(req, env);
    return claimShareRewardApi(env, req, u);
  }
  if (path === '/api/rewards/claim-invite' && m === 'POST') {
    const u = await authUser(req, env);
    return claimInviteRewardApi(env, req, u);
  }
  if (path === '/api/favorites' && m === 'GET') {
    const u = await authUser(req, env);
    return listFavoritesApi(env, req, u);
  }
  if (path === '/api/favorites/toggle' && m === 'POST') {
    const u = await authUser(req, env);
    return toggleFavoriteApi(env, req, u);
  }
  if (path === '/api/waitlist' && m === 'POST') {
    const u = await authUser(req, env);
    return joinWaitlistApi(env, req, u);
  }
  if (path === '/api/consent' && m === 'POST') {
    const u = await authUser(req, env);
    return saveConsentApi(env, req, u);
  }
  if (path === '/api/me/export-data' && m === 'GET') {
    const u = await authUser(req, env);
    return exportMyDataApi(env, u);
  }
  if (path === '/api/me/delete-data' && m === 'DELETE') {
    const u = await authUser(req, env);
    return deleteMyDataApi(env, u, isAdmin(u, env));
  }
  if (path === '/api/news/refresh' && m === 'POST') {
    const u = await authUser(req, env);
    if (!isAdmin(u, env)) return err(u ? 403 : 401, 'Chỉ Super Admin mới kích hoạt cào tin nóng.');
    return json(await refreshHotNews(env));
  }
  if (path === '/api/mcp' && m === 'POST') {
    const u = await authUser(req, env);
    return handleMcpApi(env, req, isAdmin(u, env));
  }
  if (path.startsWith('/api/admin/')) {
    const u = await authUser(req, env);
    if (!isAdmin(u, env)) return err(u ? 403 : 401, 'Chỉ Super Admin mới được phép truy cập khu vực này.');
    if (path === '/api/admin/providers' && m === 'GET') return listProvidersApi(env);
    if (path === '/api/admin/providers' && m === 'POST') return saveProviderApi(env, req);
    if (path === '/api/admin/providers/test' && m === 'POST') return testProviderApi(env, req);
    const pmAct = /^\/api\/admin\/providers\/([a-z0-9_]+)\/activate$/.exec(path);
    if (pmAct && m === 'POST') return activateProviderApi(env, pmAct[1]);
    const pmDel = /^\/api\/admin\/providers\/([a-z0-9_]+)$/.exec(path);
    if (pmDel && m === 'DELETE') return deleteProviderApi(env, pmDel[1]);
    if (path === '/api/admin/mcp-tokens' && m === 'GET') return listMcpTokensApi(env);
    if (path === '/api/admin/mcp-tokens' && m === 'POST') return createMcpTokenApi(env, req);
    const mtDel = /^\/api\/admin\/mcp-tokens\/([a-z0-9_]+)$/.exec(path);
    if (mtDel && m === 'DELETE') return deleteMcpTokenApi(env, mtDel[1]);
    if (path === '/api/admin/research' && m === 'POST') return runDeepResearchApi(env, req);
    if (path === '/api/admin/chat' && m === 'POST') return adminChatApi(env, req);
    if (path === '/api/admin/chat/history' && m === 'GET') return adminChatHistoryApi(env);
    if (path === '/api/admin/analytics' && m === 'GET') return adminAnalyticsApi(env, url);
    if (path === '/api/admin/users' && m === 'GET') {
      const { results } = await env.DB.prepare(
        `SELECT id, email, name, role, auth_provider, created, updated FROM users ORDER BY created DESC LIMIT 1000`,
      ).all();
      return json({ ok: true, total: (results || []).length, users: results || [] });
    }
    if (path === '/api/admin/quota-config' && m === 'GET') return adminGetQuotaConfigApi(env);
    if (path === '/api/admin/quota-config' && m === 'PUT') return adminUpdateQuotaConfigApi(env, req);
    if (path === '/api/admin/cost-guard' && m === 'GET') return adminGetCostGuardApi(env);
    if (path === '/api/admin/cost-guard/refresh' && m === 'POST') return adminRefreshCostGuardApi(env);
    if (path === '/api/admin/cost-guard/toggle' && m === 'POST') return adminToggleCostGuardApi(env, req);
    if (path === '/api/admin/changelog' && m === 'POST') return createChangelogApi(env, req);
    const clDel = /^\/api\/admin\/changelog\/([a-z0-9_]+)$/.exec(path);
    if (clDel && m === 'DELETE') return deleteChangelogApi(env, clDel[1]);
    return err(404, 'Không tìm thấy API quản trị.');
  }
  if (path === '/api/price-trend' && m === 'GET') return priceTrendApi(env, url);
  if (path === '/api/price-history' && m === 'GET') return priceHistoryApi(env, url, req);
  if (path === '/api/market-heatmap' && m === 'GET') return marketHeatmapApi(env, url, req);
  if (path === '/api/area-drilldown' && m === 'GET') {
    const u = await authUser(req, env);
    return areaDrilldownApi(env, url, req, isAdmin(u, env));
  }
  if (path === '/api/radar/status' && m === 'GET') return radarStatusApi(env);
  if ((path === '/api/radar/run' || path === '/api/radar/snapshot') && m === 'POST') {
    const u = await authUser(req, env);
    if (!isAdmin(u, env)) return err(u ? 403 : 401, 'Chỉ Super Admin mới chạy được Rada.');
    if (path === '/api/radar/snapshot') {
      const snap = await computeAndSaveSnapshots(env);
      return json({ ok: true, ...snap });
    }
    return json(await runRadarSweep(env, 'manual'));
  }
  if (path === '/api/auth/register' && m === 'POST') return registerUser(env, req);
  if (path === '/api/auth/google/config' && m === 'GET') {
    return json({ enabled: Boolean((env.GOOGLE_CLIENT_ID || '').trim()), clientId: (env.GOOGLE_CLIENT_ID || '').trim() });
  }
  if (path === '/api/auth/google' && m === 'POST') return googleAuth(env, req);

  // auth của tài khoản quản trị (collection `users`)
  if (path === '/api/collections/users/auth-with-password' && m === 'POST') return login(env, req);
  if (path === '/api/collections/users/auth-refresh' && m === 'POST') return refresh(env, req);
  const um = /^\/api\/collections\/users\/records\/([a-z0-9]+)$/.exec(path);
  if (um && m === 'PATCH') return changePassword(env, req, um[1]);
  if (path.startsWith('/api/collections/users')) return err(403, 'Only superusers can perform this action.');
  if (path.startsWith('/api/collections/_superusers') || path.startsWith('/api/admins')) {
    return err(404, "The requested resource wasn't found.");
  }

  const rm = /^\/api\/collections\/([a-z_]+)\/records(?:\/([a-z0-9]+))?$/.exec(path);
  if (!rm || !COLLECTIONS[rm[1]]) return err(404, "The requested resource wasn't found.");
  const [, collection, id] = rm;

  // Đọc bảng thô (listings / land_prices / agent_runs / saved_points):
  // BẢO MẬT CHỐNG CÀO 100%: Cả khách chưa đăng nhập lẫn user thường KHÔNG thể đọc/cào bảng thô (chỉ Super Admin được đọc).
  // Ngoại lệ duy nhất: perPage <= 1 & page === 1 trên listings/land_prices chỉ trả về tổng số dòng (items: []) cho thống kê UI & kiểm tra sống.
  if (m === 'GET' || m === 'HEAD') {
    const uRead = await authUser(req, env);
    if (isAdmin(uRead, env)) {
      return id ? getRecord(env, collection, id) : listRecords(env, collection, url, req);
    }
    const reqPerPage = Number(url.searchParams.get('perPage') ?? '30');
    const reqPage = Number(url.searchParams.get('page') ?? '1');
    if (!id && (collection === 'listings' || collection === 'land_prices') && reqPage === 1 && reqPerPage <= 1) {
      const fullRes = await listRecords(env, collection, url, req);
      try {
        const body = (await fullRes.json()) as { page?: number; perPage?: number; totalItems?: number; totalPages?: number };
        return json({
          page: 1,
          perPage: reqPerPage,
          totalItems: body.totalItems ?? 0,
          totalPages: body.totalPages ?? 0,
          items: [],
        });
      } catch {
        return err(403, 'Chỉ Super Admin mới được truy cập trực tiếp kho dữ liệu thô.');
      }
    }
    return err(403, 'Kho dữ liệu được bảo vệ chống trích xuất tự động. Vui lòng tra cứu trên giao diện chính thức.');
  }

  // ghi: chỉ tài khoản quản trị (create/update/deleteRule = @request.auth.email = ADMIN_EMAIL)
  const u = await authUser(req, env);
  if (!isAdmin(u, env)) {
    return err(u ? 403 : 400, 'Failed to create record.', {});
  }
  if (m === 'POST' && !id) return createRecord(env, collection, req);
  if (m === 'PATCH' && id) return updateRecord(env, collection, id, req);
  if (m === 'DELETE' && id) return deleteRecord(env, collection, id);
  return err(405, 'Method not allowed.');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(req, env, url);
      } catch (e) {
        console.error('api error', req.method, url.pathname, (e as Error).message);
        return err(500, 'Something went wrong while processing your request.');
      }
    }
    // ---- SEO / AEO / GEO Public Authority Routes (Edge-cached 6h -> 0 chi phí D1, KHÔNG lộ dữ liệu thô) ----
    if (url.pathname === '/llms.txt') return serveLlmsTxt(false);
    if (url.pathname === '/llms-full.txt') return serveLlmsTxt(true);
    if (url.pathname === '/.well-known/ai-plugin.json') return serveAiPluginJson();
    if (url.pathname === '/sitemap.xml') return serveSeoSitemap();
    if (url.pathname === '/sitemap_index.xml') {
      return new Response('Not Found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === '/hoi-dap' || url.pathname === '/hoi-dap/') return serveFaqAeoPage();
    if (url.pathname === '/gia-dat' || url.pathname === '/gia-dat/') {
      return serveProvinceDirectorySeo(env);
    }
    const seoProvMatch = /^\/gia-dat\/([a-z0-9-]+)\/?$/.exec(url.pathname);
    if (seoProvMatch) {
      const seoRes = await serveProvinceSeoPage(env, seoProvMatch[1]);
      if (seoRes) return seoRes;
      return new Response('Not Found', { status: 404 });
    }
    // KHOÁ CỨNG /data/layers.json (5.070 lớp quy hoạch & link tile) SAU ĐĂNG NHẬP — học từ QuyHoachViet, bịt lỗ hổng Guland!
    if (url.pathname === '/data/layers.json') {
      const botBlocked = checkBotShield(req, url.pathname);
      if (botBlocked) return botBlocked;
      const u = await authUser(req, env);
      const adminOk = isAdmin(u, env);
      if (!adminOk) {
        if (!isStrictSameOrigin(req, url) || !u) {
          return err(u ? 403 : 401, 'Danh mục lớp quy hoạch được bảo vệ sau đăng nhập.');
        }
        const velBlocked = await checkAntiScrapeVelocity(env, req, u.id, false, url.pathname, url);
        if (velBlocked) return velBlocked;
      }
      const assetRes = await env.ASSETS.fetch(req);
      return withAntiScrapeHeaders(assetRes, 'private, max-age=300');
    }
    // Bảo vệ các file JSON tỉnh (/data/v2/prov/*) khỏi việc tải/cào hàng loạt (cả script ngoài lẫn vòng lặp fetch trong Chrome!)
    if (url.pathname.startsWith('/data/v2/prov/')) {
      const botBlocked = checkBotShield(req, url.pathname);
      if (botBlocked) return botBlocked;
      const u = await authUser(req, env);
      const adminOk = isAdmin(u, env);
      if (!adminOk) {
        if (!isStrictSameOrigin(req, url)) {
          return err(403, 'Dữ liệu tỉnh được bảo vệ chống tải hàng loạt.');
        }
        const velBlocked = await checkAntiScrapeVelocity(env, req, u?.id || null, false, url.pathname, url);
        if (velBlocked) return velBlocked;
      }
      const clientIp = req.headers.get('CF-Connecting-IP') || 'unknown';
      if (env.API_LIMITER && !adminOk) {
        const { success } = await env.API_LIMITER.limit({ key: `prov:${clientIp}` });
        if (!success) return err(429, 'Quá nhiều yêu cầu dữ liệu tỉnh trong 1 phút.');
      }
      const assetRes = await env.ASSETS.fetch(req);
      return withAntiScrapeHeaders(assetRes, 'private, max-age=300');
    }
    return env.ASSETS.fetch(req);
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // Cron mỗi 15 phút: kiểm tra D1 rowsRead/rowsWritten + Workers requests qua Cloudflare GraphQL → tự bật cầu dao KV < $20
    if (controller.cron === '*/15 * * * *') {
      ctx.waitUntil(runCostGuardAudit(env));
      return;
    }
    // Hằng ngày lúc 09:00 sáng VN (02:00 UTC): kiểm tra Cost-Guard + cào tin nóng BĐS + quét Rada giá đất
    ctx.waitUntil(
      (async () => {
        const st = await runCostGuardAudit(env);
        if (st.killed) return; // Nếu cầu dao đang ngắt thì dừng luôn cron nặng để bảo vệ ngân sách!
        await Promise.all([
          refreshHotNews(env),
          runRadarSweep(env, 'cron-daily'),
          cleanupOldUsage(env),
        ]);
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
