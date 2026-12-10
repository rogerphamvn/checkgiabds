-- 0007: Freemium Daily Quota Engine + Pro Waitlist + Data Privacy Consent Audit + Changelog v2.6

CREATE TABLE IF NOT EXISTS user_plans (
  user_id TEXT PRIMARY KEY,
  plan TEXT NOT NULL DEFAULT 'free',
  expires_at TEXT DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_configs (
  plan TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  daily_limit INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (plan, feature_key)
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS daily_usage (
  date_vn TEXT NOT NULL,
  subject_key TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  dedup_keys TEXT DEFAULT '[]',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (date_vn, subject_key, feature_key)
);

CREATE INDEX IF NOT EXISTS idx_du_date_feat ON daily_usage(date_vn, feature_key);

CREATE TABLE IF NOT EXISTS pro_waitlist (
  id TEXT PRIMARY KEY,
  user_id TEXT DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  source_feat TEXT DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_consents (
  id TEXT PRIMARY KEY,
  visitor_id TEXT NOT NULL,
  user_id TEXT DEFAULT '',
  consent_version TEXT NOT NULL,
  analytics_ok INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_uc_visitor ON user_consents(visitor_id);

-- Cấu hình mặc định đã duyệt (Guest: 3 lượt định giá · Free Gmail: 10 lượt · Pro: 100 lượt; -1 = không giới hạn, 0 = khoá nhẹ)
INSERT OR IGNORE INTO quota_configs (plan, feature_key, daily_limit, updated_at) VALUES
('guest', 'valuation', 3, '2026-12-10 06:00:00'),
('guest', 'parcel_gis', 3, '2026-12-10 06:00:00'),
('guest', 'market_drilldown', 2, '2026-12-10 06:00:00'),
('guest', 'price_table', 5, '2026-12-10 06:00:00'),
('guest', 'video_export', 0, '2026-12-10 06:00:00'),
('guest', 'saved_projects', 0, '2026-12-10 06:00:00'),

('free', 'valuation', 10, '2026-12-10 06:00:00'),
('free', 'parcel_gis', 15, '2026-12-10 06:00:00'),
('free', 'market_drilldown', 10, '2026-12-10 06:00:00'),
('free', 'price_table', 20, '2026-12-10 06:00:00'),
('free', 'video_export', 1, '2026-12-10 06:00:00'),
('free', 'saved_projects', 3, '2026-12-10 06:00:00'),

('pro', 'valuation', 100, '2026-12-10 06:00:00'),
('pro', 'parcel_gis', 300, '2026-12-10 06:00:00'),
('pro', 'market_drilldown', 300, '2026-12-10 06:00:00'),
('pro', 'price_table', 300, '2026-12-10 06:00:00'),
('pro', 'video_export', 15, '2026-12-10 06:00:00'),
('pro', 'saved_projects', -1, '2026-12-10 06:00:00');

INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES
('quota_enforced', '1', '2026-12-10 06:00:00'),
('pro_waitlist_enabled', '1', '2026-12-10 06:00:00');

INSERT OR IGNORE INTO changelog_entries (id, version, release_date, title, category, summary, highlights_json, created_at) VALUES
(
  'cl_v2_6',
  'v2.6',
  '2026-12-10',
  'Trang chủ trước đăng nhập, Hệ thống hạn mức Free theo ngày & Trung tâm Pháp lý',
  'feature',
  'Ra mắt trang chủ giới thiệu trực quan với đồ hoạ Nano Banana 3 cho người dùng mới, hệ thống giới hạn lượt miễn phí theo ngày reset 00:00 VN và bộ chính sách bảo vệ dữ liệu cá nhân chuẩn pháp luật Việt Nam.',
  '["Trang chủ trước đăng nhập hiển thị tổng quan 34 tỉnh/thành và cho trải nghiệm nhanh (3 lượt/ngày) hoặc đăng nhập Gmail 1 chạm nhận 10 lượt/ngày","Thanh đếm lượt còn lại minh bạch + Soft Wall mượt tự động reset 00:00 giờ Việt Nam, không trừ lượt oan khi tra lại cùng vị trí","Bảng điều khiển Hạn mức & Công tắc Kill-Switch cho Super Admin chỉnh số lượt trực tiếp không cần deploy lại","Trung tâm Pháp lý công khai (Bảo mật dữ liệu cá nhân · Điều khoản sử dụng · Miễn trừ giá & quy hoạch) kèm banner chấp thuận cookie và quyền tự xuất/xoá dữ liệu"]',
  '2026-12-10 06:00:00.000Z'
);
