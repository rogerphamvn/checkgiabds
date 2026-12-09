import { useEffect, useState } from 'react';
import {
  Bot, Loader2, PlayCircle, Save, ShieldCheck, AlertTriangle, Trash2, Plus,
  KeyRound, Copy, Check, Send, Sparkles, Lock, Globe, Terminal, ExternalLink,
} from 'lucide-react';
import { Panel, SectionTitle, Stat, Empty } from '../components/Panel';
import { useStore } from '../lib/store';
import { saveSettings, fetchAll } from '../lib/api';
import { PROVIDERS } from '../lib/ai';
import { authHeaders } from '../lib/session';

type Run = { id: string; query: string; provider: string; model: string; status: string; duration_ms: number; result: string; created: string };
type ServerProvider = {
  id: string; label: string; provider: string; model: string; base_url: string;
  api_key_masked: string; has_key: boolean; is_active: boolean; purpose: string; updated: string;
};
type McpToken = { id: string; label: string; prefix: string; last_used: string; created: string };
type ChatMsg = {
  id: string; question: string; answer: string; provider: string; model: string; created: string;
  citations?: { title: string; url: string; kind: string }[];
};

const QUICK_PRESETS = [
  { id: 'google_ultra', label: 'Google AI Ultra', model: 'gemini-2.5-pro', base_url: 'https://generativelanguage.googleapis.com/v1beta' },
  { id: 'claude', label: 'Anthropic Claude', model: 'claude-sonnet-4-5', base_url: 'https://api.anthropic.com/v1' },
  { id: 'codex', label: 'OpenAI / Codex', model: 'gpt-5-codex', base_url: 'https://api.openai.com/v1' },
  { id: 'openrouter', label: 'OpenRouter', model: 'perplexity/sonar-deep-research', base_url: 'https://openrouter.ai/api/v1' },
  { id: 'treg', label: 'Treg.to', model: 'claude-sonnet-4-5', base_url: 'https://treg.to/v1' },
];

const CHAT_SAMPLES = [
  'Giá đất đường Nguyễn Văn Linh TP.HCM hiện nay bao nhiêu? Tách rõ giá nhà nước và thị trường.',
  'Đất ODT khu vực Phan Thiết Mũi Né đang rao bán trung vị bao nhiêu?',
  'Tra giá đất đường Lê Lợi Đà Nẵng và biến động khu vực Hải Châu.',
  'Đất cây lâu năm CLN ở Đồng Nai hiện rao bán khoảng bao nhiêu tiền/m²?',
];

