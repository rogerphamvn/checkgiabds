import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Compass, Map, Database, Bot, Settings as Cog, Lock, LogOut, BarChart3, Layers, Building2, Landmark, ShieldCheck, Sparkles } from 'lucide-react';
import { DataProvider, useStore } from './lib/store';
import { AdminProvider, useAdmin } from './lib/auth';
import { AdminGate } from './components/AdminGate';
import { PanelSkeleton } from './components/Panel';
import Lookup from './views/Lookup';
import { loadIndex } from './lib/market';

// Các view nặng tách chunk riêng (không dùng router — vẫn là SPA 1 trang, chuyển tab bằng state)
const Market = lazy(() => import('./views/Market'));
const Atlas = lazy(() => import('./views/Atlas'));
const DataVault = lazy(() => import('./views/DataVault'));
const Agents = lazy(() => import('./views/Agents'));
const Settings = lazy(() => import('./views/Settings'));
const Zoning = lazy(() => import('./views/Zoning'));
const Project = lazy(() => import('./views/Project'));
const LandResearch = lazy(() => import('./views/LandResearch'));

type Key = 'lookup' | 'project' | 'zoning' | 'market' | 'atlas' | 'land' | 'data' | 'agents' | 'settings';

const NAV: { key: Key; label: string; short: string; desc: string; icon: typeof Compass; admin?: boolean }[] = [
  { key: 'lookup', label: 'Tra cứu', short: 'Tra cứu', desc: 'Định vị thửa đất, tra giá nhà nước & thị trường', icon: Compass },
  { key: 'project', label: 'Hồ sơ dự án', short: 'Dự án', desc: 'Phân tích dự án và xuất video hồ sơ', icon: Building2 },
  { key: 'zoning', label: 'Bản đồ quy hoạch', short: 'Quy hoạch', desc: 'Lớp bản đồ quy hoạch công khai', icon: Layers },
  { key: 'market', label: 'Bảng giá thị trường', short: 'Bảng giá', desc: 'Trung vị giá rao bán theo xã/phường', icon: BarChart3 },
  { key: 'atlas', label: 'Toàn cảnh thị trường', short: 'Toàn cảnh', desc: 'Bức tranh giá theo tỉnh/thành', icon: Map },
  { key: 'land', label: 'Bảng giá nhà nước', short: 'Giá NN', desc: 'Tra cứu & nạp bảng giá đất theo quyết định', icon: Landmark, admin: true },
  { key: 'data', label: 'Kho bảng giá', short: 'Dữ liệu', desc: 'Quản lý dữ liệu bảng giá đất', icon: Database, admin: true },
  { key: 'agents', label: 'AI Agent', short: 'AI', desc: 'Kết nối mô hình AI bằng key của bạn', icon: Bot, admin: true },
  { key: 'settings', label: 'Hệ thống', short: 'Cài đặt', desc: 'Trạng thái kho và cấu hình hệ thống', icon: Cog, admin: true },
];

function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <div className="brand-mark rounded-xl shrink-0" style={{ width: size, height: size, fontSize: size * 0.46 }} aria-hidden>
      Đ
    </div>
  );
}

