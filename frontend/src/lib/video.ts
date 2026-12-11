/**
 * Render video hồ sơ dự án ngay trong trình duyệt.
 *
 * Không gọi API AI, không cần server render, không tốn phí:
 *   canvas -> MediaRecorder -> file .webm tải về.
 * Xuất bao nhiêu lần cũng được, chạy trên máy người dùng.
 *
 * 6 cảnh: tiêu đề -> bản đồ (Google tile) -> thông tin -> biểu đồ giá
 *         -> tin đang bán -> kết luận.
 */

import type { ProjectProfile } from './projects';

export type Aspect = '16:9' | '9:16';

export type RenderOptions = {
  profile: ProjectProfile;
  aspect: Aspect;
  brand?: string;
  seconds?: number;
  fps?: number;
  onProgress?: (pct: number, scene: string) => void;
  signal?: AbortSignal;
};

const GOLD = '#E8B44A';
const JADE = '#4FD1A5';

const TILE_URL = (x: number, y: number, z: number) =>
  `https://mt${(x + y) % 4}.google.com/vt/lyrs=y&hl=vi&gl=vn&x=${x}&y=${y}&z=${z}`;

function lngToTileX(lng: number, z: number): number {
  return Math.floor(((lng + 180) / 360) * 2 ** z);
}

function latToTileY(lat: number, z: number): number {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
}

/** Tải trước 3x3 tile quanh điểm — lỗi thì bỏ qua, cảnh bản đồ tự vẽ nền. */
async function prefetchTiles(lat: number, lng: number, z: number): Promise<Map<string, HTMLImageElement>> {
  const cx = lngToTileX(lng, z);
  const cy = latToTileY(lat, z);
  const out = new Map<string, HTMLImageElement>();
  const jobs: Promise<void>[] = [];
  for (let dx = -1; dx <= 1; dx += 1) {
    for (let dy = -1; dy <= 1; dy += 1) {
      const key = `${cx + dx}/${cy + dy}`;
      jobs.push(
        new Promise<void>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            out.set(key, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = TILE_URL(cx + dx, cy + dy, z);
          setTimeout(() => resolve(), 4000);
        }),
      );
    }
  }
  await Promise.all(jobs);
  return out;
}

