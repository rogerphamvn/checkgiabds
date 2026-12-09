import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, Crosshair, Loader2, ExternalLink, Search, Map as MapIcon, Ruler } from 'lucide-react';
import MapPanel from '../components/MapPanel';
import { motion } from 'framer-motion';
import { Panel, Stat, SectionTitle, Empty, Bar, Banner } from '../components/Panel';
import AiAnalysis from '../components/AiAnalysis';
import { useStore } from '../lib/store';
import { parseCoordInput, isShortMapsLink, latLngToVn2000, roundCoord, MERIDIANS, type LatLng } from '../lib/geo';
import { geocodeAddress, reverseGeocode, expandShortLink, type GeoPlace } from '../lib/geocode';
import { resolveAddress, findOldDistrict, normalize, type Resolved } from '../lib/admin';
import { computeMarket, formatPerM2, formatVnd, formatPct, bandLabel, type LandPrice, type Listing } from '../lib/stats';
import { provinceFor, findWard, findDistrict, toListing, type ProvData } from '../lib/market';

const EXAMPLES = [
  { label: 'Mũi Né, Phan Thiết', value: 'Mũi Né, Phan Thiết' },
  { label: '10.9333, 108.2833', value: '10.9333, 108.2833' },
  { label: 'Nguyễn Đình Chiểu, Phan Thiết', value: 'Nguyễn Đình Chiểu, Phan Thiết' },
];

function matchLandPrice(rows: LandPrice[], ctx: { text: string; provinceNew?: string; ward?: string; districtOld?: string }): LandPrice[] {
  const t = normalize(ctx.text);
  const wardN = ctx.ward ? normalize(ctx.ward) : '';
  const distN = ctx.districtOld ? normalize(ctx.districtOld) : '';
  const provN = ctx.provinceNew ? normalize(ctx.provinceNew) : '';
  return rows
    .map((r) => {
      let s = 0;
      if (provN && normalize(r.province) === provN) s += 40;
      if (provN && r.province_old && normalize(r.province_old) === provN) s += 20;
      if (wardN && normalize(r.ward) === wardN) s += 30;
      if (distN && normalize(r.district_old) === distN) s += 12;
      const road = normalize(r.road);
      if (road && road.length > 3 && t.includes(road)) s += 45;
      else if (road) {
        const parts = road.split(' ').filter((x) => x.length > 2);
        const hit = parts.filter((p) => t.includes(p)).length;
        if (parts.length) s += (hit / parts.length) * 22;
      }
      return { r, s };
    })
    .filter((x) => x.s >= 40)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map((x) => x.r);
}

