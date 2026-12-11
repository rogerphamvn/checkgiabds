import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { authHeaders } from '../lib/session';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  Landmark,
  Loader2,
  Play,
  Search,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import StateLandOverview from '../components/StateLandOverview';
import DataProvenanceBar from '../components/DataProvenanceBar';
import { useStore } from '../lib/store';
import { useAdmin } from '../lib/auth';
import { createRecord } from '../lib/api';
import { newProvinceNames } from '../lib/admin';
import { runLandResearch, type LandRow, type ResearchResult, type Step } from '../lib/landResearch';

const LAND_TYPE_OPTIONS: { code: string; label: string }[] = [
  { code: 'ODT', label: 'Đất ở đô thị (ODT)' },
  { code: 'ONT', label: 'Đất ở nông thôn (ONT)' },
  { code: 'OTC', label: 'Đất ở (OTC)' },
  { code: 'TMD', label: 'Đất thương mại dịch vụ (TMD)' },
  { code: 'SKC', label: 'Đất sản xuất kinh doanh (SKC)' },
  { code: 'CLN', label: 'Đất trồng cây lâu năm (CLN)' },
  { code: 'HNK', label: 'Đất trồng cây hằng năm (HNK)' },
  { code: 'LUC', label: 'Đất trồng lúa (LUC)' },
  { code: 'NTS', label: 'Đất nuôi trồng thủy sản (NTS)' },
  { code: 'RSX', label: 'Đất rừng sản xuất (RSX)' },
];

type LookupRow = {
  id: string;
  province: string;
  province_old?: string;
  district_old?: string;
  ward?: string;
  road?: string;
  segment?: string;
  land_type: string;
  price_per_m2: number;
  decision_no?: string;
  effective_date?: string;
  source_url?: string;
  note?: string;
};

type LookupResp = {
  ok: boolean;
  province: string;
  total: number;
  page: number;
  limit: number;
  total_pages: number;
  stats: {
    count: number;
    count_2026: number;
    max_price: number;
    min_price: number;
    median_price: number;
    p25_price: number;
    p75_price: number;
  };
  items: LookupRow[];
};

function fmtPrice(v?: number | null): string {
  if (!v || !Number.isFinite(v)) return '—';
  if (v >= 1e6) return `${(v / 1e6).toFixed(v >= 1e8 ? 0 : 1)} tr/m²`;
  return `${Math.round(v).toLocaleString('vi-VN')} đ/m²`;
}

function fmtExactVnd(v?: number | null): string {
  if (!v || !Number.isFinite(v)) return '—';
  return `${Math.round(v).toLocaleString('vi-VN')} đ`;
}

function extractVtSummary(note?: string): string {
  if (!note) return '';
  const m = note.match(/VT2:.*$/);
  return m ? m[0] : '';
}

function is2026Row(r: LookupRow): boolean {
  return Boolean(
    (r.effective_date && r.effective_date.startsWith('2026')) ||
      (r.decision_no && /\/202[56]\/NQ/i.test(r.decision_no)),
  );
}

