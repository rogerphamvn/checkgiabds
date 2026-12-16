import { useEffect, useMemo, useState } from 'react';
import { Panel, SectionTitle, Stat, Bar, Empty } from '../components/Panel';
import EditorialHeroBanner from '../components/EditorialHeroBanner';
import MarketPulseDashboard from '../components/MarketPulseDashboard';
import DataProvenanceBar from '../components/DataProvenanceBar';
import { formatPerM2 } from '../lib/stats';
import { loadIndex, loadProvince, type IndexData, type ProvData } from '../lib/market';
import { useStore } from '../lib/store';

const clean = (s: string) => (s || '').replace(/^(Tỉnh|Thành phố)\s/, '');

export default function Atlas() {
  const { listingsTotal, latestMarketDate } = useStore();
  const [index, setIndex] = useState<IndexData | null>(null);
  const [slug, setSlug] = useState<string>('');
  const [prov, setProv] = useState<ProvData | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    loadIndex()
      .then((d) => {
        setIndex(d);
        const top = [...d.provinces].sort((a, b) => b.median - a.median)[0];
        if (top) setSlug((s) => s || top.slug);
      })
      .catch(() => setErr('Không tải được kho dữ liệu tĩnh.'));
  }, []);

  useEffect(() => {
    if (!slug) return;
    setProv(null);
    loadProvince(slug).then(setProv).catch(() => setErr('Không tải được dữ liệu tỉnh này.'));
  }, [slug]);

  const ranked = useMemo(
    () =>
      index
        ? [...index.provinces]
            .filter((p) => p.n > 0)
            .map((p) => {
              const o = p.by_group?.o;
              return { ...p, m2: o && o.n >= 2 ? o.median : p.median, nO: o?.n ?? 0 };
            })
            .sort((a, b) => b.m2 - a.m2)
        : [],
    [index],
  );
  const maxMedian = ranked[0]?.m2 || 1;
  const nationalMedian = useMemo(() => {
    const vals = ranked.map((p) => p.m2).filter((v) => v > 0).sort((a, b) => a - b);
    if (!vals.length) return 0;
    const m = Math.floor(vals.length / 2);
    return vals.length % 2 ? vals[m] : (vals[m - 1] + vals[m]) / 2;
  }, [ranked]);

  const wards = useMemo(() => {
    if (!prov) return [];
    const out = prov.districts.flatMap((d) => d.wards.map((w) => ({ ...w, district: d.name })));
    return out.sort((a, b) => b.n - a.n).slice(0, 14);
  }, [prov]);

  const groups = useMemo(() => {
    const g = prov?.stats?.by_group || {};
    return Object.entries(g).sort((a, b) => b[1].n - a[1].n);
  }, [prov]);

  if (err) return <Panel><Empty title={err} hint="Thử tải lại trang." /></Panel>;
  const liveTotal = listingsTotal || index?.n_posts || 0;
  const liveDateRaw = latestMarketDate || index?.generated_at || '';
  const latestDate = liveDateRaw ? liveDateRaw.slice(0, 10).split('-').reverse().join('/') : '16/12/2026';

  return (
    <div className="space-y-4">
      <EditorialHeroBanner
        imageSrc="/assets/hero-atlas-vietnam.jpg"
        title="Mặt bằng giá đất theo tỉnh/thành"
        subtitle="Tổng quan trung vị giá rao bán toàn quốc theo dữ liệu công khai mới nhất, phân tách rõ từng địa phương và nhóm đất."
        right={<span className="chip chip-jade">{liveTotal.toLocaleString('vi-VN')} tin thật</span>}
      >
        <div className="grid gap-2.5 sm:grid-cols-4">
          <Stat label="Tin rao thực tế" value={liveTotal.toLocaleString('vi-VN')} />
          <Stat label="Tỉnh/thành" value={index?.n_province ?? 34} />
          <Stat label="Xã/phường có dữ liệu" value={(index?.n_ward ?? 0).toLocaleString('vi-VN')} />
          <Stat label="Trung vị tham chiếu" value={formatPerM2(nationalMedian)} tone="gold" />
        </div>
      </EditorialHeroBanner>

      <DataProvenanceBar
        sourceNote="Thống kê trung vị và biên độ giá (P10–P90, P25–P75) tổng hợp từ các sàn giao dịch bất động sản công khai lớn trên 34/34 tỉnh/thành, đã chuẩn hoá tách riêng 4 phân khúc (Đất ở · Nhà phố · Căn hộ · Nông nghiệp) và loại nhiễu."
        updatedAt={latestDate}
        cadence="Rada quét hằng ngày & làm mới sâu mỗi 3 ngày"
      />

      {/* Treemap Heatmap + Đào sâu biểu đồ biên độ 3 đường + Bảng xếp hạng 34 tỉnh/thành có Sparkline */}
      <MarketPulseDashboard
        defaultProvince="Thành phố Hồ Chí Minh"
        onExploreProvince={(provName) => {
          const hit = index?.provinces.find(
            (p) => p.name.toLowerCase().includes(provName.toLowerCase()),
          );
          if (hit) setSlug(hit.slug);
        }}
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel>
          <SectionTitle kicker="Xếp hạng" title="Trung vị giá/m² theo tỉnh" />
          {!index ? (
            <div className="space-y-2">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-8" />)}</div>
          ) : ranked.length === 0 ? (
            <Empty title="Kho chưa có dữ liệu" hint="Chạy bộ thu thập rồi dựng lại dataset." />
          ) : (
            <div className="space-y-2 max-h-[560px] overflow-y-auto pr-1">
              {ranked.map((p) => (
                <button
                  key={p.slug}
                  onClick={() => setSlug(p.slug)}
                  className={`w-full text-left p-2.5 rounded-xl transition-[background-color,transform,box-shadow] duration-200 ${
                    slug === p.slug
                      ? 'bg-gold-500/[0.10] ring-1 ring-inset ring-gold-400/35'
                      : 'hover:bg-white/[0.05] hover:translate-x-[2px]'
                  }`}
                >
                  <div className="flex justify-between gap-2 items-baseline">
                    <span className="text-mist-200 truncate" style={{ fontSize: 'var(--fs-small)' }}>{clean(p.name)}</span>
                    <span className="num text-gold-400 whitespace-nowrap" style={{ fontSize: 'var(--fs-small)' }}>{formatPerM2(p.m2)}</span>
                  </div>
                  <div className="mt-1"><Bar value={p.m2} max={maxMedian} /></div>
                  <div className="text-mist-500 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
                    {p.n} tin · {p.nO ? `đất ở ${p.nO} tin` : 'chưa tách đất ở'} · {p.n_ward} xã/phường
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <div className="space-y-3">
          <Panel>
            <SectionTitle kicker="Chi tiết tỉnh" title={prov ? clean(prov.province) : '—'} />
            {!prov ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-8" />)}</div>
            ) : prov.stats.n === 0 ? (
              <Empty title="Tỉnh này chưa đủ mẫu" hint="Chọn tỉnh khác ở cột bên trái." />
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="P25" value={formatPerM2(prov.stats.p25 || 0)} />
                  <Stat label="Trung vị" value={formatPerM2(prov.stats.median)} tone="gold" />
                  <Stat label="P75" value={formatPerM2(prov.stats.p75 || 0)} />
                </div>
                <div className="flex flex-wrap gap-2 mt-2">
                  {groups.map(([code, a]) => (
                    <span key={code} className="chip chip-gold">
                      {code === 'o' ? 'Đất ở' : code === 'nn' ? 'Đất NN' : 'Khác'} · {formatPerM2(a.median)} · {a.n} tin
                    </span>
                  ))}
                </div>
                <div className="mt-3 space-y-1.5">
                  <div className="label-xs">Xã/phường nhiều tin nhất</div>
                  {wards.map((w) => (
                    <div key={`${w.district}-${w.name}`} className="flex items-center gap-2">
                      <span className="text-mist-300 w-40 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{w.name}</span>
                      <div className="flex-1"><Bar value={w.n} max={wards[0]?.n || 1} tone="#3DDC97" /></div>
                      <span className="num text-mist-200 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>{formatPerM2(w.median)} · {w.n} tin</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}
