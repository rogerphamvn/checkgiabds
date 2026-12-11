import { useEffect, useState } from 'react';
import {
  Loader2, ShieldCheck, AlertTriangle, Trash2, Plus,
  KeyRound, Copy, Check, Sparkles, Lock, Globe, Terminal, ExternalLink,
  MessageCircle, ChevronDown, ChevronUp, LogIn,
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

type ProviderCard = {
  id: string;
  label: string;
  badge: string;
  desc: string;
  model: string;
  base_url: string;
  oauthPkce?: boolean;
  keyPortalUrl: string;
  keyPortalText: string;
};

const SIMPLE_PROVIDERS: ProviderCard[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter (Khuyên dùng · Login Gmail 1 chạm)',
    badge: 'OAuth Gmail 1 chạm',
    desc: 'Bấm 1 nút đăng nhập bằng tài khoản Gmail → dùng chung cả Claude, Google Gemini, OpenAI Codex/GPT & Perplexity Deep Research.',
    model: 'perplexity/sonar-deep-research',
    base_url: 'https://openrouter.ai/api/v1',
    oauthPkce: true,
    keyPortalUrl: 'https://openrouter.ai/keys',
    keyPortalText: 'Mở OpenRouter bằng Gmail',
  },
  {
    id: 'google_ultra',
    label: 'Google AI Ultra / Gemini',
    badge: 'Google Search',
    desc: 'Đăng nhập Gmail trên Google AI Studio để lấy 1 key duy nhất (hỗ trợ Gemini 2.5 Pro + Google Search).',
    model: 'gemini-2.5-pro',
    base_url: 'https://generativelanguage.googleapis.com/v1beta',
    keyPortalUrl: 'https://aistudio.google.com/apikey',
    keyPortalText: 'Đăng nhập Gmail lấy key Google AI',
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    badge: 'Phân tích sâu',
    desc: 'Đăng nhập Gmail tại Anthropic Console để cấp key cho Claude Sonnet / Opus.',
    model: 'claude-sonnet-4-5',
    base_url: 'https://api.anthropic.com/v1',
    keyPortalUrl: 'https://console.anthropic.com/settings/keys',
    keyPortalText: 'Đăng nhập Gmail lấy key Claude',
  },
  {
    id: 'codex',
    label: 'OpenAI / Codex',
    badge: 'GPT-5 / Codex',
    desc: 'Đăng nhập Gmail tại OpenAI Platform để cấp key cho GPT-5 / Codex.',
    model: 'gpt-5-codex',
    base_url: 'https://api.openai.com/v1',
    keyPortalUrl: 'https://platform.openai.com/api-keys',
    keyPortalText: 'Đăng nhập Gmail lấy key OpenAI',
  },
  {
    id: 'treg',
    label: 'Treg.to Gateway',
    badge: 'treg.to/v1',
    desc: 'Đăng nhập Treg.to và dán API key để dùng endpoint https://treg.to/v1 cho research chuyên sâu.',
    model: 'claude-sonnet-4-5',
    base_url: 'https://treg.to/v1',
    keyPortalUrl: 'https://treg.to',
    keyPortalText: 'Mở trang đăng nhập Treg.to',
  },
];