function Shell() {
  const [tab, setTabState] = useState<Key>(() => {
    const h = (typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '') as Key;
    const ok: Key[] = ['lookup', 'project', 'zoning', 'market', 'atlas', 'land', 'data', 'agents', 'settings'];
    return ok.includes(h) ? h : 'lookup';
  });
  const setTab = (k: Key) => {
    setTabState(k);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${k}`);
      window.scrollTo({ top: 0 });
    }
  };
  const { listings, landPrices, settings } = useStore();
  const [staticN, setStaticN] = useState<number | null>(null);
  useEffect(() => {
    loadIndex().then((d) => setStaticN(d.n_posts)).catch(() => setStaticN(null));
  }, []);
  const { admin, logout } = useAdmin();

  // giữ tab đang chọn luôn nằm trong vùng nhìn thấy của thanh điều hướng mobile
  const mobileNavRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = mobileNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [tab]);

  const current = NAV.find((n) => n.key === tab) || NAV[0];
  const nPosts = staticN ?? listings.length;
  const publicNav = NAV.filter((n) => !n.admin);
  const adminNav = NAV.filter((n) => n.admin);

  const renderNavItem = (n: (typeof NAV)[number]) => {
    const Icon = n.icon;
    const active = tab === n.key;
    return (
      <button
        key={n.key}
        type="button"
        onClick={() => setTab(n.key)}
        className="nav-item"
        aria-current={active ? 'page' : undefined}
      >
        <Icon className="nav-icon" aria-hidden />
        <span className="truncate">{n.label}</span>
        {n.admin && !admin && <Lock className="w-3 h-3 ml-auto shrink-0 text-mist-500" aria-label="cần đăng nhập quản trị" />}
      </button>
    );
  };

  return (
    <div className="app-shell">
      <a href="#main" className="skip-link">Bỏ qua tới nội dung</a>

      <aside className="sidebar" aria-label="Điều hướng chính">
        <div className="flex items-center gap-3 px-2">
          <BrandMark />
          <div className="min-w-0">
            <div className="font-display font-extrabold text-mist-50 leading-tight tracking-tight">Định Giá Đất</div>
            <div className="text-mist-400" style={{ fontSize: '11px' }}>Tra cứu · định giá đất</div>
          </div>
        </div>

        <nav className="flex flex-col gap-0.5" aria-label="Các mục">
          <div className="nav-group-label">Tra cứu</div>
          {publicNav.map(renderNavItem)}
          <div className="nav-group-label mt-3 flex items-center gap-1.5">
            Quản trị {!admin && <Lock className="w-2.5 h-2.5" aria-hidden />}
          </div>
          {adminNav.map(renderNavItem)}
        </nav>

        <div className="mt-auto space-y-2.5">
          <div className="panel-flat p-3.5">
            <div className="label-xs mb-2">Kho dữ liệu</div>
            <dl className="space-y-1.5" style={{ fontSize: 'var(--fs-micro)' }}>
              <div className="flex justify-between gap-2 text-mist-300">
                <dt>Tin thị trường</dt>
                <dd className="num text-mist-50">{nPosts.toLocaleString('vi-VN')}</dd>
              </div>
              <div className="flex justify-between gap-2 text-mist-300">
                <dt>Bảng giá NN</dt>
                <dd className={landPrices.length ? 'num text-mist-50' : 'text-mist-500'}>{landPrices.length ? landPrices.length.toLocaleString('vi-VN') : 'chưa nạp'}</dd>
              </div>
              <div className="flex justify-between gap-2 text-mist-300">
                <dt>AI</dt>
                <dd className={settings.api_key ? 'text-jade-400' : 'text-mist-500'}>{settings.api_key ? 'đã nối' : 'chưa nối'}</dd>
              </div>
            </dl>
          </div>

          {admin ? (
            <div className="panel-flat p-3.5">
              <div className="flex items-center gap-2">
                <span className="icon-tile icon-tile-jade !w-7 !h-7 !rounded-lg"><ShieldCheck className="w-3.5 h-3.5" aria-hidden /></span>
                <div className="min-w-0">
                  <div className="label-xs !tracking-wider">Quản trị</div>
                  <div className="text-mist-100 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{admin.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  logout();
                  setTab('lookup');
                }}
                className="btn btn-ghost w-full mt-2.5 !min-h-0 py-1.5"
                style={{ fontSize: 'var(--fs-micro)' }}
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden /> Đăng xuất
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setTab('data')} className="panel-flat p-3 w-full text-left flex items-center gap-2.5">
              <span className="icon-tile icon-tile-mist !w-7 !h-7 !rounded-lg"><Lock className="w-3.5 h-3.5" aria-hidden /></span>
              <span className="text-mist-300" style={{ fontSize: 'var(--fs-micro)' }}>Khu quản trị đang khoá</span>
            </button>
          )}
          <div className="flex items-center gap-1.5 text-mist-500 px-1" style={{ fontSize: '11px' }}>
            <span className="relative flex h-2 w-2" aria-hidden>
              <span className="absolute inline-flex h-full w-full rounded-full bg-jade-400 opacity-60 animate-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-jade-400" />
            </span>
            dữ liệu công khai · cập nhật liên tục
          </div>
        </div>
      </aside>

      <main id="main" className="main-area" tabIndex={-1}>
        <header className="topbar">
          {/* mobile: logo + tên app */}
          <div className="flex items-center gap-2.5 min-w-0 md:hidden">
            <BrandMark size={32} />
            <div className="min-w-0">
              <div className="font-display font-extrabold text-mist-50 leading-tight truncate">Định Giá Đất</div>
              <div className="text-mist-400 truncate" style={{ fontSize: '11px' }}>{current.label}</div>
            </div>
          </div>
          {/* desktop: tiêu đề mục đang xem */}
          <div className="hidden md:flex items-center gap-3 min-w-0">
            <span className="icon-tile"><current.icon className="w-4 h-4" aria-hidden /></span>
            <div className="min-w-0">
              <div className="font-display font-bold text-mist-50 leading-tight truncate" style={{ fontSize: '1.05rem' }}>{current.label}</div>
              <p className="text-mist-400 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{current.desc}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="chip chip-jade chip-dot" title="Số tin rao bán thật trong kho">
              <span className="num">{nPosts.toLocaleString('vi-VN')}</span> tin
            </span>
            <span className={`chip hidden sm:inline-flex ${settings.api_key ? 'chip-gold' : ''}`} title="Trạng thái kết nối AI">
              <Sparkles className="w-3 h-3" aria-hidden /> AI {settings.api_key ? 'đã nối' : 'chưa nối'}
            </span>
          </div>
        </header>

        <div key={tab} className="animate-fade-in">
          <Suspense fallback={<PanelSkeleton label={`Đang tải ${current.label}…`} />}>
          {tab === 'lookup' && <Lookup />}
          {tab === 'project' && <Project />}
          {tab === 'land' && (admin ? <LandResearch /> : <AdminGate what="bảng giá nhà nước" />)}
          {tab === 'zoning' && <Zoning />}
          {tab === 'market' && <Market />}
          {tab === 'atlas' && <Atlas />}
          {tab === 'data' && (admin ? <DataVault /> : <AdminGate what="kho bảng giá" />)}
          {tab === 'agents' && (admin ? <Agents /> : <AdminGate what="AI Agent" />)}
          {tab === 'settings' && (admin ? <Settings /> : <AdminGate what="cài đặt hệ thống" />)}
          </Suspense>
        </div>
      </main>

      <nav className="mobile-nav" ref={mobileNavRef} aria-label="Điều hướng (di động)">
        {NAV.map((n) => {
          const Icon = n.icon;
          const active = tab === n.key;
          return (
            <button
              key={n.key}
              type="button"
              onClick={() => setTab(n.key)}
              className="mobile-nav-item"
              aria-current={active ? 'page' : undefined}
              aria-label={n.label}
            >
              <Icon className="mn-icon" aria-hidden />
              <span>{n.short}</span>
              {n.admin && !admin && <Lock className="w-2.5 h-2.5 absolute top-1 right-2 text-mist-500" aria-hidden />}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <AdminProvider>
      <DataProvider>
        <Shell />
      </DataProvider>
    </AdminProvider>
  );
}
