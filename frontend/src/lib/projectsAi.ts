/**
 * Điền hồ sơ dự án bằng AI (khi người dùng đã cắm provider + key trong Cài đặt).
 * Nguyên tắc: chỉ nhận thông tin có nguồn; trường không có thì để trống,
 * KHÔNG cho model bịa số liệu.
 */

import type { Settings } from './api';
import { callProvider, extractJson } from './ai';
import type { AiFill, ProjectProfile } from './projects';
import type { LatLng } from './geo';

type RawFill = Partial<ProjectProfile> & {
  sources?: { label?: string; url?: string; note?: string }[];
  boundary?: LatLng[] | null;
};

const SYSTEM = `Bạn là trợ lý lập hồ sơ dự án bất động sản Việt Nam.
CHỈ trả về JSON hợp lệ, không giải thích ngoài JSON.
TUYỆT ĐỐI KHÔNG BỊA: thông tin nào không tìm thấy thì để null. Không suy đoán diện tích, quy mô, pháp lý.
Mỗi thông tin lấy được phải kèm nguồn thật trong "sources" (label + url đầy đủ).`;

function buildPrompt(ctx: { name?: string; url?: string; point?: LatLng; text?: string }): string {
  const line = [
    ctx.name ? `Tên dự án: ${ctx.name}` : '',
    ctx.url ? `Trang dự án: ${ctx.url}` : '',
    ctx.point ? `Toạ độ: ${ctx.point.lat}, ${ctx.point.lng}` : '',
    ctx.text ? `Địa chỉ địa chính: ${ctx.text}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return `${line}

Hãy tra thông tin công khai của dự án này và trả về đúng cấu trúc JSON:
{
  "name": string|null,
  "investor": string|null,
  "address": string|null,
  "ward": string|null,
  "district": string|null,
  "province": string|null,
  "area_ha": number|null,
  "scale": string|null,
  "density": string|null,
  "floors": string|null,
  "start": string|null,
  "handover": string|null,
  "legal": string|null,
  "utilities": string[]|null,
  "price_state_m2": number|null,
  "price_state_decision": string|null,
  "boundary": [{"lat": number, "lng": number}]|null,
  "sources": [{"label": string, "url": string}]
}

Quy tắc:
- area_ha: đơn vị hecta (ví dụ 12.5).
- price_state_m2: giá đất nhà nước (đồng/m²) CHỈ khi có quyết định cụ thể; kèm price_state_decision = số quyết định + ngày.
- boundary: chỉ điền khi có toạ độ ranh thật; không có thì null.
- sources: chỉ URL thật đã dùng; không có thì mảng rỗng.
- Không có thông tin nào thì để null, không viết "đang cập nhật".`;
}

function pickBoundary(v: unknown): LatLng[] | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const out: LatLng[] = [];
  for (const p of v) {
    if (!p || typeof p !== 'object') return null;
    const rec = p as Record<string, unknown>;
    const lat = typeof rec.lat === 'number' ? rec.lat : NaN;
    const lng = typeof rec.lng === 'number' ? rec.lng : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    out.push({ lat, lng });
  }
  return out;
}

export function makeAiFill(settings: Settings): AiFill {
  return async (ctx) => {
    const raw = await callProvider(settings, {
      system: SYSTEM,
      prompt: buildPrompt(ctx),
      maxTokens: 1800,
      web: true,
    });
    const parsed = extractJson<RawFill>(raw);
    if (!parsed) return null;

    const sources = Array.isArray(parsed.sources)
      ? parsed.sources
          .filter((s): s is { label: string; url: string; note?: string } =>
            Boolean(s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url)))
          .map((s) => ({ label: s.label || s.url, url: s.url, note: s.note }))
      : [];

    const num = (v: unknown): number | undefined =>
      typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
    const str = (v: unknown): string | undefined =>
      typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim() : undefined;

    return {
      name: str(parsed.name),
      investor: str(parsed.investor),
      address: str(parsed.address),
      ward: str(parsed.ward),
      district: str(parsed.district),
      province: str(parsed.province),
      area_ha: num(parsed.area_ha),
      scale: str(parsed.scale),
      density: str(parsed.density),
      floors: str(parsed.floors),
      start: str(parsed.start),
      handover: str(parsed.handover),
      legal: str(parsed.legal),
      utilities: Array.isArray(parsed.utilities)
        ? parsed.utilities.filter((u): u is string => typeof u === 'string')
        : undefined,
      price_state_m2: num(parsed.price_state_m2),
      price_state_decision: str(parsed.price_state_decision),
      boundary: pickBoundary(parsed.boundary) || undefined,
      sources,
    };
  };
}
