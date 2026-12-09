/**
 * Định Giá Đất — Cloudflare Worker
 *
 * - Phục vụ SPA tĩnh (frontend/dist) qua Workers Static Assets.
 * - /api/* : lớp API tương thích PocketBase 0.23 (đúng hợp đồng PRD §7.2) chạy trên D1,
 *   để frontend, collector/push.py và tools/verify-live.sh dùng nguyên vẹn, không sửa.
 *
 * Không hardcode domain/key (I1): ADMIN_EMAIL, AUTH_SECRET là secret của Worker.
 */

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  AUTH_SECRET: string;
  ADMIN_EMAIL: string;
  LOGIN_LIMITER?: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
}

type FieldType = 'text' | 'number' | 'bool' | 'date';
type Schema = Record<string, FieldType>;

const COLLECTIONS: Record<string, Schema> = {
  listings: {
    source: 'text', url: 'text', title: 'text', addr: 'text', district: 'text', province: 'text',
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
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store',
};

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
async function signToken(env: Env, u: { id: string; email: string; token_key: string }): Promise<string> {
  const head = b64u(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64u(enc.encode(JSON.stringify({
    id: u.id, email: u.email, tk: u.token_key, type: 'auth', collectionId: 'users',
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL,
  })));
  return `${head}.${body}.${await hmac(env.AUTH_SECRET, `${head}.${body}`)}`;
}
type UserRow = { id: string; email: string; password_hash: string; token_key: string; created: string; updated: string };

async function authUser(req: Request, env: Env): Promise<UserRow | null> {
  let t = req.headers.get('Authorization') || '';
  if (t.toLowerCase().startsWith('bearer ')) t = t.slice(7);
  const parts = t.split('.');
  if (parts.length !== 3 || !env.AUTH_SECRET) return null;
  const sig = await hmac(env.AUTH_SECRET, `${parts[0]}.${parts[1]}`);
  if (!safeEq(sig, parts[2])) return null;
  let p: { id?: string; tk?: string; exp?: number };
  try { p = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))); } catch { return null; }
  if (!p.id || !p.exp || p.exp < Date.now() / 1000) return null;
  const u = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(p.id).first<UserRow>();
  if (!u || !p.tk || !safeEq(u.token_key, p.tk)) return null;
  return u;
}
function isAdmin(u: UserRow | null, env: Env): boolean {
  const want = (env.ADMIN_EMAIL || '').trim().toLowerCase();
  return !!u && !!want && u.email.toLowerCase() === want;
}
function userRecord(u: UserRow) {
  return {
    id: u.id, email: u.email, verified: true, emailVisibility: false,
    collectionId: 'users', collectionName: 'users', created: u.created, updated: u.updated,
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
async function listRecords(env: Env, collection: string, url: URL): Promise<Response> {
  const schema = COLLECTIONS[collection];
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const perPage = Math.min(500, Math.max(1, parseInt(url.searchParams.get('perPage') || '30', 10) || 30));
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
  return json({
    page, perPage, totalItems,
    totalPages: totalItems < 0 ? -1 : Math.ceil(totalItems / perPage),
    items: (rows.results || []).map((r) => toRecord(collection, r, fset)),
  });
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
  return json({ token: await signToken(env, u), record: userRecord(u) });
}
async function refresh(env: Env, req: Request): Promise<Response> {
  const u = await authUser(req, env);
  if (!u) return err(401, 'The request requires valid record authorization token.');
  return json({ token: await signToken(env, u), record: userRecord(u) });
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
  return json(userRecord({ ...u, updated: ts }));
}

async function handleApi(req: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const m = req.method.toUpperCase();

  if (m === 'OPTIONS') return new Response(null, { status: 204, headers: SEC_HEADERS });
  if (path === '/api/health') {
    return json({ message: 'API is healthy.', code: 200, data: {} });
  }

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

  // đọc: mở cho mọi người (listRule/viewRule = "")
  if (m === 'GET' || m === 'HEAD') return id ? getRecord(env, collection, id) : listRecords(env, collection, url);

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
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;
