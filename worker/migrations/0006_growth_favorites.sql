CREATE TABLE IF NOT EXISTS quota_bonuses (
  id TEXT PRIMARY KEY,
  subject_key TEXT NOT NULL,
  date_vn TEXT NOT NULL,
  bonus_type TEXT NOT NULL,
  bonus_amount INTEGER NOT NULL DEFAULT 10,
  meta TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qb_subj_date ON quota_bonuses(subject_key, date_vn);
CREATE INDEX IF NOT EXISTS idx_qb_type_created ON quota_bonuses(bonus_type, created_at);

CREATE TABLE IF NOT EXISTS referral_claims (
  id TEXT PRIMARY KEY,
  referrer_key TEXT NOT NULL,
  invitee_user_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rc_referrer ON referral_claims(referrer_key);

CREATE TABLE IF NOT EXISTS user_favorites (
  id TEXT PRIMARY KEY,
  subject_key TEXT NOT NULL,
  target_key TEXT NOT NULL,
  target_type TEXT NOT NULL,
  label TEXT NOT NULL,
  province TEXT DEFAULT '',
  price_m2 INTEGER DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(subject_key, target_key)
);
CREATE INDEX IF NOT EXISTS idx_uf_subj ON user_favorites(subject_key, created_at);
CREATE INDEX IF NOT EXISTS idx_uf_target ON user_favorites(target_key);