export default function Lookup() {
  const { listings, landPrices, newProvinceOfOld } = useStore();
  const [input, setInput] = useState('');
  const [lon0, setLon0] = useState(105);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [place, setPlace] = useState<GeoPlace | null>(null);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [radius, setRadius] = useState(1.5);
  const [districtPick, setDistrictPick] = useState('');
  const [mkt, setMkt] = useState<ProvData | null>(null);

  const resolvePoint = useCallback(async (p: LatLng, sourceNote?: string) => {
    setPoint(p);
    setNote(sourceNote || null);
    setBusy(true);
    try {
      const geo = await reverseGeocode(p);
      setPlace(geo);
      const text = [geo?.road, geo?.suburb, geo?.district, geo?.city, geo?.state].filter(Boolean).join(', ');
      const r = await resolveAddress(text);
      if (!r.districtOld && (r.ward || geo?.suburb)) {
        const d = await findOldDistrict(r.ward || geo?.suburb || '', r.provinceOld);
        if (d) r.districtOld = d;
      }
      setResolved(r);
      const auto = [geo?.city, geo?.district, r.districtOld, geo?.suburb]
        .filter((x): x is string => !!x && x.length > 2)
        .map((x) => normalize(x))
        .find((c) => listings.some((l) => normalize(l.district) === c));
      setDistrictPick(auto ? (listings.find((l) => normalize(l.district) === auto)?.district || '') : '');
    } catch {
      setPlace(null);
      setNote('Không lấy được địa chỉ từ toạ độ (dịch vụ bản đồ không phản hồi). Vẫn tính được theo dữ liệu đã có.');
    } finally {
      setBusy(false);
    }
  }, []);

  const locate = useCallback(
    async (rawText?: string) => {
      const text = (rawText ?? input).trim();
      if (!text) return;
      setBusy(true);
      setNote(null);
      const parsed = parseCoordInput(text, lon0);
      if (parsed.ok) {
        await resolvePoint(parsed.point, parsed.note);
        return;
      }
      if (parsed.shortLink && isShortMapsLink(parsed.shortLink)) {
        const expanded = await expandShortLink(parsed.shortLink);
        if (expanded) {
          const again = parseCoordInput(expanded, lon0);
          if (again.ok) {
            await resolvePoint(again.point, 'Bung link rút gọn thành công');
            return;
          }
        }
        setBusy(false);
        setNote('Link rút gọn bị chặn. Mở link đó trên điện thoại, copy thanh địa chỉ đầy đủ (có dạng @lat,lng) rồi dán lại.');
        return;
      }
      try {
        const geo = await geocodeAddress(text);
        if (!geo) {
          setBusy(false);
          setNote(`Không tìm thấy vị trí cho “${text}”. Thử chi tiết hơn, hoặc dán toạ độ.`);
          return;
        }
        setInput(geo.display.split(',').slice(0, 3).join(','));
        await resolvePoint(geo.point, 'Tìm theo địa chỉ');
      } catch {
        setBusy(false);
        setNote('Không tìm địa chỉ được (dịch vụ bản đồ không phản hồi).');
      }
    },
    [input, lon0, resolvePoint],
  );

  const addrText = useMemo(() => {
    const bits = [place?.road, place?.suburb, place?.district, place?.city, place?.state, input];
    return bits.filter(Boolean).join(', ');
  }, [place, input]);

  const priceRows = useMemo(() => {
    if (!point) return [];
    return matchLandPrice(landPrices, {
      text: addrText,
      provinceNew: resolved?.provinceNew,
      ward: resolved?.ward || place?.suburb,
      districtOld: resolved?.districtOld || place?.district,
    });
  }, [point, landPrices, addrText, resolved, place]);

  const bestPrice = priceRows[0];

  // nap du lieu thi truong tinh (da chuan hoa xa/phuong) theo tinh cua diem dang xem
  const provKey = resolved?.provinceNew || '';
  useEffect(() => {
    if (!provKey) { setMkt(null); return; }
    let alive = true;
    provinceFor(provKey)
      .then((d) => { if (alive) setMkt(d); })
      .catch(() => { if (alive) setMkt(null); });
    return () => { alive = false; };
  }, [provKey]);

  const districtsInProvince = useMemo(() => {
    if (!resolved?.provinceNew) return [] as { name: string; count: number }[];
    if (mkt && mkt.districts.length) {
      return mkt.districts.map((d) => ({ name: d.name, count: d.n })).sort((a, b) => b.count - a.count);
    }
    const prov = normalize(resolved.provinceNew);
    const m = new Map<string, number>();
    listings.forEach((l) => {
      if (normalize(newProvinceOfOld(l.province)) !== prov || !l.district) return;
      m.set(l.district, (m.get(l.district) || 0) + 1);
    });
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [listings, resolved, newProvinceOfOld, mkt]);

  const marketScope = useMemo(() => {
    if (!point) return { rows: [] as Listing[], scope: '', level: '' };
    const wardName = resolved?.ward || place?.suburb || '';
    const targetProv = resolved?.provinceNew ? normalize(resolved.provinceNew) : '';

    if (mkt) {
      const all = mkt.listings.map((r) => toListing(r, mkt.province));
      const dw = normalize(wardName);
      const dip = normalize(districtPick ?? '');
      if (dw) {
        const hit = all.filter((l) => normalize(l.ward) === dw);
        if (hit.length >= 3) return { rows: hit, scope: wardName, level: 'phuong/xa' };
      }
      if (dip) {
        const hit = all.filter((l) => normalize(l.district) === dip);
        if (hit.length >= 3) return { rows: hit, scope: districtPick ?? '', level: 'quan/huyen' };
      }
      return { rows: all, scope: mkt.province, level: 'tinh' };
    }

    if (!targetProv) return { rows: [], scope: '', level: '' };
    const inProv = listings.filter((l) => normalize(newProvinceOfOld(l.province)) === targetProv);
    if (districtPick) {
      const hit = inProv.filter((l) => normalize(l.district) === normalize(districtPick));
      if (hit.length) return { rows: hit, scope: districtPick, level: 'quan/huyen' };
    }
    return { rows: inProv, scope: resolved?.provinceNew || '', level: 'tinh' };
  }, [point, listings, mkt, resolved, districtPick, place, newProvinceOfOld]);

  // so sanh voi cap tinh (de thay phuong nay dat hay re hon mat bang chung)
  const provMedian = mkt?.stats?.median || null;
  const wardAgg = useMemo(() => findWard(mkt, resolved?.ward || place?.suburb), [mkt, resolved, place]);
  const districtAgg = useMemo(() => findDistrict(mkt, resolved?.districtOld || place?.district || districtPick), [mkt, resolved, place, districtPick]);

  const market = useMemo(() => computeMarket(marketScope.rows), [marketScope.rows]);
  const refText = useMemo(() => {
    const parts: string[] = [];
    if (districtAgg && districtAgg.n) parts.push(`${districtAgg.name}: ${formatPerM2(districtAgg.median)}`);
    if (provMedian) parts.push(`tỉnh: ${formatPerM2(provMedian)}`);
    return parts.length ? `tham chiếu ${parts.join(' · ')}` : '';
  }, [districtAgg, provMedian]);

  const margin = useMemo(() => {
    if (!provMedian || !market?.median) return null;
    return (market.median - provMedian) / provMedian;
  }, [provMedian, market]);

  const histogram = useMemo(() => {
    const vals = marketScope.rows.map((l) => l.price_per_m2).filter((v): v is number => !!v);
    if (vals.length < 3) return [];
    const sorted = [...vals].sort((a, b) => a - b);
    const lo = sorted[0];
    const hi = sorted[sorted.length - 1];
    if (hi <= lo) return [];
    const buckets = Array.from({ length: 10 }, () => 0);
    vals.forEach((v) => {
      const idx = Math.min(9, Math.floor(((v - lo) / (hi - lo)) * 10));
      buckets[idx] += 1;
    });
    return buckets.map((c, i) => ({ from: lo + ((hi - lo) * i) / 10, count: c }));
  }, [marketScope.rows]);

  const vn = point ? latLngToVn2000(point, lon0) : null;
  const maxBucket = histogram.reduce((m, b) => Math.max(m, b.count), 0);

  return (
    <div className="space-y-4">
      <section className="hero-panel p-5 sm:p-8 lg:p-10" aria-labelledby="lookup-hero-title">
        <div className="hero-grid" aria-hidden />
        <div className="absolute -top-24 -right-16 h-64 w-64 rounded-full blur-3xl opacity-30 pointer-events-none" style={{ background: 'radial-gradient(circle, rgba(61,220,151,0.55), transparent 70%)' }} aria-hidden />
        <motion.div
          className="relative"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.2, 0.7, 0.2, 1] }}
        >
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="chip chip-gold chip-dot">Toàn quốc · địa chính cũ &amp; mới</span>
            <span className="chip hidden sm:inline-flex">lat,lng · Google Maps · VN-2000 · địa chỉ</span>
          </div>
          <h1 id="lookup-hero-title" className="font-display font-extrabold tracking-tight text-mist-50" style={{ fontSize: 'var(--fs-hero)', lineHeight: 1.08 }}>
            Nhập toạ độ. <span className="text-gradient">Ra giá đất.</span>
          </h1>
          <p className="text-mist-300 mt-3 max-w-2xl leading-relaxed" style={{ fontSize: 'var(--fs-body)' }}>
            Dán <span className="text-gold-400 font-medium">lat,lng</span>, link Google Maps, cặp <span className="text-gold-400 font-medium">VN-2000 trên sổ</span> hoặc gõ địa chỉ.
            Hệ thống xác định phường/xã, tra bảng giá đất nhà nước và đối chiếu giá rao bán thực tế.
          </p>

          <form
            className="mt-6 grid grid-cols-[1fr_auto] gap-2.5 sm:grid-cols-[1fr_auto_auto] max-w-4xl"
            role="search"
            onSubmit={(e) => { e.preventDefault(); locate(); }}
          >
            <div className="relative col-span-2 sm:col-span-1">
              <label htmlFor="lookup-input" className="sr-only">Toạ độ, link Google Maps, VN-2000 hoặc địa chỉ</label>
              <Search className="w-[18px] h-[18px] absolute left-3.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" aria-hidden />
              <input
                id="lookup-input"
                className="field field-hero pl-11"
                placeholder="10.9333, 108.2833 · https://maps.app.goo.gl/... · 1234567 587890 · Nguyễn Đình Chiểu, Phan Thiết"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoComplete="off"
                inputMode="search"
              />
            </div>
            <button type="submit" className="btn btn-gold !min-h-[52px] !rounded-[14px] px-6 text-[0.95rem]" disabled={busy}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Crosshair className="w-4 h-4" aria-hidden />} Định vị
            </button>
            <select className="field !min-h-[52px] !rounded-[14px]" value={lon0} onChange={(e) => setLon0(Number(e.target.value))} title="Kinh tuyến trục VN-2000" aria-label="Kinh tuyến trục VN-2000">
              {MERIDIANS.map((m) => (
                <option key={m} value={m}>KT trục {m}°</option>
              ))}
            </select>
          </form>

          <div className="mt-4 flex flex-wrap gap-2 items-center">
            <span className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Thử nhanh:</span>
            {EXAMPLES.map((ex) => (
              <button key={ex.label} type="button" className="chip" onClick={() => { setInput(ex.value); locate(ex.value); }}>
                <MapPin className="w-3 h-3 text-gold-400" aria-hidden /> {ex.label}
              </button>
            ))}
          </div>
          {note && (
            <div className="mt-4 max-w-4xl" aria-live="polite">
              <Banner tone="gold">{note}</Banner>
            </div>
          )}
        </motion.div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
        <Panel pad={false} className="overflow-hidden">
          <MapPanel
            center={point || { lat: 16.05, lng: 107.0 }}
            marker={point}
            radiusKm={radius}
            height="min(52vh, 460px)"
            zoom={point ? 14 : 5}
            onPick={(p) => { setInput(roundCoord(p)); resolvePoint(p, 'Chọn trên bản đồ'); }}
          />
        </Panel>

        <div className="space-y-3">
          <Panel>
            <SectionTitle kicker="Vị trí đã xác định" title={place?.suburb || place?.district || 'Chưa chọn điểm'} />
            <div className="space-y-2" style={{ fontSize: 'var(--fs-small)' }}>
              <div className="flex gap-2 items-start">
                <MapPin className="w-4 h-4 text-gold-400 shrink-0 mt-0.5" />
                <span className="text-mist-200 break-words">{place?.display || 'Bấm vào bản đồ hoặc nhập toạ độ để bắt đầu.'}</span>
              </div>
              {point && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div className="panel-flat p-2.5">
                    <div className="label-xs">WGS84</div>
                    <div className="num text-mist-100 break-all">{roundCoord(point)}</div>
                  </div>
                  <div className="panel-flat p-2.5">
                    <div className="label-xs">VN-2000 ({lon0}°)</div>
                    <div className="num text-mist-100 break-all">{vn ? `N ${Math.round(vn.x)} · E ${Math.round(vn.y)}` : '—'}</div>
                  </div>
                  <div className="panel-flat p-2.5">
                    <div className="label-xs">Tỉnh/thành mới</div>
                    <div className="text-mist-100">{resolved?.provinceNew || '—'}</div>
                  </div>
                  <div className="panel-flat p-2.5">
                    <div className="label-xs">Địa chính cũ</div>
                    <div className="text-mist-100">{[resolved?.districtOld || place?.district, resolved?.provinceOld?.replace(/^(Tỉnh|Thành phố)\s/, '')].filter(Boolean).join(' · ') || '—'}</div>
                  </div>
                </div>
              )}
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Ruler className="w-4 h-4 text-mist-400" aria-hidden />
              <input type="range" aria-label="Bán kính vùng tham chiếu (km)" min={0.3} max={8} step={0.1} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-gold-500" />
              <span className="num text-mist-300" style={{ fontSize: 'var(--fs-micro)' }}>{radius.toFixed(1)} km</span>
            </div>
          </Panel>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Stat
              label="Trung vị đ/m²"
              value={market ? formatPerM2(market.median) : '—'}
              sub={
                market
                  ? `${market.count} tin · ${marketScope.level} ${marketScope.scope}`
                  : refText || 'chưa đủ 3 tin trong khu vực này'
              }
              tone="gold"
            />
            <Stat
              label="Khoảng phổ biến"
              value={market ? `${formatPerM2(market.p25)} – ${formatPerM2(market.p75)}` : '—'}
              sub={market ? `p25–p75 · ${market.distinctAreas} diện tích khác nhau` : wardAgg ? `tham chiếu ${wardAgg.name}: ${formatPerM2(wardAgg.median)} · ${wardAgg.n} tin` : 'cần thêm tin rao bán thật'}
              tone="jade"
            />
            <Stat
              label={`So với tỉnh${wardAgg && wardAgg.n >= 3 ? ' (phường/xã)' : ''}`}
              value={margin !== null ? formatPct(margin * 100) : '—'}
              sub={margin !== null ? `${bandLabel(margin).label} · tỉnh ${formatPerM2(provMedian || 0)}` : 'chưa đủ mẫu để so sánh'}
              tone={margin !== null && margin > 0.15 ? 'clay' : 'jade'}
            />
          </div>
        </div>
      </div>

      {point && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Panel>
            <SectionTitle
              kicker="Bảng giá đất nhà nước"
              title="Đoạn đường khớp với vị trí"
              right={<span className="chip">{priceRows.length} đoạn</span>}
            />
            {priceRows.length === 0 ? (
              <Empty
                title="Chưa nạp bảng giá đất nhà nước"
                hint="Hệ thống chỉ nhận bảng giá từ quyết định thật của tỉnh — không dùng số liệu mẫu. Có file quyết định (PDF/CSV/JSON) thì nạp ở mục Dữ liệu để đối chiếu."
              />
            ) : (
              <div className="scroller -mx-1">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Đường / đoạn</th>
                      <th>Loại đất</th>
                      <th>Giá</th>
                      <th>QĐ · hiệu lực</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceRows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="text-mist-100 font-medium">{r.road || r.ward}</div>
                          <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                            {r.ward}{r.district_old ? ` · ${r.district_old}` : ''} {r.is_sample && <span className="chip chip-clay ml-1">MẪU</span>}
                          </div>
                        </td>
                        <td className="text-mist-300">{r.land_type}</td>
                        <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(r.price_per_m2)}</td>
                        <td>
                          <div className="num text-mist-300">{r.decision_no}</div>
                          <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{r.effective_date || '—'}</div>
                          {r.source_url && (
                            <a href={r.source_url} target="_blank" rel="noreferrer" className="text-jade-400 inline-flex items-center gap-1" style={{ fontSize: 'var(--fs-micro)' }}>
                              nguồn <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {bestPrice?.is_sample && (
              <div className="mt-3">
                <Banner tone="warn">
                  Dòng có nhãn MẪU là dữ liệu minh hoạ để xem luồng, không phải giá chính thức. Nạp bảng giá thật ở mục Dữ liệu.
                </Banner>
              </div>
            )}
          </Panel>

          <Panel>
            <SectionTitle
              kicker="Giá rao bán thực tế"
              title={market ? `${market.count} tin trong ${marketScope.scope}` : 'Chưa đủ dữ liệu thị trường'}
              right={districtsInProvince.length > 1 ? (
                <select className="field max-w-[190px]" value={districtPick} onChange={(e) => setDistrictPick(e.target.value)}>
                  <option value="">Cả {resolved?.provinceNew?.replace(/^(Tỉnh|Thành phố)\s/, '') || 'tỉnh'}</option>
                  {districtsInProvince.map((d) => <option key={d.name} value={d.name}>{d.name} ({d.count})</option>)}
                </select>
              ) : undefined}
            />
            {market ? (
              <div className="space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="P25" value={formatPerM2(market.p25)} />
                  <Stat label="Trung vị" value={formatPerM2(market.median)} tone="gold" />
                  <Stat label="P75" value={formatPerM2(market.p75)} />
                </div>
                <div>
                  <div className="flex justify-between label-xs mb-1"><span>Phân bố giá/m²</span><span>{formatVnd(market.min)} → {formatVnd(market.max)}</span></div>
                  <div className="flex items-end gap-1 h-20">
                    {histogram.map((b, i) => (
                      <div key={i} className="flex-1 flex flex-col justify-end" title={`${Math.round(b.from / 1e6)} tr/m² · ${b.count} tin`}>
                        <div className="w-full rounded-t-md transition-all" style={{ height: `${Math.max(4, (b.count / maxBucket) * 100)}%`, background: i === 5 ? 'linear-gradient(180deg,#F2C86E,#C4922F)' : 'linear-gradient(180deg,rgba(107,232,178,0.6),rgba(61,220,151,0.25))' }} />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {market.byDistrict.slice(0, 4).map((d) => (
                    <div key={d.name} className="flex items-center gap-2">
                      <span className="text-mist-300 w-32 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{d.name}</span>
                      <div className="flex-1"><Bar value={d.median} max={market.byDistrict[0].median} /></div>
                      <span className="num text-mist-200" style={{ fontSize: 'var(--fs-micro)' }}>{formatPerM2(d.median)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <Empty title="Khu vực này chưa đủ tin để tính trung vị" hint="Cần tối thiểu 3 tin có giá và diện tích trong cùng tỉnh." />
            )}
          </Panel>
        </div>
      )}

      {point && marketScope.rows.length > 0 && (
        <Panel>
          <SectionTitle
            kicker="Tin tham chiếu"
            title="Rao bán gần khu vực"
            right={<span className="chip">{marketScope.rows.length} tin trong kho</span>}
          />
          <div className="scroller -mx-1">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tiêu đề</th>
                  <th>Khu vực</th>
                  <th>DT</th>
                  <th>Giá</th>
                  <th>/m²</th>
                  <th>Đăng</th>
                </tr>
              </thead>
              <tbody>
                {[...marketScope.rows]
                  .sort((a, b) => (b.price_per_m2 || 0) - (a.price_per_m2 || 0))
                  .slice(0, 12)
                  .map((l) => (
                    <tr key={l.id}>
                      <td className="max-w-[320px]">
                        <a href={l.url} target="_blank" rel="noreferrer" className="text-mist-100 hover:text-gold-400">
                          {l.title}
                        </a>
                        <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{l.source}</div>
                      </td>
                      <td className="text-mist-300 whitespace-nowrap">{l.district}<div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{newProvinceOfOld(l.province)}</div></td>
                      <td className="num text-mist-300 whitespace-nowrap">{l.area_m2 ? `${l.area_m2} m²` : '—'}</td>
                      <td className="num text-mist-200 whitespace-nowrap">{formatVnd(l.price_vnd)}</td>
                      <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(l.price_per_m2)}</td>
                      <td className="text-mist-400 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>{l.posted_text || l.collected_at?.slice(0, 10)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {point && (
        <AiAnalysis
          context={{
            point,
            address: place?.display || addrText,
            provinceNew: resolved?.provinceNew,
            provinceOld: resolved?.provinceOld,
            ward: resolved?.ward || place?.suburb,
            districtOld: resolved?.districtOld || place?.district,
            landPrice: bestPrice
              ? { road: bestPrice.road, type: bestPrice.land_type, price: bestPrice.price_per_m2, decision: bestPrice.decision_no, effective: bestPrice.effective_date, sample: bestPrice.is_sample }
              : null,
            market: market ? { median: market.median, p25: market.p25, p75: market.p75, count: market.count, scope: marketScope.scope } : null,
            margin,
            listings: marketScope.rows.slice(0, 25).map((l) => ({ t: l.title, a: l.area_m2, p: l.price_vnd, ppm2: l.price_per_m2, d: l.district, at: l.posted_text })),
          }}
        />
      )}

      {!point && (
        <Panel>
          <Empty
            icon={<Crosshair className="w-5 h-5 text-gold-400" />}
            title="Chưa chọn vị trí"
            hint="Nhập toạ độ ở ô trên, bấm vào bản đồ, hoặc gõ địa chỉ. Ví dụ: 10.9333, 108.2833."
          />
        </Panel>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { icon: <MapIcon className="w-4 h-4" />, t: 'Địa chính cũ & mới', d: '34 tỉnh sau sáp nhập và 63 tỉnh trước 1/7/2025, ghép tự động từ dữ liệu gốc.' },
          { icon: <Crosshair className="w-4 h-4" />, t: '3 kiểu toạ độ', d: 'lat/lng, link Google Maps, VN-2000 theo kinh tuyến trục từng tỉnh.' },
          { icon: <Search className="w-4 h-4" />, t: 'Giá thật theo phường/xã', d: 'Trung vị đ/m² từ tin rao bán thật, so với mặt bằng cả tỉnh để biết đắt hay rẻ.' },
        ].map((f) => (
          <div key={f.t} className="panel-flat p-4 sm:p-5">
            <div className="icon-tile mb-3" aria-hidden>{f.icon}</div>
            <div className="text-mist-50 font-semibold" style={{ fontSize: 'var(--fs-subheading)' }}>{f.t}</div>
            <div className="text-mist-400 mt-1 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>{f.d}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
