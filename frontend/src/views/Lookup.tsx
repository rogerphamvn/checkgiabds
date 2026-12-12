import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, Crosshair, Loader2, ExternalLink, Search, Map as MapIcon, Ruler, Layers, Eye, EyeOff, Radio, Lock, LogIn } from 'lucide-react';
import MapPanel, { type OverlayState } from '../components/MapPanel';
import HeroParallaxStage from '../components/HeroParallaxStage';
import ZoningLegend from '../components/ZoningLegend';
import { Panel, Stat, SectionTitle, Empty, Bar, Banner } from '../components/Panel';
import AiAnalysis from '../components/AiAnalysis';
import PriceHistoryChart from '../components/PriceHistoryChart';
import MarketPulseDashboard from '../components/MarketPulseDashboard';
import FavoriteHeartButton from '../components/FavoriteHeartButton';
import { useStore } from '../lib/store';
import { useAdmin } from '../lib/auth';
import { useQuota } from '../lib/quota';
import { trackEvent } from '../lib/tracker';
import { parseCoordInput, isShortMapsLink, latLngToVn2000, roundCoord, haversine, MERIDIANS, type LatLng } from '../lib/geo';
import { geocodeAddress, reverseGeocode, expandShortLink, type GeoPlace } from '../lib/geocode';
import { resolveAddress, findOldDistrict, normalize, normalizeKeepPrefix, type Resolved } from '../lib/admin';
import {
  computeMarket,
  computeByLandType,
  formatPerM2,
  formatVnd,
  formatPct,
  bandLabel,
  landTypeLabel,
  matchesLandBucket,
  LAND_BUCKETS,
  type LandBucketKey,
  type LandPrice,
  type Listing,
} from '../lib/stats';
import { provinceFor, findWard, findDistrict, toListing, liveSearchMarket, fetchParcelInfo, fetchPriceTrend, type ProvData, type ParcelInfo, type PriceTrend } from '../lib/market';
import { BASEMAPS, GROUP_LABEL, loadCustom, loadRegistry, type BaseKey, type ZoneLayer } from '../lib/mapLayers';

const EXAMPLES = [
  { label: 'Xã Xuân Hòa, Xuân Lộc', value: '10.928, 107.479' },
  { label: 'Mũi Né, Phan Thiết', value: 'Mũi Né, Phan Thiết' },
  { label: '10.9333, 108.2833', value: '10.9333, 108.2833' },
  { label: 'Nguyễn Đình Chiểu, Phan Thiết', value: 'Nguyễn Đình Chiểu, Phan Thiết' },
];

function matchLandPrice(
  rows: LandPrice[],
  ctx: { text: string; provinceNew?: string; provinceOld?: string; ward?: string; districtOld?: string; bucket: LandBucketKey },
): LandPrice[] {
  const t = normalize(ctx.text);
  const wardKeep = ctx.ward ? normalizeKeepPrefix(ctx.ward) : '';
  const wardN = ctx.ward ? normalize(ctx.ward) : '';
  const distN = ctx.districtOld ? normalize(ctx.districtOld) : '';
  const provN = ctx.provinceNew ? normalize(ctx.provinceNew) : '';
  const provOldN = ctx.provinceOld ? normalize(ctx.provinceOld) : '';

  const hasLocalScope = Boolean(wardN || distN);
  const minScore = hasLocalScope ? 62 : 40;

  return rows
    .filter((r) => matchesLandBucket(ctx.bucket, r.land_type))
    .map((r) => {
      let s = 0;
      const rp = normalize(r.province);
      const rpo = normalize(r.province_old);
      if (provN && rp === provN) s += 40;
      else if (provOldN && (rpo === provOldN || rp === provOldN)) s += 35;
      else if (provN && rpo === provN) s += 30;

      if (s === 0) return { r, s: 0 };

      const rwKeep = normalizeKeepPrefix(r.ward);
      const rw = normalize(r.ward);
      if (wardKeep && rwKeep && rwKeep === wardKeep) s += 55;
      else if (wardN && rw && (rw === wardN || rw.includes(wardN) || wardN.includes(rw))) s += 42;

      const rd = normalize(r.district_old);
      if (distN && rd && (rd === distN || rd.includes(distN) || distN.includes(rd))) s += 26;

      const road = normalize(r.road);
      if (road && road.length > 3 && t.includes(road)) s += 45;
      else if (road) {
        const parts = road.split(' ').filter((x) => x.length > 2);
        const hit = parts.filter((p) => t.includes(p)).length;
        if (parts.length && hit >= 2 && hit / parts.length >= 0.6) s += (hit / parts.length) * 28;
      }
      // Ưu tiên dòng đúng xã/huyện & tránh chấm điểm cao cho bảng nông nghiệp gộp nhiều huyện khi đang tìm đất ở
      if (!r.ward && !r.district_old) s -= 10;
      return { r, s };
    })
    .filter((x) => x.s >= minScore)
    .sort((a, b) => {
      if (b.s !== a.s) return b.s - a.s;
      const aRes = /đất ở|\b(odt|ont)\b/i.test(a.r.land_type) ? 1 : 0;
      const bRes = /đất ở|\b(odt|ont)\b/i.test(b.r.land_type) ? 1 : 0;
      if (ctx.bucket === 'all' && aRes !== bRes) return bRes - aRes;
      return b.r.price_per_m2 - a.r.price_per_m2;
    })
    .slice(0, 30)
    .map((x) => x.r);
}

