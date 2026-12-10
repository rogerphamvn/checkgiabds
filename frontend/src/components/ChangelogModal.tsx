import { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Database, Loader2, Palette, Plus, Shield, Sparkles, Trash2, X } from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { getSession } from '../lib/session';

export type ChangelogItem = {
  id: string;
  version: string;
  release_date: string;
  title: string;
  category: string;
  summary: string;
  highlights: string[];
};

const CAT_META: Record<string, { label: string; chip: string; icon: typeof Sparkles }> = {
  feature: { label: 'Tính năng mới', chip: 'chip-gold', icon: Sparkles },
  automation: { label: 'Tự động hoá', chip: 'chip-jade', icon: Clock },
  data: { label: 'Dữ liệu thật', chip: 'chip-jade', icon: Database },
  design: { label: 'Giao diện', chip: 'chip-gold', icon: Palette },
  security: { label: 'Bảo mật', chip: 'chip-clay', icon: Shield },
};

export default function ChangelogModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { isSuperAdmin } = useAdmin();
  const [items, setItems] = useState<ChangelogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [version, setVersion] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('feature');
  const [summary, setSummary] = useState('');
  const [highlightsText, setHighlightsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const load = () => {
    setLoading(true);
    fetch('/api/changelog')
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: ChangelogItem[] }) => setItems(d.items || []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    const token = getSession()?.token;
    if (!token || saving) return;
    setSaving(true);
    setErr('');
    try {
      const r = await fetch('/api/admin/changelog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: token },
        body: JSON.stringify({
          version,
          title,
          category,
          summary,
          highlights: highlightsText,
          release_date: new Date().toISOString().slice(0, 10),
        }),
      });
      const d = (await r.json()) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        setErr(d.error || 'Không lưu được bản cập nhật.');
        return;
      }
      setVersion('');
      setTitle('');
      setSummary('');
      setHighlightsText('');
      setShowAdd(false);
      load();
    } catch {
      setErr('Lỗi kết nối máy chủ.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    const token = getSession()?.token;
    if (!token) return;
    await fetch(`/api/admin/changelog/${id}`, { method: 'DELETE', headers: { Authorization: token } });
    load();
  }

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center p-3 sm:p-5 bg-black/75 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Nhật ký cập nhật hệ thống"
      onClick={onClose}
    >
      <div
        className="panel w-full max-w-2xl max-h-[86vh] flex flex-col overflow-hidden !border-gold-400/30 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div>
            <div className="label-xs text-gold-400">Định Giá Đất · Lịch sử phiên bản</div>
            <h2 className="font-display font-bold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-heading)' }}>
              Nhật ký cập nhật (Changelog)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setShowAdd((v) => !v)}
                className="btn btn-gold !min-h-[34px] !py-1 !px-3 text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> Đăng mốc mới
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost !min-h-[34px] !p-1.5"
              aria-label="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {isSuperAdmin && showAdd && (
            <form onSubmit={publish} className="panel-flat p-4 space-y-3 border border-gold-400/30">
              <div className="label-xs text-gold-400">Đăng bản cập nhật mới lên web</div>
              <div className="grid sm:grid-cols-3 gap-2">
                <input
                  className="field !min-h-[38px] text-sm"
                  placeholder="Phiên bản (VD: v2.6)"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  required
                />
                <select className="field !min-h-[38px] text-sm" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="feature">Tính năng mới</option>
                  <option value="data">Dữ liệu thật</option>
                  <option value="automation">Tự động hoá</option>
                  <option value="design">Giao diện</option>
                  <option value="security">Bảo mật</option>
                </select>
                <input
                  className="field !min-h-[38px] text-sm"
                  placeholder="Tiêu đề ngắn gọn"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <input
                className="field !min-h-[38px] text-sm w-full"
                placeholder="Mô tả tóm tắt 1 câu…"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
              <textarea
                className="field w-full text-sm min-h-[84px]"
                placeholder="Các điểm nổi bật (mỗi dòng 1 ý)…"
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
              />
              {err && <div className="text-clay-400 text-xs">{err}</div>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowAdd(false)} className="btn btn-ghost !min-h-[34px] text-xs">
                  Huỷ
                </button>
                <button type="submit" disabled={saving} className="btn btn-gold !min-h-[34px] text-xs">
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null} Xuất bản
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-mist-400">
              <Loader2 className="w-4 h-4 animate-spin text-gold-400" /> Đang tải lịch sử cập nhật…
            </div>
          ) : (
            <div className="space-y-4">
              {items.map((item, idx) => {
                const meta = CAT_META[item.category] || CAT_META.feature;
                const Icon = meta.icon;
                return (
                  <article
                    key={item.id}
                    className={`panel-flat p-4 space-y-2.5 ${idx === 0 ? '!border-gold-400/35 bg-gold-500/[0.04]' : ''}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip chip-gold font-mono font-bold">{item.version}</span>
                        <span className={`chip ${meta.chip}`}>
                          <Icon className="w-3 h-3" aria-hidden /> {meta.label}
                        </span>
                        {idx === 0 && <span className="chip chip-jade">Mới nhất</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="num text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                          {item.release_date}
                        </span>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => remove(item.id)}
                            className="text-mist-500 hover:text-clay-400 p-1"
                            title="Xoá mốc này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <h3 className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-subheading)' }}>
                      {item.title}
                    </h3>
                    {item.summary && (
                      <p className="text-mist-300 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
                        {item.summary}
                      </p>
                    )}

                    {item.highlights.length > 0 && (
                      <ul className="space-y-1.5 pt-1">
                        {item.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2 text-mist-200" style={{ fontSize: 'var(--fs-micro)' }}>
                            <CheckCircle2 className="w-3.5 h-3.5 text-jade-400 shrink-0 mt-0.5" aria-hidden />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
