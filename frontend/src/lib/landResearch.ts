/**
 * Chuỗi 3 agent tra bảng giá đất công bố (toàn quốc) — hỗ trợ cào sâu không giới hạn theo từng nhóm loại đất.
 *
 *   Agent 1 (pháp lý)  : tìm quyết định / nghị quyết ban hành bảng giá đất đang áp dụng (UBND, HĐND, Sở TN&MT, VBPL)
 *   Agent 2 (bóc bảng) : đọc từng văn bản, trích các dòng giá theo khu vực & ĐỦ CÁC LOẠI ĐẤT (ODT/ONT, CLN, HNK, LUC, TMD, SKC)
 *   Agent 3 (kiểm chứng): loại mọi dòng không có nguồn / thiếu số QĐ / sai đơn vị / giá vô lý (Bất biến I12)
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

const SYSTEM = `Bạn là chuyên gia pháp lý đất đai Việt Nam, làm việc có dẫn nguồn chính thức (Công báo, Cổng TTĐT UBND tỉnh, Sở TN&MT / Sở NN&MT, HĐND tỉnh, vbpl.vn, thuvienphapluat.vn, chinhphu.vn).
CHỈ trả JSON hợp lệ. Không bịa số quyết định, không bịa URL, không bịa giá.
Chú ý đơn vị: bảng giá đất tỉnh thường ghi "nghìn đồng/m²" — phải quy đổi chính xác sang "đồng/m²" (VD: 150 nghìn đ/m² = 150000).
Nếu không xác minh được thì trả mảng rỗng.`;

const LAND_TYPES: Record<string, string> = {
  ont: 'Đất ở nông thôn (ONT)',
  odt: 'Đất ở đô thị (ODT)',
  cln: 'Đất trồng cây lâu năm (CLN)',
  hnk: 'Đất trồng cây hằng năm (HNK)',
  lua: 'Đất trồng lúa (LUC)',
  luc: 'Đất trồng lúa (LUC)',
  rsx: 'Đất rừng sản xuất (RSX)',
  nts: 'Đất nuôi trồng thủy sản (NTS)',
  skc: 'Đất sản xuất kinh doanh (SKC)',
  tmd: 'Đất thương mại dịch vụ (TMD)',
  tmdv: 'Đất thương mại dịch vụ (TMD)',
};

function normalizeLandType(raw?: string): string {
  const s = (raw || '').toUpperCase().trim();
  if (!s) return 'Khác';
  const key = s.replace(/^ĐẤT\s+/, '');
  for (const [code, label] of Object.entries(LAND_TYPES)) {
    if (s.includes(`(${code.toUpperCase()})`) || s === code.toUpperCase()) return label;
  }
  if (/Ở NÔNG THÔN|\bONT\b/.test(key)) return LAND_TYPES.ont;
  if (/Ở ĐÔ THỊ|\bODT\b/.test(key)) return LAND_TYPES.odt;
  if (/LÂU NĂM|\bCLN\b/.test(key)) return LAND_TYPES.cln;
  if (/HẰNG NĂM|HÀNG NĂM|\bHNK\b/.test(key)) return LAND_TYPES.hnk;
  if (/LÚA|\bLUC\b|\bLUA\b/.test(key)) return LAND_TYPES.luc;
  if (/RỪNG|\bRSX\b/.test(key)) return LAND_TYPES.rsx;
  if (/THỦY SẢN|THUỶ SẢN|\bNTS\b/.test(key)) return LAND_TYPES.nts;
  if (/THƯƠNG MẠI|DỊCH VỤ|\bTMD/.test(key)) return LAND_TYPES.tmd;
  if (/SẢN XUẤT|KINH DOANH|\bSKC\b/.test(key)) return LAND_TYPES.skc;
  return raw ? raw.trim() : 'Khác';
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

/** Giá đ/m² hợp lý cho bảng giá đất công bố: 50 nghìn – 1,5 tỷ (Bất biến I12). Ngoài khoảng này là lỗi đơn vị. */
function plausiblePrice(v: number): boolean {
  return Number.isFinite(v) && v >= 50_000 && v <= 1_500_000_000;
}

export type ResearchOptions = {
  settings: Settings;
  province: string;
  area?: string;
  landType?: string;
  /** 0 = không giới hạn (cào sâu tất cả nhóm loại đất) */
  maxRows?: number;
  onStep?: (steps: Step[]) => void;
};