type Ctx = CanvasRenderingContext2D;

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function wrapText(c: Ctx, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (c.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function money(v?: number): string {
  if (!v || !Number.isFinite(v)) return '—';
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} tỷ`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)} tr`;
  return v.toLocaleString('vi-VN');
}

function perM2(v?: number): string {
  if (!v || !Number.isFinite(v)) return 'chưa có dữ liệu';
  return `${(v / 1e6).toFixed(1)} triệu/m²`;
}

export async function renderProjectVideo(opt: RenderOptions): Promise<Blob> {
  const { profile, aspect, brand = 'Định Giá Đất', fps = 30 } = opt;
  const W = aspect === '16:9' ? 1920 : 1080;
  const H = aspect === '16:9' ? 1080 : 1920;
  const total = opt.seconds ?? (aspect === '16:9' ? 42 : 48);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('Trình duyệt không hỗ trợ canvas 2D.');

  const tiles = await prefetchTiles(profile.point.lat, profile.point.lng, 15);

  const stream = canvas.captureStream(fps);
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    .find((m) => MediaRecorder.isTypeSupported(m));
  if (!mime) throw new Error('Trình duyệt không hỗ trợ ghi video (MediaRecorder).');
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve) => {
    rec.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }));
  });
  rec.start(200);

  // mốc thời gian từng cảnh (giây)
  const T = {
    introEnd: 4,
    mapEnd: 15,
    infoEnd: 24,
    priceEnd: 32,
    listEnd: total - 5,
    end: total,
  };

  const mapZoom = 15;
  const mapCx = lngToTileX(profile.point.lng, mapZoom);
  const mapCy = latToTileY(profile.point.lat, mapZoom);

  function bg() {
    const g = c!.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#0A1512');
    g.addColorStop(0.55, '#0D1A17');
    g.addColorStop(1, '#12201C');
    c!.fillStyle = g;
    c!.fillRect(0, 0, W, H);
    const r = c!.createRadialGradient(W * 0.75, H * 0.15, 0, W * 0.75, H * 0.15, W * 0.8);
    r.addColorStop(0, 'rgba(232,180,74,0.16)');
    r.addColorStop(1, 'rgba(232,180,74,0)');
    c!.fillStyle = r;
    c!.fillRect(0, 0, W, H);
  }

  function header(label: string, t: number) {
    const a = clamp01(t * 3);
    c!.globalAlpha = a;
    c!.fillStyle = GOLD;
    c!.font = `600 ${Math.round(W * 0.013)}px system-ui, sans-serif`;
    c!.fillText(brand.toUpperCase(), W * 0.06, H * 0.075);
    c!.fillStyle = 'rgba(255,255,255,0.45)';
    c!.fillText(label, W - c!.measureText(label).width - W * 0.06, H * 0.075);
    c!.globalAlpha = 1;
  }

  function sceneIntro(t: number) {
    bg();
    const k = easeOut(clamp01(t / 1.1));
    c!.globalAlpha = k;
    c!.translate(0, (1 - k) * H * 0.04);

    c!.fillStyle = GOLD;
    c!.font = `700 ${Math.round(W * 0.014)}px system-ui, sans-serif`;
    c!.fillText('HỒ SƠ DỰ ÁN', W * 0.06, H * 0.30);

    c!.fillStyle = '#F3F7F4';
    const size = Math.round(W * (profile.name.length > 42 ? 0.032 : 0.042));
    c!.font = `800 ${size}px system-ui, sans-serif`;
    const lines = wrapText(c!, profile.name, W * 0.84);
    lines.slice(0, 3).forEach((ln, i) => c!.fillText(ln, W * 0.06, H * 0.40 + i * size * 1.18));

    const sub = [profile.ward, profile.district, profile.province].filter(Boolean).join(' · ');
    c!.fillStyle = 'rgba(243,247,244,0.62)';
    c!.font = `400 ${Math.round(W * 0.017)}px system-ui, sans-serif`;
    c!.fillText(sub || 'Việt Nam', W * 0.06, H * 0.40 + lines.length * size * 1.18 + H * 0.03);

    c!.fillStyle = JADE;
    c!.font = `600 ${Math.round(W * 0.015)}px system-ui, sans-serif`;
    c!.fillText(
      `${profile.point.lat.toFixed(5)}, ${profile.point.lng.toFixed(5)}`,
      W * 0.06,
      H * 0.86,
    );
    c!.globalAlpha = 1;
    c!.setTransform(1, 0, 0, 1, 0, 0);
  }

  function sceneMap(t: number) {
    bg();
    const p = clamp01(t / (T.mapEnd - T.introEnd));
    const zoom = 1 + easeOut(p) * 0.55;
    const tileSize = (W > H ? W : H) / 2.35;

    c!.save();
    c!.globalAlpha = 0.92;
    const centerX = W / 2;
    const centerY = H / 2;
    // 3x3 tile, mỗi tile phóng theo zoom
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const key = `${mapCx + dx}/${mapCy + dy}`;
        const img = tiles.get(key);
        const x = centerX + dx * tileSize * zoom - (tileSize * zoom) / 2;
        const y = centerY + dy * tileSize * zoom - (tileSize * zoom) / 2;
        if (img) {
          c!.drawImage(img, x, y, tileSize * zoom, tileSize * zoom);
        } else {
          c!.fillStyle = '#16302A';
          c!.fillRect(x, y, tileSize * zoom, tileSize * zoom);
        }
      }
    }
    c!.restore();

    // vignette
    const vg = c!.createRadialGradient(centerX, centerY, H * 0.25, centerX, centerY, H * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(5,10,9,0.85)');
    c!.fillStyle = vg;
    c!.fillRect(0, 0, W, H);

    // ranh dự án
    if (profile.boundary && profile.boundary.length >= 3) {
      const lats = profile.boundary.map((b) => b.lat);
      const lngs = profile.boundary.map((b) => b.lng);
      const latPad = Math.max(...lats) - Math.min(...lats) || 0.004;
      const lngPad = Math.max(...lngs) - Math.min(...lngs) || 0.004;
      c!.beginPath();
      profile.boundary.forEach((b, i) => {
        const px = W / 2 + ((b.lng - profile.point.lng) / (lngPad * 1.6)) * (W * 0.42);
        const py = H / 2 - ((b.lat - profile.point.lat) / (latPad * 1.6)) * (H * 0.36);
        if (i === 0) c!.moveTo(px, py);
        else c!.lineTo(px, py);
      });
      c!.closePath();
      c!.fillStyle = 'rgba(232,180,74,0.18)';
      c!.fill();
      c!.strokeStyle = GOLD;
      c!.lineWidth = W * 0.004;
      c!.stroke();
    }

    // ghim
    const pulse = 1 + Math.sin(t * 3) * 0.12;
    c!.beginPath();
    c!.arc(W / 2, H / 2, W * 0.012 * pulse, 0, Math.PI * 2);
    c!.fillStyle = 'rgba(232,180,74,0.35)';
    c!.fill();
    c!.beginPath();
    c!.arc(W / 2, H / 2, W * 0.0055, 0, Math.PI * 2);
    c!.fillStyle = GOLD;
    c!.fill();

    header('BẢN ĐỒ VỊ TRÍ', t);

    const label = [profile.ward, profile.province].filter(Boolean).join(' · ');
    c!.font = `600 ${Math.round(W * 0.022)}px system-ui, sans-serif`;
    const tw = c!.measureText(label).width;
    c!.fillStyle = 'rgba(8,18,15,0.82)';
    roundRect(c!, W * 0.06, H * 0.82, tw + W * 0.05, H * 0.075, W * 0.012);
    c!.fill();
    c!.fillStyle = '#F3F7F4';
    c!.fillText(label, W * 0.06 + W * 0.025, H * 0.82 + H * 0.049);
  }

  function rows(): [string, string][] {
    return [
      ['Chủ đầu tư', profile.investor || 'đang cập nhật'],
      ['Diện tích', profile.area_ha ? `${profile.area_ha} ha` : 'đang cập nhật'],
      ['Quy mô', profile.scale || 'đang cập nhật'],
      ['Mật độ xây dựng', profile.density || 'đang cập nhật'],
      ['Tầng cao', profile.floors || 'đang cập nhật'],
      ['Tiến độ', [profile.start, profile.handover].filter(Boolean).join(' → ') || 'đang cập nhật'],
      ['Pháp lý', profile.legal || 'đang cập nhật'],
    ];
  }

  function sceneInfo(t: number) {
    bg();
    header('THÔNG TIN DỰ ÁN', t);
    const data = rows();
    const startY = H * 0.18;
    const rowH = (H * 0.62) / data.length;
    const p = clamp01(t / 1.2);

    data.forEach(([k, v], i) => {
      const appear = easeOut(clamp01((t - i * 0.16) / 0.5));
      if (appear <= 0) return;
      const y = startY + i * rowH;
      c!.globalAlpha = appear;
      c!.fillStyle = 'rgba(255,255,255,0.04)';
      roundRect(c!, W * 0.055, y, W * 0.89, rowH * 0.82, W * 0.008);
      c!.fill();
      c!.fillStyle = 'rgba(243,247,244,0.55)';
      c!.font = `500 ${Math.round(W * 0.0155)}px system-ui, sans-serif`;
      c!.fillText(k, W * 0.075, y + rowH * 0.52);
      c!.fillStyle = v === 'đang cập nhật' ? 'rgba(243,247,244,0.35)' : '#F3F7F4';
      c!.font = `700 ${Math.round(W * 0.019)}px system-ui, sans-serif`;
      const maxW = W * 0.5;
      let text = v;
      while (c!.measureText(text).width > maxW && text.length > 8) text = `${text.slice(0, -2)}…`;
      c!.fillText(text, W * 0.36, y + rowH * 0.52);
      c!.globalAlpha = 1;
    });
    c!.globalAlpha = 0.35 * p;
    c!.fillStyle = '#F3F7F4';
    c!.font = `400 ${Math.round(W * 0.0125)}px system-ui, sans-serif`;
    c!.fillText('Nguồn: hồ sơ công bố + kho tin thị trường nội bộ', W * 0.055, H * 0.9);
    c!.globalAlpha = 1;
  }

  function scenePrice(t: number) {
    bg();
    header('MẶT BẰNG GIÁ', t);
    const bars = [
      { label: 'Giá công bố', v: profile.price_state_m2 || 0, color: GOLD },
      { label: 'Giá thị trường', v: profile.price_market_m2 || 0, color: JADE },
    ];
    const maxV = Math.max(...bars.map((b) => b.v), 1);
    const baseY = H * 0.72;
    const barW = W * 0.16;
    const gap = W * 0.09;
    const x0 = W / 2 - (barW * 2 + gap) / 2;
    const grow = easeOut(clamp01(t / 1.4));

    bars.forEach((b, i) => {
      const h = ((b.v || 0) / maxV) * H * 0.38 * grow;
      const x = x0 + i * (barW + gap);
      const g = c!.createLinearGradient(0, baseY - h, 0, baseY);
      g.addColorStop(0, b.color);
      g.addColorStop(1, `${b.color}55`);
      c!.fillStyle = g;
      roundRect(c!, x, baseY - h, barW, Math.max(h, 2), W * 0.008);
      c!.fill();
      c!.fillStyle = '#F3F7F4';
      c!.font = `800 ${Math.round(W * 0.024)}px system-ui, sans-serif`;
      const val = b.v ? `${(b.v / 1e6).toFixed(1)} tr/m²` : 'chưa nạp';
      c!.fillText(val, x, baseY - h - H * 0.028);
      c!.fillStyle = 'rgba(243,247,244,0.6)';
      c!.font = `500 ${Math.round(W * 0.016)}px system-ui, sans-serif`;
      c!.fillText(b.label, x, baseY + H * 0.045);
    });

    if (profile.price_state_m2 && profile.price_market_m2) {
      const gapPct = ((profile.price_market_m2 - profile.price_state_m2) / profile.price_state_m2) * 100;
      c!.fillStyle = gapPct >= 0 ? JADE : '#F08A6B';
      c!.font = `800 ${Math.round(W * 0.02)}px system-ui, sans-serif`;
      c!.fillText(
        `Thị trường ${gapPct >= 0 ? 'cao hơn' : 'thấp hơn'} bảng giá đất công bố ${Math.abs(gapPct).toFixed(0)}%`,
        W * 0.055,
        H * 0.86,
      );
    } else {
      c!.fillStyle = 'rgba(243,247,244,0.5)';
      c!.font = `500 ${Math.round(W * 0.016)}px system-ui, sans-serif`;
      c!.fillText('Chưa nạp bảng giá đất công bố cho khu vực này', W * 0.055, H * 0.86);
    }

    c!.fillStyle = 'rgba(243,247,244,0.4)';
    c!.font = `400 ${Math.round(W * 0.0125)}px system-ui, sans-serif`;
    c!.fillText(
      `Thị trường: trung vị P25–P75 = ${perM2(profile.price_market_p25)} – ${perM2(profile.price_market_p75)}`,
      W * 0.055,
      H * 0.91,
    );
  }

  function sceneListings(t: number) {
    bg();
    header(`TIN ĐANG BÁN · ${profile.n_listings} TIN CÙNG KHU`, t);
    const list = profile.listings.slice(0, 5);
    if (!list.length) {
      c!.fillStyle = 'rgba(243,247,244,0.55)';
      c!.font = `500 ${Math.round(W * 0.02)}px system-ui, sans-serif`;
      c!.fillText('Chưa có tin nào trong khu vực này', W * 0.06, H * 0.5);
      return;
    }
    const startY = H * 0.16;
    const cardH = (H * 0.66) / list.length;
    list.forEach((r, i) => {
      const appear = easeOut(clamp01((t - i * 0.22) / 0.55));
      if (appear <= 0) return;
      const y = startY + i * cardH;
      c!.globalAlpha = appear;
      c!.fillStyle = 'rgba(255,255,255,0.045)';
      roundRect(c!, W * 0.055, y, W * 0.89, cardH * 0.84, W * 0.008);
      c!.fill();

      c!.fillStyle = '#F3F7F4';
      c!.font = `600 ${Math.round(W * 0.016)}px system-ui, sans-serif`;
      let title = r.t || 'Tin rao bán';
      while (c!.measureText(title).width > W * 0.58 && title.length > 10) title = `${title.slice(0, -2)}…`;
      c!.fillText(title, W * 0.075, y + cardH * 0.36);

      c!.fillStyle = 'rgba(243,247,244,0.5)';
      c!.font = `400 ${Math.round(W * 0.013)}px system-ui, sans-serif`;
      const addr = [r.w, r.d].filter(Boolean).join(', ');
      c!.fillText(addr, W * 0.075, y + cardH * 0.64);

      c!.fillStyle = GOLD;
      c!.font = `800 ${Math.round(W * 0.017)}px system-ui, sans-serif`;
      const price = `${(r.pm / 1e6).toFixed(1)} tr/m²`;
      c!.fillText(price, W - c!.measureText(price).width - W * 0.075, y + cardH * 0.45);
      c!.fillStyle = 'rgba(243,247,244,0.4)';
      c!.font = `400 ${Math.round(W * 0.0115)}px system-ui, sans-serif`;
      const total = r.ar ? `${r.ar} m² · ${money(r.p)}` : `${money(r.p)}`;
      c!.fillText(total, W - c!.measureText(total).width - W * 0.075, y + cardH * 0.68);
      c!.globalAlpha = 1;
    });
  }

  function sceneEnd(t: number) {
    bg();
    const k = easeOut(clamp01(t / 0.9));
    c!.globalAlpha = k;
    c!.fillStyle = GOLD;
    c!.font = `700 ${Math.round(W * 0.014)}px system-ui, sans-serif`;
    c!.fillText('KẾT LUẬN', W * 0.06, H * 0.32);

    c!.fillStyle = '#F3F7F4';
    c!.font = `800 ${Math.round(W * 0.036)}px system-ui, sans-serif`;
    const l1 = profile.name;
    c!.fillText(l1.length > 40 ? `${l1.slice(0, 40)}…` : l1, W * 0.06, H * 0.42);

    const bullets: string[] = [];
    if (profile.price_market_m2) bullets.push(`Giá thị trường: ${perM2(profile.price_market_m2)}`);
    if (profile.price_state_m2) bullets.push(`Giá công bố: ${perM2(profile.price_state_m2)}`);
    bullets.push(`${profile.n_listings} tin đang bán · ${profile.distinct_authors} nguồn đăng`);

    c!.font = `500 ${Math.round(W * 0.019)}px system-ui, sans-serif`;
    bullets.slice(0, 4).forEach((b, i) => {
      c!.fillStyle = 'rgba(243,247,244,0.8)';
      c!.fillText(`•  ${b}`, W * 0.06, H * 0.52 + i * H * 0.045);
    });

    c!.fillStyle = 'rgba(243,247,244,0.4)';
    c!.font = `400 ${Math.round(W * 0.0125)}px system-ui, sans-serif`;
    c!.fillText(
      'Dữ liệu: bảng giá đất công bố (theo quyết định) + tin rao bán công khai. Không phải định giá chính thức.',
      W * 0.06,
      H * 0.88,
    );
    c!.globalAlpha = 1;
  }

  const t0 = performance.now();
  function frame(now: number) {
    if (opt.signal?.aborted) {
      if (rec.state !== 'inactive') rec.stop();
      return;
    }
    const t = (now - t0) / 1000;
    if (t >= total) {
      if (rec.state !== 'inactive') rec.stop();
      return;
    }
    if (t < T.introEnd) {
      sceneIntro(t);
      opt.onProgress?.(t / total, 'tiêu đề');
    } else if (t < T.mapEnd) {
      sceneMap(t - T.introEnd);
      opt.onProgress?.(t / total, 'bản đồ');
    } else if (t < T.infoEnd) {
      sceneInfo(t - T.mapEnd);
      opt.onProgress?.(t / total, 'thông tin');
    } else if (t < T.priceEnd) {
      scenePrice(t - T.infoEnd);
      opt.onProgress?.(t / total, 'mặt bằng giá');
    } else if (t < T.listEnd) {
      sceneListings(t - T.priceEnd);
      opt.onProgress?.(t / total, 'tin đang bán');
    } else {
      sceneEnd(t - T.listEnd);
      opt.onProgress?.(t / total, 'kết luận');
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return done;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
