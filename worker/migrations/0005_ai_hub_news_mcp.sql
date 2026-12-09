-- Migration 0005: AI Multi-Provider Hub, MCP Tokens, Daily Hot Real Estate News, Super Admin Chat & Search Indexes

-- 1) Tối ưu truy vấn bảng giá 155k+ dòng và tin rao 28k+ dòng
CREATE INDEX IF NOT EXISTS idx_lp_prov_road ON land_prices(province, road);
CREATE INDEX IF NOT EXISTS idx_lp_type ON land_prices(land_type);
CREATE INDEX IF NOT EXISTS idx_lp_price ON land_prices(price_per_m2);
CREATE INDEX IF NOT EXISTS idx_list_prov_dist_grp ON listings(province_new, district, land_group);
CREATE INDEX IF NOT EXISTS idx_list_type ON listings(land_type);

-- 2) Cấu hình đa nhà cung cấp AI cho Super Admin (Google Ultra/Gemini, Claude, Codex/OpenAI, OpenRouter, Treg.to, Perplexity)
CREATE TABLE IF NOT EXISTS ai_providers (
  id         TEXT PRIMARY KEY,
  label      TEXT NOT NULL,
  provider   TEXT NOT NULL,
  model      TEXT NOT NULL,
  base_url   TEXT DEFAULT '',
  api_key    TEXT NOT NULL,
  is_active  INTEGER DEFAULT 0,
  purpose    TEXT DEFAULT 'all',
  created    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ','now')),
  updated    TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ','now'))
);

-- 3) Token MCP cho các coding agent bên ngoài kết nối vào /api/mcp (lưu SHA-256 hash, không lưu raw token)
CREATE TABLE IF NOT EXISTS mcp_tokens (
  id          TEXT PRIMARY KEY,
  label       TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  prefix      TEXT NOT NULL,
  last_used   TEXT DEFAULT '',
  created     TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ','now'))
);

-- 4) Tin nóng bất động sản cập nhật hằng ngày từ các nguồn báo chính thống + research
CREATE TABLE IF NOT EXISTS news_articles (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  summary      TEXT DEFAULT '',
  url          TEXT NOT NULL UNIQUE,
  source       TEXT NOT NULL,
  category     TEXT DEFAULT 'thị trường',
  province     TEXT DEFAULT '',
  image_url    TEXT DEFAULT '',
  published_at TEXT DEFAULT '',
  fetched_at   TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_news_pub ON news_articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_cat ON news_articles(category);

-- 5) Nhật ký chat nội bộ Super Admin (không bao giờ lưu API key hay bí mật)
CREATE TABLE IF NOT EXISTS admin_chat_logs (
  id        TEXT PRIMARY KEY,
  question  TEXT NOT NULL,
  answer    TEXT NOT NULL,
  provider  TEXT DEFAULT '',
  model     TEXT DEFAULT '',
  created   TEXT DEFAULT (strftime('%Y-%m-%d %H:%M:%fZ','now'))
);