const DEEP_PASSES = [
  'Đất ở đô thị (ODT) và Đất ở nông thôn (ONT)',
  'Đất nông nghiệp: Đất trồng cây lâu năm (CLN), Đất trồng cây hằng năm (HNK), Đất trồng lúa (LUC), Đất nuôi trồng thủy sản (NTS), Đất rừng sản xuất (RSX)',
  'Đất phi nông nghiệp: Đất thương mại dịch vụ (TMD), Đất sản xuất kinh doanh (SKC)',
];

export async function runLandResearch(opt: ResearchOptions): Promise<ResearchResult> {
  const unlimited = !opt.maxRows || opt.maxRows <= 0;
  const maxRows = unlimited ? 0 : opt.maxRows!;
  const steps: Step[] = [
    { name: 'Agent 1 · tìm quyết định / nghị quyết bảng giá đất (UBND, HĐND, Sở TN&MT)', status: 'pending' },
    { name: 'Agent 2 · đào sâu trích bảng giá theo tất cả loại đất (ODT/ONT/CLN/TMD/SKC)', status: 'pending' },
    { name: 'Agent 3 · kiểm chứng nguồn URL, số QĐ và đơn vị đ/m² (I12)', status: 'pending' },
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
      maxTokens: 2500,
      prompt: `Tỉnh/thành: ${opt.province}${opt.area ? ` (khu vực ưu tiên: ${opt.area})` : ''} — Việt Nam.
Tra cứu trên Công báo tỉnh, Cổng TTĐT UBND tỉnh, Sở Tài nguyên & Môi trường / Sở Nông nghiệp & Môi trường, vbpl.vn, thuvienphapluat.vn, chinhphu.vn:
Tìm TẤT CẢ các Nghị quyết HĐND / Quyết định UBND ban hành bảng giá đất mới nhất (ưu tiên Bảng giá đất lần đầu năm 2026 theo Luật Đất đai 2024 và bản điều chỉnh 2025 đang có hiệu lực).

Trả JSON:
{"decisions":[{"decision_no":"số/ký hiệu đầy đủ (VD: 28/2025/NQ-HĐND)","issued":"YYYY-MM-DD","effective":"YYYY-MM-DD","url":"link văn bản / PDF thật","note":"cơ quan ban hành + phạm vi phụ lục"}]}

Chỉ điền url khi là link thật đã kiểm tra (congbao.*.gov.vn, *.gov.vn, chinhphu.vn, vbpl.vn, thuvienphapluat.vn). Không chắc thì bỏ dòng đó.`,
    });
    const parsed = extractJson<{ decisions?: RawDecision[] }>(raw);
    decisions = (parsed?.decisions || [])
      .filter((d): d is RawDecision & { url: string; decision_no: string } =>
        Boolean(d && typeof d.url === 'string' && /^https?:\/\//i.test(d.url) && d.decision_no))
      .slice(0, unlimited ? 10 : 5)
      .map((d) => ({
        decision_no: String(d.decision_no).trim(),
        effective: d.effective,
        url: d.url.trim(),
        note: d.note || d.issued,
      }));
    log.push(`Agent 1: tìm được ${decisions.length} quyết định/nghị quyết có link thật`);
    mark(0, decisions.length ? 'done' : 'fail', `${decisions.length} văn bản · ${Date.now() - t1}ms`);
  } catch (e) {
    mark(0, 'fail', e instanceof Error ? e.message : 'lỗi không rõ');
    log.push(`Agent 1 lỗi: ${e instanceof Error ? e.message : ''}`);
  }

  if (!decisions.length) {
    report();
    return { rows: [], dropped: [], decisions, log };
  }

  // ---------- Agent 2 (multi-pass theo nhóm loại đất để không bị cắt ngắn) ----------
  mark(1, 'running');
  const t2 = Date.now();
  const collected: (RawRow & { _decision_no: string; _effective?: string })[] = [];
  const passes = opt.landType ? [opt.landType] : DEEP_PASSES;

  for (const d of decisions) {
    for (const groupFocus of passes) {
      try {
        const limitHint = unlimited
          ? 'Trích ĐẦY ĐỦ tất cả các tuyến đường / xã / vị trí có thể đọc trực tiếp từ văn bản (không cắt ngắn tùy tiện).'
          : `Trích tối đa ${Math.max(15, Math.ceil(maxRows / (decisions.length * passes.length)))} dòng tiêu biểu nhất.`;
        const raw = await callProvider(opt.settings, {
          system: SYSTEM,
          web: true,
          maxTokens: 7500,
          prompt: `Văn bản nguồn: ${d.url}
Số hiệu văn bản: ${d.decision_no} (hiệu lực: ${d.effective || 'theo văn bản'})
Tỉnh/thành: ${opt.province}${opt.area ? ` — ưu tiên khu vực: ${opt.area}` : ''}.
Nhóm loại đất cần trích lượt này: ${groupFocus}.
${limitHint}

Trả JSON:
{"rows":[{"ward":"xã/phường","district_old":"quận/huyện cũ","road":"tên đường/khu vực/bảng giá","segment":"đoạn hoặc Vị trí 1/2/3/4","land_type":"Đất ở đô thị (ODT) | Đất ở nông thôn (ONT) | Đất trồng cây lâu năm (CLN) | Đất trồng cây hằng năm (HNK) | Đất trồng lúa (LUC) | Đất thương mại dịch vụ (TMD) | Đất sản xuất kinh doanh (SKC)","price_per_m2":1900000,"effective_date":"${d.effective || '2026-01-01'}","source_url":"${d.url}","note":""}]}

QUAN TRỌNG: price_per_m2 phải là ĐỒNG/m² đúng theo phụ lục văn bản (nếu bảng gốc ghi nghìn đ/m² phải nhân 1000). Tuyệt đối không bịa, không nội suy.`,
        });
        const parsed = extractJson<{ rows?: RawRow[] }>(raw);
        const got = parsed?.rows || [];
        collected.push(...got.map((r) => ({ ...r, source_url: r.source_url || d.url, _decision_no: d.decision_no, _effective: d.effective })));
        log.push(`Agent 2 [${d.decision_no} · ${groupFocus.slice(0, 28)}]: +${got.length} dòng`);
      } catch (e) {
        log.push(`Agent 2 lỗi ở ${d.decision_no} (${groupFocus.slice(0, 24)}): ${e instanceof Error ? e.message : ''}`);
      }
    }
  }
  mark(1, collected.length ? 'done' : 'fail', `${collected.length} dòng thô · ${Date.now() - t2}ms`);

  // ---------- Agent 3 (kiểm chứng cứng I12) ----------
  mark(2, 'running');
  const dropped: Dropped[] = [];
  const seen = new Set<string>();
  const rows: LandRow[] = [];

  for (const r of collected) {
    const label = [r.road || r.ward || r.segment || '?', r.land_type || '?'].join(' · ');
    const price = toNumber(r.price_per_m2);
    const url = (r.source_url || '').trim();
    const dec = (r._decision_no || decisions.find((d) => d.url === url)?.decision_no || '').trim();
    if (!/^https?:\/\//i.test(url)) {
      dropped.push({ label, reason: 'thiếu URL nguồn hợp lệ' });
      continue;
    }
    if (!dec) {
      dropped.push({ label, reason: 'thiếu số quyết định / nghị quyết (I12)' });
      continue;
    }
    if (!plausiblePrice(price)) {
      dropped.push({ label, reason: `giá ngoài khoảng 50k–1,5tỷ đ/m² (${r.price_per_m2})` });
      continue;
    }
    const lt = normalizeLandType(r.land_type);
    const eff = (r.effective_date || r._effective || '').trim();
    const key = `${(r.road || '').toLowerCase()}|${(r.segment || '').toLowerCase()}|${(r.ward || '').toLowerCase()}|${lt.toLowerCase()}|${eff}`;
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
      land_type: lt,
      price_per_m2: Math.round(price),
      decision_no: dec,
      effective_date: eff,
      source_url: url,
      note: r.note,
    });
  }

  mark(2, rows.length ? 'done' : 'fail', `${rows.length} dòng hợp lệ, loại ${dropped.length}`);
  log.push(`Agent 3: giữ ${rows.length}, loại ${dropped.length}`);

  return { rows: unlimited ? rows : rows.slice(0, maxRows), dropped, decisions, log };
}
