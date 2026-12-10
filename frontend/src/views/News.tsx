import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Newspaper, RefreshCw, ExternalLink, Search, Flame, MapPin, Clock, Loader2 } from 'lucide-react';
import { Panel, Empty, Stat } from '../components/Panel';
import EditorialHeroBanner from '../components/EditorialHeroBanner';
import { useAdmin } from '../lib/auth';
import { authHeaders } from '../lib/session';

type NewsItem = {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  category: string;
  province: string;
  image_url: string;
  published_at: string;
  fetched_at: string;
};

const CATEGORIES = [
  { id: '', label: 'Tất cả' },
  { id: 'bảng giá & pháp lý', label: 'Bảng giá & Pháp lý' },
  { id: 'quy hoạch', label: 'Quy hoạch' },
  { id: 'hạ tầng', label: 'Hạ tầng' },
  { id: 'dự án', label: 'Dự án' },
  { id: 'thị trường', label: 'Thị trường' },
];

function fmtDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export default function News() {
  const { isSuperAdmin } = useAdmin();
  const [items, setItems] = useState<NewsItem[]>([]);
  const [total, setTotal] = useState(0);
  const [latest, setLatest] = useState<string | null>(null);
  const [category, setCategory] = useState('');
  const [province, setProvince] = useState('');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const load = async (cat = category, prov = province, kw = q) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '60' });
      if (cat) qs.set('category', cat);
      if (prov) qs.set('province', prov);
      if (kw.trim()) qs.set('q', kw.trim());
      const r = await fetch(`/api/news?${qs.toString()}`);
      if (r.ok) {
        const d = await r.json();
        setItems(d.items || []);
        setTotal(d.total || 0);
        setLatest(d.latest_fetched || null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => { load(category, province, q); }, 180);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, province, q]);

  const triggerRefresh = async () => {
    setSyncing(true);
    setSyncMsg('');
    try {
      const r = await fetch('/api/news/refresh', {
        method: 'POST',
        headers: { ...authHeaders() },
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.message || `HTTP ${r.status}`);
      setSyncMsg(`Đã cào mới +${d.inserted} bài (tổng ${d.total} tin từ ${(d.sources_ok || []).join(', ')})`);
      await load();
    } catch (e) {
      setSyncMsg(e instanceof Error ? e.message : 'Không cào được tin mới');
    } finally {
      setSyncing(false);
    }
  };

  const provinces = ['', 'TP. Hồ Chí Minh', 'TP. Hà Nội', 'TP. Đà Nẵng', 'Đồng Nai', 'Lâm Đồng', 'Khánh Hòa', 'TP. Hải Phòng', 'Tây Ninh', 'Thanh Hóa', 'Quảng Ninh'];

  return (
    <div className="space-y-4">
      <EditorialHeroBanner
        imageSrc="/assets/hero-news-skyline.jpg"
        title="Tin nóng bất động sản"
        subtitle="Tổng hợp hằng ngày từ VnExpress, CafeF, Dân Trí, Thanh Niên và Tuổi Trẻ về bảng giá đất 2026, quy hoạch và hạ tầng."
        right={
          <div className="flex items-center gap-2">
            {isSuperAdmin && (
              <button type="button" onClick={triggerRefresh} disabled={syncing} className="btn btn-gold !min-h-[38px] py-1.5 px-3.5" style={{ fontSize: 'var(--fs-micro)' }}>
                {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                {syncing ? 'Đang cào tin mới…' : 'Cào tin nóng ngay'}
              </button>
            )}
            <button type="button" onClick={() => load()} className="btn btn-ghost !min-h-[38px] py-1.5 px-3" style={{ fontSize: 'var(--fs-micro)' }}>
              <RefreshCw className="w-3.5 h-3.5" /> Tải lại
            </button>
          </div>
        }
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          <Stat label="Tổng bài đã lưu" value={total.toLocaleString('vi-VN')} tone="gold" />
          <Stat label="Lịch cào tự động" value="Mỗi ngày · 09:00" sub="Cloudflare Worker Cron" />
          <Stat label="Cập nhật gần nhất" value={latest ? fmtDateTime(latest) : 'Đang chờ đợt đầu'} />
        </div>
        {syncMsg && (
          <div className="mt-3 chip chip-jade whitespace-normal text-left">
            <Flame className="w-3.5 h-3.5 shrink-0" /> {syncMsg}
          </div>
        )}
      </EditorialHeroBanner>

      <Panel className="!p-4">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`chip ${category === c.id ? 'chip-gold' : ''}`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_220px]">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" />
            <input
              className="field pl-9"
              placeholder="Tìm tin theo từ khoá (VD: bảng giá đất, sân bay Long Thành, Phan Thiết, Nhà Bè…)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <select className="field" value={province} onChange={(e) => setProvince(e.target.value)}>
            {provinces.map((p) => (
              <option key={p} value={p}>{p || 'Tất cả tỉnh/thành'}</option>
            ))}
          </select>
        </div>
      </Panel>

      {loading ? (
        <Panel>
          <div className="flex items-center gap-2 text-mist-300 py-6 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Đang tải tin nóng bất động sản…
          </div>
        </Panel>
      ) : items.length === 0 ? (
        <Panel>
          <Empty
            title="Chưa có bài báo nào khớp bộ lọc"
            hint={isSuperAdmin ? 'Bấm “Cào tin nóng ngay” ở góc trên để agent thu thập đợt tin đầu tiên.' : 'Thử bỏ lọc tỉnh/chuyên mục hoặc quay lại sau đợt cập nhật hằng ngày.'}
          />
        </Panel>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((n, i) => (
            <motion.a
              key={n.id}
              href={n.url}
              target="_blank"
              rel="noreferrer"
              initial={i < 8 ? { opacity: 0, y: 10 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, delay: Math.min(i, 7) * 0.035, ease: [0.22, 1, 0.36, 1] }}
              className="panel p-3.5 flex gap-3.5 hover:border-gold-500/40 hover:-translate-y-0.5 hover:shadow-[0_18px_36px_-24px_rgba(0,0,0,0.95)] transition-[transform,border-color,box-shadow] duration-200 group"
            >
              {n.image_url ? (
                <div className="w-24 h-24 sm:w-28 sm:h-24 rounded-xl overflow-hidden shrink-0 bg-white/5">
                  <img
                    src={n.image_url}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                    referrerPolicy="no-referrer"
                  />
                </div>
              ) : (
                <div className="w-20 h-20 rounded-xl bg-white/[0.04] border border-white/[0.06] flex items-center justify-center shrink-0">
                  <Newspaper className="w-6 h-6 text-gold-400/70" />
                </div>
              )}
              <div className="min-w-0 flex-1 flex flex-col">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <span className="chip chip-gold !py-0.5 !px-2" style={{ fontSize: '10px' }}>{n.source}</span>
                  <span className="chip !py-0.5 !px-2" style={{ fontSize: '10px' }}>{n.category}</span>
                  {n.province && (
                    <span className="chip chip-jade !py-0.5 !px-2" style={{ fontSize: '10px' }}>
                      <MapPin className="w-2.5 h-2.5" /> {n.province}
                    </span>
                  )}
                </div>
                <div className="text-mist-50 font-semibold leading-snug group-hover:text-gold-300 transition-colors line-clamp-2" style={{ fontSize: 'var(--fs-small)' }}>
                  {n.title}
                </div>
                {n.summary && (
                  <p className="text-mist-400 mt-1 line-clamp-2 leading-relaxed" style={{ fontSize: 'var(--fs-micro)' }}>
                    {n.summary}
                  </p>
                )}
                <div className="mt-auto pt-2 flex items-center justify-between text-mist-500" style={{ fontSize: '11px' }}>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {fmtDateTime(n.published_at)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-gold-400">
                    Đọc bài gốc <ExternalLink className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </motion.a>
          ))}
        </div>
      )}
    </div>
  );
}