export default function Agents() {
  const { settings, setSettings } = useStore();
  const [subTab, setSubTab] = useState<'chat' | 'providers' | 'research' | 'mcp'>('chat');

  // --- Server-side Multi-Provider Hub ---
  const [providers, setProviders] = useState<ServerProvider[]>([]);
  const [form, setForm] = useState({
    label: 'Google AI Ultra',
    provider: 'google_ultra',
    model: 'gemini-2.5-pro',
    base_url: 'https://generativelanguage.googleapis.com/v1beta',
    api_key: '',
    is_active: true,
  });
  const [provBusy, setProvBusy] = useState(false);
  const [provMsg, setProvMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // --- MCP Tokens ---
  const [mcpTokens, setMcpTokens] = useState<McpToken[]>([]);
  const [mcpLabel, setMcpLabel] = useState('Claude Code / Antigravity / Codex');
  const [newRawToken, setNewRawToken] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  // --- Deep Research ---
  const [resTopic, setResTopic] = useState('Biến động giá đất 2026 & điểm nóng quy hoạch nổi bật tuần này');
  const [resProvince, setResProvince] = useState('');
  const [resBusy, setResBusy] = useState(false);
  const [resOut, setResOut] = useState<string | null>(null);
  const [resMeta, setResMeta] = useState<string>('');

  // --- Super Admin Internal Valuation Chatbot ---
  const [chatHistory, setChatHistory] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);

  // --- Runs ---
  const [runs, setRuns] = useState<Run[]>([]);

  const loadAll = () => {
    fetch('/api/admin/providers', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.items) setProviders(d.items); })
      .catch(() => {});
    fetch('/api/admin/mcp-tokens', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.items) setMcpTokens(d.items); })
      .catch(() => {});
    fetch('/api/admin/chat/history', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d?.items) setChatHistory(d.items); })
      .catch(() => {});
    fetchAll<Run>('agent_runs', '', '-created').then((r) => setRuns(r.slice(0, 15))).catch(() => {});
  };

  useEffect(() => { loadAll(); }, []);

  const cfg = PROVIDERS.find((p) => p.id === form.provider) ?? PROVIDERS[0];
  const activeServerProv = providers.find((p) => p.is_active) || providers[0];

  const doSaveProvider = async () => {
    if (!form.api_key.trim()) {
      setProvMsg({ ok: false, text: 'Vui lòng dán API key / token trước khi lưu.' });
      return;
    }
    setProvBusy(true);
    setProvMsg(null);
    try {
      const r = await fetch('/api/admin/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(form),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setProviders(d.items || []);
      // Đồng bộ luôn localStorage cho phần thẩm định trực tiếp nếu là Google/OpenRouter/Treg
      if (['google_ultra', 'gemini', 'openrouter', 'treg', 'perplexity', 'openai', 'codex', 'custom'].includes(form.provider)) {
        const nextLocal = { ...settings, provider: form.provider, model: form.model, api_key: form.api_key, base_url: form.base_url };
        saveSettings(nextLocal).then((s) => setSettings({ ...nextLocal, id: s.id ?? nextLocal.id })).catch(() => {});
      }
      setForm({ ...form, api_key: '' });
      setProvMsg({ ok: true, text: `Đã lưu tài khoản ${form.label} vào kho bảo mật Super Admin (key được ẩn hoàn toàn khỏi user thường).` });
    } catch (e) {
      setProvMsg({ ok: false, text: e instanceof Error ? e.message : 'Lưu thất bại.' });
    } finally {
      setProvBusy(false);
    }
  };

  const doTestProvider = async (id?: string) => {
    setProvBusy(true);
    setProvMsg(null);
    try {
      const r = await fetch('/api/admin/providers/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(id ? { id } : { provider: form.provider, model: form.model, base_url: form.base_url, api_key: form.api_key }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setProvMsg({ ok: true, text: `Kết nối tốt (${(d.duration_ms / 1000).toFixed(1)}s) — model trả lời: “${d.reply}”` });
    } catch (e) {
      setProvMsg({ ok: false, text: e instanceof Error ? e.message : 'Kiểm tra kết nối thất bại.' });
    } finally {
      setProvBusy(false);
    }
  };

  const doActivate = async (id: string) => {
    const r = await fetch(`/api/admin/providers/${id}/activate`, { method: 'POST', headers: authHeaders() });
    if (r.ok) setProviders((await r.json()).items || []);
  };

  const doDeleteProv = async (id: string) => {
    const r = await fetch(`/api/admin/providers/${id}`, { method: 'DELETE', headers: authHeaders() });
    if (r.ok) setProviders((await r.json()).items || []);
  };

  const doCreateMcpToken = async () => {
    const r = await fetch('/api/admin/mcp-tokens', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ label: mcpLabel }),
    });
    if (r.ok) {
      const d = await r.json();
      setNewRawToken(d.token);
      loadAll();
    }
  };

  const doDeleteMcpToken = async (id: string) => {
    const r = await fetch(`/api/admin/mcp-tokens/${id}`, { method: 'DELETE', headers: authHeaders() });
    if (r.ok) setMcpTokens((await r.json()).items || []);
  };

  const doRunResearch = async () => {
    setResBusy(true);
    setResOut(null);
    setResMeta('');
    try {
      const r = await fetch('/api/admin/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ topic: resTopic, province: resProvince }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setResOut(d.report || d.summary || 'Đã hoàn tất.');
      setResMeta(
        d.mode === 'ai-deep-research'
          ? `${d.provider} · ${d.model} · ${(d.duration_ms / 1000).toFixed(1)}s · Tin nóng mới +${d.news_inserted} (tổng ${d.news_total})`
          : `Chế độ RSS · Tin nóng mới +${d.news_inserted} (tổng ${d.news_total})`,
      );
      loadAll();
    } catch (e) {
      setResOut(`Lỗi: ${e instanceof Error ? e.message : 'Không chạy được research.'}`);
    } finally {
      setResBusy(false);
    }
  };

  const doSendChat = async (qOverride?: string) => {
    const q = (qOverride ?? chatInput).trim();
    if (!q || chatBusy) return;
    setChatBusy(true);
    setChatInput('');
    try {
      const r = await fetch('/api/admin/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ question: q }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setChatHistory((prev) => [
        ...prev,
        {
          id: `tmp-${Date.now()}`,
          question: q,
          answer: d.answer,
          provider: d.provider || 'internal-rag',
          model: d.model || 'd1-direct',
          created: new Date().toISOString(),
          citations: d.citations || [],
        },
      ]);
    } catch (e) {
      setChatHistory((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          question: q,
          answer: `Lỗi: ${e instanceof Error ? e.message : 'Không gửi được câu hỏi.'}`,
          provider: 'error',
          model: '',
          created: new Date().toISOString(),
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const copyText = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const mcpOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://checkgiabds.checkgiabds-worker.workers.dev';
  const mcpConfigJson = JSON.stringify(
    {
      mcpServers: {
        'checkgiabds-valuation': {
          url: `${mcpOrigin}/api/mcp`,
          headers: {
            Authorization: `Bearer ${newRawToken || 'MCP_TOKEN_CUA_BAN'}`,
          },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-4">
      {/* Thanh chuyển 4 phân hệ Super Admin AI */}
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label-xs text-gold-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Trung tâm AI &amp; MCP · Chỉ Super Admin
            </div>
            <h1 className="font-display font-extrabold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-h2)' }}>
              AI Agent · Chatbot Nội Bộ · MCP Server
            </h1>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <span className={`chip ${activeServerProv ? 'chip-jade' : 'chip-gold'}`}>
              {activeServerProv ? `Active: ${activeServerProv.label}` : 'Chế độ RAG D1 trực tiếp'}
            </span>
            <span className="chip">
              <Lock className="w-3 h-3 text-gold-400" /> Anti-Leak 3 lớp
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setSubTab('chat')} className={`btn ${subTab === 'chat' ? 'btn-gold' : 'btn-ghost'} !min-h-[38px] py-1.5 px-3.5`}>
            <Sparkles className="w-4 h-4" /> Chatbot định giá (Super Admin)
          </button>
          <button type="button" onClick={() => setSubTab('providers')} className={`btn ${subTab === 'providers' ? 'btn-gold' : 'btn-ghost'} !min-h-[38px] py-1.5 px-3.5`}>
            <KeyRound className="w-4 h-4" /> Tài khoản AI ({providers.length})
          </button>
          <button type="button" onClick={() => setSubTab('research')} className={`btn ${subTab === 'research' ? 'btn-gold' : 'btn-ghost'} !min-h-[38px] py-1.5 px-3.5`}>
            <Globe className="w-4 h-4" /> Research sâu &amp; Tin BĐS
          </button>
          <button type="button" onClick={() => setSubTab('mcp')} className={`btn ${subTab === 'mcp' ? 'btn-gold' : 'btn-ghost'} !min-h-[38px] py-1.5 px-3.5`}>
            <Terminal className="w-4 h-4" /> MCP Coding Agent ({mcpTokens.length})
          </button>
        </div>
      </Panel>

      {/* ============================================================ TAB 1: CHATBOT ĐỊNH GIÁ NỘI BỘ */}
      {subTab === 'chat' && (
        <Panel>
          <SectionTitle
            kicker="Truy xuất trực tiếp 155k+ bảng giá NN · 28.5k+ tin rao · Tin nóng hôm nay"
            title="Chatbot tra giá đất nội bộ (Chỉ Super Admin)"
            right={<span className="chip chip-jade"><Lock className="w-3 h-3" /> Khoá chống rò rỉ dữ liệu &amp; API</span>}
          />
          <p className="text-mist-300 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
            Hỏi trực tiếp bằng tiếng Việt tự nhiên. Agent tự tra bảng giá nhà nước + giá thị trường (trung vị, P25–P75) mới nhất trong kho nội bộ để trả lời.
            <span className="text-gold-400"> Hệ thống khoá chặt 3 lớp: nghiêm cấm tiết lộ API key, tài khoản, mật khẩu, token hay cấu trúc kỹ thuật nội bộ.</span>
          </p>

          <div className="flex flex-wrap gap-1.5 mb-3">
            {CHAT_SAMPLES.map((s) => (
              <button key={s} type="button" className="chip text-left" onClick={() => doSendChat(s)}>
                <Bot className="w-3 h-3 text-gold-400 shrink-0" /> <span className="truncate max-w-[320px]">{s}</span>
              </button>
            ))}
          </div>

          <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1 mb-3">
            {chatHistory.length === 0 ? (
              <Empty title="Chưa có hội thoại nào" hint="Gõ câu hỏi định giá đất hoặc bấm một gợi ý phía trên — chạy được ngay cả khi chưa gắn API key LLM." />
            ) : (
              chatHistory.map((m) => (
                <div key={m.id} className="space-y-2">
                  <div className="ml-auto max-w-[85%] rounded-2xl px-3.5 py-2.5 bg-gold-500/15 border border-gold-500/30 text-mist-50" style={{ fontSize: 'var(--fs-small)' }}>
                    {m.question}
                  </div>
                  <div className="mr-auto max-w-[94%] panel-flat p-3.5 space-y-2">
                    <div className="flex items-center gap-2 text-mist-400" style={{ fontSize: '11px' }}>
                      <Bot className="w-3.5 h-3.5 text-jade-400" />
                      <span className="font-semibold text-jade-400">Trợ lý Định Giá Đất</span>
                      <span>·</span>
                      <span className="font-mono">{m.provider}{m.model ? ` / ${m.model}` : ''}</span>
                    </div>
                    <div className="text-mist-100 whitespace-pre-wrap leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
                      {m.answer}
                    </div>
                    {m.citations && m.citations.length > 0 && (
                      <div className="pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                        {m.citations.map((c, idx) => (
                          <a key={idx} href={c.url} target="_blank" rel="noreferrer" className="chip !py-0.5 !px-2 hover:border-gold-500/40" style={{ fontSize: '11px' }}>
                            <ExternalLink className="w-3 h-3 text-gold-400" /> {c.title}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            className="flex gap-2"
            onSubmit={(e) => { e.preventDefault(); doSendChat(); }}
          >
            <input
              className="field flex-1"
              placeholder="Hỏi giá đất bất kỳ (VD: Giá đất đường Nguyễn Hữu Thọ Nhà Bè? Đất ODT Mũi Né bao nhiêu?)…"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={chatBusy}
            />
            <button type="submit" className="btn btn-gold px-5" disabled={chatBusy || !chatInput.trim()}>
              {chatBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Gửi
            </button>
          </form>
        </Panel>
      )}

      {/* ============================================================ TAB 2: ĐA TÀI KHOẢN AI */}
      {subTab === 'providers' && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle
              kicker="Thêm tài khoản AI cho Super Admin"
              title="Kết nối Google AI Ultra · Claude · Codex · OpenRouter · Treg.to"
            />
            <div className="flex flex-wrap gap-1.5 mb-4">
              {QUICK_PRESETS.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => setForm({ ...form, label: pr.label, provider: pr.id, model: pr.model, base_url: pr.base_url })}
                  className={`chip ${form.provider === pr.id ? 'chip-gold' : ''}`}
                >
                  <Plus className="w-3 h-3" /> {pr.label}
                </button>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label-xs block mb-1">Tên gợi nhớ tài khoản</span>
                <input className="field" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="VD: Google Ultra Chính / Claude Sonnet / Treg Research" />
              </label>

              <label className="block">
                <span className="label-xs block mb-1">Nhà cung cấp / Gateway</span>
                <select
                  className="field"
                  value={form.provider}
                  onChange={(e) => {
                    const p = PROVIDERS.find((x) => x.id === e.target.value);
                    setForm({ ...form, provider: e.target.value, label: p?.name || form.label, model: p?.models[0] || '', base_url: p?.baseUrl || '' });
                  }}
                >
                  {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <span className="text-mist-500 block mt-1" style={{ fontSize: 'var(--fs-micro)' }}>{cfg.hint}</span>
              </label>

              <label className="block">
                <span className="label-xs block mb-1">Model</span>
                <input className="field" list="srv-model-list" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
                <datalist id="srv-model-list">
                  {cfg.models.filter(Boolean).map((m) => <option key={m} value={m} />)}
                </datalist>
                <span className="text-mist-500 block mt-1" style={{ fontSize: 'var(--fs-micro)' }}>Gợi ý: {cfg.models.filter(Boolean).join(' · ') || 'nhập tay'}</span>
              </label>

              <label className="block">
                <span className="label-xs block mb-1">Base URL (OpenRouter / https://treg.to/v1 / tuỳ chỉnh)</span>
                <input className="field" value={form.base_url} onChange={(e) => setForm({ ...form, base_url: e.target.value })} placeholder="https://treg.to/v1 hoặc https://openrouter.ai/api/v1" />
              </label>

              <label className="block sm:col-span-2">
                <span className="label-xs block mb-1">API Key / Access Token (lưu bảo mật server-side cho Super Admin, không bao giờ gửi ra user)</span>
                <input className="field" type="password" value={form.api_key} onChange={(e) => setForm({ ...form, api_key: e.target.value })} placeholder="Dán API key của Google Ultra / Claude / Codex / OpenRouter / Treg.to…" autoComplete="off" />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" className="btn btn-gold" onClick={doSaveProvider} disabled={provBusy}>
                {provBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Lưu &amp; kích hoạt
              </button>
              <button type="button" className="btn" onClick={() => doTestProvider()} disabled={provBusy || !form.api_key.trim()}>
                <PlayCircle className="w-4 h-4" /> Kiểm tra kết nối
              </button>
            </div>

            {provMsg && (
              <div className={`mt-3 chip ${provMsg.ok ? 'chip-jade' : 'chip-clay'} whitespace-normal text-left`}>
                {provMsg.ok ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{provMsg.text}</span>
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle kicker="Danh sách đã kết nối" title="Các tài khoản AI đang quản lý" right={<Stat label="Tổng" value={providers.length} />} />
            {providers.length === 0 ? (
              <Empty title="Chưa thêm tài khoản AI nào" hint="Chọn nhanh preset Google AI Ultra, Claude, Codex, OpenRouter hoặc Treg.to ở trên để thêm." />
            ) : (
              <div className="space-y-2">
                {providers.map((p) => (
                  <div key={p.id} className="panel-flat p-3 flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-mist-100">{p.label}</span>
                        {p.is_active && <span className="chip chip-jade !py-0.5 !px-2" style={{ fontSize: '10px' }}>Đang dùng mặc định</span>}
                      </div>
                      <div className="text-mist-400 font-mono mt-0.5 truncate" style={{ fontSize: '11px' }}>
                        {p.provider} · {p.model} · {p.api_key_masked} {p.base_url ? `· ${p.base_url}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!p.is_active && (
                        <button type="button" className="chip chip-gold" onClick={() => doActivate(p.id)}>Đặt mặc định</button>
                      )}
                      <button type="button" className="chip" onClick={() => doTestProvider(p.id)} disabled={provBusy}>Test</button>
                      <button type="button" className="chip chip-clay" onClick={() => doDeleteProv(p.id)} title="Xoá tài khoản này">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {/* ============================================================ TAB 3: DEEP RESEARCH & TIN NÓNG */}
      {subTab === 'research' && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle
              kicker="Agent chạy ngầm trên Worker"
              title="Nghiên cứu chuyên sâu thị trường & cập nhật Tin nóng BĐS"
            />
            <p className="text-mist-300 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
              Mỗi ngày lúc <b>09:00 sáng VN</b>, Cloudflare Cron tự động cào tin mới từ 5 đầu báo chính thống vào trang <b>Tin nóng BĐS</b>. Anh cũng có thể kích hoạt Agent nghiên cứu sâu ngay tại đây bằng tài khoản OpenRouter / Treg.to / Google Ultra / Claude / Codex đang bật.
            </p>
            <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
              <input
                className="field"
                value={resTopic}
                onChange={(e) => setResTopic(e.target.value)}
                placeholder="Nhập chủ đề research sâu (VD: Biến động giá đất Nhơn Trạch, bảng giá đất mới TP.HCM 2026…)"
              />
              <input
                className="field"
                value={resProvince}
                onChange={(e) => setResProvince(e.target.value)}
                placeholder="Tỉnh trọng tâm (tuỳ chọn)"
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-gold" onClick={doRunResearch} disabled={resBusy}>
                {resBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                {resBusy ? 'Agent đang research & cào tin…' : 'Chạy Deep Research & Cào tin nóng ngay'}
              </button>
            </div>
            {resMeta && <div className="mt-3 chip chip-jade">{resMeta}</div>}
            {resOut && (
              <div className="mt-3 panel-flat p-4 text-mist-100 whitespace-pre-wrap leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
                {resOut}
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle kicker="Nhật ký" title="Lần chạy Agent gần đây" right={<Stat label="Tổng" value={runs.length} />} />
            {runs.length === 0 ? (
              <Empty title="Chưa có nhật ký chạy" hint="Chạy Deep Research hoặc thẩm định trong mục Tra cứu để ghi log." />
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
      )}

      {/* ============================================================ TAB 4: MCP SERVER CHO CODING AGENT */}
      {subTab === 'mcp' && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle
              kicker="Model Context Protocol · JSON-RPC 2.0"
              title="Cổng MCP cho Coding Agent (Claude Code · Codex · Antigravity · Cursor)"
              right={<span className="chip chip-jade">Endpoint: /api/mcp</span>}
            />
            <p className="text-mist-300 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
              Tạo Bearer MCP Token riêng để các coding agent bên ngoài kết nối thẳng vào kho <b>155.000+ bảng giá đất nhà nước</b>, <b>28.500+ tin thị trường</b>, <b>biến động Rada 5 ngày</b> và <b>Tin nóng BĐS</b> qua chuẩn MCP mà không cần cấp mật khẩu quản trị. Token chỉ lưu dạng băm SHA-256 trên server và có thể thu hồi bất cứ lúc nào.
            </p>

            <div className="flex flex-wrap gap-2 mb-3">
              <input className="field flex-1 min-w-[220px]" value={mcpLabel} onChange={(e) => setMcpLabel(e.target.value)} placeholder="Tên agent kết nối (VD: Claude Code máy công ty)" />
              <button type="button" className="btn btn-gold" onClick={doCreateMcpToken}>
                <Plus className="w-4 h-4" /> Tạo MCP Token mới
              </button>
            </div>

            {newRawToken && (
              <div className="panel-flat p-3.5 border border-gold-500/40 mb-4 space-y-2">
                <div className="text-gold-400 font-semibold" style={{ fontSize: 'var(--fs-small)' }}>
                  MCP Token vừa tạo (chỉ hiển thị 1 lần duy nhất — hãy copy ngay):
                </div>
                <div className="flex items-center gap-2">
                  <code className="flex-1 bg-black/40 px-3 py-2 rounded-lg text-jade-400 font-mono text-xs break-all">{newRawToken}</code>
                  <button type="button" className="btn btn-ghost" onClick={() => copyText('raw', newRawToken)}>
                    {copiedKey === 'raw' ? <Check className="w-4 h-4 text-jade-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            <div className="mb-4">
              <div className="flex items-center justify-between mb-1.5">
                <span className="label-xs">Cấu hình JSON copy-paste cho Claude Code / Cursor / Codex / Antigravity</span>
                <button type="button" className="chip chip-gold" onClick={() => copyText('cfg', mcpConfigJson)}>
                  {copiedKey === 'cfg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === 'cfg' ? 'Đã copy' : 'Copy JSON'}
                </button>
              </div>
              <pre className="bg-black/50 border border-white/10 rounded-xl p-3 text-xs font-mono text-mist-200 overflow-x-auto">{mcpConfigJson}</pre>
            </div>

            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 mb-4">
              {[
                ['lookup_land_price', 'Tra bảng giá đất NN (155k+ dòng)'],
                ['lookup_market_price', 'Tra trung vị & P25-P75 thị trường (28.5k+ tin)'],
                ['get_price_trend', 'Lịch sử biến động Rada 5 ngày'],
                ['search_real_estate_news', 'Tra tin nóng BĐS cập nhật mỗi ngày'],
                ['get_dataset_summary', 'Thống kê tổng quan kho dữ liệu'],
              ].map(([name, desc]) => (
                <div key={name} className="panel-flat p-2.5">
                  <div className="font-mono text-gold-400 text-xs">{name}</div>
                  <div className="text-mist-400 mt-0.5" style={{ fontSize: '11px' }}>{desc}</div>
                </div>
              ))}
            </div>

            <SectionTitle kicker="Token đang hoạt động" title="Danh sách MCP Token" />
            {mcpTokens.length === 0 ? (
              <Empty title="Chưa có MCP Token" hint="Bấm “Tạo MCP Token mới” ở trên để cấp quyền kết nối cho coding agent." />
            ) : (
              <div className="space-y-1.5">
                {mcpTokens.map((t) => (
                  <div key={t.id} className="panel-flat p-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-mist-100 font-medium" style={{ fontSize: 'var(--fs-small)' }}>{t.label}</div>
                      <div className="text-mist-400 font-mono" style={{ fontSize: '11px' }}>
                        {t.prefix} · tạo {t.created.slice(0, 10)}{t.last_used ? ` · dùng gần nhất ${t.last_used.slice(0, 16)}` : ''}
                      </div>
                    </div>
                    <button type="button" className="chip chip-clay" onClick={() => doDeleteMcpToken(t.id)} title="Thu hồi token">
                      <Trash2 className="w-3.5 h-3.5" /> Thu hồi
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
