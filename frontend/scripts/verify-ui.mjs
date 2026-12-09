/**
 * Kiểm chứng giao diện bằng trình duyệt thật (headless chromium).
 * Chạy: node scripts/verify-ui.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve('dist');
const PORT = 4319;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  let file = path.join(ROOT, url);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(ROOT, 'index.html');
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

await new Promise((r) => server.listen(PORT, r));

const browser = await puppeteer.launch({
  executablePath: '/usr/local/bin/chromium',
  headless: 'new',
  args: ['--no-sandbox', '--no-proxy-server', '--disable-dev-shm-usage', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 950 });
const errors = [];
page.on('pageerror', (e) => errors.push(`PAGEERROR: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`CONSOLE: ${m.text().slice(0, 200)}`);
});

await page.goto(`http://127.0.0.1:${PORT}/#project`, { waitUntil: 'networkidle2', timeout: 45000 });
await new Promise((r) => setTimeout(r, 1500));

// mở tab hồ sơ dự án
const navClicked = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Hồ sơ dự án'));
  btn?.click();
  return Boolean(btn);
});
await new Promise((r) => setTimeout(r, 800));

const input = await page.$('input[placeholder*="Tên dự án"]');
if (!input) throw new Error('Không thấy ô nhập dự án');
await input.click({ clickCount: 3 });
await input.type('10.9337, 108.2872');

await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Phân tích');
  btn?.click();
});
await new Promise((r) => setTimeout(r, 9000));

const state = await page.evaluate(() => {
  const text = document.body.innerText;
  return {
    hasProfile: text.includes('Toạ độ') || text.includes('Địa chính'),
    hasVideoPanel: text.includes('Video hồ sơ dự án'),
    hasExportBtn: [...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Xuất video')),
    tabCount: document.querySelectorAll('nav button').length,
  };
});
await page.screenshot({ path: '/tmp/project-tab.png' });

// thử xuất video
let videoOk = false;
let videoInfo = '';
if (state.hasExportBtn) {
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Xuất video'));
    btn?.click();
  });
  try {
    await page.waitForSelector('video', { timeout: 90000 });
    const src = await page.evaluate(() => document.querySelector('video')?.getAttribute('src') || '');
    const size = await page.evaluate(async (s) => {
      if (!s) return 0;
      const r = await fetch(s);
      const b = await r.blob();
      return b.size;
    }, src);
    videoOk = size > 20000;
    videoInfo = `${src.slice(0, 40)} · ${(size / 1024).toFixed(0)} KB`;
  } catch (e) {
    videoInfo = `timeout/err: ${e.message}`;
  }
}

console.log(JSON.stringify({ navClicked, ...state, videoOk, videoInfo, errors: errors.slice(0, 12) }, null, 2));

await browser.close();
server.close();
process.exit(videoOk && state.hasProfile && errors.length === 0 ? 0 : 1);
