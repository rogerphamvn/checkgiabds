// Phiên đăng nhập của quản trị viên.
// Token để trong sessionStorage: đóng tab là mất, dùng chung máy cũng không lưu lại.

export type AdminSession = { token: string; email: string; id: string };

const KEY = 'dinhgiadat.admin.session.v1';

export function getSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as AdminSession;
    if (!s?.token || !s?.id) return null;
    return s;
  } catch {
    return null;
  }
}

export function setSession(s: AdminSession): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* trình duyệt chặn sessionStorage */
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* bỏ qua */
  }
}

async function readError(res: Response, fallback: string): Promise<string> {
  if (res.status === 404 || res.status === 405) {
    return 'Bản đang chạy là bản dữ liệu tĩnh: kho dữ liệu và đăng nhập quản trị chưa được nối trên máy chủ này.';
  }
  if (res.status === 401 || res.status === 403) return 'Sai email hoặc mật khẩu.';
  if (res.status === 429) return 'Thử quá nhiều lần, chờ một phút rồi thử lại.';
  const body = await res.text().catch(() => '');
  try {
    const j = JSON.parse(body) as { message?: string };
    if (j?.message) return j.message;
  } catch {
    /* body không phải JSON */
  }
  return `${fallback} (${res.status})`;
}

/** Đăng nhập bằng tài khoản quản trị. Không đúng thì ném lỗi có câu tiếng Việt. */
export async function apiLogin(identity: string, password: string): Promise<AdminSession> {
  const res = await fetch('/api/collections/users/auth-with-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity: identity.trim(), password }),
  });
  if (!res.ok) throw new Error(await readError(res, 'Không đăng nhập được'));
  const data = (await res.json()) as { token: string; record: { id: string; email: string } };
  const s: AdminSession = { token: data.token, id: data.record.id, email: data.record.email || identity.trim() };
  setSession(s);
  return s;
}

/** Kiểm tra token còn hiệu lực không (mở tab mới / quay lại sau vài ngày). */
export async function apiRefresh(): Promise<AdminSession | null> {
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
    const data = (await res.json()) as { token: string; record: { id: string; email: string } };
    const s: AdminSession = { token: data.token, id: data.record.id, email: data.record.email || cur.email };
    setSession(s);
    return s;
  } catch {
    // mất mạng thì giữ phiên hiện tại, không đá người dùng ra
    return cur;
  }
}

/** Đổi mật khẩu của chính tài khoản đang đăng nhập. */
export async function apiChangePassword(oldPassword: string, newPassword: string): Promise<void> {
  const cur = getSession();
  if (!cur) throw new Error('Chưa đăng nhập quản trị.');
  const res = await fetch(`/api/collections/users/records/${cur.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: cur.token },
    body: JSON.stringify({ oldPassword, password: newPassword, passwordConfirm: newPassword }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (/oldPassword|invalid|mismatch/i.test(body)) throw new Error('Mật khẩu hiện tại không đúng.');
    if (res.status === 400) throw new Error('Mật khẩu mới chưa đủ mạnh (tối thiểu 8 ký tự).');
    throw new Error(`Không đổi được mật khẩu (${res.status})`);
  }
}
