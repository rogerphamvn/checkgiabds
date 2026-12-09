import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Play, Upload, XCircle } from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import { useStore } from '../lib/store';
import { createRecord } from '../lib/api';
import { newProvinceNames } from '../lib/admin';
import { runLandResearch, type LandRow, type ResearchResult, type Step } from '../lib/landResearch';

const LAND_TYPE_OPTIONS = [
  'Đất ở đô thị (ODT)',
  'Đất ở nông thôn (ONT)',
  'Đất trồng cây lâu năm (CLN)',
  'Đất trồng cây hằng năm (HNK)',
  'Đất trồng lúa (LUC)',
  'Đất nuôi trồng thủy sản (NTS)',
  'Đất rừng sản xuất (RSX)',
  'Đất thương mại dịch vụ (TMD)',
  'Đất sản xuất kinh doanh (SKC)',
];

export default function LandResearch() {
  const { settings } = useStore();
  const [provinces, setProvinces] = useState<string[]>([]);
  const [province, setProvince] = useState('');
  const [area, setArea] = useState('');
  const [landType, setLandType] = useState('');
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
        if (sorted.length && !province) setProvince(sorted[0]);
      })
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasKey = Boolean(settings.api_key);

  const stats = useMemo(() => {
    const rows = result?.rows || [];
    if (!rows.length) return null;
    const prices = rows.map((r) => r.price_per_m2);
    const median = [...prices].sort((a, b) => a - b)[Math.floor(prices.length / 2)];
    const withSource = rows.filter((r) => /^https?:\/\//.test(r.source_url)).length;
    return { n: rows.length, median, withSource, decisions: result?.decisions.length || 0 };
  }, [result]);

  async function run() {
    if (running) return;
    setRunning(true);
    setErr(null);
    setResult(null);
    setImported(null);
    setSteps([]);
    if (!hasKey) {
      setErr('Chưa có API key. Vào tab Cài đặt cắm provider + key (Gemini có grounding, hoặc Perplexity sonar).');
      setRunning(false);
      return;
    }
    try {
      const res = await runLandResearch({
        settings,
        province,
        area: area || undefined,
        landType: landType || undefined,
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
  }

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          kicker="Agent deep research"
          title="Bảng giá đất nhà nước"
          right={<span className={`chip ${hasKey ? 'chip-jade' : ''}`}>{hasKey ? `${settings.provider} · ${settings.model}` : 'chưa cắm key'}</span>}
        />

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="label-xs">Tỉnh / thành</span>
            <select className="input w-full mt-1" value={province} onChange={(e) => setProvince(e.target.value)}>
              {provinces.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label-xs">Khu vực (không bắt buộc)</span>
            <input className="input w-full mt-1" value={area} onChange={(e) => setArea(e.target.value)} placeholder="TP. Phan Thiết" />
          </label>
          <label className="block">
            <span className="label-xs">Loại đất (không bắt buộc)</span>
            <select className="input w-full mt-1" value={landType} onChange={(e) => setLandType(e.target.value)}>
              <option value="">Tất cả</option>
              {LAND_TYPE_OPTIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label-xs">Độ sâu trích xuất</span>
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
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={run} disabled={running} className="btn btn-gold px-5 py-2.5 flex items-center gap-2">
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

        <div className="mt-2 text-mist-500" style={{ fontSize: 'var(--fs-micro)' }}>
          Chuỗi 3 agent: tìm quyết định → trích bảng giá → kiểm chứng. Không có URL nguồn = dòng đó bị loại, không được nạp.
        </div>
      </Panel>

      {steps.length > 0 && (
        <Panel>
          <SectionTitle kicker="Tiến trình" title="Nhật ký agent" />
          <div className="space-y-2">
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
          {result?.log && (
            <div className="mt-3 text-mist-500 space-y-1" style={{ fontSize: 'var(--fs-micro)' }}>
              {result.log.map((l, i) => <div key={i}>· {l}</div>)}
            </div>
          )}
        </Panel>
      )}

      {err && (
        <Panel>
          <div className="flex items-start gap-2 text-clay-400" style={{ fontSize: 'var(--fs-small)' }}>
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{err}</span>
          </div>
        </Panel>
      )}

      {stats && (
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Dòng có nguồn" value={stats.n} tone="jade" sub={`${stats.withSource} có URL`} />
          <Stat label="Quyết định dùng" value={stats.decisions} tone="gold" />
          <Stat label="Trung vị giá" value={`${(stats.median / 1e6).toFixed(1)} tr/m²`} />
          <Stat label="Dòng bị loại" value={result?.dropped.length ?? 0} sub="thiếu nguồn / sai đơn vị" />
        </div>
      )}

      {result && result.rows.length > 0 && (
        <Panel>
          <SectionTitle kicker="Kết quả" title="Bảng giá trích được" right={<span className="chip">chưa nạp thì chưa vào app</span>} />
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
        </Panel>
      )}

      {result && result.dropped.length > 0 && (
        <Panel>
          <SectionTitle kicker="Đã loại" title="Dòng không dùng được" right={<span className="chip chip-clay">{result.dropped.length}</span>} />
          <div className="space-y-1 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
            {result.dropped.slice(0, 30).map((d, i) => (
              <div key={i}>· <span className="text-mist-300">{d.label}</span> — {d.reason}</div>
            ))}
          </div>
        </Panel>
      )}

      {!result && !running && (
        <Panel>
          <Empty
            title="Chưa chạy lần nào"
            hint="Chọn tỉnh rồi bấm Chạy. Agent sẽ đi tìm quyết định bảng giá đất mới nhất và chỉ giữ dòng có nguồn thật."
          />
        </Panel>
      )}
    </div>
  );
}
