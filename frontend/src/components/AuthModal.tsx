import { useEffect, useRef, useState } from 'react';
import { X, Loader2, LogIn, UserPlus, Mail } from 'lucide-react';
import { useAdmin } from '../lib/auth';
import { apiGoogleConfig } from '../lib/session';
import { Banner } from './Panel';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (opts: { client_id: string; callback: (res: { credential?: string }) => void }) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

export function AuthModal({ onOpenLegal }: { onOpenLegal?: (t: 'privacy' | 'terms' | 'disclaimer') => void } = {}) {
  const { authModalOpen, authModalMode, closeAuthModal, login, register, loginWithGoogle } = useAdmin();
  const [mode, setMode] = useState<'login' | 'register'>(authModalMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [googleCfg, setGoogleCfg] = useState<{ enabled: boolean; clientId: string }>({ enabled: false, clientId: '' });
  const googleBtnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMode(authModalMode);
    setAgreed(false);
    setErr('');
  }, [authModalMode, authModalOpen]);

  useEffect(() => {
    if (!authModalOpen) return;
    apiGoogleConfig().then(setGoogleCfg);
  }, [authModalOpen]);

  // Nạp Google Identity Services khi máy chủ đã gắn GOOGLE_CLIENT_ID
  useEffect(() => {
    if (!authModalOpen || !googleCfg.enabled || !googleCfg.clientId) return;
    let cancelled = false;

    const renderBtn = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: googleCfg.clientId,
        callback: async (res) => {
          if (!res?.credential) return;
          setErr('');
          setBusy(true);
          try {
            await loginWithGoogle(res.credential);
          } catch (e) {
            setErr(e instanceof Error ? e.message : 'Đăng nhập Google thất bại.');
          } finally {
            setBusy(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: 340,
        text: mode === 'register' ? 'signup_with' : 'signin_with',
        locale: 'vi',
      });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
      if (existing) {
        existing.addEventListener('load', renderBtn, { once: true });
      } else {
        const s = document.createElement('script');
        s.src = 'https://accounts.google.com/gsi/client';
        s.async = true;
        s.defer = true;
        s.onload = renderBtn;
        document.head.appendChild(s);
      }
    }
    return () => { cancelled = true; };
  }, [authModalOpen, googleCfg, mode, loginWithGoogle]);

  if (!authModalOpen) return null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (mode === 'register' && !agreed) {
      setErr('Vui lòng đánh dấu đồng ý với Điều khoản sử dụng & Chính sách bảo vệ dữ liệu cá nhân (Luật 91/2025/QH15).');
      return;
    }
    setErr('');
    setBusy(true);
    try {
      if (mode === 'register') {
        await register(email, password, name);
      } else {
        await login(email, password);
      }
      setPassword('');
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Có lỗi xảy ra.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => { if (e.target === e.currentTarget) closeAuthModal(); }}
    >
      <div className="panel w-full max-w-md p-5 sm:p-6 relative animate-fade-in">
        <button
          type="button"
          onClick={closeAuthModal}
          className="btn btn-ghost btn-icon absolute top-3 right-3 !w-9 !h-9 !min-w-0 !min-h-0"
          aria-label="Đóng"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="mb-4 flex items-center gap-3 pr-8">
          <div className="brand-mark w-10 h-10 shrink-0" aria-hidden>
            <img src="/assets/brand-logo.png" alt="Định Giá Đất" width={40} height={40} className="w-full h-full object-cover block" />
          </div>
          <div className="min-w-0">
            <div className="label-xs text-gold-400/90">Định Giá Đất · Địa chính 34 tỉnh</div>
            <h2 id="auth-modal-title" className="font-display font-bold text-mist-50 mt-0.5 leading-tight" style={{ fontSize: 'var(--fs-heading)' }}>
              {mode === 'login' ? 'Đăng nhập' : 'Tạo tài khoản mới'}
            </h2>
          </div>
        </div>

        {/* Chuyển tab Đăng nhập / Tạo tài khoản */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/30 border border-white/[0.08] mb-4">
          <button
            type="button"
            onClick={() => { setMode('login'); setErr(''); }}
            className={`py-2 rounded-lg text-sm font-semibold transition-all ${mode === 'login' ? 'bg-gold-500/20 text-gold-400 border border-gold-500/30' : 'text-mist-400 hover:text-mist-200'}`}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            onClick={() => { setMode('register'); setErr(''); }}
            className={`py-2 rounded-lg text-sm font-semibold transition-all ${mode === 'register' ? 'bg-gold-500/20 text-gold-400 border border-gold-500/30' : 'text-mist-400 hover:text-mist-200'}`}
          >
            Tạo tài khoản
          </button>
        </div>

        {/* Khu vực đăng nhập bằng Google (Gmail) */}
        <div className="mb-4">
          {googleCfg.enabled ? (
            <div className="flex justify-center" ref={googleBtnRef} />
          ) : (
            <div className="panel-flat p-3 flex items-center gap-2.5 text-mist-300" style={{ fontSize: 'var(--fs-micro)' }}>
              <Mail className="w-4 h-4 text-gold-400 shrink-0" aria-hidden />
              <div>
                <div className="text-mist-100 font-medium">Đăng nhập bằng Google (Gmail)</div>
                <div className="text-mist-400 mt-0.5">
                  Đang chờ gắn <code className="text-gold-400">GOOGLE_CLIENT_ID</code> trên Cloudflare Worker. Hiện tại anh đăng nhập hoặc tạo tài khoản bằng Email Gmail + Mật khẩu bên dưới.
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3 my-3">
          <div className="divider flex-1" />
          <span className="text-mist-500 uppercase" style={{ fontSize: '10px', letterSpacing: '0.1em' }}>hoặc dùng email</span>
          <div className="divider flex-1" />
        </div>

        <form onSubmit={submit} className="space-y-3">
          {mode === 'register' && (
            <div>
              <label htmlFor="auth-name" className="label-xs mb-1.5 block">Họ và tên</label>
              <input
                id="auth-name"
                className="field w-full"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nguyễn Văn A"
              />
            </div>
          )}
          <div>
            <label htmlFor="auth-email" className="label-xs mb-1.5 block">Email (Gmail)</label>
            <input
              id="auth-email"
              className="field w-full"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="tenban@gmail.com"
              required
            />
          </div>
          <div>
            <label htmlFor="auth-password" className="label-xs mb-1.5 block">Mật khẩu</label>
            <input
              id="auth-password"
              className="field w-full"
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'register' ? 'Tối thiểu 8 ký tự' : '••••••••'}
              minLength={mode === 'register' ? 8 : 1}
              required
            />
          </div>

          {mode === 'register' && (
            <label className="flex items-start gap-2.5 text-mist-300 cursor-pointer select-none pt-1" style={{ fontSize: '12px' }}>
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
                className="mt-0.5 accent-gold-500 shrink-0"
              />
              <span>
                Tôi đã đọc và đồng ý với{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegal?.('terms')}
                  className="text-gold-400 underline underline-offset-2"
                >
                  Điều khoản sử dụng
                </button>{' '}
                và{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegal?.('privacy')}
                  className="text-gold-400 underline underline-offset-2"
                >
                  Chính sách bảo vệ dữ liệu cá nhân
                </button>{' '}
                (Luật 91/2025/QH15).
              </span>
            </label>
          )}

          {err && <Banner tone="warn">{err}</Banner>}

          <button className="btn btn-gold w-full py-2.5 font-semibold" type="submit" disabled={busy}>
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden />
            ) : mode === 'register' ? (
              <UserPlus className="w-4 h-4" aria-hidden />
            ) : (
              <LogIn className="w-4 h-4" aria-hidden />
            )}
            {busy ? 'Đang xử lý…' : mode === 'register' ? 'Tạo tài khoản' : 'Đăng nhập'}
          </button>
        </form>
      </div>
    </div>
  );
}
