// Phiên đăng nhập của người dùng & Super Admin.

export type UserRole = 'super_admin' | 'user';

export type UserSession = {
  token: string;
  email: string;
  id: string;
  name?: string;
  role: UserRole;
  picture?: string;
  auth_provider?: string;
};

// Alias giữ tương thích ngược
export type AdminSession = UserSession;

const KEY = 'dinhgiadat.user.session.v2';
const LEGACY_KEY = 'dinhgiadat.admin.session.v1';

export function getSession(): UserSession | null {
  try {
    const raw = localStorage.getItem(KEY) || sessionStorage.getItem(KEY) || sessionStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<UserSession>;
    if (!s?.token || !s?.id || !s?.email) return null;
    return {
      token: s.token,
      id: s.id,
      email: s.email,
      name: s.name || '',
      role: s.role === 'super_admin' ? 'super_admin' : 'user',
      picture: s.picture || '',
      auth_provider: s.auth_provider || 'password',
    };
  } catch {
    return null;
  }
}

export function authHeaders(): Record<string, string> {
  const token = getSession()?.token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export function setSession(s: UserSession): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    sessionStorage.removeItem(LEGACY_KEY);
  } catch {
    try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ }
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    sessionStorage.removeItem(LEGACY_KEY);
    // Xoá luôn HttpOnly cookie phiên dgd_sid trên máy chủ
    if (typeof fetch === 'function') {
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
    }
  } catch {
    /* bỏ qua */
  }
}

type AuthRecord = {
  id: string;
  email: string;
  name?: string;
  role?: string;
  picture?: string;
  auth_provider?: string;
};

function toSession(token: string, record: AuthRecord, fallbackEmail = ''): UserSession {
  return {
    token,
    id: record.id,
    email: record.email || fallbackEmail,
    name: record.name || '',
    role: record.role === 'super_admin' ? 'super_admin' : 'user',
    picture: record.picture || '',
    auth_provider: record.auth_provider || 'password',
  };
}

async function readError(res: Response, fallback: string): Promise<string> {
  if (res.status === 404 || res.status === 405) {
    return 'Bản đang chạy là bản dữ liệu tĩnh: hệ thống tài khoản chưa được nối trên máy chủ này.';
  }
  if (res.status === 401 || res.status === 403) {
    const body = await res.text().catch(() => '');
    try {
      const j = JSON.parse(body) as { message?: string };
      if (j?.message) return j.message;
    } catch { /* ignore */ }
    return 'Sai email hoặc mật khẩu.';
  }
  if (res.status === 429) return 'Thử quá nhiều lần, chờ một phút rồi thử lại.';
  const body = await res.text().catch(() => '');
  try {
    const j = JSON.parse(body) as { message?: string };
    if (j?.message) {
      if (/failed to authenticate/i.test(j.message)) return 'Sai email hoặc mật khẩu.';
      return j.message;
    }
  } catch {
    /* body không phải JSON */
  }
  return `${fallback} (${res.status})`;
}

/** Đăng nhập bằng Email + Mật khẩu. */
export async function apiLogin(identity: string, password: string): Promise<UserSession> {
  const res = await fetch('/api/collections/users/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: identity.trim(), password }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Không đăng nhập được'));
  const data = (await res.json()) as { token: string; record: AuthRecord };
  const s = toSession(data.token, data.record, identity.trim());
  setSession(s);
  return s;
}

/** Tạo tài khoản thành viên mới (role luôn là 'user'). */
export async function apiRegister(email: string, password: string, name?: string): Promise<UserSession> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), password, name: (name || '').trim() }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Không tạo được tài khoản'));
  const data = (await res.json()) as { token: string; record: AuthRecord };
  const s = toSession(data.token, data.record, email.trim());
  setSession(s);
  return s;
}

/** Kiểm tra cấu hình Google Sign-In trên server. */
export async function apiGoogleConfig(): Promise<{ enabled: boolean; clientId: string }> {
  try {
    const res = await fetch('/api/auth/google/config');
    if (!res.ok) return { enabled: false, clientId: '' };
    return (await res.json()) as { enabled: boolean; clientId: string };
  } catch {
    return { enabled: false, clientId: '' };
  }
}

/** Đăng nhập bằng Google ID Token (Gmail). */
export async function apiGoogleLogin(credential: string): Promise<UserSession> {
  const res = await fetch('/api/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Đăng nhập Google thất bại'));
  const data = (await res.json()) as { token: string; record: AuthRecord };
  const s = toSession(data.token, data.record);
  setSession(s);
  return s;
}

/** Kiểm tra token còn hiệu lực không. */
export async function apiRefresh(): Promise<UserSession | null> {
  const cur = getSession();
  if (!cur) return null;
  try {
    const res = await fetch('/api/collections/users/auth-refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: cur.token },
    });
    if (!res.ok) {
      clearSession();
      return null;
    }
    const data = (await res.json()) as { token: string; record: AuthRecord };
    const s = toSession(data.token, data.record, cur.email);
    setSession(s);
    return s;
  } catch {
    return cur;
  }
}

/** Đổi mật khẩu của chính tài khoản đang đăng nhập. */
export async function apiChangePassword(oldPassword: string, newPassword: string): Promise<void> {
  const cur = getSession();
  if (!cur) throw new Error('Chưa đăng nhập.');
  const res = await fetch(`/api/collections/users/records/${cur.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: cur.token },
    body: JSON.stringify({ oldPassword, password: newPassword, passwordConfirm: newPassword }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (/oldPassword|invalid|mismatch/i.test(body)) throw new Error('Mật khẩu hiện tại không đúng.');
    if (res.status === 400) throw new Error('Mật khẩu mới chưa đủ mạnh (tối thiểu 12 ký tự).');
    throw new Error(`Không đổi được mật khẩu (${res.status})`);
  }
}
