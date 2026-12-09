#!/usr/bin/env node
/**
 * Tạo / đặt lại mật khẩu tài khoản quản trị trong D1 (bản Cloudflare của scripts/make-admin.py).
 * Idempotent: chạy lại sẽ cập nhật mật khẩu và vô hiệu mọi token cũ.
 *
 *   node scripts/make-admin.mjs --email quantri@domain.vn [--password 'MatKhau>=12kytu'] [--local]
 *
 * Nếu bỏ --password, script tự sinh mật khẩu mạnh và in ra MỘT lần.
 * Quyền ghi được khoá phía server theo secret ADMIN_EMAIL của Worker:
 *   npx wrangler secret put ADMIN_EMAIL     (nhập đúng email này)
 * Chỉ dùng thư viện chuẩn Node + wrangler.
 */
import { webcrypto as crypto } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const email = (opt('--email') || '').trim().toLowerCase();
const local = args.includes('--local');
if (!email || !email.includes('@')) { console.error('Thiếu --email'); process.exit(2); }

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const rand = (n, a = ALPHA) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => a[x % a.length]).join('');
let password = opt('--password');
const generated = !password;
if (!password) password = `${rand(6)}-${rand(6)}-${rand(6)}`;
if (password.length < 12) { console.error('Mật khẩu tối thiểu 12 ký tự'); process.exit(2); }
if (/DoiMatKhauNay/i.test(password)) { console.error('Không dùng mật khẩu mẫu trong tài liệu'); process.exit(2); }

const b64u = (u) => Buffer.from(u).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
const hash = `pbkdf2$100000$${b64u(salt)}$${b64u(new Uint8Array(bits))}`;
const id = rand(15, 'abcdefghijklmnopqrstuvwxyz0123456789');
const tk = rand(30, 'abcdefghijklmnopqrstuvwxyz0123456789');
const ts = new Date().toISOString().replace('T', ' ');
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const sql = `INSERT INTO users (id,email,password_hash,token_key,name,role,auth_provider,created,updated) VALUES (${q(id)},${q(email)},${q(hash)},${q(tk)},${q('Super Admin')},${q('super_admin')},${q('password')},${q(ts)},${q(ts)}) `
  + `ON CONFLICT(email) DO UPDATE SET password_hash=excluded.password_hash, token_key=excluded.token_key, role='super_admin', updated=excluded.updated;`;

const tmp = join(mkdtempSync(join(tmpdir(), 'giadat-')), 'admin.sql');
writeFileSync(tmp, sql, 'utf8');
try {
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'checkgiabds', local ? '--local' : '--remote', '--yes', `--file="${tmp}"`],
    { stdio: ['ignore', 'inherit', 'inherit'], shell: true });
} finally {
  rmSync(tmp, { force: true });
}

console.log(`\n[ok] Tài khoản quản trị: ${email}`);
if (generated) console.log(`[ok] Mật khẩu (chỉ in 1 lần, lưu lại ngay): ${password}`);
console.log('Nhớ đặt secret khoá ghi:  npx wrangler secret put ADMIN_EMAIL');
