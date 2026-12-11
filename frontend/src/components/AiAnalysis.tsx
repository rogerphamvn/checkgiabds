import { useState } from 'react';
import { Sparkles, Loader2, AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { Panel, SectionTitle } from './Panel';
import { useStore } from '../lib/store';
import { callProvider, extractJson, PROVIDERS } from '../lib/ai';
import { createRecord } from '../lib/api';
import { formatPerM2, formatPct } from '../lib/stats';
import type { LatLng } from '../lib/geo';

export type AiContext = {
  point: LatLng;
  address: string;
  provinceNew?: string;
  provinceOld?: string;
  ward?: string;
  districtOld?: string;
  landPrice: { road: string; type: string; price: number; decision: string; effective: string; sample: boolean } | null;
  market: { median: number; p25: number; p75: number; count: number; scope: string } | null;
  margin: number | null;
  listings: { t: string; a: number | null; p: number | null; ppm2: number | null; d: string; at: string }[];
};

type AiVerdict = {
  tong_quan?: string;
  gia_nha_nuoc?: { nhan_dinh?: string; muc_do_tin_cay?: string };
  gia_thi_truong?: { nhan_dinh?: string };
  bien_va_rui_ro?: string[];
  yeu_to_anh_huong?: string[];
  khuyen_nghi?: string;
  can_kiem_tra_them?: string[];
};


/** Dàn agent: 3 agent chuyên trách chạy nối tiếp, 1 agent tổng hợp ra kết luận */
const CREW = [
  {
    id: 'phap_ly',
    ten: 'Agent pháp lý & bảng giá đất công bố',
    nhiem_vu: 'Tra cứu bảng giá đất công bố đang áp dụng (UBND tỉnh, HĐND tỉnh, Sở Tài nguyên & Môi trường / Sở Nông nghiệp & Môi trường, Công báo tỉnh, vbpl.vn) cho đúng vị trí và TẤT CẢ các loại đất: Đất ở (ODT/ONT), Đất trồng cây lâu năm (CLN), Đất trồng lúa/hằng năm (LUC/HNK), TMD/SKC. Nêu rõ số quyết định/nghị quyết, ngày hiệu lực, mức giá đ/m² và đường link nguồn thật. Không bịa số.',
  },
  {
    id: 'thi_truong',
    ten: 'Agent thị trường & lịch sử giá',
    nhiem_vu: 'Đối chiếu các tin rao bán thực tế trong kho (và tìm thêm các tin đang rao / gần nhất trên nhatot.com, mogi.vn, alonhadat.com.vn, homedy.com, batdongsan.com.vn, guland.vn nếu provider hỗ trợ tìm kiếm web) tại đúng xã/phường và vùng lân cận. Tách rõ khoảng giá hợp lý (đ/m²) cho Đất ở/Thổ cư vs Đất cây lâu năm (CLN)/Nông nghiệp, đánh giá xu hướng biến động giá và tin nào bất thường.',
  },
  {
    id: 'rui_ro',
    ten: 'Agent quy hoạch & rủi ro',
    nhiem_vu: 'Đánh giá quy hoạch sử dụng đất, quy hoạch xây dựng/phân khu, pháp lý sổ đỏ/chuyển mục đích (CLN lên ONT/ODT), hạ tầng, ngập lụt, thanh khoản và biên chênh giá thị trường so với giá công bố. Chỉ nêu điều có căn cứ dữ liệu/nguồn, phần nào chưa xác minh ghi rõ "cần kiểm tra".',
  },
];

function contextBlock(ctx: AiContext) {
  const rows = ctx.listings
    .slice(0, 20)
    .map((l) => `- ${l.t} | ${l.d} | ${l.a ?? '?'}m2 | ${l.p ? Math.round(l.p / 1e6) + 'tr' : '?'} | ${l.ppm2 ? Math.round((l.ppm2 / 1e6) * 100) / 100 + 'tr/m2' : '?'} | ${l.at}`)
    .join('\n');
  return `Dữ liệu thửa đất:
- Toạ độ WGS84: ${ctx.point.lat.toFixed(6)}, ${ctx.point.lng.toFixed(6)}
- Địa chỉ: ${ctx.address || 'không rõ'}
- Tỉnh/thành mới: ${ctx.provinceNew || 'chưa xác định'} | Địa chính cũ: ${ctx.ward || ''} ${ctx.districtOld || ''} ${ctx.provinceOld || ''}
- Bảng giá đất công bố khớp: ${ctx.landPrice ? `${ctx.landPrice.road} · ${ctx.landPrice.type} · ${formatPerM2(ctx.landPrice.price)} · QĐ ${ctx.landPrice.decision} · hiệu lực ${ctx.landPrice.effective}${ctx.landPrice.sample ? ' (dòng MẪU, không phải giá chính thức)' : ''}` : 'không có dòng nào khớp trong kho'}
- Thị trường (${ctx.market?.scope || 'chưa rõ khu vực'}): ${ctx.market ? `trung vị ${formatPerM2(ctx.market.median)}, P25 ${formatPerM2(ctx.market.p25)}, P75 ${formatPerM2(ctx.market.p75)}, ${ctx.market.count} tin` : 'chưa đủ mẫu'}
- Biên chênh thị trường / giá công bố: ${ctx.margin === null ? 'chưa tính được' : formatPct(ctx.margin * 100)}

Tin rao bán tham chiếu:
${rows || '(không có)'}`;
}

const SYNTH_SYSTEM = `Bạn là trưởng nhóm thẩm định giá đất. Bạn nhận báo cáo của 3 agent chuyên trách và số liệu gốc.
Quy tắc: chỉ dùng số liệu được cung cấp, không bịa giá hay số quyết định; thiếu thì ghi rõ thiếu.
Trả về DUY NHẤT một object JSON hợp lệ, không thêm chữ ngoài JSON.`;

function synthPrompt(ctx: AiContext, reports: { ten: string; text: string }[]) {
  const joined = reports.map((r) => `### ${r.ten}\n${r.text.slice(0, 1800)}`).join('\n\n');
  return `${contextBlock(ctx)}

Báo cáo của 3 agent:
${joined}

Trả JSON đúng cấu trúc:
{"tong_quan":"2-3 câu","gia_nha_nuoc":{"nhan_dinh":"...","muc_do_tin_cay":"cao|vua|thap"},"gia_thi_truong":{"nhan_dinh":"..."},"bien_va_rui_ro":["..."],"yeu_to_anh_huong":["..."],"khuyen_nghi":"...","can_kiem_tra_them":["..."]}`;
}

export default function AiAnalysis({ context }: { context: AiContext }) {
  const { settings } = useStore();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ t: string; msg: string; tone: 'info' | 'ok' | 'err' }[]>([]);
  const [verdict, setVerdict] = useState<AiVerdict | null>(null);
  const [raw, setRaw] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const providerName = PROVIDERS.find((p) => p.id === settings.provider)?.name || settings.provider;

  const push = (msg: string, tone: 'info' | 'ok' | 'err' = 'info') =>
    setLog((prev) => [...prev, { t: new Date().toLocaleTimeString('vi-VN'), msg, tone }]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setVerdict(null);
    setRaw('');
    setLog([]);
    const started = Date.now();
    try {
      push(`Dựng ngữ cảnh: ${context.listings.length} tin · ${context.landPrice ? '1' : '0'} dòng bảng giá · ${providerName} ${settings.model}`);
      const reports: { ten: string; text: string }[] = [];
      for (const a of CREW) {
        push(`${a.ten} → đang chạy`);
        const t0 = Date.now();
        const text = await callProvider(settings, {
          system: 'Bạn là chuyên gia thẩm định giá đất Việt Nam. Ưu tiên dữ liệu được cung cấp; nếu có công cụ tìm kiếm web (Perplexity/Gemini grounding), hãy đào sâu thêm trên cổng UBND tỉnh, Sở TN&MT, và các sàn BĐS thật (nhatot, mogi, batdongsan, alonhadat, homedy, guland) và ghi rõ URL nguồn thật. Tuyệt đối không bịa số hay URL. Trả lời gọn, gạch đầu dòng.',
          prompt: `${contextBlock(context)}\n\nNhiệm vụ của bạn: ${a.nhiem_vu}`,
          maxTokens: 1600,
          web: true,
        });
        reports.push({ ten: a.ten, text });
        push(`${a.ten} ← ${text.length.toLocaleString('vi-VN')} ký tự (${((Date.now() - t0) / 1000).toFixed(1)}s)`, 'ok');
      }
      push('Agent tổng hợp → đang gộp 3 báo cáo');
      const finalText = await callProvider(settings, { system: SYNTH_SYSTEM, prompt: synthPrompt(context, reports), maxTokens: 1800 });
      const parsed = extractJson<AiVerdict>(finalText);
      if (parsed) {
        setVerdict(parsed);
        push('Kết luận JSON hợp lệ', 'ok');
      } else {
        setRaw(finalText);
        push('Agent tổng hợp trả văn bản (không phải JSON) — hiển thị nguyên văn');
      }
      const dur = Date.now() - started;
      push(`Xong ${CREW.length + 1} bước sau ${(dur / 1000).toFixed(1)}s`, 'ok');
      createRecord('agent_runs', {
        query: context.address || `${context.point.lat},${context.point.lng}`,
        provider: settings.provider,
        model: settings.model,
        status: 'ok',
        duration_ms: dur,
        result: JSON.stringify(parsed ?? finalText).slice(0, 20000),
      }).catch(() => undefined);
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Lỗi không rõ';
      setError(msg);
      push(msg, 'err');
      createRecord('agent_runs', {
        query: context.address || `${context.point.lat},${context.point.lng}`,
        provider: settings.provider,
        model: settings.model,
        status: 'error',
        duration_ms: Date.now() - started,
        result: msg.slice(0, 4000),
      }).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel>
      <SectionTitle
        kicker={`Lớp agent (tuỳ chọn) · ${CREW.length} agent + 1 tổng hợp`}
        title="Dàn agent thẩm định"
        right={
          <button className="btn btn-gold" onClick={run} disabled={busy || !settings.api_key}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {busy ? 'Đang chạy dàn agent' : 'Chạy dàn agent'}
          </button>
        }
      />

      {!settings.api_key && (
        <div className="alert alert-gold" role="status">
          <AlertTriangle className="w-4 h-4 text-gold-400 shrink-0 mt-0.5" aria-hidden />
          <span className="text-mist-200 leading-relaxed">
            Chưa có API key. Vào <b className="text-mist-100">Cài đặt</b> chọn provider (Gemini / OpenAI / Perplexity / OpenRouter) và dán key —
            key lưu trong kho của chính app này, không gửi đi đâu khác. Không có key thì toàn bộ phần tính toán ở trên vẫn chạy bình thường.
          </span>
        </div>
      )}

      {log.length > 0 && (
        <div className="mt-3 space-y-1">
          {log.map((l, i) => (
            <div key={i} className="flex items-center gap-2" style={{ fontSize: 'var(--fs-micro)' }}>
              <Clock className="w-3 h-3 text-mist-500" />
              <span className="num text-mist-500">{l.t}</span>
              {l.tone === 'ok' ? <CheckCircle2 className="w-3 h-3 text-jade-400" /> : l.tone === 'err' ? <AlertTriangle className="w-3 h-3 text-clay-400" /> : null}
              <span className={l.tone === 'err' ? 'text-clay-400' : 'text-mist-300'}>{l.msg}</span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="mt-3 alert alert-warn" role="alert">
          <AlertTriangle className="w-4 h-4 text-clay-400 shrink-0 mt-0.5" aria-hidden />
          <span className="text-mist-200">{error}</span>
        </div>
      )}

      {verdict && (
        <div className="mt-4 grid gap-3 md:grid-cols-2 animate-fade-up">
          <div className="panel-flat p-3">
            <div className="label-xs mb-1">Tổng quan</div>
            <div className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{verdict.tong_quan || '—'}</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs mb-1">Khuyến nghị</div>
            <div className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{verdict.khuyen_nghi || '—'}</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs mb-1">Giá công bố · độ tin cậy {verdict.gia_nha_nuoc?.muc_do_tin_cay || '?'}</div>
            <div className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{verdict.gia_nha_nuoc?.nhan_dinh || '—'}</div>
          </div>
          <div className="panel-flat p-3">
            <div className="label-xs mb-1">Giá thị trường</div>
            <div className="text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>{verdict.gia_thi_truong?.nhan_dinh || '—'}</div>
          </div>
          {verdict.bien_va_rui_ro?.length ? (
            <div className="panel-flat p-3">
              <div className="label-xs mb-1">Biên & rủi ro</div>
              <ul className="space-y-1 text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
                {verdict.bien_va_rui_ro.map((x, i) => <li key={i}>· {x}</li>)}
              </ul>
            </div>
          ) : null}
          {verdict.can_kiem_tra_them?.length ? (
            <div className="panel-flat p-3">
              <div className="label-xs mb-1">Cần kiểm tra thêm</div>
              <ul className="space-y-1 text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
                {(verdict.can_kiem_tra_them || []).map((x, i) => <li key={i}>· {x}</li>)}
              </ul>
            </div>
          ) : null}
        </div>
      )}

      {raw && (
        <div className="mt-3 panel-flat p-3 text-mist-300 whitespace-pre-wrap" style={{ fontSize: 'var(--fs-small)' }}>{raw}</div>
      )}
    </Panel>
  );
}
