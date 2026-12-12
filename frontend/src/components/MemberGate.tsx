import { CheckCircle2, Lock, LogIn, ShieldCheck, Sparkles } from 'lucide-react';
import { useAdmin } from '../lib/auth';

type GateFeature = 'project' | 'zoning' | 'market' | 'land' | 'atlas' | 'news';

const META: Record<
  GateFeature,
  {
    badge: string;
    title: string;
    subtitle: string;
    bullets: string[];
    previewImg?: string;
  }
> = {
  project: {
    badge: 'Hồ sơ dự án · Thành viên miễn phí',
    title: 'Đăng nhập để mở Hồ sơ dự án & Xuất Video',
    subtitle: 'Lưu danh sách dự án quan tâm, tổng hợp bảng so sánh giá khu vực và xuất video hồ sơ chuyên nghiệp.',
    bullets: [
      'Lưu tối đa 3 hồ sơ dự án cá nhân miễn phí',
      'Xuất video hồ sơ định giá gửi khách qua Zalo / TikTok',
      'Đồng bộ dữ liệu thật từ 110.700+ tin rao & 573.821 đoạn đường giá công bố',
    ],
    previewImg: '/assets/hero-project-maquette.jpg',
  },
  zoning: {
    badge: 'Bản đồ quy hoạch · 5.070 lớp · 32,8M thửa',
    title: 'Đăng nhập để mở 5.070 lớp Quy hoạch & 32,8 triệu Thửa đất',
    subtitle: 'Chồng lớp quy hoạch sử dụng đất trực tiếp lên ảnh Google Vệ tinh sắc nét, kéo độ mờ 0%–100% và bấm xem diện tích, ranh thửa & cờ QHXD.',
    bullets: [
      'Mở đầy đủ 5.070 lớp quy hoạch & 14.440 phường/xã phủ 34/34 tỉnh/thành',
      'Tra diện tích, ranh giới thửa & báo cáo định giá 3 khối trên 32,8 triệu thửa đất',
      'Chuyển thẳng từ điểm vừa bấm trên bản đồ sang định giá 1 chạm',
    ],
    previewImg: '/assets/landing-zoning-layers.jpg',
  },
  market: {
    badge: 'Bảng giá thị trường · 110.700+ tin rao thật',
    title: 'Đăng nhập để tra cứu 110.700+ tin thị trường & biểu đồ 3 đường',
    subtitle: 'Tra chi tiết giá rao bán thực tế theo từng tuyến đường, phường/xã và mã loại đất (ODT, ONT, CLN, LUC, TMD, SKC) kèm biểu đồ biên độ 3 đường.',
    bullets: [
      'Tách biệt rõ Bảng giá đất công bố và Trung vị giá thị trường rao bán',
      'Lọc nhanh theo tên đường, xã/phường hoặc đào sâu 4 cấp Tỉnh → Quận → Phường → Đường',
      'Xem biểu đồ biến động giá cao nhất (P90) · phổ biến · thấp nhất (P10)',
    ],
    previewImg: '/assets/hero-terrain.jpg',
  },
  land: {
    badge: 'Bảng giá đất công bố · 573.821 đoạn đường · 34/34 tỉnh',
    title: 'Đăng nhập để tra cứu 573.821 dòng Bảng giá đất công bố',
    subtitle: 'Tra cứu trực tiếp mức giá VT1–VT5 theo từng tuyến đường, quận/huyện, phường/xã và loại đất (ODT, ONT, TMD, SKC, CLN, LUC…) phủ kín 34/34 tỉnh/thành.',
    bullets: [
      '573.821 dòng bảng giá đất công bố thật, phủ kín 34/34 tỉnh/thành mới sau sáp nhập',
      'Tìm tức thì theo tên đường, khu vực, loại đất và lọc riêng bản số hóa 2026',
      'Đính kèm số Quyết định/Nghị quyết HĐND, giá vị trí 1–5 và liên kết nguồn đối chiếu',
    ],
    previewImg: '/assets/hero-terrain.jpg',
  },
  atlas: {
    badge: 'Toàn cảnh thị trường · 34 tỉnh/thành',
    title: 'Đăng nhập để mở Bản đồ nhiệt Treemap & Bảng 34 tỉnh Sparkline',
    subtitle: 'Quan sát ngay vùng nào đang tăng giá hay điều chỉnh giảm trên toàn quốc, bấm 1 chạm đào sâu tới từng quận/huyện.',
    bullets: [
      'Bản đồ nhiệt Treemap kèm chế độ hiển thị quận/huyện con trực quan',
      'Bảng xếp hạng 34 tỉnh/thành kèm đường xu hướng (sparkline) thật',
      '10 lượt đào sâu biểu đồ biên độ 3 đường mỗi ngày hoàn toàn miễn phí',
    ],
    previewImg: '/assets/hero-atlas-vietnam.jpg',
  },
  news: {
    badge: 'Tin nóng BĐS · Cập nhật hằng ngày lúc 09:00',
    title: 'Đăng nhập để theo dõi Tin nóng BĐS & Biến động quy hoạch',
    subtitle: 'Tổng hợp liên kết tin tức thị trường, bảng giá đất mới và hạ tầng trọng điểm tự động mỗi sáng từ 5 báo lớn.',
    bullets: [
      'Cập nhật tự động hằng ngày từ VnExpress, CafeF, Dân Trí, Thanh Niên, Tuổi Trẻ',
      'Lọc nhanh theo chủ đề Bảng giá đất, Quy hoạch, Hạ tầng, Thị trường',
      '100% miễn phí cho tài khoản đăng nhập bằng Gmail',
    ],
    previewImg: '/assets/hero-news-skyline.jpg',
  },
};