// PKCE helper cho OpenRouter 1-click Gmail OAuth
async function startOpenRouterGmailLogin() {
  const arr = crypto.getRandomValues(new Uint8Array(32));
  const verifier = btoa(String.fromCharCode(...arr)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  sessionStorage.setItem('dgd_or_pkce_verifier', verifier);
  const callback = `${window.location.origin}/#agents`;
  const url = `https://openrouter.ai/auth?callback_url=${encodeURIComponent(callback)}&code_challenge=${encodeURIComponent(challenge)}&code_challenge_method=S256`;
  window.location.href = url;
}

export default function Agents() {
  const { settings, setSettings } = useStore();
  const [subTab, setSubTab] = useState<'providers' | 'research' | 'mcp'>('providers');

  // --- Server-side Multi-Provider Hub (đơn giản 2 bước) ---
  const [providers, setProviders] = useState<ServerProvider[]>([]);
  const [selectedId, setSelectedId] = useState<string>('openrouter');
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [customModel, setCustomModel] = useState('perplexity/sonar-deep-research');
  const [customBaseUrl, setCustomBaseUrl] = useState('https://openrouter.ai/api/v1');
  const [customLabel, setCustomLabel] = useState('OpenRouter (Gmail)');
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
    fetchAll<Run>('agent_runs', '', '-created').then((r) => setRuns(r.slice(0, 15))).catch(() => {});
  };

  useEffect(() => { loadAll(); }, []);

  // Tự động hoàn tất OpenRouter OAuth PKCE khi vừa đăng nhập bằng Gmail quay về (?code=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const verifier = sessionStorage.getItem('dgd_or_pkce_verifier');
    if (!code || !verifier) return;
    sessionStorage.removeItem('dgd_or_pkce_verifier');
    // Xoá ?code trên URL cho sạch
    window.history.replaceState(null, '', `${window.location.pathname}#agents`);
    setProvBusy(true);
    setProvMsg({ ok: true, text: 'Đang hoàn tất kết nối Gmail qua OpenRouter…' });
    fetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`OpenRouter HTTP ${r.status}`))))
      .then(async (d: { key?: string }) => {
        if (!d.key) throw new Error('OpenRouter không trả về key.');
        const r = await fetch('/api/admin/providers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          body: JSON.stringify({
            label: 'OpenRouter (Gmail OAuth)',
            provider: 'openrouter',
            model: 'perplexity/sonar-deep-research',
            base_url: 'https://openrouter.ai/api/v1',
            api_key: d.key,
            is_active: true,
          }),
        });
        const saved = await r.json();
        if (!r.ok) throw new Error(saved.message || `HTTP ${r.status}`);
        setProviders(saved.items || []);
        const nextLocal = { ...settings, provider: 'openrouter', model: 'perplexity/sonar-deep-research', api_key: d.key, base_url: 'https://openrouter.ai/api/v1' };
        saveSettings(nextLocal).then((s) => setSettings({ ...nextLocal, id: s.id ?? nextLocal.id })).catch(() => {});
        setProvMsg({ ok: true, text: 'Đã đăng nhập Gmail qua OpenRouter thành công và tự kích hoạt cho Live Chat + Deep Research!' });
      })
      .catch((e) => setProvMsg({ ok: false, text: e instanceof Error ? e.message : 'Kết nối OpenRouter thất bại.' }))
      .finally(() => setProvBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const currentCard = SIMPLE_PROVIDERS.find((p) => p.id === selectedId) ?? SIMPLE_PROVIDERS[0];
  const cfg = PROVIDERS.find((p) => p.id === selectedId) ?? PROVIDERS[0];
  const activeServerProv = providers.find((p) => p.is_active) || providers[0];

  const selectCard = (c: ProviderCard) => {
    setSelectedId(c.id);
    setCustomLabel(c.label.split(' (')[0]);
    setCustomModel(c.model);
    setCustomBaseUrl(c.base_url);
    setProvMsg(null);
  };

  const doSaveProvider = async () => {
    if (!apiKeyInput.trim()) {
      setProvMsg({ ok: false, text: 'Vui lòng dán API key vào ô bên trên rồi bấm Kết nối.' });
      return;
    }
    setProvBusy(true);
    setProvMsg(null);
    try {
      const payload = {
        label: customLabel.trim() || currentCard.label.split(' (')[0],
        provider: selectedId,
        model: customModel.trim() || currentCard.model,
        base_url: customBaseUrl.trim() || currentCard.base_url,
        api_key: apiKeyInput.trim(),
        is_active: true,
      };
      const r = await fetch('/api/admin/providers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify(payload),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setProviders(d.items || []);
      if (['google_ultra', 'gemini', 'openrouter', 'treg', 'perplexity', 'openai', 'codex', 'custom'].includes(selectedId)) {
        const nextLocal = { ...settings, provider: selectedId, model: payload.model, api_key: payload.api_key, base_url: payload.base_url };
        saveSettings(nextLocal).then((s) => setSettings({ ...nextLocal, id: s.id ?? nextLocal.id })).catch(() => {});
      }
      setApiKeyInput('');
      setProvMsg({ ok: true, text: `Đã kết nối ${payload.label} (${payload.model}) và kích hoạt mặc định cho Live Chat & Deep Research.` });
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
        body: JSON.stringify(id ? { id } : { provider: selectedId, model: customModel, base_url: customBaseUrl, api_key: apiKeyInput }),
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
          headers: { Authorization: `Bearer ${newRawToken || 'MCP_TOKEN_CUA_BAN'}` },
        },
      },
    },
    null,
    2,
  );

  return (
    <div className="space-y-4">
      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="label-xs text-gold-400 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" /> Trung tâm AI &amp; MCP · Chỉ Super Admin
            </div>
            <h1 className="font-display font-extrabold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-h2)' }}>
              Kết nối AI · Research Sâu · MCP Server
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`chip ${activeServerProv ? 'chip-jade' : 'chip-gold'}`}>
              {activeServerProv ? `Active: ${activeServerProv.label}` : 'RAG D1 trực tiếp'}
            </span>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('dgd:open-live-chat'))}
              className="btn btn-gold !min-h-[36px] py-1.5 px-3.5"
              style={{ fontSize: 'var(--fs-micro)' }}
            >
              <MessageCircle className="w-4 h-4" /> Mở Live Chat Định Giá
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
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

      {/* ============================================================ TAB 1: KẾT NỐI ĐƠN GIẢN 2 BƯỚC */}
      {subTab === 'providers' && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle
              kicker="Bước 1 · Chọn nhà cung cấp → Bước 2 · Đăng nhập Gmail kết nối"
              title="Kết nối tài khoản AI đơn giản"
              right={<span className="chip chip-jade"><Lock className="w-3 h-3" /> Chỉ Super Admin</span>}
            />

            {/* Bước 1: 5 thẻ chọn nhà cung cấp trực quan */}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 mb-4">
              {SIMPLE_PROVIDERS.map((c) => {
                const active = selectedId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectCard(c)}
                    className={`text-left p-3.5 rounded-2xl border transition ${
                      active
                        ? 'bg-gold-500/12 border-gold-400/60 shadow-lg'
                        : 'bg-white/[0.025] border-white/[0.08] hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-semibold text-mist-50 text-sm">{c.label.split(' (')[0]}</span>
                      <span className={`chip !py-0.5 !px-2 ${c.oauthPkce ? 'chip-jade' : active ? 'chip-gold' : ''}`} style={{ fontSize: '10px' }}>
                        {c.badge}
                      </span>
                    </div>
                    <p className="text-mist-400 leading-relaxed" style={{ fontSize: '11.5px' }}>{c.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Bước 2: Hành động kết nối gọn gàng */}
            <div className="panel-flat p-4 space-y-3 border border-gold-500/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-mist-100 font-semibold text-sm flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-gold-400" /> Kết nối {currentCard.label.split(' (')[0]}
                  </div>
                  <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                    Model mặc định: <span className="font-mono text-gold-400">{customModel}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="chip"
                  style={{ fontSize: '11px' }}
                >
                  {showAdvanced ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                  Tuỳ chỉnh model / URL
                </button>
              </div>

              {/* Nếu là OpenRouter: NÚT LOGIN GMAIL 1 CHẠM THẬT (OAuth PKCE) */}
              {currentCard.oauthPkce ? (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={startOpenRouterGmailLogin}
                    disabled={provBusy}
                    className="btn btn-gold w-full sm:w-auto px-5 py-2.5"
                  >
                    <LogIn className="w-4 h-4" /> Đăng nhập bằng Gmail (OpenRouter 1 chạm — không cần copy key)
                  </button>
                  <div className="text-mist-400" style={{ fontSize: '11.5px' }}>
                    Sau khi bấm, chọn <b>Continue with Google (Gmail)</b> trên OpenRouter — hệ thống tự cấp key an toàn và quay về đây kích hoạt luôn cho Claude, Gemini, Codex/GPT và Perplexity.
                  </div>
                  <div className="flex items-center gap-2 text-mist-500 text-xs pt-1">
                    <span className="flex-1 h-px bg-white/10" />
                    <span>hoặc nếu đã có sẵn key OpenRouter</span>
                    <span className="flex-1 h-px bg-white/10" />
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={currentCard.keyPortalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-gold px-4 py-2"
                    >
                      <LogIn className="w-4 h-4" /> {currentCard.keyPortalText} <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <span className="text-mist-400" style={{ fontSize: '11.5px' }}>
                      (Đăng nhập bằng Gmail ở tab vừa mở → bấm Create API key → dán 1 lần vào ô dưới)
                    </span>
                  </div>
                  <div className="text-mist-500" style={{ fontSize: '11px' }}>
                    Lưu ý kỹ thuật: Google AI Ultra / Claude / OpenAI không mở OAuth dùng trực tiếp gói chat cá nhân cho web bên thứ 3 nên cần dán 1 API key từ Console. Nếu anh muốn <b>đăng nhập Gmail 1 chạm không cần copy key</b>, chọn thẻ <b>OpenRouter</b> bên trên!
                  </div>
                </div>
              )}

              {/* 1 ô dán key duy nhất */}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  className="field flex-1"
                  type="password"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  placeholder={`Dán API key của ${currentCard.label.split(' (')[0]} vào đây…`}
                  autoComplete="off"
                />
                <button type="button" className="btn btn-gold px-5 shrink-0" onClick={doSaveProvider} disabled={provBusy || !apiKeyInput.trim()}>
                  {provBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />} Kết nối ngay
                </button>
              </div>

              {/* Tuỳ chỉnh nâng cao (ẩn mặc định cho gọn) */}
              {showAdvanced && (
                <div className="grid gap-2.5 sm:grid-cols-3 pt-2 border-t border-white/[0.08]">
                  <label className="block">
                    <span className="label-xs block mb-1">Tên gợi nhớ</span>
                    <input className="field" value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} />
                  </label>
                  <label className="block">
                    <span className="label-xs block mb-1">Model</span>
                    <input className="field" list="adv-models" value={customModel} onChange={(e) => setCustomModel(e.target.value)} />
                    <datalist id="adv-models">
                      {cfg.models.filter(Boolean).map((m) => <option key={m} value={m} />)}
                    </datalist>
                  </label>
                  <label className="block">
                    <span className="label-xs block mb-1">Base URL</span>
                    <input className="field" value={customBaseUrl} onChange={(e) => setCustomBaseUrl(e.target.value)} />
                  </label>
                </div>
              )}

              {provMsg && (
                <div className={`chip ${provMsg.ok ? 'chip-jade' : 'chip-clay'} whitespace-normal text-left`}>
                  {provMsg.ok ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{provMsg.text}</span>
                </div>
              )}
            </div>
          </Panel>

          <Panel>
            <SectionTitle kicker="Đã kết nối" title="Các tài khoản AI đang lưu bảo mật" right={<Stat label="Tổng" value={providers.length} />} />
            {providers.length === 0 ? (
              <Empty title="Chưa kết nối tài khoản AI ngoài" hint="Live Chat Định Giá vẫn chạy ngay bằng kho dữ liệu D1 nội bộ (157k bảng giá + 33k tin). Chọn OpenRouter ở trên để đăng nhập Gmail 1 chạm." />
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
                        {p.provider} · {p.model} · {p.api_key_masked}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!p.is_active && <button type="button" className="chip chip-gold" onClick={() => doActivate(p.id)}>Đặt mặc định</button>}
                      <button type="button" className="chip" onClick={() => doTestProvider(p.id)} disabled={provBusy}>Kiểm tra</button>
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

      {/* ============================================================ TAB 2: DEEP RESEARCH & TIN NÓNG */}
      {subTab === 'research' && (
        <div className="space-y-4">
          <Panel>
            <SectionTitle kicker="Agent chạy ngầm trên Cloudflare Worker" title="Nghiên cứu chuyên sâu & Cào Tin nóng BĐS" />
            <p className="text-mist-300 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
              Mỗi ngày lúc <b>09:00 sáng VN</b>, Worker tự cào tin mới từ 5 báo chính thống vào trang <b>Tin nóng BĐS</b>. Anh có thể bấm nút bên dưới để chạy research sâu ngay bằng tài khoản AI đang bật.
            </p>
            <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
              <input className="field" value={resTopic} onChange={(e) => setResTopic(e.target.value)} placeholder="Chủ đề research sâu…" />
              <input className="field" value={resProvince} onChange={(e) => setResProvince(e.target.value)} placeholder="Tỉnh trọng tâm (tuỳ chọn)" />
            </div>
            <div className="mt-3">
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

      {/* ============================================================ TAB 3: MCP SERVER */}
      {subTab === 'mcp' && (
        <Panel>
          <SectionTitle
            kicker="Model Context Protocol · JSON-RPC 2.0"
            title="Cổng MCP cho Coding Agent (Claude Code · Codex · Antigravity · Cursor)"
            right={<span className="chip chip-jade">Endpoint: /api/mcp</span>}
          />
          <p className="text-mist-300 mb-3" style={{ fontSize: 'var(--fs-small)' }}>
            Tạo Bearer MCP Token riêng để các coding agent kết nối thẳng vào kho <b>157k+ bảng giá công bố</b>, <b>33k+ tin thị trường</b>, <b>Rada 5 ngày</b> và <b>Tin nóng BĐS</b>.
          </p>

          <div className="flex flex-wrap gap-2 mb-3">
            <input className="field flex-1 min-w-[220px]" value={mcpLabel} onChange={(e) => setMcpLabel(e.target.value)} placeholder="Tên agent kết nối…" />
            <button type="button" className="btn btn-gold" onClick={doCreateMcpToken}>
              <Plus className="w-4 h-4" /> Tạo MCP Token mới
            </button>
          </div>

          {newRawToken && (
            <div className="panel-flat p-3.5 border border-gold-500/40 mb-4 space-y-2">
              <div className="text-gold-400 font-semibold" style={{ fontSize: 'var(--fs-small)' }}>
                MCP Token vừa tạo (chỉ hiển thị 1 lần duy nhất):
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
              ['lookup_land_price', 'Tra bảng giá đất NN (157k+ dòng)'],
              ['lookup_market_price', 'Tra trung vị & P25-P75 thị trường (33k+ tin)'],
              ['get_price_trend', 'Lịch sử biến động Rada 5 ngày'],
              ['search_real_estate_news', 'Tra tin nóng BĐS hằng ngày'],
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
            <Empty title="Chưa có MCP Token" hint="Bấm “Tạo MCP Token mới” để cấp quyền cho coding agent." />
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
      )}
    </div>
  );
}
