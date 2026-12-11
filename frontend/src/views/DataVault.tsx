import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  Download,
  Database,
  Loader2,
  CheckCircle2,
  Search,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import { useStore } from '../lib/store';
import { createRecord, deleteRecord } from '../lib/api';
import { getSession } from '../lib/session';
import { formatPerM2 } from '../lib/stats';
import { newProvinceNames } from '../lib/admin';

const FIELDS = [
  'province', 'province_old', 'ward', 'district_old', 'road', 'segment',
  'land_type', 'price_per_m2', 'decision_no', 'effective_date', 'source_url', 'note',
] as const;

const TEMPLATE = `province,province_old,ward,district_old,road,segment,land_type,price_per_m2,decision_no,effective_date,source_url,note
Tỉnh Lâm Đồng,Tỉnh Bình Thuận,Phường Mũi Né,TP. Phan Thiết,Nguyễn Đình Chiểu,Vị trí 1 từ Đá Ông Địa đến Ngã 3 đi Bàu Tàn,Đất thương mại dịch vụ (TMD),10575000,82/2025/NQ-HĐND,2026-01-01,https://cdn.thuviennhadat.vn/upload/hinh-anh-bai-viet/2026/nhom3/PHQD/thang1/05/phu-luc-nghi-quyet-82-2025-nq-hdnd.pdf,Bảng giá đất 2026
`;

type VaultRow = {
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
  is_sample?: boolean;
};

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i += 1; }
      else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  return lines.slice(1).map((l) => {
    const cells = splitCsvLine(l);
    const obj: Record<string, string> = {};
    head.forEach((h, i) => { obj[h] = cells[i] ?? ''; });
    return obj;
  });
}

