import { useMemo, useRef, useState } from 'react';
import { Upload, Plus, Trash2, Download, Database, Loader2, CheckCircle2 } from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import { useStore } from '../lib/store';
import { createRecord, deleteRecord } from '../lib/api';
import { formatPerM2 } from '../lib/stats';
import { normalize } from '../lib/admin';

const FIELDS = [
  'province', 'province_old', 'ward', 'district_old', 'road', 'segment',
  'land_type', 'price_per_m2', 'decision_no', 'effective_date', 'source_url', 'note',
] as const;

const TEMPLATE = `province,province_old,ward,district_old,road,segment,land_type,price_per_m2,decision_no,effective_date,source_url,note
Tỉnh Lâm Đồng,Tỉnh Bình Thuận,Phường Phú Thủy,TP. Phan Thiết,Nguyễn Đình Chiểu,đoạn từ Lê Lợi đến Trần Phú,Đất ở đô thị,12000000,23/2025/QĐ-UBND,2025-04-10,https://example.gov.vn,qđ mẫu
`;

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
  const { landPrices, reload } = useStore();
  const [search, setSearch] = useState('');
  const [provinceFilter, setProvinceFilter] = useState('');
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState('');
  const [form, setForm] = useState<Record<string, string>>({ province: '', road: '', land_type: 'Đất ở đô thị', price_per_m2: '', decision_no: '', effective_date: '' });
  const [showForm, setShowForm] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const provinces = useMemo(() => [...new Set(landPrices.map((r) => r.province).filter(Boolean))].sort(), [landPrices]);

  const rows = useMemo(() => {
    const q = normalize(search);
    return landPrices
      .filter((r) => (!provinceFilter || r.province === provinceFilter))
      .filter((r) => (!q || normalize(`${r.road} ${r.ward} ${r.district_old} ${r.decision_no}`).includes(q)))
      .slice(0, 300);
  }, [landPrices, provinceFilter, search]);

  const sampleCount = landPrices.filter((r) => r.is_sample).length;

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
    setForm({ province: '', road: '', land_type: 'Đất ở đô thị', price_per_m2: '', decision_no: '', effective_date: '' });
  };

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          kicker="Kho bảng giá đất"
          title="Dữ liệu giá nhà nước"
          right={
            <div className="flex gap-2">
              <button className="btn" onClick={() => { const blob = new Blob([TEMPLATE], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mau-bang-gia-dat.csv'; a.click(); }}>
                <Download className="w-4 h-4" /> Mẫu CSV
              </button>
              <button className="btn btn-gold" onClick={() => fileRef.current?.click()} disabled={importing}>
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Nạp dữ liệu
              </button>
              <input ref={fileRef} type="file" accept=".csv,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
            </div>
          }
        />
        <div className="grid gap-2 sm:grid-cols-4">
          <Stat label="Dòng bảng giá" value={landPrices.length.toLocaleString('vi-VN')} />
          <Stat label="Tỉnh có dữ liệu" value={provinces.length} />
          <Stat label="Dòng dữ liệu mẫu" value={sampleCount} tone={sampleCount ? 'clay' : 'jade'} sub={sampleCount ? 'chưa phải giá chính thức' : 'sạch'} />
          <Stat label="Trạng thái" value={importing ? 'Đang nạp' : 'Sẵn sàng'} sub={progress || undefined} />
        </div>
      </Panel>

      <Panel>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] mb-3">
          <input className="field" placeholder="Tìm theo đường / phường / số quyết định" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="field" value={provinceFilter} onChange={(e) => setProvinceFilter(e.target.value)}>
            <option value="">Tất cả tỉnh/thành</option>
            {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <button className="btn" onClick={() => setShowForm((v) => !v)}><Plus className="w-4 h-4" /> Thêm tay</button>
        </div>

        {showForm && (
          <div className="panel-flat p-3 mb-3 grid gap-2 sm:grid-cols-3">
            <input className="field" placeholder="Tỉnh/thành (mới)" value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
            <input className="field" placeholder="Phường/xã" value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })} />
            <input className="field" placeholder="Quận/huyện cũ" value={form.district_old} onChange={(e) => setForm({ ...form, district_old: e.target.value })} />
            <input className="field" placeholder="Tên đường / đoạn" value={form.road} onChange={(e) => setForm({ ...form, road: e.target.value })} />
            <input className="field" placeholder="Loại đất (Đất ở đô thị...)" value={form.land_type} onChange={(e) => setForm({ ...form, land_type: e.target.value })} />
            <input className="field" placeholder="Giá đ/m²" value={form.price_per_m2} onChange={(e) => setForm({ ...form, price_per_m2: e.target.value })} />
            <input className="field" placeholder="Số quyết định" value={form.decision_no} onChange={(e) => setForm({ ...form, decision_no: e.target.value })} />
            <input className="field" type="date" value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} />
            <button className="btn btn-gold" onClick={addManual}><CheckCircle2 className="w-4 h-4" /> Lưu dòng</button>
          </div>
        )}

        {rows.length === 0 ? (
          <Empty title="Chưa có dòng nào" hint="Nạp file CSV theo mẫu ở trên, hoặc thêm tay 1–2 đoạn đường." />
        ) : (
          <div className="scroller -mx-1">
            <table className="data-table">
              <thead>
                <tr><th>Đường</th><th>Khu vực</th><th>Loại</th><th>Giá</th><th>QĐ</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="text-mist-100">{r.road || '—'}{r.is_sample && <span className="chip chip-clay ml-1">MẪU</span>}</td>
                    <td className="text-mist-300">
                      {r.ward || '—'}
                      <div className="text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>{r.district_old || ''} · {r.province}</div>
                    </td>
                    <td className="text-mist-300 whitespace-nowrap">{r.land_type}</td>
                    <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(r.price_per_m2)}</td>
                    <td className="num text-mist-400 whitespace-nowrap">{r.decision_no}<div style={{ fontSize: 'var(--fs-micro)' }}>{r.effective_date}</div></td>
                    <td>
                      <button className="btn btn-ghost p-1.5" onClick={async () => { await deleteRecord('land_prices', r.id); reload(); }} title="Xoá">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel>
        <div className="flex gap-3 items-start">
          <Database className="w-5 h-5 text-gold-400 mt-0.5 shrink-0" />
          <div className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
            <div className="text-mist-100 font-semibold mb-1">Nạp bảng giá thật thế nào</div>
            Mỗi tỉnh công bố bảng giá đất kèm quyết định (thường là PDF/Excel). Chép các cột cần thiết ra CSV theo mẫu trên,
            điền <span className="num text-gold-400">decision_no</span> + <span className="num text-gold-400">effective_date</span> + <span className="num text-gold-400">source_url</span>.
            Cột <span className="num">road</span> nên ghi đúng tên đường như trong quyết định — công cụ dò theo tên đường và phường để khớp toạ độ.
            Dòng nào không chắc thì để trống, đừng đoán giá.
          </div>
        </div>
      </Panel>
    </div>
  );
}
