import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, BarChart3, MapPin, X } from 'lucide-react';
import { fetchMarketHeatmap, fmtDeltaPct, type MarketHeatmapData } from '../lib/analytics';
import { trackEvent } from '../lib/tracker';
import { useAdmin } from '../lib/auth';
import { useQuota } from '../lib/quota';
import MarketHeatmap from './MarketHeatmap';
import ProvinceTrendTable from './ProvinceTrendTable';
import PriceHistoryChart from './PriceHistoryChart';
import AreaDrilldownExplorer from './AreaDrilldownExplorer';
import FavoriteHeartButton from './FavoriteHeartButton';

type Props = {
  /** Tỉnh mặc định khi mở (để trống = chỉ mở khung drilldown khi người dùng bấm vào 1 tỉnh) */
  defaultProvince?: string;
  /** Callback khi người dùng muốn nhảy sang tra cứu bản đồ hoặc bảng giá thị trường của tỉnh đó */
  onExploreProvince?: (provinceName: string) => void;
};

export default function MarketPulseDashboard({ defaultProvince = '', onExploreProvince }: Props) {
  const { user, isSuperAdmin } = useAdmin();
  const { consume } = useQuota();
  const [landGroup, setLandGroup] = useState('all');
  const [windowKey, setWindowKey] = useState<'7d' | '14d' | '30d'>('14d');
  const [data, setData] = useState<MarketHeatmapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedProvince, setSelectedProvince] = useState(defaultProvince);
  const [selectedDistrict, setSelectedDistrict] = useState('');
  const [selectedWard, setSelectedWard] = useState('');
  const [selectedRoad, setSelectedRoad] = useState('');
  const drillRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchMarketHeatmap({ landGroup, window: windowKey })
      .then((res) => {
        if (alive) setData(res);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [landGroup, windowKey]);

  const activeProv = useMemo(
    () => data?.provinces.find((p) => p.name === selectedProvince) || null,
    [data, selectedProvince],
  );

  const handleSelect = async (provName: string, distName = '') => {
    const ok = await consume('market_drilldown', distName ? `${provName}|${distName}` : provName);
    if (!ok) return;
    setSelectedProvince(provName);
    setSelectedDistrict(distName);
    setSelectedWard('');
    setSelectedRoad('');
    trackEvent('heatmap_click', {
      tab: 'atlas',
      target: distName ? `${distName}, ${provName}` : provName,
      userRole: isSuperAdmin ? 'super_admin' : user ? 'user' : 'guest',
    });
    // Cuộn mượt tới khu vực biểu đồ chi tiết vừa mở
    requestAnimationFrame(() => {
      drillRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  return (
    <div className="space-y-4">
      {/* 1. Treemap Heatmap kiểu Kalodata + 4 thẻ Chỉ số cốt lõi */}
      <MarketHeatmap
        data={data}
        loading={loading}
        selectedProvince={selectedProvince}
        selectedDistrict={selectedDistrict}
        landGroup={landGroup}
        windowKey={windowKey}
        onLandGroupChange={setLandGroup}
        onWindowChange={setWindowKey}
        onSelect={handleSelect}
      />

      {/* 2. Khung Đào sâu (Drilldown) khi người dùng bấm vào bất kỳ tỉnh/thành hoặc quận/huyện nào */}
      <div ref={drillRef}>
        {activeProv && (
          <div className="space-y-3 rounded-[22px] p-1 bg-gradient-to-b from-gold-400/20 via-jade-400/10 to-transparent">
            <div className="panel p-4 sm:p-5 space-y-4 !border-gold-400/30">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="chip chip-gold">
                    <BarChart3 className="w-3.5 h-3.5" aria-hidden /> Đang đào sâu
                  </span>
                  <h3 className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-heading)' }}>
                    {[selectedRoad, selectedWard, selectedDistrict, activeProv.short_name].filter(Boolean).join(' · ')}
                  </h3>
                  {activeProv.delta_pct !== null && (
                    <span className={`chip num ${activeProv.delta_pct >= 0 ? 'chip-jade' : 'chip-clay'}`}>
                      {activeProv.delta_pct >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                      {fmtDeltaPct(activeProv.delta_pct)} ({windowKey})
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <FavoriteHeartButton
                    targetKey={`area:${activeProv.slug}|${selectedDistrict}|${selectedWard}|${selectedRoad}`.toLowerCase()}
                    targetType={selectedRoad ? 'road' : selectedWard ? 'ward' : selectedDistrict ? 'district' : 'province'}
                    label={[selectedRoad, selectedWard, selectedDistrict, activeProv.short_name].filter(Boolean).join(' · ')}
                    province={activeProv.short_name}
                    priceM2={activeProv.median}
                    showText
                  />
                  {onExploreProvince && (
                    <button
                      type="button"
                      onClick={() => onExploreProvince(activeProv.short_name)}
                      className="btn btn-gold !min-h-[34px] !py-1 !px-3 text-xs"
                    >
                      <MapPin className="w-3.5 h-3.5" aria-hidden /> Tra cứu bản đồ {activeProv.short_name}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProvince('');
                      setSelectedDistrict('');
                      setSelectedWard('');
                      setSelectedRoad('');
                    }}
                    className="btn btn-ghost !min-h-[34px] !py-1 !px-2.5 text-xs"
                    aria-label="Đóng khung đào sâu"
                  >
                    <X className="w-4 h-4" /> Đóng
                  </button>
                </div>
              </div>

              {/* Biểu đồ biên độ 3 đường kiểu Batdongsan tự động phóng to theo Tỉnh -> Quận -> Phường -> Đường */}
              <PriceHistoryChart
                province={activeProv.name}
                district={selectedDistrict}
                ward={selectedWard}
                road={selectedRoad}
                initialLandGroup={landGroup}
                compact
                onDistrictClear={() => {
                  setSelectedDistrict('');
                  setSelectedWard('');
                  setSelectedRoad('');
                }}
              />

              {/* Bảng đào sâu 4 cấp: Quận/Huyện (cũ) -> Phường/Xã (mới) -> Từng con đường (biên độ + tăng/giảm + sparkline + giá công bố) */}
              <AreaDrilldownExplorer
                province={activeProv.name}
                shortProvince={activeProv.short_name}
                district={selectedDistrict}
                ward={selectedWard}
                road={selectedRoad}
                landGroup={landGroup}
                windowKey={windowKey}
                onChangeScope={({ district: d, ward: w, road: r }) => {
                  setSelectedDistrict(d);
                  setSelectedWard(w);
                  setSelectedRoad(r);
                }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 3. Bảng xếp hạng 34 tỉnh/thành kèm Sparkline xu hướng (kiểu Kalodata) */}
      <ProvinceTrendTable
        provinces={data?.provinces || []}
        loading={loading}
        selectedProvince={selectedProvince}
        onSelect={(provName) => handleSelect(provName, '')}
      />
    </div>
  );
}
