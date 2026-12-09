/**
 * Chuỗi 3 agent tra bảng giá đất nhà nước (toàn quốc).
 *
 *   Agent 1 (pháp lý)  : tìm quyết định ban hành bảng giá đất đang áp dụng của tỉnh
 *   Agent 2 (bóc bảng) : đọc từng văn bản, trích các dòng giá theo khu vực/loại đất
 *   Agent 3 (kiểm chứng): loại mọi dòng không có nguồn / sai đơn vị / giá vô lý
 *
 * Không có nguồn = không có dòng. Đây là ràng buộc cứng, không phải gợi ý.
 */

import type { Settings } from './api';
import { callProvider, extractJson } from './ai';

export type StepStatus = 'pending' | 'running' | 'done' | 'fail';
export type Step = { name: string; status: StepStatus; detail?: string; ms?: number };

export type LandRow = {
  province: string;
  ward?: string;
  district_old?: string;
  road?: string;
  segment?: string;
  land_type: string;
  price_per_m2: number;
  decision_no: string;
  effective_date: string;
  source_url: string;
  note?: string;
};

export type Dropped = { label: string; reason: string };

export type ResearchResult = {
  rows: LandRow[];
  dropped: Dropped[];
  decisions: { decision_no: string; effective?: string; url: string; note?: string }[];
  log: string[];
};

type RawDecision = { decision_no?: string; issued?: string; effective?: string; url?: string; note?: string };
type RawRow = {
  ward?: string; district_old?: string; road?: string; segment?: string;
  land_type?: string; price_per_m2?: number | string; effective_date?: string; source_url?: string; note?: string;
};

const SYSTEM = `Bạn là chuyên gia pháp lý đất đai Việt Nam, làm việc có dẫn nguồn.
CHỈ trả JSON. Không bịa số quyết định, không bịa URL, không bịa giá.
Nếu không xác minh được thì trả mảng rỗng.`;

const LAND_TYPES: Record<string, string> = {
  ont: 'Đất ở nông thôn',
  odt: 'Đất ở đô thị',
  cln: 'Đất cây lâu năm',
  hnk: 'Đất trồng cây hàng năm',
  lua: 'Đất trồng lúa',
  rsx: 'Đất rừng sản xuất',
  nts: 'Đất nuôi trồng thuỷ sản',
  skc: 'Đất sản xuất kinh doanh',
  tmdv: 'Đất thương mại dịch vụ',
};

function normalizeLandType(raw?: string): string {
  const s = (raw || '').toUpperCase().trim();
  if (!s) return 'Khác';
  const key = s.replace(/^ĐẤT\s+/, '');
  for (const [code, label] of Object.entries(LAND_TYPES)) {
    if (s.includes(code.toUpperCase())) return label;
  }
  if (/Ở NÔNG THÔN|ONT/.test(key)) return LAND_TYPES.ont;
  if (/Ở ĐÔ THỊ|ODT/.test(key)) return LAND_TYPES.odt;
  if (/LÂU NĂM|CLN/.test(key)) return LAND_TYPES.cln;
  if (/LÚA|LUA/.test(key)) return LAND_TYPES.lua;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

function toNumber(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(/,/g, '.');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }
  return NaN;
}

/** Giá đ/m² hợp lý cho bảng giá nhà nước: 50 nghìn – 1,5 tỷ. Ngoài khoảng này là lỗi đơn vị. */
function plausiblePrice(v: number): boolean {
  return Number.isFinite(v) && v >= 50_000 && v <= 1_500_000_000;
}

export type ResearchOptions = {
  settings: Settings;
  province: string;
  area?: string;
  landType?: string;
  maxRows?: number;
  onStep?: (steps: Step[]) => void;
};

