import { useEffect, useState } from 'react';
import { Bot, Loader2, PlayCircle, Save, ShieldCheck, AlertTriangle } from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import { useStore } from '../lib/store';
import { saveSettings, fetchAll } from '../lib/api';
import { callProvider, PROVIDERS } from '../lib/ai';

type Run = { id: string; query: string; provider: string; model: string; status: string; duration_ms: number; result: string; created: string };

export default function Agents() {
  const { settings, setSettings } = useStore();
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);

  useEffect(() => setDraft(settings), [settings]);
  useEffect(() => { fetchAll<Run>('agent_runs', '', '-created').then((r) => setRuns(r.slice(0, 20))).catch(() => undefined); }, []);

  const cfg = PROVIDERS.find((p) => p.id === draft.provider) ?? PROVIDERS[0];

  const doSave = async () => {
    setSaving(true);
    try {
      const saved = await saveSettings(draft);
      setSettings({ ...draft, id: saved.id ?? draft.id });
      setTestMsg('Đã lưu cấu hình.');
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : 'Lưu không được');
    } finally {
      setSaving(false);
    }
  };

  const doTest = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const text = await callProvider(draft, { system: 'Bạn là trợ lý kiểm tra kết nối.', prompt: 'Trả lời đúng một từ: OK', maxTokens: 20 });
      setTestMsg(`Kết nối tốt — model trả về: “${text.trim().slice(0, 60)}”`);
    } catch (e) {
      setTestMsg(e instanceof Error ? e.message : 'Không kết nối được');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel>
        <SectionTitle
          kicker="Lớp agent"
          title="Cắm model vào để bật phần thẩm định"
          right={<span className={`chip ${settings.api_key ? 'chip-jade' : 'chip-clay'}`}>{settings.api_key ? 'đã có key' : 'chưa có key'}</span>}
        />
        <p className="text-mist-300 mb-4" style={{ fontSize: 'var(--fs-small)' }}>
          Bạn chọn provider + model, dán key của chính bạn. Key lưu ngay trong trình duyệt của bạn (localStorage), không gửi lên máy chủ — nên đừng dùng máy công cộng.
          Lớp agent dùng để: đọc ngữ cảnh thật của thửa đất (bảng giá + tin rao bán) rồi viết nhận định, chỉ ra rủi ro và việc cần kiểm tra.
          Toàn bộ phần tra cứu, tính trung vị, tính biên chênh <b className="text-mist-100">không cần key</b> vẫn chạy.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label-xs block mb-1">Provider</span>
            <select className="field" value={draft.provider} onChange={(e) => {
              const p = PROVIDERS.find((x) => x.id === e.target.value);
              setDraft({ ...draft, provider: e.target.value, model: p?.models[0] || '', base_url: p?.baseUrl || '' });
            }}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <span className="text-mist-500 block mt-1" style={{ fontSize: 'var(--fs-micro)' }}>{cfg.hint}</span>
          </label>

          <label className="block">
            <span className="label-xs block mb-1">Model</span>
            <input className="field" list="model-list" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="tên model" />
            <datalist id="model-list">
              {cfg.models.filter(Boolean).map((m) => <option key={m} value={m} />)}
            </datalist>
            <span className="text-mist-500 block mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
              Gợi ý: {cfg.models.filter(Boolean).join(' · ') || 'nhập tay'}
            </span>
          </label>

          <label className="block sm:col-span-2">
            <span className="label-xs block mb-1">API key</span>
            <input className="field" type="password" value={draft.api_key} onChange={(e) => setDraft({ ...draft, api_key: e.target.value })} placeholder="dán key vào đây" autoComplete="off" />
          </label>

          <label className="block sm:col-span-2">
            <span className="label-xs block mb-1">Base URL (bỏ trống nếu dùng mặc định)</span>
            <input className="field" value={draft.base_url} onChange={(e) => setDraft({ ...draft, base_url: e.target.value })} placeholder={cfg.baseUrl || 'https://.../v1'} />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-gold" onClick={doSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Lưu cấu hình
          </button>
          <button className="btn" onClick={doTest} disabled={testing || !draft.api_key}>
            {testing ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlayCircle className="w-4 h-4" />} Kiểm tra kết nối
          </button>
        </div>

        {testMsg && (
          <div className={`mt-3 flex gap-2 items-start ${/không|lỗi|chặn|\d{3}/i.test(testMsg) ? 'chip chip-clay' : 'chip chip-jade'} whitespace-normal text-left`}>
            {/không|lỗi|chặn|\d{3}/i.test(testMsg) ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <ShieldCheck className="w-4 h-4 shrink-0" />}
            <span>{testMsg}</span>
          </div>
        )}
      </Panel>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="panel-flat p-3.5">
          <Bot className="w-4 h-4 text-gold-400 mb-1.5" />
          <div className="text-mist-100 font-semibold" style={{ fontSize: 'var(--fs-subheading)' }}>Agent thẩm định</div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-small)' }}>Nhận bảng giá NN + tin rao bán thật, viết nhận định và chỉ ra điểm bất thường.</div>
        </div>
        <div className="panel-flat p-3.5">
          <ShieldCheck className="w-4 h-4 text-jade-400 mb-1.5" />
          <div className="text-mist-100 font-semibold" style={{ fontSize: 'var(--fs-subheading)' }}>Không tự bịa số</div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-small)' }}>Prompt khoá: chỉ dùng số liệu trong ngữ cảnh, thiếu thì nói thiếu.</div>
        </div>
        <div className="panel-flat p-3.5">
          <PlayCircle className="w-4 h-4 text-gold-400 mb-1.5" />
          <div className="text-mist-100 font-semibold" style={{ fontSize: 'var(--fs-subheading)' }}>Có nhật ký</div>
          <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-small)' }}>Mỗi lần chạy lưu provider, model, thời lượng, kết quả — so sánh được giữa các model.</div>
        </div>
      </div>

      <Panel>
        <SectionTitle kicker="Nhật ký" title="Lần chạy gần đây" right={<Stat label="Tổng" value={runs.length} />} />
        {runs.length === 0 ? (
          <Empty title="Chưa chạy lần nào" hint="Vào mục Tra cứu, chọn một vị trí rồi bấm “Chạy phân tích”." />
        ) : (
          <div className="scroller -mx-1">
            <table className="data-table">
              <thead><tr><th>Thời điểm</th><th>Truy vấn</th><th>Model</th><th>Trạng thái</th><th>Thời lượng</th></tr></thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td className="num text-mist-400 whitespace-nowrap">{new Date(r.created).toLocaleString('vi-VN')}</td>
                    <td className="text-mist-200 max-w-[260px] truncate">{r.query}</td>
                    <td className="text-mist-300 whitespace-nowrap">{r.provider} · {r.model}</td>
                    <td>{r.status === 'ok' ? <span className="chip chip-jade">ok</span> : <span className="chip chip-clay">lỗi</span>}</td>
                    <td className="num text-mist-300 whitespace-nowrap">{(r.duration_ms / 1000).toFixed(1)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
