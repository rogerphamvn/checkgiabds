import { useState } from 'react';
import { Lock, Loader2, LogIn } from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { Panel, Banner } from './Panel';

/**
 * Cửa đăng nhập cho khu quản trị. Tài khoản do người triển khai cấp,
 * không có nút tự đăng ký để người lạ không tạo được quyền ghi.
 */
export function AdminGate({ what }: { what: string }) {
  const { login } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      await login(email, password);
      setPassword('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Không đăng nhập được.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-md mx-auto mt-6 sm:mt-12">
      <Panel>
        <div className="flex items-center gap-3 mb-4">
          <div className="icon-tile !h-11 !w-11 !rounded-xl shrink-0" aria-hidden>
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="label-xs">Khu quản trị</div>
            <h2 className="font-display font-bold text-mist-100" style={{ fontSize: 'var(--fs-heading)' }}>
              Đăng nhập để mở {what}
            </h2>
          </div>
        </div>

        <p className="text-mist-400 mb-4" style={{ fontSize: 'var(--fs-small)' }}>
          Phần này dùng để nhập và sửa dữ liệu, cấu hình trợ lý AI. Khách xem bảng giá và tra cứu vẫn dùng bình thường,
          không cần đăng nhập.
        </p>

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="admin-email" className="label-xs mb-1.5 block">Email quản trị</label>
            <input
              id="admin-email"
              className="field w-full"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="quantri@…"
              required
            />
          </div>
          <div>
            <label htmlFor="admin-password" className="label-xs mb-1.5 block">Mật khẩu</label>
            <input
              id="admin-password"
              className="field w-full"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </div>

          {err && <Banner tone="warn">{err}</Banner>}

          <button className="btn btn-gold w-full py-2.5 font-semibold" type="submit" disabled={busy}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <LogIn className="w-4 h-4" aria-hidden />}
            {busy ? 'Đang kiểm tra…' : 'Đăng nhập'}
          </button>
        </form>

        <div className="text-mist-400 mt-3" style={{ fontSize: 'var(--fs-micro)' }}>
          Quên mật khẩu: liên hệ người triển khai để cấp lại. Mật khẩu đổi được ngay trong tab Cài đặt sau khi vào.
        </div>
      </Panel>
    </div>
  );
}
