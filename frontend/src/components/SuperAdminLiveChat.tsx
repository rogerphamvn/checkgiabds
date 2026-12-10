import { useEffect, useRef, useState } from 'react';
import {
  Bot, MessageCircle, X, Send, Loader2, Lock, ExternalLink, Maximize2, Minimize2, Sparkles,
} from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { authHeaders } from '../lib/session';

type ChatMsg = {
  id: string;
  question: string;
  answer: string;
  provider: string;
  model: string;
  created: string;
  citations?: { title: string; url: string; kind: string }[];
};

const QUICK_ASKS = [
  'Giá đất đường Bà Triệu Hà Nội (giá NN & thị trường)?',
  'Đất ODT Phan Thiết Mũi Né đang rao bao nhiêu/m²?',
  'Giá đất đường Nguyễn Văn Linh TP.HCM hiện nay?',
  'Đất cây lâu năm CLN ở Đồng Nai giá khoảng bao nhiêu?',
];

export default function SuperAdminLiveChat() {
  const { isSuperAdmin } = useAdmin();
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState<ChatMsg[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pendingQ, setPendingQ] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener('dgd:open-live-chat', onOpen);
    return () => window.removeEventListener('dgd:open-live-chat', onOpen);
  }, []);

  useEffect(() => {
    if (!isSuperAdmin || !open || loaded) return;
    setLoaded(true);
    fetch('/api/admin/chat/history', { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (Array.isArray(d?.items)) setHistory(d.items); })
      .catch(() => {});
  }, [isSuperAdmin, open, loaded]);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, history.length, busy]);

  if (!isSuperAdmin) return null;

  const send = async (qOverride?: string) => {
    const q = (qOverride ?? input).trim();
    if (!q || busy) return;
    setBusy(true);
    setPendingQ(q);
    setInput('');
    try {
      const r = await fetch('/api/admin/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ question: q }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setHistory((prev) => [
        ...prev,
        {
          id: `lc-${Date.now()}`,
          question: q,
          answer: d.answer,
          provider: d.provider || 'internal-rag',
          model: d.model || 'd1-direct',
          created: new Date().toISOString(),
          citations: d.citations || [],
        },
      ]);
    } catch (e) {
      setHistory((prev) => [
        ...prev,
        {
          id: `lce-${Date.now()}`,
          question: q,
          answer: `Không gửi được: ${e instanceof Error ? e.message : 'Lỗi kết nối.'}`,
          provider: 'error',
          model: '',
          created: new Date().toISOString(),
        },
      ]);
    } finally {
      setBusy(false);
      setPendingQ('');
    }
  };

  return (
    <>
      {/* Nút bong bóng Live Chat nổi góc phải dưới (CHỈ Super Admin thấy) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Mở Live Chat Định Giá Đất"
          className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-[600] flex items-center gap-2.5 rounded-full pl-3.5 pr-4 py-2.5 shadow-2xl border border-gold-400/50 transition-transform hover:scale-[1.03] active:scale-[0.98]"
          style={{
            background: 'linear-gradient(135deg, #E8B44A 0%, #C68A1E 100%)',
            color: '#0A100D',
          }}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-900 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-950" />
          </span>
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span className="font-display font-bold text-xs sm:text-sm tracking-tight">Live Chat<span className="hidden sm:inline"> Định Giá</span></span>
        </button>
      )}

      {/* Khung Live Chat nổi trực tiếp */}
      {open && (
        <section
          aria-label="Live Chat Trợ lý Định Giá Đất"
          className={`fixed z-[650] flex flex-col rounded-2xl border border-gold-500/35 shadow-2xl overflow-hidden transition-all ${
            expanded
              ? 'bottom-4 right-4 left-4 md:left-auto md:w-[640px] h-[min(86vh,760px)]'
              : 'bottom-20 md:bottom-5 right-3 md:right-5 w-[min(94vw,410px)] h-[min(74vh,580px)]'
          }`}
          style={{ background: 'rgba(11, 17, 14, 0.96)', backdropFilter: 'blur(18px)' }}
        >
          {/* Header */}
          <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center gap-2.5 bg-gradient-to-r from-gold-500/15 via-transparent to-jade-500/10">
            <div className="w-9 h-9 rounded-xl bg-gold-500/20 border border-gold-400/40 flex items-center justify-center shrink-0 relative">
              <Bot className="w-4.5 h-4.5 text-gold-400" />
              <span className="w-2.5 h-2.5 rounded-full bg-jade-400 border-2 border-[#0b110e] absolute -bottom-0.5 -right-0.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="font-display font-bold text-mist-50 text-sm truncate">Trợ lý Định Giá (Live)</span>
                <span className="px-1.5 py-0.5 rounded bg-jade-500/15 text-jade-400 border border-jade-500/30 text-[10px] font-medium shrink-0">
                  Online
                </span>
              </div>
              <div className="text-mist-400 flex items-center gap-1 truncate" style={{ fontSize: '11px' }}>
                <Lock className="w-3 h-3 text-gold-400 shrink-0" /> Super Admin · Khoá chống rò rỉ dữ liệu &amp; API
              </div>
            </div>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="p-1.5 rounded-lg text-mist-400 hover:text-mist-100 hover:bg-white/10"
              title={expanded ? 'Thu gọn' : 'Mở rộng'}
            >
              {expanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg text-mist-400 hover:text-mist-100 hover:bg-white/10"
              title="Đóng Live Chat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Dòng tin nhắn Live */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
            {/* Lời chào cố định */}
            <div className="flex gap-2 items-start">
              <div className="w-7 h-7 rounded-lg bg-jade-500/15 border border-jade-500/30 flex items-center justify-center shrink-0 mt-0.5">
                <Sparkles className="w-3.5 h-3.5 text-jade-400" />
              </div>
              <div className="rounded-2xl rounded-tl-sm px-3 py-2 bg-white/[0.05] border border-white/[0.08] text-mist-200 text-xs leading-relaxed">
                Xin chào Super Admin! Gõ câu hỏi bất kỳ về giá đất, đoạn đường, loại đất (<code className="text-gold-400">ODT</code>, <code className="text-gold-400">CLN</code>…) hoặc tin thị trường — em sẽ tra trực tiếp từ <b>157.551 dòng bảng giá NN</b> &amp; <b>33.188 tin rao mới nhất</b>.
              </div>
            </div>

            {history.length === 0 && !busy && (
              <div className="space-y-1.5 pt-1">
                <div className="text-mist-500 text-[11px] px-1">Hỏi nhanh:</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_ASKS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => send(q)}
                      className="text-left text-xs px-2.5 py-1.5 rounded-xl bg-white/[0.04] hover:bg-gold-500/15 border border-white/10 hover:border-gold-500/40 text-mist-200 transition"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {history.map((m) => (
              <div key={m.id} className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2 bg-gold-500/20 border border-gold-400/35 text-mist-50 text-xs leading-relaxed">
                    {m.question}
                  </div>
                </div>
                <div className="flex gap-2 items-start">
                  <div className="w-7 h-7 rounded-lg bg-jade-500/15 border border-jade-500/30 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-3.5 h-3.5 text-jade-400" />
                  </div>
                  <div className="max-w-[88%] rounded-2xl rounded-tl-sm px-3 py-2.5 bg-white/[0.05] border border-white/[0.08] space-y-2">
                    <div className="text-mist-100 whitespace-pre-wrap text-xs leading-relaxed">{m.answer}</div>
                    {m.citations && m.citations.length > 0 && (
                      <div className="pt-1.5 border-t border-white/[0.07] flex flex-wrap gap-1">
                        {m.citations.slice(0, 4).map((c, i) => (
                          <a
                            key={i}
                            href={c.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-black/30 hover:bg-gold-500/15 text-[10px] text-gold-300 border border-white/10 max-w-full truncate"
                          >
                            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate">{c.title}</span>
                          </a>
                        ))}
                      </div>
                    )}
                    <div className="text-[10px] text-mist-500 font-mono">
                      {m.provider}{m.model ? ` · ${m.model}` : ''}
                    </div>
                  </div>
                </div>
              </div>
            ))}

            {busy && (
              <div className="space-y-2">
                {pendingQ && (
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2 bg-gold-500/20 border border-gold-400/35 text-mist-50 text-xs">
                      {pendingQ}
                    </div>
                  </div>
                )}
                <div className="flex gap-2 items-center">
                  <div className="w-7 h-7 rounded-lg bg-jade-500/15 border border-jade-500/30 flex items-center justify-center shrink-0">
                    <Loader2 className="w-3.5 h-3.5 text-jade-400 animate-spin" />
                  </div>
                  <div className="rounded-2xl rounded-tl-sm px-3 py-2 bg-white/[0.05] border border-white/[0.08] text-mist-400 text-xs">
                    Đang tra kho 157k bảng giá &amp; 33k tin rao mới nhất…
                  </div>
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Ô nhập chat dưới cùng */}
          <form
            className="p-2.5 border-t border-white/10 bg-black/30 flex items-end gap-2"
            onSubmit={(e) => { e.preventDefault(); send(); }}
          >
            <textarea
              rows={1}
              className="field flex-1 resize-none !min-h-[40px] max-h-24 !py-2 text-xs"
              placeholder="Nhắn câu hỏi check giá đất… (Enter để gửi)"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              disabled={busy}
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              className="btn btn-gold !min-h-[40px] px-3.5 shrink-0"
              aria-label="Gửi tin nhắn"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