export async function runLandResearch(opt: ResearchOptions): Promise<ResearchResult> {
  const maxRows = opt.maxRows ?? 40;
  const steps: Step[] = [
    { name: 'Agent 1 · tìm quyết định bảng giá đất', status: 'pending' },
    { name: 'Agent 2 · trích bảng giá từ văn bản', status: 'pending' },
    { name: 'Agent 3 · kiểm chứng nguồn + đơn vị', status: 'pending' },
  ];
  const log: string[] = [];
  const report = () => opt.onStep?.(steps.map((s) => ({ ...s })));

  const mark = (i: number, status: StepStatus, detail?: string) => {
    steps[i] = { ...steps[i], status, detail, ms: steps[i].ms ?? Date.now() };
    report();
  };

  // ---------- Agent 1 ----------
  mark(0, 'running');
  const t1 = Date.now();
  let decisions: ResearchResult['decisions'] = [];
  try {
    const raw = await callProvider(opt.settings, {
      system: SYSTEM,
      web: true,
      maxTokens: 1200,
      prompt: `Tỉnh/thành: ${opt.province} (Việt Nam, đã sáp nhập 2025).
Tìm các quyết định ban hành bảng giá đất đang có hiệu lực (ưu tiên bản mới nhất, gồm cả bảng giá đất điều chỉnh nếu có).

Trả JSON:
{"decisions":[{"decision_no":"số/ký hiệu đầy đủ","issued":"YYYY-MM-DD","effective":"YYYY-MM-DD","url":"link văn bản thật","note":"cơ quan ban hành"}]}

Chỉ điền url khi là link thật đã kiểm tra (vbpl.vn, thuvienphapluat.vn, cổng tỉnh .gov.vn). Không chắc thì bỏ dòng đó.`,
    });
    const parsed = extractJson<{ decisions?: RawDecision[] }>(raw);
    decisions = (parsed?.decisions || [])
      .filter((d): d is RawDecision & { url: string; decision_no: string } =>
        Boolean(d && typeof d.url === 'string' && /^https?:\/\//i.test(d.url) && d.decision_no))
      .slice(0, 3)
      .map((d) => ({
        decision_no: String(d.decision_no),
        effective: d.effective,
        url: d.url,
        note: d.note || d.issued,
      }));
    log.push(`Agent 1: ${decisions.length} quyết định có link thật`);
    mark(0, decisions.length ? 'done' : 'fail', `${decisions.length} quyết định · ${Date.now() - t1}ms`);
  } catch (e) {
    mark(0, 'fail', e instanceof Error ? e.message : 'lỗi không rõ');
    log.push(`Agent 1 lỗi: ${e instanceof Error ? e.message : ''}`);
  }

  if (!decisions.length) {
    report();
    return { rows: [], dropped: [], decisions, log };
  }

  // ---------- Agent 2 ----------
  mark(1, 'running');
  const t2 = Date.now();
  const collected: RawRow[] = [];
  for (const d of decisions) {
    try {
      const raw = await callProvider(opt.settings, {
        system: SYSTEM,
        web: true,
        maxTokens: 3000,
        prompt: `Văn bản: ${d.url}
Quyết định số: ${d.decision_no}

Trích bảng giá đất trong văn bản này${opt.area ? `, ưu tiên khu vực: ${opt.area}` : ''}${opt.landType ? `, loại đất: ${opt.landType}` : ''}.
Tối đa ${Math.ceil(maxRows / decisions.length)} dòng, ưu tiên đất ở và các loại đất phổ biến.

Trả JSON:
{"rows":[{"ward":"xã/phường","district_old":"quận/huyện cũ","road":"tên đường/khu vực","segment":"đoạn (nếu có)","land_type":"Đất ở đô thị | Đất ở nông thôn | Đất cây lâu năm | ...","price_per_m2":12345678,"effective_date":"YYYY-MM-DD","source_url":"${d.url}","note":""}]}

Giá phải là đồng/m² đúng như trong văn bản. Không suy đoán, không nội suy.`,
      });
      const parsed = extractJson<{ rows?: RawRow[] }>(raw);
      const rows = parsed?.rows || [];
      collected.push(...rows.map((r) => ({ ...r, source_url: r.source_url || d.url })));
      log.push(`Agent 2: ${d.decision_no} -> ${rows.length} dòng`);
    } catch (e) {
      log.push(`Agent 2 lỗi ở ${d.decision_no}: ${e instanceof Error ? e.message : ''}`);
    }
  }
  mark(1, collected.length ? 'done' : 'fail', `${collected.length} dòng thô · ${Date.now() - t2}ms`);

  // ---------- Agent 3 ----------
  mark(2, 'running');
  const dropped: Dropped[] = [];
  const seen = new Set<string>();
  const rows: LandRow[] = [];

  for (const r of collected) {
    const label = [r.road || r.ward || r.segment || '?', r.land_type || '?'].join(' · ');
    const price = toNumber(r.price_per_m2);
    const url = r.source_url || '';
    if (!/^https?:\/\//i.test(url)) {
      dropped.push({ label, reason: 'không có URL nguồn' });
      continue;
    }
    if (!plausiblePrice(price)) {
      dropped.push({ label, reason: `giá không hợp lệ (${r.price_per_m2})` });
      continue;
    }
    const key = `${(r.road || r.ward || '').toLowerCase()}|${(r.land_type || '').toLowerCase()}|${price}`;
    if (seen.has(key)) {
      dropped.push({ label, reason: 'trùng dòng' });
      continue;
    }
    seen.add(key);
    rows.push({
      province: opt.province,
      ward: r.ward,
      district_old: r.district_old,
      road: r.road,
      segment: r.segment,
      land_type: normalizeLandType(r.land_type),
      price_per_m2: Math.round(price),
      decision_no: decisions.find((d) => d.url === url)?.decision_no || '',
      effective_date: r.effective_date || decisions.find((d) => d.url === url)?.effective || '',
      source_url: url,
      note: r.note,
    });
  }

  const missingDecision = rows.filter((r) => !r.decision_no).length;
  mark(2, rows.length ? 'done' : 'fail', `${rows.length} dòng hợp lệ, loại ${dropped.length}${missingDecision ? `, ${missingDecision} dòng thiếu số QĐ` : ''}`);
  log.push(`Agent 3: giữ ${rows.length}, loại ${dropped.length}`);

  return { rows: rows.slice(0, maxRows), dropped, decisions, log };
}
