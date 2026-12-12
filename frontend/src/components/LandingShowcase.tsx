import { Suspense, lazy, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CheckCircle2,
  Compass,
  Layers,
  Lock,
  LogIn,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { fetchMarketHeatmap, fmtDeltaPct, fmtTrM2, type MarketHeatmapData } from '../lib/analytics';

const ThreeLayerShowcase3D = lazy(() => import('./ThreeLayerShowcase3D'));

type Props = {
  totalListings: number;
  totalLandPrices: number;
  onLogin: () => void;
  onTryGuest: () => void;
  onOpenLegal: (tab: 'privacy' | 'terms' | 'disclaimer') => void;
};

export default function LandingShowcase({
  totalListings,
  totalLandPrices,
  onLogin,
  onTryGuest,
  onOpenLegal,
}: Props) {
  const [hm, setHm] = useState<MarketHeatmapData | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  useEffect(() => {
    fetchMarketHeatmap({ landGroup: 'all', window: '14d' }).then(setHm).catch(() => setHm(null));
  }, []);

  const topSix = (hm?.provinces || []).slice(0, 6);
  const sum = hm?.summary;

  return (
    <div className="space-y-8 pb-8">
      {/* 1. HERO FULL-BLEED NANO BANANA 3 + 2.5D PARALLAX */}
      <section
        data-hero-dark="true"
        className="relative rounded-[22px] sm:rounded-[28px] overflow-hidden border border-gold-400/25 shadow-2xl"
        style={{ minHeight: 'min(70vh, 600px)' }}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = (e.clientX - rect.left) / rect.width - 0.5;
          const ny = (e.clientY - rect.top) / rect.height - 0.5;
          setTilt({ x: nx * -16, y: ny * -12 });
        }}
        onMouseLeave={() => setTilt({ x: 0, y: 0 })}
      >
        <img
          src="/assets/landing-hero.jpg"
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover select-none pointer-events-none transition-transform duration-300 ease-out will-change-transform"
          style={{ transform: `scale(1.06) translate3d(${tilt.x}px, ${tilt.y}px, 0)` }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(100deg, rgba(6,12,9,0.95) 0%, rgba(6,12,9,0.84) 44%, rgba(6,12,9,0.34) 78%, rgba(6,12,9,0.58) 100%)',
          }}
        />
        <div
          className="absolute inset-x-0 bottom-0 h-28 pointer-events-none"
          style={{ background: 'linear-gradient(180deg, transparent, rgba(7,13,10,0.96))' }}
        />

        <div className="relative z-10 p-4 sm:p-10 lg:p-12 flex flex-col justify-between h-full min-h-[min(70vh,600px)]">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span className="chip chip-jade chip-dot text-[11px] sm:text-xs">Dữ liệu thật · Cập nhật hằng ngày</span>
            <span className="chip chip-gold text-[11px] sm:text-xs">Chuẩn 34 tỉnh/thành mới</span>
          </div>

          <div className="max-w-2xl my-5 sm:my-8">
            <motion.h1
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="font-display font-extrabold text-mist-50 tracking-tight"
              style={{ fontSize: 'clamp(1.65rem, 4.2vw, 3.35rem)', lineHeight: 1.08 }}
            >
              Định giá đất &amp; soi quy hoạch{' '}
              <span className="text-gradient">từ dữ liệu thật toàn quốc.</span>
            </motion.h1>

            <motion.p
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
              className="text-mist-200 mt-3 sm:mt-4 max-w-xl leading-relaxed"
              style={{ fontSize: 'clamp(0.88rem, 1.3vw, 1.06rem)' }}
            >
              Đối chiếu tức thì <b className="text-gold-300">Bảng giá đất công bố</b> với <b className="text-jade-300">Trung vị giá thị trường</b> từng loại đất (Thổ cư, CLN, Nhà phố, Căn hộ), phủ trực tiếp <b>5.070 lớp quy hoạch</b> lên Google Vệ tinh và theo dõi biểu đồ biến động giá theo thời gian.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="mt-5 sm:mt-7 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3"
            >
              <button
                type="button"
                onClick={onLogin}
                className="btn btn-gold w-full sm:w-auto !min-h-[48px] sm:!min-h-[52px] !px-4 sm:!px-6 !py-2.5 !rounded-2xl !whitespace-normal text-center leading-snug text-[0.88rem] sm:text-[0.95rem] shadow-[0_12px_36px_rgba(232,180,74,0.28)]"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Đăng nhập Google miễn phí (10 lượt/ngày)</span>
              </button>
              <button
                type="button"
                onClick={onTryGuest}
                className="btn w-full sm:w-auto !min-h-[46px] sm:!min-h-[52px] !px-5 !rounded-2xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/15 text-mist-100 text-[0.88rem] sm:text-[0.92rem]"
              >
                Trải nghiệm nhanh (3 lượt/ngày) <ArrowRight className="w-4 h-4 text-gold-400 shrink-0" />
              </button>
            </motion.div>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-jade-400" /> Không cần thẻ thanh toán</span>
              <span className="inline-flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5 text-jade-400" /> Tự làm mới lượt lúc 00:00 mỗi ngày</span>
              <span className="inline-flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-gold-400" /> Bảo mật dữ liệu chuẩn pháp luật VN</span>
            </div>
          </div>

          {/* 4 chỉ số kho dữ liệu thật */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2">
            {[
              { lbl: 'Tin rao bán thật', val: `${(totalListings || 110765).toLocaleString('vi-VN')}+`, sub: 'tách Đất ở / Nhà phố / Căn hộ / CLN', tone: 'text-gold-400' },
              { lbl: 'Đoạn đường công bố', val: `${(totalLandPrices || 573821).toLocaleString('vi-VN')}`, sub: '34/34 tỉnh · quyết định thật', tone: 'text-jade-400' },
              { lbl: 'Lớp bản đồ quy hoạch', val: '5.070', sub: 'phủ trực tiếp Google Vệ tinh', tone: 'text-mist-50' },
              { lbl: 'Phủ sóng toàn quốc', val: '34 / 34', sub: 'tỉnh/thành mới & 63 tỉnh cũ', tone: 'text-gold-300' },
            ].map((s) => (
              <div
                key={s.lbl}
                className="rounded-2xl p-3.5 border border-white/[0.10] backdrop-blur-md"
                style={{ background: 'rgba(8, 15, 12, 0.72)' }}
              >
                <div className="label-xs">{s.lbl}</div>
                <div className={`num font-display font-extrabold text-xl sm:text-2xl mt-0.5 ${s.tone}`}>{s.val}</div>
                <div className="text-mist-400 mt-0.5" style={{ fontSize: '11px' }}>{s.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 2. THÔNG TIN CHUNG MẶT BẰNG GIÁ TOÀN QUỐC (XEM TRƯỚC -> MUỐN VÀO SÂU THÌ ĐĂNG NHẬP) */}
      <section className="panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="label-xs text-gold-400">Tổng quan mặt bằng giá chung · Cập nhật hằng ngày</div>
            <h2 className="font-display font-bold text-mist-50 mt-1" style={{ fontSize: 'var(--fs-heading)' }}>
              Nhịp thị trường 6 địa phương thanh khoản lớn nhất
            </h2>
            <p className="text-mist-400 mt-0.5" style={{ fontSize: 'var(--fs-small)' }}>
              Khách chưa đăng nhập xem tổng quan cấp tỉnh. Đăng nhập Gmail miễn phí để mở sâu quận/huyện, biểu đồ biên độ 3 đường và tra cứu từng thửa đất.
            </p>
          </div>
          {sum && (
            <div className="chip chip-gold num !whitespace-normal text-left leading-snug">
              Trung vị toàn quốc: <b>{fmtTrM2(sum.national_median)}</b> · {sum.up_count} tỉnh tăng / {sum.down_count} tỉnh giảm
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {topSix.map((p) => (
            <div
              key={p.slug}
              className="panel-flat p-4 flex flex-col justify-between gap-3 hover:border-gold-400/35 transition-[border-color,transform] duration-200 hover:-translate-y-0.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-display font-bold text-mist-50">{p.short_name}</div>
                  <div className="text-mist-400 num" style={{ fontSize: '11px' }}>
                    {p.n_total.toLocaleString('vi-VN')} tin thật · {p.districts.length} quận/huyện
                  </div>
                </div>
                {p.delta_pct !== null && (
                  <span className={`chip !py-0.5 !px-2 num ${p.delta_pct >= 0 ? 'chip-jade' : 'chip-clay'}`}>
                    {p.delta_pct >= 0 ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
                    {fmtDeltaPct(p.delta_pct)}
                  </span>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-white/[0.06]">
                <div>
                  <div className="text-mist-400" style={{ fontSize: '11px' }}>Trung vị cấp tỉnh</div>
                  <div className="num font-display font-extrabold text-gold-400 text-lg">{fmtTrM2(p.median)}</div>
                </div>
                <button
                  type="button"
                  onClick={onLogin}
                  className="chip hover:border-gold-400/40 text-mist-200"
                >
                  <Lock className="w-3 h-3 text-gold-400" /> Xem sâu quận/xã
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 3. KIẾN TRÚC DỮ LIỆU 3 LỚP — MÔ HÌNH MOTION 3D THREE.JS TƯƠNG TÁC */}
      <section className="grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 items-stretch">
        <div className="panel overflow-hidden flex flex-col !p-0">
          <Suspense
            fallback={
              <div className="relative flex-1 min-h-[360px] bg-black/40">
                <img
                  src="/assets/landing-zoning-layers.jpg"
                  alt="Kiến trúc dữ liệu địa chính 3 lớp"
                  className="w-full h-full object-cover"
                />
              </div>
            }
          >
            <ThreeLayerShowcase3D />
          </Suspense>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          {[
            {
              icon: Compass,
              title: 'Định giá theo toạ độ',
              desc: 'Dán link Google Maps, toạ độ WGS84 hoặc VN-2000 để đối chiếu ngay bảng giá đất công bố với trung vị thị trường xung quanh.',
            },
            {
              icon: Layers,
              title: 'Quy hoạch trên Google Vệ tinh',
              desc: 'Bật/tắt 5.070 lớp quy hoạch sử dụng đất, kéo độ mờ 0%–100% và bấm xem thông tin 32,8 triệu thửa đất công khai.',
            },
            {
              icon: TrendingUp,
              title: 'Biên độ dao động 3 đường',
              desc: 'Theo dõi đường giá cao nhất (P90), phổ biến nhất (Trung vị) và thấp nhất (P10) để tránh mua hớ lúc thị trường biến động.',
            },
            {
              icon: BarChart3,
              title: 'Bản đồ nhiệt 34 tỉnh/thành',
              desc: 'Quan sát nhanh vùng nào đang tăng nóng hay điều chỉnh giảm trên Treemap, cần chi tiết mới bấm đào sâu.',
            },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="panel p-4 flex flex-col justify-between gap-2">
                <div>
                  <span className="icon-tile mb-3"><Icon className="w-4 h-4" /></span>
                  <h3 className="font-display font-bold text-mist-50" style={{ fontSize: 'var(--fs-subheading)' }}>
                    {f.title}
                  </h3>
                  <p className="text-mist-400 mt-1.5 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
                    {f.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. BẢNG SO SÁNH GÓI TRẢI NGHIỆM MIỄN PHÍ */}
      <section className="panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="label-xs text-jade-400">Minh bạch hạn mức · Làm mới 00:00 mỗi ngày</div>
            <h2 className="font-display font-bold text-mist-50 mt-0.5" style={{ fontSize: 'var(--fs-heading)' }}>
              Bắt đầu miễn phí — Mở khoá trọn bộ khi đăng nhập Gmail
            </h2>
          </div>
          <button type="button" onClick={onLogin} className="btn btn-gold !min-h-[40px] text-sm">
            <Sparkles className="w-4 h-4" /> Nhận ngay 10 lượt/ngày miễn phí
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-3">
          <div className="panel-flat p-4 space-y-2.5">
            <div className="label-xs">Khách vãng lai</div>
            <div className="font-display font-extrabold text-mist-50 text-xl">0đ · Chưa đăng nhập</div>
            <ul className="space-y-1.5 text-mist-300 text-xs">
              <li>• Xem Trang chủ tổng quan mặt bằng giá chung</li>
              <li>• <b>3 lượt</b> trải nghiệm nhanh tra cứu toạ độ / ngày</li>
              <li>• Khoá 5 mục chuyên sâu (Quy hoạch, Bảng giá, Toàn cảnh, Dự án, Tin nóng)</li>
            </ul>
            <button type="button" onClick={onTryGuest} className="btn btn-ghost w-full !min-h-[38px] text-xs mt-2">
              Vào trải nghiệm nhanh
            </button>
          </div>

          <div className="panel-flat p-4 space-y-2.5 !border-gold-400/45 bg-gold-500/[0.05]">
            <div className="flex items-center justify-between">
              <span className="label-xs text-gold-400">Khuyên dùng · 1 chạm Google</span>
              <span className="chip chip-gold !py-0 !px-2">Miễn phí 100%</span>
            </div>
            <div className="font-display font-extrabold text-gold-300 text-xl">Thành viên Gmail Free</div>
            <ul className="space-y-1.5 text-mist-200 text-xs">
              <li>• <b>10 lượt</b> tra cứu định giá đầy đủ / ngày</li>
              <li>• <b>15 lượt</b> soi thửa GIS &amp; mở đủ 3.675 lớp QH</li>
              <li>• <b>10 lượt</b> đào sâu quận/huyện &amp; biểu đồ 3 đường</li>
              <li>• Lưu hồ sơ dự án &amp; xuất video trải nghiệm</li>
            </ul>
            <button type="button" onClick={onLogin} className="btn btn-gold w-full !min-h-[38px] text-xs mt-2">
              <LogIn className="w-3.5 h-3.5" /> Đăng nhập bằng Gmail ngay
            </button>
          </div>

          <div className="panel-flat p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="label-xs text-jade-400">Giai đoạn sắp ra mắt</span>
              <span className="chip chip-jade !py-0 !px-2">Chưa mở bán</span>
            </div>
            <div className="font-display font-extrabold text-mist-50 text-xl">Gói Pro Môi giới / Sàn</div>
            <ul className="space-y-1.5 text-mist-300 text-xs">
              <li>• <b>100+ lượt</b> tra cứu &amp; soi thửa mỗi ngày</li>
              <li>• Không giới hạn lịch sử giá &amp; xuất CSV/PDF</li>
              <li>• Xuất 15 video HD gắn thương hiệu/SĐT riêng</li>
              <li>• Đăng ký Waitlist nhận 14 ngày trải nghiệm sớm</li>
            </ul>
            <button type="button" onClick={onLogin} className="btn btn-ghost w-full !min-h-[38px] text-xs mt-2">
              Đăng nhập để giữ suất ưu tiên
            </button>
          </div>
        </div>
      </section>

      {/* 5. CAM KẾT PHÁP LÝ & BẢO MẬT DỮ LIỆU CÁ NHÂN */}
      <footer className="panel-flat p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 text-mist-400" style={{ fontSize: 'var(--fs-micro)' }}>
        <div className="flex items-start gap-2.5 max-w-2xl">
          <ShieldCheck className="w-4 h-4 text-jade-400 shrink-0 mt-0.5" />
          <span>
            Nền tảng tra cứu dữ liệu bất động sản công khai (hiện chưa thực hiện giao dịch mua bán hay thu phí). Số liệu giá &amp; quy hoạch mang tính tham khảo, không thay thế chứng thư thẩm định giá hay trích lục địa chính chính thức.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => onOpenLegal('privacy')} className="text-mist-200 hover:text-gold-400 underline underline-offset-2">
            Bảo mật &amp; Dữ liệu cá nhân
          </button>
          <button type="button" onClick={() => onOpenLegal('terms')} className="text-mist-200 hover:text-gold-400 underline underline-offset-2">
            Điều khoản sử dụng
          </button>
          <button type="button" onClick={() => onOpenLegal('disclaimer')} className="text-mist-200 hover:text-gold-400 underline underline-offset-2">
            Miễn trừ giá &amp; quy hoạch
          </button>
        </div>
      </footer>
    </div>
  );
}
