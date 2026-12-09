-- Phân quyền tài khoản (super_admin vs user) & hỗ trợ đăng nhập bằng Google (Gmail)

ALTER TABLE users ADD COLUMN name TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user';
ALTER TABLE users ADD COLUMN picture TEXT DEFAULT '';
ALTER TABLE users ADD COLUMN auth_provider TEXT DEFAULT 'password';

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