export default function MemberGate({ feature }: { feature: GateFeature }) {
  const { openAuthModal } = useAdmin();
  const info = META[feature];

  return (
    <div data-hero-dark="true" className="relative rounded-2xl sm:rounded-[26px] overflow-hidden border border-gold-400/25 shadow-2xl min-h-[min(70vh,540px)] flex items-center justify-center p-3 sm:p-8">
      {info.previewImg && (
        <img
          src={info.previewImg}
          alt=""
          aria-hidden
          className="absolute inset-0 w-full h-full object-cover scale-105 blur-[7px] opacity-30 pointer-events-none select-none"
        />
      )}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(circle at 50% 25%, rgba(16, 40, 29, 0.72), rgba(7, 13, 10, 0.96) 72%)',
        }}
      />

      <div className="relative z-10 w-full max-w-lg panel p-4 sm:p-7 space-y-4 sm:space-y-5 !border-gold-400/35 shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="chip chip-gold !whitespace-normal max-w-full text-left leading-snug">
            <Lock className="w-3 h-3 shrink-0" aria-hidden />
            <span>{info.badge}</span>
          </span>
          <span className="chip chip-jade shrink-0">Miễn phí 100%</span>
        </div>

        <div>
          <h2 className="font-display font-extrabold text-mist-50 leading-tight" style={{ fontSize: 'clamp(1.22rem, 2.4vw, 1.7rem)' }}>
            {info.title}
          </h2>
          <p className="text-mist-300 mt-2 leading-relaxed" style={{ fontSize: 'var(--fs-small)' }}>
            {info.subtitle}
          </p>
        </div>

        <ul className="space-y-2 text-mist-200" style={{ fontSize: 'var(--fs-small)' }}>
          {info.bullets.map((b) => (
            <li key={b} className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-jade-400 shrink-0 mt-0.5" aria-hidden />
              <span>{b}</span>
            </li>
          ))}
        </ul>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="btn btn-gold w-full !min-h-[48px] !rounded-2xl !whitespace-normal text-center leading-snug !px-4 !py-3 text-[0.9rem] sm:text-[0.95rem] shadow-[0_10px_30px_rgba(232,180,74,0.25)]"
          >
            <LogIn className="w-4 h-4 shrink-0" aria-hidden />
            <span>Đăng nhập bằng Google (Gmail) — Mở khoá ngay</span>
          </button>
          <button
            type="button"
            onClick={() => openAuthModal('register')}
            className="btn btn-ghost w-full !min-h-[42px] !whitespace-normal text-center leading-snug !px-3 !py-2 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
            <span>Chưa có tài khoản? Tạo tài khoản miễn phí trong 15 giây</span>
          </button>
        </div>

        <div className="pt-2 border-t border-white/[0.07] flex items-start sm:items-center justify-center gap-2 text-mist-400" style={{ fontSize: '11px' }}>
          <ShieldCheck className="w-3.5 h-3.5 text-jade-400 shrink-0 mt-0.5 sm:mt-0" />
          <span>Không yêu cầu thẻ ngân hàng · Nhận ngay 10 lượt định giá &amp; 15 lượt soi thửa mỗi ngày</span>
        </div>
      </div>
    </div>
  );
}