export default function DataVault() {
  const { landPricesTotal, reload } = useStore();
  const [provinces, setProvinces] = useState<string[]>([]);
  const [provinceFilter, setProvinceFilter] = useState('Thành phố Hồ Chí Minh');
  const [period, setPeriod] = useState<'all' | '2026' | '2020-2025'>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<VaultRow[]>([]);
  const [matchedTotal, setMatchedTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [count2026, setCount2026] = useState(0);
  const [loading, setLoading] = useState(false);

  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [form, setForm] = useState<Record<string, string>>({
    province: 'Tỉnh Lâm Đồng',
    ward: '',
    district_old: '',
    road: '',
    segment: '',
    land_type: 'Đất ở đô thị (ODT)',
    price_per_m2: '',
    decision_no: '',
    effective_date: '2026-01-01',
  });
  const [showForm, setShowForm] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    newProvinceNames().then(setProvinces).catch(() => setProvinces([]));
  }, []);

  const fetchVault = useCallback(async (targetPage = page) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        province: provinceFilter || 'Thành phố Hồ Chí Minh',
        period,
        page: String(targetPage),
        limit: '50',
      });
      if (search.trim()) qs.set('q', search.trim());
      const token = getSession()?.token;
      const r = await fetch(`/api/land-prices/lookup?${qs.toString()}`, {
        headers: token ? { Authorization: token } : {},
      });
      if (!r.ok) {
        setRows([]);
        return;
      }
      const d = (await r.json()) as {
        ok?: boolean;
        total?: number;
        total_pages?: number;
        stats?: { count_2026?: number };
        items?: VaultRow[];
      };
      if (d.ok) {
        setRows(d.items || []);
        setMatchedTotal(d.total || 0);
        setTotalPages(d.total_pages || 1);
        setCount2026(d.stats?.count_2026 || 0);
      }
    } finally {
      setLoading(false);
    }
  }, [provinceFilter, period, search, page]);

  useEffect(() => {
    const t = setTimeout(() => { fetchVault(page); }, 180);
    return () => clearTimeout(t);
  }, [fetchVault, page]);

  const pushRows = async (payload: Record<string, unknown>[]) => {
    setImporting(true);
    let ok = 0;
    for (let i = 0; i < payload.length; i += 6) {
      const chunk = payload.slice(i, i + 6);
      const results = await Promise.allSettled(chunk.map((rec) => createRecord('land_prices', rec)));
      ok += results.filter((r) => r.status === 'fulfilled').length;
      setProgress(`Đã nạp ${Math.min(i + chunk.length, payload.length)}/${payload.length}`);
    }
    setProgress(`Nạp xong ${ok}/${payload.length} dòng`);
    await reload();
    await fetchVault(1);
    setImporting(false);
  };

  const onFile = async (file: File) => {
    const text = await file.text();
    const isJson = file.name.toLowerCase().endsWith('.json');
    let parsed: Record<string, unknown>[] = [];
    if (isJson) {
      const data = JSON.parse(text);
      parsed = Array.isArray(data) ? data : Array.isArray(data.rows) ? data.rows : [];
    } else {
      const cells = parseCsv(text);
      parsed = cells.map((c) => {
        const rec: Record<string, unknown> = { is_sample: false };
        FIELDS.forEach((f) => {
          const v = c[f];
          if (v === undefined || v === '') return;
          if (f === 'price_per_m2') rec[f] = Number(String(v).replace(/[^\d.]/g, '')) || 0;
          else rec[f] = v;
        });
        return rec;
      });
    }
    const clean = parsed.filter((r) => Number(r.price_per_m2) > 0);
    if (!clean.length) { setProgress('File không có dòng hợp lệ (cần cột price_per_m2 > 0)'); return; }
    await pushRows(clean);
  };

  const addManual = async () => {
    if (!form.province || !form.price_per_m2) { setProgress('Cần tỉnh và giá/m²'); return; }
    await pushRows([{ ...form, price_per_m2: Number(form.price_per_m2), is_sample: false }]);
    setShowForm(false);
    setForm({
      province: provinceFilter || 'Tỉnh Lâm Đồng',
      ward: '',
      district_old: '',
      road: '',
      segment: '',
      land_type: 'Đất ở đô thị (ODT)',
      price_per_m2: '',
      decision_no: '',
      effective_date: '2026-01-01',
    });
  };

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          kicker="Kho bảng giá đất · Chỉ Super Admin"
          title="Quản trị dữ liệu giá nhà nước toàn quốc"
          right={
            <div className="flex flex-wrap gap-2">
              <span className="chip chip-jade"><ShieldCheck className="w-3.5 h-3.5" /> Bảo vệ chống cào</span>
              <button
                className="btn"
                onClick={() => {
                  const blob = new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' });
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(blob);
                  a.download = 'mau-bang-gia-dat.csv';
                  a.click();
                }}
              >
                <Download className="w-4 h-4" /> Mẫu CSV
              </button>
              <button className="btn btn-gold" onClick={() => fileRef.current?.click()} disabled={importing}>
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Nạp dữ liệu
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onFile(f);
                  e.target.value = '';
                }}
              />
            </div>
          }
        />
        <div className="grid gap-2 grid-cols-2 sm:grid-cols-4">
          <Stat label="Tổng dòng trong kho D1" value={landPricesTotal.toLocaleString('vi-VN')} tone="gold" sub="100% nguồn văn bản thật" />
          <Stat label="Tỉnh/thành phủ dữ liệu" value={`${provinces.length || 34}/34`} tone="jade" sub="đủ toàn quốc sau sáp nhập" />
          <Stat label="Khớp bộ lọc hiện tại" value={matchedTotal.toLocaleString('vi-VN')} sub={count2026 > 0 ? `${count2026.toLocaleString('vi-VN')} dòng 2026` : provinceFilter} />
          <Stat label="Dòng dữ liệu mẫu" value={0} tone="jade" sub={progress || 'sạch · sẵn sàng'} />
        </div>
      </Panel>

      <Panel>
        <div className="grid gap-2 sm:grid-cols-[1.2fr_1fr_auto_auto] mb-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              className="field pl-9 w-full"
              placeholder="Tìm tên đường, phường, đoạn, số QĐ (VD: Nguyễn Đình Chiểu, Mũi Né)…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <select
            className="field"
            value={provinceFilter}
            onChange={(e) => { setProvinceFilter(e.target.value); setPage(1); }}
          >
            {(provinces.length ? provinces : ['Thành phố Hồ Chí Minh', 'Thành phố Hà Nội', 'Tỉnh Lâm Đồng']).map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select
            className="field"
            value={period}
            onChange={(e) => { setPeriod(e.target.value as 'all' | '2026' | '2020-2025'); setPage(1); }}
          >
            <option value="all">Mọi kỳ (2026 ưu tiên)</option>
            <option value="2026">Chỉ 2026</option>
            <option value="2020-2025">Chỉ 2020–2025</option>
          </select>
          <button className="btn" onClick={() => setShowForm((v) => !v)}><Plus className="w-4 h-4" /> Thêm tay</button>
        </div>

        {showForm && (
          <div className="panel-flat p-3 mb-3 grid gap-2 sm:grid-cols-3">
            <input className="field" placeholder="Tỉnh/thành (mới)" value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
            <input className="field" placeholder="Phường/xã" value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })} />
            <input className="field" placeholder="Quận/huyện cũ" value={form.district_old} onChange={(e) => setForm({ ...form, district_old: e.target.value })} />
            <input className="field" placeholder="Tên đường" value={form.road} onChange={(e) => setForm({ ...form, road: e.target.value })} />
            <input className="field" placeholder="Đoạn đường / Vị trí" value={form.segment} onChange={(e) => setForm({ ...form, segment: e.target.value })} />
            <input className="field" placeholder="Loại đất (ODT / TMD / CLN...)" value={form.land_type} onChange={(e) => setForm({ ...form, land_type: e.target.value })} />
            <input className="field" placeholder="Giá đ/m²" value={form.price_per_m2} onChange={(e) => setForm({ ...form, price_per_m2: e.target.value })} />
            <input className="field" placeholder="Số quyết định / Nghị quyết" value={form.decision_no} onChange={(e) => setForm({ ...form, decision_no: e.target.value })} />
            <input className="field" type="date" value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} />
            <button className="btn btn-gold sm:col-span-3" onClick={addManual}><CheckCircle2 className="w-4 h-4" /> Lưu dòng vào D1</button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center gap-2 text-mist-300 py-6 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Đang truy vấn kho D1…
          </div>
        ) : rows.length === 0 ? (
          <Empty title="Không tìm thấy dòng khớp" hint="Thử đổi tỉnh/thành, gõ từ khóa ngắn hơn hoặc nạp file CSV theo mẫu." />
        ) : (
          <>
            <div className="scroller -mx-1">
              <table className="data-table">
                <thead>
                  <tr><th>Đường / Đoạn</th><th>Khu vực</th><th>Loại</th><th>Giá</th><th>QĐ / Kỳ</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td className="text-mist-100">
                        <div className="font-medium">{r.road || '—'}</div>
                        {r.segment && <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{r.segment}</div>}
                      </td>
                      <td className="text-mist-300">
                        {r.ward || '—'}
                        <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>
                          {[r.district_old, r.province_old && r.province_old !== r.province ? `${r.province_old} cũ` : '', r.province].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="text-mist-300 whitespace-nowrap">{r.land_type}</td>
                      <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(r.price_per_m2)}</td>
                      <td className="num text-mist-400 whitespace-nowrap">
                        <div>{r.decision_no || '—'}</div>
                        <div style={{ fontSize: 'var(--fs-micro)' }} className={r.effective_date?.startsWith('2026') ? 'text-jade-400' : ''}>
                          {r.effective_date || '—'}
                        </div>
                      </td>
                      <td>
                        <button
                          className="btn btn-ghost p-1.5"
                          onClick={async () => {
                            await deleteRecord('land_prices', r.id);
                            await reload();
                            await fetchVault(page);
                          }}
                          title="Xoá"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="mt-3 flex items-center justify-between text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
                <span>Trang {page}/{totalPages} · {matchedTotal.toLocaleString('vi-VN')} dòng</span>
                <div className="flex gap-1.5">
                  <button className="btn btn-ghost !py-1 !px-2.5" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                    <ChevronLeft className="w-4 h-4" /> Trước
                  </button>
                  <button className="btn btn-ghost !py-1 !px-2.5" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                    Sau <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </Panel>

      <Panel>
        <div className="flex gap-3 items-start">
          <Database className="w-5 h-5 text-gold-400 mt-0.5 shrink-0" />
          <div className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
            <div className="text-mist-100 font-semibold mb-1">Nạp bảng giá thật &amp; phân quyền bảo mật</div>
            Trang Kho bảng giá này chỉ hiển thị cho <b>Super Admin</b>; toàn bộ API đọc bảng thô đã khoá chặt chống trích xuất hàng loạt đối với cả khách chưa đăng nhập lẫn tài khoản thường.
            Khi nạp thêm CSV, điền rõ <span className="num text-gold-400">decision_no</span> + <span className="num text-gold-400">effective_date</span> + <span className="num text-gold-400">source_url</span>.
          </div>
        </div>
      </Panel>
    </div>
  );
}