export default function LandResearch() {
  const { settings, landPricesTotal } = useStore();
  const { isSuperAdmin } = useAdmin();

  const [provinces, setProvinces] = useState<string[]>([]);
  const [province, setProvince] = useState('Thành phố Hồ Chí Minh');
  const [area, setArea] = useState('');
  const [landType, setLandType] = useState('');
  const [period, setPeriod] = useState<'all' | '2026' | '2020-2025'>('all');
  const [sort, setSort] = useState<'price_desc' | 'price_asc' | 'road_asc'>('price_desc');
  const [page, setPage] = useState(1);
  const lookupRef = useRef<HTMLDivElement>(null);

  // Instant DB Lookup state (521.714+ dòng đã có)
  const [dbBusy, setDbBusy] = useState(false);
  const [dbErr, setDbErr] = useState<string | null>(null);
  const [dbRes, setDbRes] = useState<LookupResp | null>(null);

  // Super Admin AI Deep Research (chỉ mở khi Super Admin cần cào thêm PDF mới)
  const [showAgent, setShowAgent] = useState(false);
  const [maxRows, setMaxRows] = useState(0);
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<string | null>(null);

  useEffect(() => {
    newProvinceNames()
      .then((names) => {
        const sorted = [...names].sort((a, b) => a.localeCompare(b, 'vi'));
        setProvinces(sorted);
        if (sorted.length && !sorted.includes(province)) {
          const def = sorted.find((p) => p.includes('Hồ Chí Minh')) || sorted[0];
          setProvince(def);
        }
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchDbLookup = useCallback(
    async (opts?: { pageOverride?: number }) => {
      if (!province) return;
      const targetPage = opts?.pageOverride ?? page;
      setDbBusy(true);
      setDbErr(null);
      try {
        const qs = new URLSearchParams({
          province,
          period,
          sort,
          page: String(targetPage),
          limit: '30',
        });
        if (area.trim()) qs.set('q', area.trim());
        if (landType) qs.set('land_type', landType);
        const r = await fetch(`/api/land-prices/lookup?${qs.toString()}`, {
          credentials: 'same-origin',
          headers: authHeaders(),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = (await r.json()) as LookupResp;
        setDbRes(d);
      } catch (e) {
        setDbErr(e instanceof Error ? `Không tải được bảng giá (${e.message})` : 'Không tải được bảng giá.');
      } finally {
        setDbBusy(false);
      }
    },
    [province, area, landType, period, sort, page],
  );

  // Tự động tra cứu ngay khi đổi tỉnh / loại đất / thời kỳ / sắp xếp / gõ từ khóa (debounce 250ms)
  useEffect(() => {
    const t = setTimeout(() => {
      fetchDbLookup();
    }, 250);
    return () => clearTimeout(t);
  }, [fetchDbLookup]);

  const hasKey = Boolean(settings.api_key);

  const agentStats = useMemo(() => {
    const rows = result?.rows || [];
    if (!rows.length) return null;
    const prices = rows.map((r) => r.price_per_m2);
    const median = [...prices].sort((a, b) => a - b)[Math.floor(prices.length / 2)];
    const withSource = rows.filter((r) => /^https?:\/\//.test(r.source_url)).length;
    return { n: rows.length, median, withSource, decisions: result?.decisions.length || 0 };
  }, [result]);

  async function runDeepAgent() {
    if (running) return;
    setRunning(true);
    setErr(null);
    setResult(null);
    setImported(null);
    setSteps([]);
    if (!hasKey) {
      setErr('Chưa có API key. Vào tab Hệ thống để cắm provider + key (Gemini hoặc Perplexity) nếu muốn AI đọc thêm PDF mới.');
      setRunning(false);
      return;
    }
    try {
      const ltLabel = LAND_TYPE_OPTIONS.find((x) => x.code === landType)?.label || landType || undefined;
      const res = await runLandResearch({
        settings,
        province,
        area: area || undefined,
        landType: ltLabel,
        maxRows,
        onStep: setSteps,
      });
      setResult(res);
      if (!res.rows.length) {
        setErr('Không lấy được dòng nào có nguồn thật. Xem nhật ký bên dưới để biết agent dừng ở đâu.');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Lỗi không rõ.');
    } finally {
      setRunning(false);
    }
  }

  async function importRows() {
    if (!result?.rows.length) return;
    setImporting(true);
    setErr(null);
    let ok = 0;
    const fail: string[] = [];
    for (const r of result.rows) {
      try {
        await createRecord('land_prices', {
          province: r.province,
          ward: r.ward || '',
          district_old: r.district_old || '',
          road: r.road || '',
          segment: r.segment || '',
          land_type: r.land_type,
          price_per_m2: r.price_per_m2,
          decision_no: r.decision_no || '',
          effective_date: r.effective_date || '',
          source_url: r.source_url,
          note: r.note || '',
          is_sample: false,
        });
        ok += 1;
      } catch (e) {
        fail.push(`${r.road || r.ward || '?'}: ${e instanceof Error ? e.message : 'lỗi'}`);
      }
    }
    setImporting(false);
    setImported(`Đã nạp ${ok}/${result.rows.length} dòng${fail.length ? ` · lỗi ${fail.length}` : ''}`);
    fetchDbLookup({ pageOverride: 1 });
  }

  const items = dbRes?.items || [];
  const dbStats = dbRes?.stats;

  return (
    <div className="space-y-4">
      <DataProvenanceBar
        sourceNote="Tổng hợp từ Nghị quyết HĐND & Quyết định UBND công bố chính thức tại 34/34 tỉnh/thành phố (ưu tiên Bảng giá đất áp dụng từ 01/01/2026 theo Luật Đất đai 2024; kế thừa bảng 2020–2025 tại địa phương chưa ban hành phụ lục chi tiết mới)."
        updatedAt="11/12/2026"
        cadence="Rà soát văn bản pháp quy định kỳ hằng tháng"
      />

      {/* KHỐI 0: TỔNG QUAN CHỈ SỐ BẢNG GIÁ ĐẤT NHÀ NƯỚC 34/34 TỈNH & ĐÀO SÂU KHU VỰC (PHƯỜNG/XÃ/QUẬN) */}
      <StateLandOverview
        selectedProvince={province}
        period={period}
        onPeriodChange={(p) => {
          setPeriod(p);
          setPage(1);
        }}
        onSelectProvince={(provName) => {
          setProvince(provName);
          setArea('');
          setPage(1);
        }}
        onSelectArea={(provName, areaName) => {
          setProvince(provName);
          setArea(areaName === 'Khu vực chung' ? '' : areaName);
          setPage(1);
          lookupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
        onSelectLandGroup={(g) => {
          const mapCode: Record<string, string> = { all: '', o: 'ODT', tmd: 'TMD', skc: 'SKC', nn: 'CLN' };
          setLandType(mapCode[g] ?? '');
          setPage(1);
        }}
      />

      {/* KHỐI 1: TRA CỨU TRỰC TIẾP KHO 573.821+ DÒNG BẢNG GIÁ ĐẤT NHÀ NƯỚC (TỰ ĐỘNG KHỚP & SHOW OFF NGAY) */}
      <div ref={lookupRef}>
      <Panel>
        <SectionTitle
          kicker="Tra cứu chi tiết từng tuyến đường · 34/34 tỉnh thành"
          title="Tra cứu Bảng giá đất Nhà nước"
          right={
            <span className="chip chip-jade font-mono">
              <Landmark className="w-3 h-3" /> {(landPricesTotal || 573821).toLocaleString('vi-VN')} đoạn đường
            </span>
          }
        />

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <label className="block lg:col-span-1">
            <span className="label-xs">Tỉnh / thành (34 tỉnh mới)</span>
            <select
              className="input w-full mt-1"
              value={province}
              onChange={(e) => {
                setProvince(e.target.value);
                setPage(1);
              }}
            >
              {provinces.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>

          <label className="block lg:col-span-2">
            <span className="label-xs">Tên đường / Quận / Phường / Xã</span>
            <div className="relative mt-1">
              <Search className="w-3.5 h-3.5 text-mist-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                className="input w-full !pl-8"
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                  setPage(1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setPage(1);
                    fetchDbLookup({ pageOverride: 1 });
                  }
                }}
                placeholder="VD: Nguyễn Văn Linh, 30 tháng 4, Xuân Hòa, Trần Phú..."
              />
            </div>
          </label>

          <label className="block">
            <span className="label-xs">Loại đất</span>
            <select
              className="input w-full mt-1"
              value={landType}
              onChange={(e) => {
                setLandType(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả loại đất</option>
              {LAND_TYPE_OPTIONS.map((t) => (
                <option key={t.code} value={t.code}>{t.label}</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="label-xs">Thời kỳ / Sắp xếp</span>
            <div className="grid grid-cols-2 gap-1.5 mt-1">
              <select
                className="input w-full !px-2 text-xs"
                value={period}
                onChange={(e) => {
                  setPeriod(e.target.value as 'all' | '2026' | '2020-2025');
                  setPage(1);
                }}
              >
                <option value="all">Mọi kỳ</option>
                <option value="2026">Bản 2026</option>
                <option value="2020-2025">2020–2025</option>
              </select>
              <select
                className="input w-full !px-2 text-xs"
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value as 'price_desc' | 'price_asc' | 'road_asc');
                  setPage(1);
                }}
              >
                <option value="price_desc">Giá cao ↓</option>
                <option value="price_asc">Giá thấp ↑</option>
                <option value="road_asc">Tên A–Z</option>
              </select>
            </div>
          </label>
        </div>

        {/* Chip lọc nhanh loại đất 1 chạm */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-mist-400 mr-1" style={{ fontSize: 'var(--fs-micro)' }}>Lọc nhanh:</span>
          {['', 'ODT', 'ONT', 'TMD', 'SKC', 'CLN', 'LUC', 'HNK'].map((code) => (
            <button
              key={code || 'all'}
              type="button"
              onClick={() => {
                setLandType(code);
                setPage(1);
              }}
              className={`chip ${landType === code ? 'chip-gold font-semibold' : ''}`}
              style={{ fontSize: 'var(--fs-micro)' }}
            >
              {code || 'Tất cả'}
            </button>
          ))}
          {area && (
            <button
              type="button"
              onClick={() => {
                setArea('');
                setPage(1);
              }}
              className="chip chip-clay ml-auto"
              style={{ fontSize: 'var(--fs-micro)' }}
            >
              Xoá lọc “{area}” ×
            </button>
          )}
        </div>
      </Panel>
      </div>
      {/* 4 THẺ KPI TỔNG QUAN MỨC GIÁ TẠI KHU VỰC ĐANG TRA */}
      {dbStats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat
            label="Đoạn đường khớp"
            value={dbStats.count.toLocaleString('vi-VN')}
            tone="jade"
            sub={dbStats.count_2026 > 0 ? `${dbStats.count_2026.toLocaleString('vi-VN')} dòng bản 2026` : province}
          />
          <Stat
            label="Giá VT1 cao nhất"
            value={fmtPrice(dbStats.max_price)}
            tone="gold"
            sub={fmtExactVnd(dbStats.max_price)}
          />
          <Stat
            label="Trung vị VT1"
            value={fmtPrice(dbStats.median_price)}
            sub={
              dbStats.p25_price && dbStats.p75_price
                ? `P25–P75: ${fmtPrice(dbStats.p25_price)} – ${fmtPrice(dbStats.p75_price)}`
                : 'theo tập kết quả khớp'
            }
          />
          <Stat
            label="Giá VT1 thấp nhất"
            value={fmtPrice(dbStats.min_price)}
            sub={fmtExactVnd(dbStats.min_price)}
          />
        </div>
      )}

      {dbErr && (
        <Panel>
          <div className="flex items-start gap-2 text-clay-400" style={{ fontSize: 'var(--fs-small)' }}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{dbErr}</span>
          </div>
        </Panel>
      )}

      {/* BẢNG SHOW OFF KẾT QUẢ CHI TIẾT (DESKTOP TABLE + MOBILE STACKED CARDS) */}
      <Panel>
        <SectionTitle
          kicker={province}
          title={
            area.trim()
              ? `Kết quả bảng giá khớp “${area.trim()}”`
              : `Bảng giá đất nhà nước — ${province}`
          }
          right={
            <div className="flex items-center gap-2">
              {dbBusy && <Loader2 className="w-4 h-4 animate-spin text-gold-400" />}
              {dbRes && (
                <span className="chip font-mono" style={{ fontSize: 'var(--fs-micro)' }}>
                  Trang {dbRes.page}/{dbRes.total_pages} · {dbRes.total.toLocaleString('vi-VN')} dòng
                </span>
              )}
            </div>
          }
        />

        {dbBusy && !items.length ? (
          <div className="py-12 flex items-center justify-center gap-2 text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
            <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang khớp dữ liệu bảng giá nhà nước…
          </div>
        ) : !items.length ? (
          <Empty
            title="Không tìm thấy đoạn đường khớp bộ lọc"
            hint="Thử bỏ bớt dấu hoặc rút gọn tên đường (VD: gõ 'Trần Phú' thay vì 'Đường Trần Phú nối dài'), hoặc đổi loại đất về Tất cả."
          />
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
                <thead>
                  <tr className="text-mist-400 text-left border-b border-white/10">
                    <th className="py-2.5 pr-3">Tên đường / Đoạn đường</th>
                    <th className="py-2.5 pr-3">Quận / Phường</th>
                    <th className="py-2.5 pr-3">Loại đất</th>
                    <th className="py-2.5 pr-3 text-right">Giá VT1 (VNĐ/m²)</th>
                    <th className="py-2.5 pr-3">VT2–VT5 / Quyết định</th>
                    <th className="py-2.5 text-right">Nguồn</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((r) => {
                    const vt = extractVtSummary(r.note);
                    const fresh = is2026Row(r);
                    return (
                      <tr key={r.id} className="border-t border-white/[0.06] hover:bg-white/[0.025] transition-colors">
                        <td className="py-2.5 pr-3 max-w-[320px]">
                          <div className="text-mist-100 font-medium leading-snug">{r.road || r.ward || '—'}</div>
                          {r.segment && (
                            <div className="text-mist-400 mt-0.5 leading-snug" style={{ fontSize: 'var(--fs-micro)' }}>
                              {r.segment}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 text-mist-300 max-w-[200px]" style={{ fontSize: 'var(--fs-micro)' }}>
                          {Array.from(
                            new Set(
                              [r.ward, r.district_old, r.province_old && r.province_old !== r.province ? r.province_old : '']
                                .map((s) => (s || '').trim())
                                .filter(Boolean),
                            ),
                          ).join(' · ') || '—'}
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap">
                          <span className="chip font-mono" style={{ fontSize: '11px' }}>{r.land_type}</span>
                        </td>
                        <td className="py-2.5 pr-3 text-right whitespace-nowrap">
                          <div className="num text-gold-400 font-bold">{fmtPrice(r.price_per_m2)}</div>
                          <div className="num text-mist-400" style={{ fontSize: '11px' }}>{fmtExactVnd(r.price_per_m2)}</div>
                        </td>
                        <td className="py-2.5 pr-3 max-w-[240px]" style={{ fontSize: 'var(--fs-micro)' }}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`chip !py-0 !px-1.5 ${fresh ? 'chip-jade' : ''}`} style={{ fontSize: '10px' }}>
                              {r.effective_date || (fresh ? '2026' : 'Hiện hành')}
                            </span>
                            {r.decision_no && <span className="text-mist-300 truncate">{r.decision_no}</span>}
                          </div>
                          {vt && <div className="text-mist-400 mt-0.5 truncate" title={vt}>{vt}</div>}
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {r.source_url && /^https?:\/\//.test(r.source_url) ? (
                            <a
                              href={r.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-gold-400 hover:text-gold-300 inline-flex items-center gap-1"
                              style={{ fontSize: 'var(--fs-micro)' }}
                            >
                              Mở <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-mist-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Stacked Cards (zero horizontal overflow) */}
            <div className="md:hidden space-y-2.5">
              {items.map((r) => {
                const vt = extractVtSummary(r.note);
                const fresh = is2026Row(r);
                return (
                  <div key={r.id} className="panel-flat p-3 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-mist-100 font-semibold leading-snug" style={{ fontSize: 'var(--fs-small)' }}>
                        {r.road || r.ward || '—'}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="num text-gold-400 font-bold" style={{ fontSize: 'var(--fs-small)' }}>
                          {fmtPrice(r.price_per_m2)}
                        </div>
                        <div className="num text-mist-400 text-[11px]">{fmtExactVnd(r.price_per_m2)}</div>
                      </div>
                    </div>
                    {r.segment && <div className="text-mist-400 text-xs">{r.segment}</div>}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="chip !py-0 !px-1.5 font-mono">{r.land_type}</span>
                      <span className={`chip !py-0 !px-1.5 ${fresh ? 'chip-jade' : ''}`}>
                        {r.effective_date || (fresh ? '2026' : 'Hiện hành')}
                      </span>
                      {(r.ward || r.district_old) && (
                        <span className="text-mist-300">{[r.ward, r.district_old].filter(Boolean).join(' · ')}</span>
                      )}
                    </div>
                    {vt && <div className="text-mist-400 text-[11px]">{vt}</div>}
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[11px]">
                      <span className="text-mist-400 truncate">{r.decision_no || r.province_old || r.province}</span>
                      {r.source_url && /^https?:\/\//.test(r.source_url) && (
                        <a href={r.source_url} target="_blank" rel="noreferrer" className="text-gold-400 inline-flex items-center gap-1 shrink-0">
                          Nguồn <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            {dbRes && dbRes.total_pages > 1 && (
              <div className="mt-4 pt-3 border-t border-white/[0.06] flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={page <= 1 || dbBusy}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn btn-ghost !min-h-[36px] px-3 py-1.5 flex items-center gap-1 disabled:opacity-40"
                  style={{ fontSize: 'var(--fs-micro)' }}
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Trang trước
                </button>
                <span className="text-mist-400 font-mono" style={{ fontSize: 'var(--fs-micro)' }}>
                  Trang {dbRes.page} / {Math.min(50, dbRes.total_pages)}
                </span>
                <button
                  type="button"
                  disabled={page >= Math.min(50, dbRes.total_pages) || dbBusy}
                  onClick={() => setPage((p) => p + 1)}
                  className="btn btn-ghost !min-h-[36px] px-3 py-1.5 flex items-center gap-1 disabled:opacity-40"
                  style={{ fontSize: 'var(--fs-micro)' }}
                >
                  Trang sau <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </>
        )}
      </Panel>

      {/* KHỐI 2 (CHỈ SUPER ADMIN): AGENT DEEP RESEARCH ĐỂ CÀO BỔ SUNG VĂN BẢN PDF MỚI */}
      {isSuperAdmin && (
        <Panel>
          <button
            type="button"
            onClick={() => setShowAgent((v) => !v)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-gold-400 shrink-0" />
              <div>
                <div className="label-xs text-gold-400">Công cụ Super Admin</div>
                <div className="text-mist-100 font-semibold" style={{ fontSize: 'var(--fs-small)' }}>
                  Agent Deep Research (tìm &amp; nạp thêm quyết định bảng giá mới)
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={`chip ${hasKey ? 'chip-jade' : ''}`} style={{ fontSize: '11px' }}>
                {hasKey ? `${settings.provider} · ${settings.model}` : 'tuỳ chọn API key'}
              </span>
              {showAgent ? <ChevronUp className="w-4 h-4 text-mist-400" /> : <ChevronDown className="w-4 h-4 text-mist-400" />}
            </div>
          </button>

          {showAgent && (
            <div className="mt-4 pt-3 border-t border-white/[0.06] space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <label className="block min-w-[220px]">
                  <span className="label-xs">Độ sâu trích xuất cho {province}</span>
                  <select
                    className="input w-full mt-1"
                    value={maxRows}
                    onChange={(e) => setMaxRows(Number(e.target.value))}
                  >
                    <option value={0}>Không giới hạn (cào sâu toàn bộ)</option>
                    <option value={50}>Tối đa 50 dòng</option>
                    <option value={150}>Tối đa 150 dòng</option>
                    <option value={500}>Tối đa 500 dòng</option>
                  </select>
                </label>
                <button onClick={runDeepAgent} disabled={running} className="btn btn-gold px-5 py-2.5 flex items-center gap-2">
                  {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  {running ? 'Đang chạy 3 agent' : 'Chạy deep research'}
                </button>
                {result && result.rows.length > 0 && (
                  <button onClick={importRows} disabled={importing} className="btn btn-ghost px-4 py-2.5 flex items-center gap-2">
                    {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    Nạp {result.rows.length} dòng vào kho
                  </button>
                )}
                {imported && <span className="chip chip-jade">{imported}</span>}
              </div>

              <div className="text-mist-500 flex items-center gap-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
                <Sparkles className="w-3.5 h-3.5 text-gold-400 shrink-0" />
                Chuỗi 3 agent: tìm quyết định → trích bảng giá → kiểm chứng. Không có URL nguồn = dòng bị loại, không được nạp.
              </div>

              {steps.length > 0 && (
                <div className="space-y-1.5">
                  {steps.map((s, i) => (
                    <div key={i} className="flex items-center gap-2 panel-flat px-3 py-2">
                      {s.status === 'running' && <Loader2 className="w-4 h-4 animate-spin text-gold-400" />}
                      {s.status === 'done' && <CheckCircle2 className="w-4 h-4 text-jade-400" />}
                      {s.status === 'fail' && <XCircle className="w-4 h-4 text-clay-400" />}
                      {s.status === 'pending' && <span className="w-4 h-4 rounded-full border border-white/20" />}
                      <span className="text-mist-200 flex-1" style={{ fontSize: 'var(--fs-small)' }}>{s.name}</span>
                      {s.detail && <span className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>{s.detail}</span>}
                    </div>
                  ))}
                </div>
              )}

              {err && (
                <div className="flex items-start gap-2 text-clay-400" style={{ fontSize: 'var(--fs-small)' }}>
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{err}</span>
                </div>
              )}

              {agentStats && (
                <div className="grid gap-3 sm:grid-cols-4">
                  <Stat label="Dòng có nguồn" value={agentStats.n} tone="jade" sub={`${agentStats.withSource} có URL`} />
                  <Stat label="Quyết định dùng" value={agentStats.decisions} tone="gold" />
                  <Stat label="Trung vị giá" value={`${(agentStats.median / 1e6).toFixed(1)} tr/m²`} />
                  <Stat label="Dòng bị loại" value={result?.dropped.length ?? 0} sub="thiếu nguồn / sai đơn vị" />
                </div>
              )}

              {result && result.rows.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full" style={{ fontSize: 'var(--fs-small)' }}>
                    <thead>
                      <tr className="text-mist-400 text-left">
                        <th className="py-2">Khu vực</th>
                        <th className="py-2">Loại đất</th>
                        <th className="py-2 text-right">Giá/m²</th>
                        <th className="py-2">Số QĐ</th>
                        <th className="py-2">Hiệu lực</th>
                        <th className="py-2">Nguồn</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((r: LandRow, i) => (
                        <tr key={i} className="border-t border-white/5">
                          <td className="py-2 pr-3 text-mist-200">{[r.road || r.ward || r.segment, r.district_old].filter(Boolean).join(' · ')}</td>
                          <td className="py-2 text-mist-300">{r.land_type}</td>
                          <td className="py-2 text-right num text-gold-400">{r.price_per_m2.toLocaleString('vi-VN')}</td>
                          <td className="py-2 text-mist-400">{r.decision_no || '—'}</td>
                          <td className="py-2 text-mist-400">{r.effective_date || '—'}</td>
                          <td className="py-2">
                            <a href={r.source_url} target="_blank" rel="noreferrer" className="text-gold-400 inline-flex items-center gap-1">
                              mở <ExternalLink className="w-3 h-3" />
                            </a>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