export default function Lookup() {
  const { listings, landPrices, newProvinceOfOld } = useStore();
  const { user, isSuperAdmin, openAuthModal } = useAdmin();
  const { consume, claimShare } = useQuota();
  const [input, setInput] = useState('');
  const [lon0, setLon0] = useState(105);
  const [point, setPoint] = useState<LatLng | null>(null);
  const [place, setPlace] = useState<GeoPlace | null>(null);
  const [resolved, setResolved] = useState<Resolved | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [radius, setRadius] = useState(5);
  const [districtPick, setDistrictPick] = useState('');
  const [landBucket, setLandBucket] = useState<LandBucketKey>('all');
  const [mkt, setMkt] = useState<ProvData | null>(null);

  // Live search từ nguồn công khai theo vị trí
  const [liveRows, setLiveRows] = useState<Listing[]>([]);
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveMeta, setLiveMeta] = useState<{ source: string; scope: string; count: number } | null>(null);
  const [srvLandPrices, setSrvLandPrices] = useState<LandPrice[]>([]);

  // Thông tin thửa / ô quy hoạch tại điểm bấm (từ cổng GIS .gov.vn) + Biến động giá 5 ngày
  const [parcel, setParcel] = useState<ParcelInfo | null>(null);
  const [parcelBusy, setParcelBusy] = useState(false);
  const [trend, setTrend] = useState<PriceTrend | null>(null);

  // Nền Google Map thật (mặc định Đường phố sắc nét như Google Maps) + lớp quy hoạch bật/tắt ngay trên tab Tra cứu
  const [baseMap, setBaseMap] = useState<BaseKey>('google-roadmap');
  const [zoneLayers, setZoneLayers] = useState<ZoneLayer[]>([]);
  const [zoneVis, setZoneVis] = useState<Record<string, { on: boolean; opacity: number }>>({});
  const [showZoneDrawer, setShowZoneDrawer] = useState(false);

  useEffect(() => {
    loadRegistry().then((reg) => {
      const merged = [...reg.layers, ...loadCustom()];
      setZoneLayers(merged);
      setZoneVis((prev) => {
        const next = { ...prev };
        for (const l of merged) {
          if (!next[l.id]) next[l.id] = { on: false, opacity: 0.72 };
        }
        return next;
      });
    });
  }, []);

  const overlays: OverlayState[] = useMemo(
    () =>
      zoneLayers.map((l) => ({
        layer: l,
        visible: zoneVis[l.id]?.on ?? false,
        opacity: zoneVis[l.id]?.opacity ?? 0.72,
      })),
    [zoneLayers, zoneVis],
  );
  const activeOverlayCount = useMemo(() => overlays.filter((o) => o.visible).length, [overlays]);

  const sortedZoneLayers = useMemo(() => {
    const provN = normalize(resolved?.provinceNew || resolved?.provinceOld || '');
    const provOldN = normalize(resolved?.provinceOld || '');
    return [...zoneLayers].sort((a, b) => {
      const an = normalize(`${a.province || ''} ${a.name}`);
      const bn = normalize(`${b.province || ''} ${b.name}`);
      const aHit = (provOldN && an.includes(provOldN) ? 2 : 0) + (provN && an.includes(provN) ? 1 : 0);
      const bHit = (provOldN && bn.includes(provOldN) ? 2 : 0) + (provN && bn.includes(provN) ? 1 : 0);
      return bHit - aHit;
    });
  }, [zoneLayers, resolved]);

  // Lớp quy hoạch gợi ý tốt nhất cho tỉnh đang định vị (để bật nhanh 1 chạm)
  const primaryZoneLayer = useMemo(() => {
    const provN = normalize(resolved?.provinceNew || '');
    const provOldN = normalize(resolved?.provinceOld || '');
    if (!provN && !provOldN) return null;
    const match = (l: ZoneLayer) => {
      const hay = normalize(`${l.province || ''} ${l.name}`);
      return (provOldN && hay.includes(provOldN)) || (provN && hay.includes(provN));
    };
    return (
      zoneLayers.find((l) => l.group === 'sud' && match(l)) ||
      zoneLayers.find((l) => match(l)) ||
      null
    );
  }, [zoneLayers, resolved]);

  const resolvePoint = useCallback(async (p: LatLng, sourceNote?: string, addressHint?: string) => {
    const dedup = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
    const ok = await consume('valuation', dedup);
    if (!ok) return;
    setPoint(p);
    setNote(sourceNote || null);
    setBusy(true);
    setDistrictPick('');
    setLiveRows([]);
    setLiveMeta(null);
    setParcel(null);
    setTrend(null);
    setParcelBusy(true);
    fetchParcelInfo(p.lat, p.lng)
      .then((info) => setParcel(info))
      .finally(() => setParcelBusy(false));
    try {
      const geo = await reverseGeocode(p);
      setPlace(geo);
      const text = [geo?.road, geo?.suburb, geo?.district, geo?.city, geo?.state, addressHint].filter(Boolean).join(', ');
      const r = await resolveAddress(text || geo?.display || addressHint || '');
      if (!r.ward && geo?.suburb) r.ward = geo.suburb;
      if (!r.districtOld && (r.ward || geo?.suburb)) {
        const d = await findOldDistrict(r.ward || geo?.suburb || '', r.provinceOld || r.provinceNew);
        if (d) r.districtOld = d;
      }
      setResolved(r);
      trackEvent('search_lookup', {
        tab: 'lookup',
        target: [r.ward || geo?.suburb, r.districtOld || geo?.district, r.provinceNew || geo?.state].filter(Boolean).join(', ') || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`,
        userRole: isSuperAdmin ? 'super_admin' : user ? 'user' : 'guest',
      });

      if (!geo && !r.provinceNew) {
        setNote('Không lấy được tên địa chỉ từ toạ độ, vui lòng thử bấm Định vị lại.');
      }

      // Tra bảng giá đất công bố theo 3 tầng địa phương NGHIÊM NGẶT (Đường tại xã/huyện -> Xã/phường -> Quận/huyện).
      // TUYỆT ĐỐI KHÔNG rơi về toàn tỉnh (tránh lỗi ở Nhà Bè lại hiện Lê Lợi Quận 1 = 687 tr/m²!)
      const provQ = r.provinceNew || geo?.state || r.provinceOld || '';
      const wardQ = (r.ward || geo?.suburb || '').trim();
      const distQ = (r.districtOld || geo?.district || '').trim();
      const roadQ = (geo?.road || '').trim();
      if (provQ) {
        (async () => {
          const trySearch = async (params: Record<string, string>): Promise<LandPrice[]> => {
            const qs = new URLSearchParams({ limit: '25', province: provQ, ...params });
            const res = await fetch(`/api/search?${qs.toString()}`);
            if (!res.ok) return [];
            const d = await res.json();
            return Array.isArray(d?.state_prices) ? (d.state_prices as LandPrice[]) : [];
          };
          let found: LandPrice[] = [];
          // Tầng 1: đúng tuyến đường trong đúng xã/phường hoặc quận/huyện
          if (roadQ && (wardQ || distQ)) {
            found = await trySearch({ q: roadQ, ...(wardQ ? { ward: wardQ } : { district: distQ }) });
          }
          // Tầng 2: toàn bộ đoạn đường trong đúng xã/phường vừa bấm (VD: Xã Nhà Bè / Thị trấn Nhà Bè)
          if (!found.length && wardQ) {
            found = await trySearch({ ward: wardQ });
          }
          // Tầng 3: toàn bộ đoạn đường trong đúng quận/huyện cũ (VD: Huyện Nhà Bè)
          if (!found.length && distQ) {
            found = await trySearch({ district: distQ });
          }
          // Chỉ fallback cấp tỉnh khi hoàn toàn không xác định được xã lẫn huyện
          if (!found.length && !wardQ && !distQ && roadQ) {
            found = await trySearch({ q: roadQ });
          }
          setSrvLandPrices(found);
        })().catch(() => setSrvLandPrices([]));
      } else {
        setSrvLandPrices([]);
      }

      // Gọi tìm kiếm trực tiếp theo vị trí (không chặn hiển thị dữ liệu kho)
      if (r.provinceNew || r.provinceOld || geo?.state) {
        setLiveBusy(true);
        liveSearchMarket({
          province: r.provinceNew || geo?.state,
          provinceOld: r.provinceOld,
          district: r.districtOld || geo?.district,
          ward: r.ward || geo?.suburb,
          lat: p.lat,
          lng: p.lng,
        })
          .then((res) => {
            if (res.ok && res.items.length) {
              setLiveRows(res.items);
              setLiveMeta({ source: res.source, scope: res.scope, count: res.items.length });
            } else {
              setLiveRows([]);
              setLiveMeta(null);
            }
          })
          .finally(() => setLiveBusy(false));
      }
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
            const placeMatch = expanded.match(/\/maps\/place\/([^/@]+)/i);
            const hint = placeMatch ? decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')) : undefined;
            await resolvePoint(again.point, 'Bung link rút gọn thành công', hint);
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

  // Nếu người dùng vừa bấm "Định giá đầy đủ tại điểm này" từ Bản đồ quy hoạch HOẶC mở link chia sẻ ?lat=&lng= -> tự động định vị ngay
  const [shareCopied, setShareCopied] = useState(false);
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const qLat = sp.get('lat');
    const qLng = sp.get('lng');
    if (qLat && qLng && isFinite(Number(qLat)) && isFinite(Number(qLng))) {
      const coordStr = `${Number(qLat).toFixed(6)}, ${Number(qLng).toFixed(6)}`;
      setInput(coordStr);
      locate(coordStr);
      return;
    }
    const jc = sessionStorage.getItem('dgd_jump_coord');
    if (jc) {
      sessionStorage.removeItem('dgd_jump_coord');
      setInput(jc);
      locate(jc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const addrText = useMemo(() => {
    const bits = [place?.road, place?.suburb, place?.district, place?.city, place?.state, input];
    return bits.filter(Boolean).join(', ');
  }, [place, input]);

  // Nạp dữ liệu thị trường tỉnh (v2) theo tỉnh mới (hoặc tỉnh cũ fallback)
  const provKey = resolved?.provinceNew || resolved?.provinceOld || '';
  useEffect(() => {
    if (!provKey) { setMkt(null); return; }
    let alive = true;
    provinceFor(provKey)
      .then(async (d) => {
        if (!d && resolved?.provinceOld && resolved.provinceOld !== provKey) {
          return provinceFor(resolved.provinceOld);
        }
        return d;
      })
      .then((d) => { if (alive) setMkt(d); })
      .catch(() => { if (alive) setMkt(null); });
    return () => { alive = false; };
  }, [provKey, resolved?.provinceOld]);

  // Tự động đồng bộ quận/huyện khi đã nạp được dữ liệu tỉnh (tránh lỗi closure cũ)
  const autoDistrict = useMemo(() => {
    if (!resolved && !place) return '';
    const candidates = [resolved?.districtOld, place?.district, place?.city]
      .filter((x): x is string => Boolean(x && x.length > 2));
    if (mkt?.districts?.length) {
      for (const c of candidates) {
        const hit = mkt.districts.find((d) => normalize(d.name) === normalize(c));
        if (hit) return hit.name;
      }
    }
    for (const c of candidates) {
      const hit = liveRows.find((l) => l.district && normalize(l.district) === normalize(c));
      if (hit) return hit.district;
    }
    return '';
  }, [mkt, liveRows, resolved, place]);

  const effectiveDistrict = districtPick || autoDistrict;

  // Tra cứu lịch sử biến động giá (từ Rada 5 ngày) theo tỉnh/huyện & nhóm đất
  useEffect(() => {
    const prov = resolved?.provinceNew || resolved?.provinceOld || '';
    if (!prov) { setTrend(null); return; }
    const grp = landBucket === 'o' ? 'o' : landBucket === 'cln' || landBucket === 'nn_other' ? 'nn' : landBucket === 'pnn' ? 'pnn' : 'all';
    let alive = true;
    fetchPriceTrend(prov, effectiveDistrict, grp).then((t) => { if (alive) setTrend(t); });
    return () => { alive = false; };
  }, [resolved?.provinceNew, resolved?.provinceOld, effectiveDistrict, landBucket]);

  // Gộp kho tỉnh v2 + kết quả live search + D1 (khử trùng URL, tính khoảng cách GPS tới điểm ghim)
  const combinedPool = useMemo(() => {
    if (!point) return [] as Listing[];
    const seen = new Set<string>();
    const out: Listing[] = [];
    const add = (l: Listing) => {
      const key = (l.url || `${l.title}|${l.area_m2}|${l.price_vnd}`).trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      const distKm =
        typeof l.lat === 'number' && typeof l.lng === 'number' && isFinite(l.lat) && isFinite(l.lng)
          ? haversine(point, { lat: l.lat, lng: l.lng }) / 1000
          : l.distance_km ?? null;
      out.push({ ...l, distance_km: distKm });
    };
    // Ưu tiên liveRows (tin mới nhất + GPS), rồi tới v2 tỉnh, rồi tới kho D1 cùng tỉnh
    liveRows.forEach(add);
    if (mkt) {
      mkt.listings.forEach((r) => add(toListing(r, mkt.province)));
    }
    const targetProv = normalize(resolved?.provinceNew || resolved?.provinceOld || '');
    if (targetProv) {
      listings.forEach((l) => {
        if (normalize(newProvinceOfOld(l.province)) === targetProv || normalize(l.province) === targetProv) {
          add(l);
        }
      });
    }
    return out;
  }, [point, liveRows, mkt, listings, resolved, newProvinceOfOld]);

  const districtsInProvince = useMemo(() => {
    const m = new Map<string, number>();
    combinedPool.forEach((l) => {
      if (!l.district) return;
      m.set(l.district, (m.get(l.district) || 0) + 1);
    });
    return [...m.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  }, [combinedPool]);

  // Phạm vi khu vực TRƯỚC khi lọc loại đất (để bảng phân tách loại đất luôn hiển thị đủ các loại đất xung quanh)
  const areaScope = useMemo(() => {
    if (!point || !combinedPool.length) {
      return { rows: [] as Listing[], scope: '', level: '' as '' | 'phuong/xa' | 'lan-can' | 'quan/huyen' | 'tinh', wardCount: 0, nearbyCount: 0, local: false };
    }
    const wardName = resolved?.ward || place?.suburb || '';
    const wardKeep = normalizeKeepPrefix(wardName);
    const wardN = normalize(wardName);
    const distN = normalize(effectiveDistrict);

    const isWardMatch = (l: Listing) => {
      if (!wardN || !l.ward) return false;
      // Nếu đã biết quận/huyện cũ, không gom nhầm phường/xã trùng tên ở huyện/TP khác (VD Phường Xuân Hoà Long Khánh vs Xã Xuân Hòa Xuân Lộc)
      if (distN && l.district && normalize(l.district) !== distN) return false;
      const lwKeep = normalizeKeepPrefix(l.ward);
      const lw = normalize(l.ward);
      const hasPref = /^(xa|phuong|thi tran) /.test(wardKeep) && /^(xa|phuong|thi tran) /.test(lwKeep);
      if (hasPref) return lwKeep === wardKeep;
      return lw === wardN;
    };
    const isDistrictMatch = (l: Listing) => Boolean(distN && l.district && normalize(l.district) === distN);

    const wardHits = combinedPool.filter(isWardMatch);
    const radiusHits = combinedPool.filter((l) => typeof l.distance_km === 'number' && l.distance_km <= radius);
    const distHits = distN ? combinedPool.filter(isDistrictMatch) : [];

    // Nếu người dùng tự chọn 1 quận/huyện cụ thể trong dropdown -> dùng đúng quận/huyện đó
    if (districtPick && distHits.length) {
      return { rows: distHits, scope: districtPick, level: 'quan/huyen' as const, wardCount: wardHits.length, nearbyCount: Math.max(0, distHits.length - wardHits.length), local: true };
    }

    // Chỉ bó hẹp đúng xã/phường khi bản thân xã đó đã có đủ cả đất ở lẫn đất nông nghiệp/CLN (>= 12 tin)
    const wardHasCln = wardHits.filter((l) => matchesLandBucket('cln', l.land_type || l.kind, l.land_group)).length >= 3;
    const wardHasRes = wardHits.filter((l) => matchesLandBucket('o', l.land_type || l.kind, l.land_group)).length >= 3;
    if (wardHits.length >= 12 && wardHasCln && wardHasRes) {
      const seen = new Set(wardHits.map((x) => x.url));
      const merged = [...wardHits, ...radiusHits.filter((x) => !seen.has(x.url))];
      return {
        rows: merged,
        scope: wardName,
        level: 'phuong/xa' as const,
        wardCount: wardHits.length,
        nearbyCount: merged.length - wardHits.length,
        local: true,
      };
    }

    // Gộp xã/phường + lân cận trong bán kính + cùng huyện (để luôn có đủ cả Thổ cư lẫn CLN/Nông nghiệp quanh vị trí!)
    if (wardHits.length > 0 || radiusHits.length >= 2 || distHits.length >= 2) {
      const seen = new Set<string>();
      const merged: Listing[] = [];
      for (const arr of [wardHits, radiusHits, distHits]) {
        for (const item of arr) {
          if (seen.has(item.url)) continue;
          seen.add(item.url);
          merged.push(item);
        }
      }
      const scopeLabel =
        wardName && effectiveDistrict
          ? `${wardName} & lân cận (${effectiveDistrict})`
          : effectiveDistrict || wardName || `Bán kính ${radius.toFixed(1)} km`;
      return {
        rows: merged,
        scope: scopeLabel,
        level: (wardHits.length ? 'lan-can' : 'quan/huyen') as 'lan-can' | 'quan/huyen',
        wardCount: wardHits.length,
        nearbyCount: merged.length - wardHits.length,
        local: true,
      };
    }

    // Tụt cấp lên toàn tỉnh -> BẮT BUỘC gắn local=false để hiện banner I11
    return {
      rows: combinedPool,
      scope: mkt?.province || resolved?.provinceNew || resolved?.provinceOld || 'toàn tỉnh',
      level: 'tinh' as const,
      wardCount: 0,
      nearbyCount: 0,
      local: false,
    };
  }, [point, combinedPool, resolved, place, effectiveDistrict, districtPick, radius, mkt]);

  // Thống kê tách riêng theo từng loại đất trong phạm vi khu vực
  const byLandType = useMemo(() => computeByLandType(areaScope.rows), [areaScope.rows]);

  // Đếm tin cho từng chip lọc loại đất
  const bucketCounts = useMemo(() => {
    const counts: Record<LandBucketKey, number> = { all: areaScope.rows.length, o: 0, cln: 0, nn_other: 0, pnn: 0 };
    areaScope.rows.forEach((l) => {
      for (const b of LAND_BUCKETS) {
        if (b.key !== 'all' && matchesLandBucket(b.key, l.land_type || l.kind, l.land_group)) {
          counts[b.key] += 1;
        }
      }
    });
    return counts;
  }, [areaScope.rows]);

  // Tin rao bán sau khi lọc theo loại đất đang chọn — ƯU TIÊN TUYỆT ĐỐI: (3) Đúng tên đường -> (2) Đúng xã/phường vừa bấm -> (1) Cùng quận/huyện -> (0) Lân cận theo khoảng cách gần nhất
  const filteredRows = useMemo(() => {
    const wardN = normalize(resolved?.ward || place?.suburb || '');
    const distN = normalize(effectiveDistrict);
    const roadN = normalize((place?.road || '').replace(/^(đường|duong|phố|pho)\s+/i, ''));
    const list = areaScope.rows.filter((l) => matchesLandBucket(landBucket, l.land_type || l.kind, l.land_group));

    const tierOf = (l: Listing): number => {
      const inWard = Boolean(wardN && l.ward && (normalize(l.ward) === wardN || normalize(l.ward).includes(wardN) || wardN.includes(normalize(l.ward))));
      const inDist = Boolean(distN && l.district && normalize(l.district) === distN);
      const hay = normalize(`${l.title || ''} ${l.addr || ''}`);
      const onRoad = Boolean(roadN && roadN.length >= 3 && hay.includes(roadN));
      if (onRoad && (inWard || inDist)) return 3;
      if (inWard) return 2;
      if (inDist) return 1;
      return 0;
    };

    return [...list].sort((a, b) => {
      const ta = tierOf(a);
      const tb = tierOf(b);
      if (ta !== tb) return tb - ta;
      const ad = typeof a.distance_km === 'number' ? a.distance_km : 9999;
      const bd = typeof b.distance_km === 'number' ? b.distance_km : 9999;
      if (Math.abs(ad - bd) > 0.15) return ad - bd;
      return (b.collected_at || '').localeCompare(a.collected_at || '');
    });
  }, [areaScope.rows, landBucket, resolved, place, effectiveDistrict]);

  const priceRows = useMemo(() => {
    if (!point) return [];
    const mergedMap = new Map<string, LandPrice>();
    for (const row of [...srvLandPrices, ...landPrices]) {
      const k = row.id || `${row.province}|${row.road}|${row.land_type}|${row.price_per_m2}`;
      if (!mergedMap.has(k)) mergedMap.set(k, row);
    }
    return matchLandPrice([...mergedMap.values()], {
      text: addrText,
      provinceNew: resolved?.provinceNew,
      provinceOld: resolved?.provinceOld,
      ward: resolved?.ward || place?.suburb,
      districtOld: resolved?.districtOld || place?.district || effectiveDistrict,
      bucket: landBucket,
    });
  }, [point, srvLandPrices, landPrices, addrText, resolved, place, effectiveDistrict, landBucket]);

  const bestPrice = priceRows[0];

  const provMedian = mkt?.stats?.median || null;
  const wardAgg = useMemo(() => findWard(mkt, resolved?.ward || place?.suburb), [mkt, resolved, place]);
  const districtAgg = useMemo(() => findDistrict(mkt, effectiveDistrict), [mkt, effectiveDistrict]);

  // Ưu tiên tính giá trung vị NGAY TẠI xã/phường vừa bấm nếu có >= 3 tin ngay tại vị trí đó; chỉ mở rộng sang lân cận khi xã/phường có < 3 tin
  const market = useMemo(() => {
    const wardN = normalize(resolved?.ward || place?.suburb || '');
    if (wardN && !districtPick) {
      const exactWardRows = filteredRows.filter(
        (l) => l.ward && (normalize(l.ward) === wardN || normalize(l.ward).includes(wardN) || wardN.includes(normalize(l.ward))),
      );
      if (exactWardRows.length >= 3) {
        return computeMarket(exactWardRows);
      }
    }
    return computeMarket(filteredRows);
  }, [filteredRows, resolved, place, districtPick]);

  const refText = useMemo(() => {
    const parts: string[] = [];
    if (districtAgg && districtAgg.n) parts.push(`${districtAgg.name}: ${formatPerM2(districtAgg.median)}`);
    if (provMedian) parts.push(`tỉnh: ${formatPerM2(provMedian)}`);
    return parts.length ? `tham chiếu ${parts.join(' · ')}` : '';
  }, [districtAgg, provMedian]);

  // Nếu có giá công bố khớp -> tính biên chênh thực vs giá công bố; ngược lại so với mặt bằng thị trường tỉnh
  const marginVsState = useMemo(() => {
    if (!bestPrice?.price_per_m2 || !market?.median) return null;
    return (market.median - bestPrice.price_per_m2) / bestPrice.price_per_m2;
  }, [bestPrice, market]);

  const marginVsProv = useMemo(() => {
    if (!provMedian || !market?.median) return null;
    return (market.median - provMedian) / provMedian;
  }, [provMedian, market]);

  const histogram = useMemo(() => {
    const vals = filteredRows.map((l) => l.price_per_m2).filter((v): v is number => !!v && v >= 20_000);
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
  }, [filteredRows]);

  const vn = point ? latLngToVn2000(point, lon0) : null;
  const maxBucket = histogram.reduce((m, b) => Math.max(m, b.count), 0);
  const wardLabel = resolved?.ward || place?.suburb || place?.district || 'Chưa chọn điểm';

  return (
    <div className="space-y-5">
      <HeroParallaxStage>
        <h1
          id="lookup-hero-title"
          className="font-display font-extrabold text-mist-50 max-w-3xl"
          style={{ fontSize: 'var(--fs-hero)', lineHeight: 1.06, letterSpacing: '-0.035em' }}
        >
          Định giá đất chuẩn xác <span className="text-gradient">theo toạ độ.</span>
        </h1>
        <p className="text-mist-200 mt-3.5 max-w-xl leading-relaxed" style={{ fontSize: 'var(--fs-body)' }}>
          Dán <span className="text-gold-400 font-medium">lat,lng</span>, link Google Maps hoặc VN-2000 để đối chiếu ngay bảng giá đất công bố, giá thị trường từng loại đất và lớp quy hoạch.
        </p>

        <form
          className="mt-6 grid grid-cols-[1fr_auto] gap-2.5 sm:grid-cols-[1fr_auto_auto] max-w-3xl"
          role="search"
          onSubmit={(e) => { e.preventDefault(); locate(); }}
        >
          <div className="relative col-span-2 sm:col-span-1">
            <label htmlFor="lookup-input" className="sr-only">Toạ độ, link Google Maps, VN-2000 hoặc địa chỉ</label>
            <Search className="w-[18px] h-[18px] absolute left-3.5 top-1/2 -translate-y-1/2 text-mist-400 pointer-events-none" aria-hidden />
            <input
              id="lookup-input"
              className="field field-hero pl-11"
              placeholder="10.928, 107.479 · link Google Maps · VN-2000 · Xã Xuân Hòa"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              autoComplete="off"
              inputMode="search"
            />
          </div>
          <button type="submit" className="btn btn-gold !min-h-[54px] !rounded-[15px] px-6 text-[0.95rem]" disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Crosshair className="w-4 h-4" aria-hidden />} Định vị
          </button>
          <select className="field !min-h-[54px] !rounded-[15px] bg-black/60 backdrop-blur-md" value={lon0} onChange={(e) => setLon0(Number(e.target.value))} title="Kinh tuyến trục VN-2000" aria-label="Kinh tuyến trục VN-2000">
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
          <div className="mt-4 max-w-3xl" aria-live="polite">
            <Banner tone="gold">{note}</Banner>
          </div>
        )}
      </HeroParallaxStage>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
        <Panel pad={false} className="overflow-hidden flex flex-col">
          <MapPanel
            center={point || { lat: 16.05, lng: 107.0 }}
            marker={point}
            polygon={parcel?.polygon || null}
            radiusKm={radius}
            height="min(54vh, 480px)"
            zoom={point ? 14 : 5}
            base={baseMap}
            overlays={overlays}
            onOverlayOpacityChange={(opacity) =>
              setZoneVis((prev) => {
                const next = { ...prev };
                for (const id of Object.keys(next)) {
                  if (next[id]?.on) next[id] = { ...next[id], opacity };
                }
                return next;
              })
            }
            showBaseSwitcher={false}
            onPick={(p) => { setInput(roundCoord(p)); resolvePoint(p, 'Chọn trên bản đồ'); }}
          />
          <div className="p-2.5 sm:p-3 border-t border-white/[0.06] space-y-2 bg-black/20">
            <div className="flex flex-wrap items-center gap-1.5">
              {BASEMAPS.filter((b) => b.key !== 'osm').map((b) => (
                <button
                  key={b.key}
                  type="button"
                  onClick={() => setBaseMap(b.key)}
                  className={`chip ${baseMap === b.key ? 'chip-gold' : ''}`}
                >
                  {b.label}
                </button>
              ))}
              {primaryZoneLayer && (
                <button
                  type="button"
                  onClick={() => {
                    const cur = zoneVis[primaryZoneLayer.id] ?? { on: false, opacity: 0.72 };
                    setZoneVis((v) => ({ ...v, [primaryZoneLayer.id]: { on: !cur.on, opacity: cur.opacity } }));
                  }}
                  className={`chip ${zoneVis[primaryZoneLayer.id]?.on ? 'chip-jade' : 'chip-gold'}`}
                  title={primaryZoneLayer.name}
                >
                  {zoneVis[primaryZoneLayer.id]?.on ? <Eye className="w-3.5 h-3.5" aria-hidden /> : <Layers className="w-3.5 h-3.5" aria-hidden />}
                  {zoneVis[primaryZoneLayer.id]?.on ? 'Đang bật QH tỉnh này' : 'Bật nhanh QH tỉnh này'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowZoneDrawer((v) => !v)}
                className={`chip ml-auto ${activeOverlayCount > 0 ? 'chip-jade' : ''}`}
              >
                <Layers className="w-3.5 h-3.5" aria-hidden />
                Lớp quy hoạch {activeOverlayCount > 0 ? `(${activeOverlayCount} đang bật)` : `(${zoneLayers.length})`}
              </button>
            </div>

            {showZoneDrawer && (
              <div className="pt-2 border-t border-white/[0.06] space-y-2">
                <ZoningLegend />
                <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {sortedZoneLayers.length === 0 ? (
                  <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>Chưa có lớp quy hoạch nào trong danh mục.</div>
                ) : (
                  sortedZoneLayers.map((l) => {
                    const st = zoneVis[l.id] ?? { on: false, opacity: 0.72 };
                    return (
                      <div key={l.id} className="panel-flat p-2 flex flex-col gap-1.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setZoneVis((v) => ({ ...v, [l.id]: { on: !st.on, opacity: st.opacity } }))}
                            className="shrink-0"
                            aria-label={st.on ? `Tắt lớp ${l.name}` : `Bật lớp ${l.name}`}
                          >
                            {st.on ? <Eye className="w-4 h-4 text-gold-400" /> : <EyeOff className="w-4 h-4 text-mist-500" />}
                          </button>
                          <div className="min-w-0 flex-1">
                            <div className="text-mist-100 truncate font-medium" style={{ fontSize: 'var(--fs-micro)' }}>{l.name}</div>
                            <div className="text-mist-400 truncate" style={{ fontSize: '11px' }}>
                              {GROUP_LABEL[l.group]} · {l.source || 'công khai'}
                            </div>
                          </div>
                          {l.test_point && (
                            <button
                              type="button"
                              className="chip !py-0.5 !px-2 shrink-0"
                              onClick={() => {
                                setZoneVis((v) => ({ ...v, [l.id]: { on: true, opacity: st.opacity } }));
                                setPoint({ lat: l.test_point!.lat, lng: l.test_point!.lng });
                              }}
                            >
                              Bay tới
                            </button>
                          )}
                        </div>
                        {st.on && (
                          <div className="flex items-center gap-2 pl-6">
                            <span className="text-mist-400" style={{ fontSize: '11px' }}>Độ mờ</span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={Math.round(st.opacity * 100)}
                              onChange={(e) => setZoneVis((v) => ({ ...v, [l.id]: { on: true, opacity: Number(e.target.value) / 100 } }))}
                              className="flex-1 accent-gold-500"
                              aria-label={`Độ mờ lớp ${l.name}`}
                            />
                            <span className="num text-mist-300" style={{ fontSize: '11px' }}>{Math.round(st.opacity * 100)}%</span>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                </div>
              </div>
            )}
          </div>
        </Panel>

        <div className="space-y-3">
          <Panel>
            <SectionTitle
              kicker="Vị trí đã xác định"
              title={wardLabel}
              right={
                liveBusy ? (
                  <span className="chip chip-gold"><Loader2 className="w-3 h-3 animate-spin" /> Đang quét tin mới…</span>
                ) : liveMeta ? (
                  <span className="chip chip-jade"><Radio className="w-3 h-3" /> +{liveMeta.count} tin live ({liveMeta.source})</span>
                ) : undefined
              }
            />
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
              <span className="text-mist-400 shrink-0" style={{ fontSize: 'var(--fs-micro)' }}>Bán kính</span>
              <input type="range" aria-label="Bán kính vùng tham chiếu (km)" min={0.5} max={15} step={0.5} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full accent-gold-500" />
              <span className="num text-mist-300 shrink-0" style={{ fontSize: 'var(--fs-micro)' }}>{radius.toFixed(1)} km</span>
            </div>
          </Panel>

          {/* Thông tin thửa / ô quy hoạch tại điểm bấm (từ cổng GIS .gov.vn công khai) */}
          {point && (parcelBusy || parcel) && (
            <Panel>
              <SectionTitle
                kicker="Thông tin thửa / ô quy hoạch tại điểm bấm"
                title={
                  parcelBusy
                    ? 'Đang tra cổng GIS địa chính…'
                    : parcel?.available
                      ? [parcel.code, parcel.land_name].filter(Boolean).join(' · ') || 'Ô quy hoạch xác định'
                      : 'Khu vực chỉ có bản đồ tile (chưa mở API thuộc tính thửa)'
                }
                right={
                  parcel?.available && parcel.code ? (
                    <span className="chip chip-gold font-mono">{parcel.code}</span>
                  ) : parcelBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-gold-400" />
                  ) : undefined
                }
              />
              {parcel?.available ? (
                <div className="space-y-2" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    <div className="panel-flat p-2">
                      <div className="label-xs">Diện tích lô/thửa</div>
                      <div className="num text-mist-100 font-semibold mt-0.5">
                        {parcel.area_m2 ? `${parcel.area_m2.toLocaleString('vi-VN')} m²` : '—'}
                      </div>
                    </div>
                    <div className="panel-flat p-2">
                      <div className="label-xs">Số tờ / Số thửa</div>
                      <div className="num text-mist-100 mt-0.5">
                        {parcel.sheet_no || parcel.parcel_no ? `Tờ ${parcel.sheet_no || '—'} · Thửa ${parcel.parcel_no || '—'}` : 'chưa mở công khai'}
                      </div>
                    </div>
                    <div className="panel-flat p-2 col-span-2 sm:col-span-1">
                      <div className="label-xs">Đồ án / QĐ</div>
                      <div className="text-mist-100 truncate mt-0.5" title={parcel.decision}>{parcel.decision || '—'}</div>
                    </div>
                  </div>
                  {parcel.note && <div className="text-mist-300">Ghi chú QH: {parcel.note}</div>}
                  <div className="text-mist-400">
                    Nguồn chính thức: <span className="text-jade-400">{parcel.source}</span>
                  </div>
                  <div className="text-mist-500 leading-relaxed">{parcel.owner_note}</div>
                </div>
              ) : !parcelBusy && parcel ? (
                <div className="space-y-1.5 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                  <div>{parcel.note}</div>
                  <div className="text-mist-500">{parcel.owner_note}</div>
                </div>
              ) : null}
            </Panel>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            <Stat
              label="Trung vị đ/m²"
              value={market ? formatPerM2(market.median) : '—'}
              sub={
                market
                  ? `${market.count} tin · ${areaScope.scope}`
                  : refText || 'chưa đủ tin cho loại đất đang chọn'
              }
              tone="gold"
            />
            <Stat
              label="Khoảng phổ biến"
              value={market ? `${formatPerM2(market.p25)} – ${formatPerM2(market.p75)}` : '—'}
              sub={market ? `p25–p75 · ${market.distinctAreas} khu vực` : wardAgg ? `tham chiếu ${wardAgg.name}: ${formatPerM2(wardAgg.median)} · ${wardAgg.n} tin` : 'cần thêm tin rao bán thật'}
              tone="jade"
            />
            {marginVsState !== null && bestPrice ? (
              <Stat
                label="So với giá công bố"
                value={formatPct(marginVsState * 100)}
                sub={`${bandLabel(marginVsState, 'nn').label} · Công bố ${formatPerM2(bestPrice.price_per_m2)}`}
                tone={bandLabel(marginVsState, 'nn').tone}
              />
            ) : (
              <Stat
                label="So với mặt bằng tỉnh"
                value={marginVsProv !== null ? formatPct(marginVsProv * 100) : '—'}
                sub={marginVsProv !== null ? `${bandLabel(marginVsProv, 'market').label} · tỉnh ${formatPerM2(provMedian || 0)}` : 'chưa đủ mẫu để so sánh'}
                tone={marginVsProv !== null && marginVsProv > 0.15 ? 'clay' : 'jade'}
              />
            )}
          </div>

          {/* Thanh yêu thích ❤️ + chia sẻ nhanh báo cáo định giá (+10 lượt) */}
          {point && (() => {
            const locName = [place?.road, resolved?.ward || place?.suburb, resolved?.districtOld || place?.district, resolved?.provinceNew || place?.state].filter(Boolean).join(', ') || `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
            const provLabel = resolved?.provinceNew || place?.state || '';
            const favKey = `point:${(resolved?.provinceNew || place?.state || '').toLowerCase()}|${(resolved?.ward || place?.suburb || place?.road || `${point.lat.toFixed(4)},${point.lng.toFixed(4)}`).toLowerCase()}`;
            return (
              <div className="panel-flat p-2.5 flex flex-wrap items-center justify-between gap-2" style={{ fontSize: 'var(--fs-micro)' }}>
                <span className="text-mist-400">
                  Lưu khu vực này hoặc chia sẻ Zalo / Facebook để nhận <b className="text-jade-400">+10 lượt</b>:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <FavoriteHeartButton
                    targetKey={favKey}
                    targetType="point"
                    label={locName}
                    province={provLabel}
                    priceM2={market?.median || bestPrice?.price_per_m2 || 0}
                    showText
                  />
                  <button
                    type="button"
                    className="chip chip-gold"
                    onClick={() => {
                      const shareUrl = `https://checkgiabds.online/?lat=${point.lat.toFixed(6)}&lng=${point.lng.toFixed(6)}`;
                      const mktStr = market ? `${formatPerM2(market.median)} (P25–P75: ${formatPerM2(market.p25)} – ${formatPerM2(market.p75)}, ${market.count} tin)` : 'Đang cập nhật';
                      const stStr = bestPrice ? `${formatPerM2(bestPrice.price_per_m2)} (${bestPrice.land_type})` : 'Chưa khớp đoạn đường';
                      const txt = `📍 Định giá tham chiếu: ${locName}\n• Trung vị thị trường: ${mktStr}\n• Bảng giá đất công bố: ${stStr}\n🔗 Xem chi tiết tại Định Giá Đất: ${shareUrl}`;
                      navigator.clipboard?.writeText(txt).catch(() => {});
                      setShareCopied(true);
                      setTimeout(() => setShareCopied(false), 2200);
                      claimShare('lookup_share', {
                        shared_item: `Báo cáo định giá: ${locName}`,
                        page_tab: 'lookup',
                        shared_url: shareUrl,
                      }).catch(() => {});
                    }}
                  >
                    {shareCopied ? '✓ Đã copy + cộng lượt!' : '📋 Copy báo cáo & Share (+10)'}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Bộ lọc loại đất + Bảng tổng hợp giá theo từng loại đất (Thổ cư / CLN / Nông nghiệp / TMD-SKC) */}
      {point && (
        <Panel>
          <SectionTitle
            kicker="Phân tách theo loại đất"
            title={`Chọn loại đất để đối chiếu tại ${areaScope.scope || wardLabel}`}
            right={
              <div className="flex flex-wrap items-center gap-1.5">
                {trend?.current && (
                  <span
                    className={`chip ${trend.delta_pct !== null && trend.delta_pct > 0 ? 'chip-clay' : trend.delta_pct !== null && trend.delta_pct < 0 ? 'chip-jade' : 'chip-gold'}`}
                    title={`Rada 5 ngày · cập nhật ${trend.current.snapshot_date}`}
                  >
                    {trend.delta_pct !== null
                      ? `Biến động: ${trend.delta_pct > 0 ? '+' : ''}${trend.delta_pct.toFixed(1).replace('.', ',')}%`
                      : `Rada mốc ${trend.current.snapshot_date}`}
                  </span>
                )}
                {(areaScope.wardCount > 0 || areaScope.nearbyCount > 0) && (
                  <span className="chip chip-jade">
                    {areaScope.wardCount} tin trong xã/phường · {areaScope.nearbyCount} tin lân cận
                  </span>
                )}
              </div>
            }
          />
          {areaScope.level === 'tinh' && (
            <div className="mb-3">
              <Banner tone="warn" title="Số liệu toàn tỉnh (tham chiếu)">
                Khu vực này hiện chưa đủ tin rao bán tại chỗ — hệ thống đang hiển thị số liệu toàn tỉnh {areaScope.scope} để tham chiếu, không phải giá riêng tại thửa đất.
              </Banner>
            </div>
          )}
          <div className="flex flex-wrap gap-2 mb-3">
            {LAND_BUCKETS.map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setLandBucket(b.key)}
                className={`chip ${landBucket === b.key ? 'chip-gold' : ''}`}
              >
                {b.short} ({bucketCounts[b.key]})
              </button>
            ))}
          </div>

          {byLandType.length > 0 ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
              {byLandType.map((s) => (
                <button
                  key={s.bucket}
                  type="button"
                  onClick={() => setLandBucket(landBucket === s.bucket ? 'all' : s.bucket)}
                  className={`panel-flat p-3 text-left transition-all ${landBucket === s.bucket ? 'border-gold-500/60 bg-gold-500/10' : ''}`}
                >
                  <div className="label-xs">{s.label}</div>
                  <div className="num font-semibold text-gold-400 mt-1" style={{ fontSize: 'var(--fs-subheading)' }}>{formatPerM2(s.median)}</div>
                  <div className="text-mist-400 mt-1" style={{ fontSize: 'var(--fs-micro)' }}>
                    {s.count} tin · {formatPerM2(s.p25)} – {formatPerM2(s.p75)}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-mist-400" style={{ fontSize: 'var(--fs-small)' }}>
              Chưa có đủ tin có phân loại loại đất tại khu vực này.
            </div>
          )}
        </Panel>
      )}

      {/* Biểu đồ biên độ dao động & biến động giá theo thời gian cho khu vực vừa tra cứu */}
      {point && (resolved?.provinceNew || resolved?.provinceOld) && (
        <PriceHistoryChart
          province={resolved?.provinceNew || resolved?.provinceOld || ''}
          district={effectiveDistrict}
          initialLandGroup={
            landBucket === 'o'
              ? 'o'
              : landBucket === 'cln' || landBucket === 'nn_other'
                ? 'nn'
                : 'all'
          }
          onDistrictClear={effectiveDistrict ? () => setDistrictPick('') : undefined}
        />
      )}

      {point && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Panel>
            <SectionTitle
              kicker="Bảng giá đất công bố · quyết định thật"
              title="Đoạn đường & loại đất khớp với vị trí"
              right={<span className="chip">{priceRows.length} dòng</span>}
            />
            {priceRows.length === 0 ? (
              <Empty
                title="Chưa có dòng bảng giá đất công bố khớp bộ lọc"
                hint={
                  landBucket !== 'all'
                    ? 'Thử chuyển bộ lọc loại đất phía trên sang "Tất cả" hoặc nạp thêm quyết định bảng giá đất cho tỉnh này ở tab Kho bảng giá.'
                    : 'Hệ thống chỉ nhận bảng giá từ quyết định thật của tỉnh — không dùng số liệu mẫu. Có file quyết định (PDF/CSV/JSON) hoặc chạy Agent Deep Research ở tab Bảng giá đất công bố.'
                }
              />
            ) : (
              <div className="scroller -mx-1 max-h-[440px] overflow-y-auto">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Đường / vị trí</th>
                      <th>Loại đất</th>
                      <th>Giá công bố</th>
                      <th>QĐ · nguồn</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceRows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <div className="text-mist-100 font-medium">{r.road || r.ward}</div>
                          <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                            {[r.segment, r.ward, r.district_old].filter(Boolean).join(' · ')}
                            {r.is_sample && <span className="chip chip-clay ml-1">MẪU</span>}
                          </div>
                        </td>
                        <td className="text-mist-200 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>{r.land_type}</td>
                        <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(r.price_per_m2)}</td>
                        <td>
                          <div className="num text-mist-300 whitespace-nowrap">{r.decision_no}</div>
                          <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>{r.effective_date || '—'}</div>
                          {r.source_url && (
                            <a href={r.source_url} target="_blank" rel="noreferrer" className="text-jade-400 inline-flex items-center gap-1" style={{ fontSize: 'var(--fs-micro)' }}>
                              văn bản gốc <ExternalLink className="w-3 h-3" />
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
              title={market ? `${market.count} tin · ${areaScope.scope}` : 'Chưa đủ dữ liệu thị trường'}
              right={districtsInProvince.length > 1 ? (
                <select className="field max-w-[200px]" value={effectiveDistrict} onChange={(e) => setDistrictPick(e.target.value)} aria-label="Chọn quận/huyện">
                  <option value="">Tự động quanh vị trí</option>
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
                  <div className="flex justify-between label-xs mb-1"><span>Phân bố giá/m²</span><span>{formatPerM2(market.min)} → {formatPerM2(market.max)}</span></div>
                  <div className="flex items-end gap-1 h-20">
                    {histogram.map((b, i) => (
                      <div key={i} className="flex-1 flex flex-col justify-end" title={`${formatPerM2(b.from)} · ${b.count} tin`}>
                        <div className="w-full rounded-t-md transition-all" style={{ height: `${Math.max(4, (b.count / maxBucket) * 100)}%`, background: i === 5 ? 'linear-gradient(180deg,#F2C86E,#C4922F)' : 'linear-gradient(180deg,rgba(107,232,178,0.6),rgba(61,220,151,0.25))' }} />
                      </div>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5">
                  {market.byDistrict.slice(0, 6).map((d) => (
                    <div key={d.name} className="flex items-center gap-2">
                      <span className="text-mist-300 w-36 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{d.name} ({d.count})</span>
                      <div className="flex-1"><Bar value={d.median} max={market.byDistrict[0].median} /></div>
                      <span className="num text-mist-200 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>{formatPerM2(d.median)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <Empty title="Chưa đủ tin cho bộ lọc loại đất này" hint="Chọn 'Tất cả' ở bộ lọc loại đất phía trên hoặc tăng bán kính tìm kiếm." />
            )}
          </Panel>
        </div>
      )}

      {point && filteredRows.length > 0 && (
        <Panel>
          <SectionTitle
            kicker="Tin tham chiếu · 100% có nguồn thật"
            title={`Rao bán xung quanh ${wardLabel}`}
            right={<span className="chip">{filteredRows.length} tin khớp</span>}
          />
          <div className="scroller -mx-1">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tiêu đề &amp; nguồn</th>
                  <th>Loại đất</th>
                  <th>Khu vực / Cách</th>
                  <th>DT</th>
                  <th>Giá</th>
                  <th>/m²</th>
                  <th>Đăng</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice(0, 25).map((l) => {
                  const sameWard = Boolean(resolved?.ward && l.ward && normalize(l.ward) === normalize(resolved.ward));
                  return (
                    <tr key={l.id || l.url}>
                      <td className="max-w-[300px]">
                        <a href={l.url} target="_blank" rel="noreferrer" className="text-mist-100 hover:text-gold-400 inline-flex items-start gap-1">
                          <span>{l.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 mt-1 text-mist-400" />
                        </a>
                        <div className="text-mist-400 flex flex-wrap gap-1.5 mt-0.5" style={{ fontSize: 'var(--fs-micro)' }}>
                          <span>{l.source}</span>
                          {sameWard && <span className="text-jade-400 font-semibold">· cùng xã/phường</span>}
                        </div>
                      </td>
                      <td className="whitespace-nowrap">
                        <span className={`chip ${l.land_type === 'CLN' || l.land_group === 'nn' ? 'chip-jade' : l.land_group === 'o' ? 'chip-gold' : ''}`}>
                          {landTypeLabel(l.land_type || l.kind)}
                        </span>
                      </td>
                      <td className="text-mist-300 whitespace-nowrap">
                        <div>{l.ward || l.district || '—'}</div>
                        <div className="text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
                          {[l.district, typeof l.distance_km === 'number' ? `~${l.distance_km.toFixed(1)} km` : ''].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td className="num text-mist-300 whitespace-nowrap">{l.area_m2 ? `${l.area_m2.toLocaleString('vi-VN')} m²` : '—'}</td>
                      <td className="num text-mist-200 whitespace-nowrap">{formatVnd(l.price_vnd)}</td>
                      <td className="num text-gold-400 whitespace-nowrap">{formatPerM2(l.price_per_m2)}</td>
                      <td className="text-mist-400 whitespace-nowrap" style={{ fontSize: 'var(--fs-micro)' }}>{l.posted_text || l.collected_at?.slice(0, 10) || '—'}</td>
                    </tr>
                  );
                })}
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
            districtOld: resolved?.districtOld || place?.district || effectiveDistrict,
            landPrice: bestPrice
              ? { road: bestPrice.road, type: bestPrice.land_type, price: bestPrice.price_per_m2, decision: bestPrice.decision_no, effective: bestPrice.effective_date, sample: bestPrice.is_sample }
              : null,
            market: market ? { median: market.median, p25: market.p25, p75: market.p75, count: market.count, scope: areaScope.scope } : null,
            margin: marginVsState ?? marginVsProv,
            listings: filteredRows.slice(0, 25).map((l) => ({ t: l.title, a: l.area_m2, p: l.price_vnd, ppm2: l.price_per_m2, d: [l.ward, l.district, l.land_type].filter(Boolean).join(' · '), at: l.posted_text })),
          }}
        />
      )}

      {/* Dashboard Tổng quan biến động giá theo khu vực & 34 tỉnh/thành (chỉ mở sau khi đăng nhập) */}
      {user ? (
        <MarketPulseDashboard
          onExploreProvince={(provName) => {
            setInput(provName);
            locate(provName);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      ) : (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 chip chip-gold !py-0.5 !px-2">
                <Lock className="w-3 h-3" /> Dành cho thành viên đã đăng nhập (Miễn phí)
              </div>
              <h3 className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-heading)' }}>
                Mở khoá Bản đồ nhiệt 34 tỉnh, 3.675 lớp Quy hoạch &amp; Bảng giá 157.551 đoạn đường
              </h3>
              <p className="text-mist-300" style={{ fontSize: 'var(--fs-small)' }}>
                Bạn đang ở chế độ trải nghiệm nhanh (3 lượt/ngày). Đăng nhập 1 chạm bằng Google (Gmail) để nhận <b>10 lượt/ngày</b> và mở toàn bộ 5 mục chuyên sâu bên trái.
              </p>
            </div>
            <button type="button" onClick={() => openAuthModal('login')} className="btn btn-gold !min-h-[44px] shrink-0">
              <LogIn className="w-4 h-4" /> Đăng nhập Google miễn phí
            </button>
          </div>
        </Panel>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        {[
          { icon: <MapIcon className="w-4 h-4" />, t: 'Địa chính cũ & mới + Bản đồ QH', d: '34 tỉnh sau sáp nhập và 63 tỉnh trước 1/7/2025, bật/tắt lớp quy hoạch trực tiếp trên Google Map thật.' },
          { icon: <Crosshair className="w-4 h-4" />, t: 'Đủ mọi loại đất (Thổ cư & CLN)', d: 'Tách rõ giá đất ở (ODT/ONT), đất trồng cây lâu năm (CLN), đất lúa, TMD/SKC từ quyết định địa phương & tin thật.' },
          { icon: <Search className="w-4 h-4" />, t: 'Giá xung quanh theo thời gian thực', d: 'Kết hợp kho đa nguồn (Nhà Tốt, Homedy, Alonhadat, Mogi) và truy vấn trực tiếp theo toạ độ từng xã/phường.' },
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
