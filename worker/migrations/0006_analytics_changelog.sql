-- 0006: Traffic Analytics (Super Admin GA4-style) + Public Changelog

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  tab TEXT DEFAULT '',
  target TEXT DEFAULT '',
  visitor_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  user_role TEXT DEFAULT 'guest',
  device TEXT DEFAULT 'desktop',
  referrer TEXT DEFAULT 'direct',
  country TEXT DEFAULT '',
  city TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ae_created ON analytics_events(created_at);
CREATE INDEX IF NOT EXISTS idx_ae_type_tab ON analytics_events(event_type, tab);
CREATE INDEX IF NOT EXISTS idx_ae_visitor ON analytics_events(visitor_id, created_at);

CREATE TABLE IF NOT EXISTS changelog_entries (
  id TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  release_date TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'feature',
  summary TEXT NOT NULL,
  highlights_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cl_date ON changelog_entries(release_date DESC, version DESC);

INSERT OR IGNORE INTO changelog_entries (id, version, release_date, title, category, summary, highlights_json, created_at) VALUES
(
  'cl_v2_5',
  'v2.5',
  '2026-12-10',
  'Thống kê Traffic (Super Admin) & Nhật ký cập nhật công khai',
  'feature',
  'Bổ sung hệ thống đo lường lưu lượng truy cập nội bộ kiểu Google Analytics cho Super Admin và trang Nhật ký cập nhật (Changelog) minh bạch trên web.',
  '["Đo lường realtime người dùng đang online (15 phút), lượt xem trang, người dùng duy nhất, phiên truy cập và số lượt tra cứu","Xếp hạng tính năng & khu vực/tỉnh thành được người dùng xem nhiều nhất","Thống kê nguồn truy cập (Referrer), thiết bị (Mobile/Desktop) và thành phố truy cập từ hạ tầng Cloudflare","Trang Nhật ký cập nhật (Changelog) công khai toàn bộ mốc nâng cấp dữ liệu & tính năng"]',
  '2026-12-10 05:30:00.000Z'
),
(
  'cl_v2_4',
  'v2.4',
  '2026-12-10',
  'Tự động hoá cập nhật dữ liệu giá đất & tin nóng hằng ngày',
  'automation',
  'Nâng cấp Cloudflare Cron từ chu kỳ 5 ngày sang quét tự động HẰNG NGÀY lúc 09:00 sáng VN kết hợp lịch tự động Antigravity.',
  '["Quét song song 30 vùng mỗi ngày (20 vùng thanh khoản cao + 10 vùng xoay vòng phủ đều 34/34 tỉnh/thành)","Tự động ghi mốc lịch sử giá (price_snapshots) hằng ngày để nối dài biểu đồ biến động","Cào tin nóng BĐS tự động mỗi sáng từ 5 báo lớn (VnExpress, CafeF, Dân Trí, Thanh Niên, Tuổi Trẻ)","Kho dữ liệu tăng lên 33.299+ tin thị trường thật và 123+ bài tin nóng"]',
  '2026-12-10 05:00:00.000Z'
),
(
  'cl_v2_3',
  'v2.3',
  '2026-12-10',
  'Bản đồ nhiệt Treemap, Bảng 34 tỉnh Sparkline & Biểu đồ biên độ 3 đường',
  'feature',
  'Bổ sung bộ công cụ trực quan hoá biến động giá theo thời gian kiểu Batdongsan & Kalodata, tính 100% từ dữ liệu thật trong D1.',
  '["Bản đồ nhiệt Treemap tăng/giảm giá toàn quốc kèm công tắc Hiển thị quận/huyện con và 4 thẻ Chỉ số cốt lõi có sparkline","Bảng xếp hạng 34 tỉnh/thành kèm đường xu hướng (sparkline), biên độ P25–P75 và % tăng giảm theo kỳ 7/14/30 ngày","Biểu đồ biên độ 3 đường (Cao nhất P90 · Phổ biến Trung vị · Thấp nhất P10) tích hợp trong Tra cứu, Bảng giá và Toàn cảnh","Bấm 1 chạm vào bất kỳ tỉnh/quận nào để mở khung đào sâu ngay lập tức"]',
  '2026-12-10 04:30:00.000Z'
),
(
  'cl_v2_2',
  'v2.2',
  '2026-12-10',
  'Nâng cấp giao diện Obsidian-Emerald & hiệu ứng chuyển động mượt',
  'design',
  'Thiết kế lại toàn diện giao diện với hệ màu đá quý tối (Obsidian-Emerald + Champagne Gold), ảnh nghệ thuật Nano Banana và motion mượt 60fps.',
  '["Hero 2.5D cảm ứng chuột kèm radar địa chính trên trang Tra cứu và banner đồng bộ cho Hồ sơ dự án, Toàn cảnh, Tin nóng","Chuyển tab mượt với thanh chỉ báo trượt (Framer Motion), hiệu ứng ánh sáng viền thẻ và sóng chạm tinh tế","Tối ưu chuẩn đọc số liệu (tabular-nums) và khả năng tương thích trọn vẹn trên cả Desktop lẫn Mobile"]',
  '2026-12-10 03:00:00.000Z'
),
(
  'cl_v2_1',
  'v2.1',
  '2026-12-09',
  'Nạp 157.551 dòng bảng giá đất NN, 3.675 lớp quy hoạch & AI Hub / MCP',
  'data',
  'Hoàn tất tích hợp dữ liệu thật toàn quốc và trung tâm AI Agent bảo mật cho Super Admin.',
  '["Nạp 157.551 dòng bảng giá đất nhà nước thật và 33.188+ tin rao thị trường chuẩn hoá trên Cloudflare D1","Mở rộng 3.675 lớp bản đồ quy hoạch công khai phủ đủ 34/34 tỉnh mới (gồm 92 lớp Bình Thuận cũ / 228 lớp Lâm Đồng)","Tích hợp Live Chat AI định giá nổi (chỉ Super Admin) với lớp chống rò rỉ dữ liệu nội bộ","Hỗ trợ kết nối AI Provider (Google Ultra, Claude, Codex, OpenRouter, Treg.to) và cổng MCP Server JSON-RPC 2.0"]',
  '2026-12-09 18:00:00.000Z'
),
(
  'cl_v2_0',
  'v2.0',
  '2026-12-09',
  'Bản đồ Google Vệ tinh phủ quy hoạch chỉnh độ mờ & Phân quyền Google',
  'security',
  'Chuyển toàn bộ hệ thống lên Cloudflare Workers + D1, bổ sung nền Google Vệ tinh sắc nét và đăng nhập Google phân quyền Super Admin.',
  '["Hiển thị lớp quy hoạch trực tiếp trên Google Vệ tinh kèm thanh kéo độ mờ 0%–100% và nút đặt nhanh","Bấm vào bản đồ xem toạ độ WGS84, VN-2000, thông tin ô quy hoạch/thửa đất từ cổng GIS nhà nước","Đăng nhập bằng Google (Gmail) / Email & ẩn hoàn toàn khu vực Quản trị với người dùng thường"]',
  '2026-12-09 12:00:00.000Z'
);
