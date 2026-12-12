import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Compass, Map, Database, Bot, Settings as Cog, LogOut, BarChart3, Layers, Building2, Landmark, ShieldCheck, Sparkles, LogIn, User, Newspaper, Activity, History, Zap, Lock, Sun, Moon, Gift, Heart, X } from 'lucide-react';
import { DataProvider, useStore } from './lib/store';
import { AdminProvider, useAdmin } from './lib/auth';
import { QuotaProvider, useQuota } from './lib/quota';
import { FavoritesProvider, useFavorites } from './lib/favorites';
import { ThemeProvider, useTheme } from './lib/theme';
import { AdminGate } from './components/AdminGate';
import MemberGate from './components/MemberGate';
import { AuthModal } from './components/AuthModal';
import SuperAdminLiveChat from './components/SuperAdminLiveChat';
import ChangelogModal from './components/ChangelogModal';
import SoftWallModal from './components/SoftWallModal';
import GrowthRewardsModal from './components/GrowthRewardsModal';
import LegalModal, { type LegalTab } from './components/LegalModal';
import ConsentBanner from './components/ConsentBanner';
import LandingShowcase from './components/LandingShowcase';
import MotionLayer from './components/MotionLayer';
import { PanelSkeleton } from './components/Panel';
import Lookup from './views/Lookup';
import { loadIndex } from './lib/market';
import { trackEvent } from './lib/tracker';

// Các view nặng tách chunk riêng (không dùng router — vẫn là SPA 1 trang, chuyển tab bằng state)
const Market = lazy(() => import('./views/Market'));
const Atlas = lazy(() => import('./views/Atlas'));
const DataVault = lazy(() => import('./views/DataVault'));
const Agents = lazy(() => import('./views/Agents'));
const Settings = lazy(() => import('./views/Settings'));
const Zoning = lazy(() => import('./views/Zoning'));
const Project = lazy(() => import('./views/Project'));
const LandResearch = lazy(() => import('./views/LandResearch'));
const News = lazy(() => import('./views/News'));
const Analytics = lazy(() => import('./views/Analytics'));

type Key = 'lookup' | 'project' | 'zoning' | 'market' | 'land' | 'atlas' | 'news' | 'analytics' | 'data' | 'agents' | 'settings';
const ADMIN_KEYS: Key[] = ['analytics', 'data', 'agents', 'settings'];
const MEMBER_KEYS: Key[] = ['project', 'zoning', 'market', 'land', 'atlas', 'news'];

const NAV: { key: Key; label: string; short: string; desc: string; icon: typeof Compass; admin?: boolean }[] = [
  { key: 'lookup', label: 'Tra cứu', short: 'Tra cứu', desc: 'Định vị thửa đất, tra giá công bố & thị trường', icon: Compass },
  { key: 'project', label: 'Hồ sơ dự án', short: 'Dự án', desc: 'Phân tích dự án và xuất video hồ sơ', icon: Building2 },
  { key: 'zoning', label: 'Bản đồ quy hoạch', short: 'Quy hoạch', desc: '5.070 lớp quy hoạch & 32,8M thửa phủ trên Google Map', icon: Layers },
  { key: 'market', label: 'Bảng giá thị trường', short: 'Thị trường', desc: 'Trung vị giá rao bán theo xã/phường & loại đất', icon: BarChart3 },
  { key: 'land', label: 'Bảng giá đất công bố', short: 'Công bố', desc: 'Tổng quan & tra cứu 573.821 đoạn đường bảng giá đất công bố 34/34 tỉnh', icon: Landmark },
  { key: 'atlas', label: 'Toàn cảnh thị trường', short: 'Toàn cảnh', desc: 'Bức tranh giá theo tỉnh/thành trên toàn quốc', icon: Map },
  { key: 'news', label: 'Tin nóng BĐS', short: 'Tin nóng', desc: 'Tin thị trường, quy hoạch & bảng giá đất cập nhật hằng ngày', icon: Newspaper },
  { key: 'analytics', label: 'Thống kê Traffic', short: 'Traffic', desc: 'Lưu lượng truy cập realtime, Cost-Shield <$20 & hành vi user', icon: Activity, admin: true },
  { key: 'data', label: 'Kho bảng giá', short: 'Dữ liệu', desc: 'Quản lý dữ liệu bảng giá đất', icon: Database, admin: true },
  { key: 'agents', label: 'AI Agent & MCP', short: 'AI/MCP', desc: 'Chatbot nội bộ, Google Ultra / Claude / Codex / Treg.to & cổng MCP', icon: Bot, admin: true },
  { key: 'settings', label: 'Hệ thống', short: 'Cài đặt', desc: 'Trạng thái kho, Rada hằng ngày và cấu hình hệ thống', icon: Cog, admin: true },
];

function BrandMark({ size = 36 }: { size?: number }) {
  return (
    <div
      className="brand-mark shrink-0 select-none"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 64 64" fill="none" className="w-full h-full block">
        <path
          d="M32 14.5L49.5 25L32 35.5L14.5 25L32 14.5Z"
          stroke="#EBC063"
          strokeWidth="4.4"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="25" r="2.7" fill="#EBC063" />
        <path
          d="M15.5 38.5L32 48.5L48.5 38.5"
          stroke="#3DDC97"
          strokeWidth="4.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function Shell() {
  const { user, isSuperAdmin, ready, openAuthModal, logout } = useAdmin();
  const { quota, openRewards, rewardToast, clearRewardToast } = useQuota();
  const { items: favItems } = useFavorites();
  const { isLight, toggleTheme } = useTheme();
  const [changelogOpen, setChangelogOpen] = useState(false);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalTab>('privacy');
  const [guestEntered, setGuestEntered] = useState<boolean>(() => {
    try {
      const h = typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '';
      if (h === 'lookup' && typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      const sp = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      if (sp && sp.get('lat') && sp.get('lng')) return true;
      return sessionStorage.getItem('dgd_guest_entered') === '1';
    } catch {
      return false;
    }
  });
  const openLegal = (t: LegalTab = 'privacy') => {
    setLegalTab(t);
    setLegalOpen(true);
  };
  const enterGuestWorkspace = () => {
    setGuestEntered(true);
    try { sessionStorage.setItem('dgd_guest_entered', '1'); } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const [tab, setTabState] = useState<Key>(() => {
    const h = (typeof window !== 'undefined' ? window.location.hash.replace('#', '') : '') as Key;
    const ok: Key[] = ['lookup', 'project', 'zoning', 'market', 'atlas', 'news', 'analytics', 'land', 'data', 'agents', 'settings'];
    return ok.includes(h) ? h : 'lookup';
  });
  const goHome = () => {
    setTabState('lookup');
    setGuestEntered(false);
    try { sessionStorage.removeItem('dgd_guest_entered'); } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };
  const setTab = (k: Key) => {
    if (ADMIN_KEYS.includes(k) && !isSuperAdmin) {
      goHome();
      return;
    }
    if (k === 'lookup') {
      goHome();
      return;
    }
    setTabState(k);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${k}`);
      window.scrollTo({ top: 0 });
    }
  };

  // Lắng nghe sự kiện nhảy từ Bản đồ quy hoạch -> Tra cứu tại đúng toạ độ vừa bấm
  useEffect(() => {
    const onJump = (e: Event) => {
      const detail = (e as CustomEvent<{ lat: number; lng: number }>).detail;
      if (detail && typeof detail.lat === 'number' && typeof detail.lng === 'number') {
        sessionStorage.setItem('dgd_jump_coord', `${detail.lat.toFixed(6)}, ${detail.lng.toFixed(6)}`);
        setGuestEntered(true);
        setTabState('lookup');
        window.history.replaceState(null, '', '/');
        window.scrollTo({ top: 0 });
      }
    };
    window.addEventListener('dgd:jump-lookup', onJump);
    return () => window.removeEventListener('dgd:jump-lookup', onJump);
  }, []);

  // Nếu không phải Super Admin mà đang mở tab quản trị (hoặc vừa đăng xuất) -> tự đưa về Trang chủ
  useEffect(() => {
    if (ready && !isSuperAdmin && ADMIN_KEYS.includes(tab)) {
      setTabState('lookup');
      if (typeof window !== 'undefined') window.history.replaceState(null, '', '/');
    }
  }, [ready, isSuperAdmin, tab]);

  // Ghi nhận lượt xem trang (first-party traffic analytics) mỗi khi chuyển tab
  const roleKey: 'guest' | 'user' | 'super_admin' = isSuperAdmin ? 'super_admin' : user ? 'user' : 'guest';
  useEffect(() => {
    if (!ready) return;
    trackEvent('page_view', { tab, userRole: roleKey });
  }, [tab, ready, roleKey]);

  const { listings, listingsTotal, landPrices, landPricesTotal, settings } = useStore();
  const [staticN, setStaticN] = useState<number | null>(null);
  useEffect(() => {
    loadIndex().then((d) => setStaticN(d.n_posts)).catch(() => setStaticN(null));
  }, []);

  const mobileNavRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = mobileNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [tab]);

  const current = NAV.find((n) => n.key === tab) || NAV[0];
  const nPosts = Math.max(staticN ?? 0, listingsTotal || listings.length);
  const nLandPrices = landPricesTotal || landPrices.length;
  const publicNav = NAV.filter((n) => !n.admin);
  const adminNav = NAV.filter((n) => n.admin);
  // Chỉ Super Admin mới thấy nhóm Quản trị trên cả desktop và mobile
  const visibleMobileNav = isSuperAdmin ? NAV : publicNav;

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
        {active && (
          <motion.span
            layoutId="sidebar-active-pill"
            className="absolute inset-0 rounded-[12px] pointer-events-none"
            style={{
              background: 'linear-gradient(90deg, rgba(232,180,74,0.16), rgba(232,180,74,0.04))',
              boxShadow: 'inset 0 0 0 1px rgba(232,180,74,0.24)',
            }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          />
        )}
        {active && (
          <motion.span
            layoutId="sidebar-active-bar"
            className="absolute -left-[0.9rem] top-[20%] bottom-[20%] w-[3px] rounded-r bg-gold-400 pointer-events-none"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          />
        )}
        <Icon className="nav-icon" aria-hidden />
        <span className="truncate relative z-[2] flex-1 text-left">{n.label}</span>
        {!user && MEMBER_KEYS.includes(n.key) && (
          <Lock className="w-3 h-3 text-mist-500 shrink-0 relative z-[2]" aria-label="Cần đăng nhập" />
        )}
      </button>
    );
  };

  return (
    <div className="app-shell">
      <MotionLayer />
      <a href="#main" className="skip-link">Bỏ qua tới nội dung</a>

      <aside className="sidebar" aria-label="Điều hướng chính">
        <button
          type="button"
          onClick={goHome}
          title="Về trang chủ Định Giá Đất"
          className="group flex items-center gap-2.5 px-2 py-1.5 rounded-xl text-left transition-colors hover:bg-white/[0.04] cursor-pointer"
        >
          <BrandMark size={36} />
          <div className="min-w-0">
            <div className="font-display font-bold text-mist-50 leading-tight tracking-tight" style={{ fontSize: '15px' }}>
              Định Giá Đất
            </div>
            <div className="text-mist-400 truncate mt-0.5" style={{ fontSize: '11px' }}>
              Địa chính · 34 tỉnh
            </div>
          </div>
        </button>

        <nav className="flex flex-col gap-0.5" aria-label="Các mục">
          <div className="nav-group-label">Tra cứu</div>
          {publicNav.map(renderNavItem)}

          {isSuperAdmin && (
            <>
              <div className="nav-group-label mt-3 flex items-center gap-1.5 text-gold-400">
                <ShieldCheck className="w-3 h-3" aria-hidden /> Quản trị (Super Admin)
              </div>
              {adminNav.map(renderNavItem)}
            </>
          )}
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
                <dt>Giá công bố</dt>
                <dd className={nLandPrices ? 'num text-mist-50' : 'text-mist-500'}>{nLandPrices ? nLandPrices.toLocaleString('vi-VN') : 'chưa nạp'}</dd>
              </div>
              {isSuperAdmin && (
                <div className="flex justify-between gap-2 text-mist-300">
                  <dt>AI</dt>
                  <dd className={settings.api_key ? 'text-jade-400' : 'text-mist-500'}>{settings.api_key ? 'đã nối' : 'chưa nối'}</dd>
                </div>
              )}
            </dl>
          </div>

          {user ? (
            <div className="panel-flat p-3.5">
              <div className="flex items-center gap-2.5">
                {user.picture ? (
                  <img src={user.picture} alt="" className="w-8 h-8 rounded-lg object-cover shrink-0 border border-white/10" referrerPolicy="no-referrer" />
                ) : (
                  <span className={`icon-tile ${isSuperAdmin ? '' : 'icon-tile-jade'} !w-8 !h-8 !rounded-lg shrink-0`}>
                    {isSuperAdmin ? <ShieldCheck className="w-4 h-4" aria-hidden /> : <User className="w-4 h-4" aria-hidden />}
                  </span>
                )}
                <div className="min-w-0">
                  <div className={`label-xs !tracking-wider ${isSuperAdmin ? 'text-gold-400' : 'text-jade-400'}`}>
                    {isSuperAdmin ? 'Super Admin' : 'Thành viên'}
                  </div>
                  <div className="text-mist-100 truncate" style={{ fontSize: 'var(--fs-micro)' }} title={user.email}>
                    {user.name || user.email}
                  </div>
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
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="btn btn-gold w-full !min-h-[40px] py-2"
              style={{ fontSize: 'var(--fs-micro)' }}
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden /> Đăng nhập / Tạo tài khoản
            </button>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                setChangelogOpen(true);
                trackEvent('changelog_open', { tab, userRole: roleKey });
              }}
              className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-mist-300 transition-[background-color,border-color] duration-150"
              style={{ fontSize: '11px' }}
              title="Nhật ký cập nhật"
            >
              <History className="w-3 h-3 text-gold-400" aria-hidden />
              <span className="font-mono text-gold-400 font-semibold">v4.4</span>
            </button>
            <button
              type="button"
              onClick={() => openLegal('privacy')}
              className="flex items-center justify-center gap-1 px-2 py-1.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.07] text-mist-300 transition-[background-color,border-color] duration-150"
              style={{ fontSize: '11px' }}
              title="Pháp lý & Bảo mật dữ liệu"
            >
              <ShieldCheck className="w-3 h-3 text-jade-400" aria-hidden />
              Pháp lý
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-mist-500 px-1" style={{ fontSize: '11px' }}>
            <span className="relative flex h-2 w-2" aria-hidden>
              <span className="absolute inline-flex h-full w-full rounded-full bg-jade-400 opacity-60 animate-ping" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-jade-400" />
            </span>
            dữ liệu thật · tự cập nhật mỗi ngày
          </div>
        </div>
      </aside>

      <main id="main" className="main-area" tabIndex={-1}>
        <header className="topbar">
          {/* mobile: logo + tên app (bấm để về Trang chủ) */}
          <button
            type="button"
            onClick={goHome}
            title="Về trang chủ Định Giá Đất"
            className="group flex items-center gap-2.5 min-w-0 md:hidden text-left active:opacity-80 cursor-pointer"
          >
            <BrandMark size={32} />
            <div className="min-w-0">
              <div className="font-display font-bold text-mist-50 leading-tight truncate tracking-tight">Định Giá Đất</div>
              <div className="text-mist-400 truncate" style={{ fontSize: '11px' }}>{current.label}</div>
            </div>
          </button>
          {/* desktop: tiêu đề mục đang xem */}
          <div className="hidden md:flex items-center gap-3 min-w-0">
            <span className="icon-tile"><current.icon className="w-4 h-4" aria-hidden /></span>
            <div className="min-w-0">
              <div className="font-display font-bold text-mist-50 leading-tight truncate" style={{ fontSize: '1.05rem' }}>{current.label}</div>
              <p className="text-mist-400 truncate" style={{ fontSize: 'var(--fs-micro)' }}>{current.desc}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {quota && quota.enforced && quota.plan !== 'super_admin' && quota.features?.valuation && quota.features.valuation.limit >= 0 && (
              <button
                type="button"
                onClick={openRewards}
                className={`chip !px-2 sm:!px-2.5 ${
                  quota.features.valuation.remaining === 0
                    ? 'chip-clay'
                    : quota.features.valuation.remaining <= 1
                      ? 'chip-gold'
                      : ''
                }`}
                title="Bấm để xem lượt & nhận thêm +10 lượt miễn phí khi Share hoặc Mời bạn"
              >
                <Zap className="w-3 h-3 text-gold-400 shrink-0" aria-hidden />
                <span className="num">
                  <span className="hidden sm:inline">Còn </span>
                  {quota.features.valuation.remaining}/{quota.features.valuation.limit}
                  <span className="hidden sm:inline"> lượt</span>
                </span>
              </button>
            )}
            <button
              type="button"
              onClick={openRewards}
              className="chip chip-jade !px-2 sm:!px-2.5"
              title="Chia sẻ Social hoặc Mời bạn bè để nhận ngay +10 lượt tra cứu & xem khu vực yêu thích"
            >
              <Gift className="w-3.5 h-3.5 shrink-0" aria-hidden />
              <span className="hidden md:inline">+10 lượt</span>
              {favItems.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-rose-500 font-bold ml-0.5">
                  <Heart className="w-3 h-3 fill-rose-500" />
                  <span className="num">{favItems.length}</span>
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="chip !px-2 sm:!px-2.5"
              title={isLight ? 'Chuyển sang giao diện Tối (Dark Mode)' : 'Chuyển sang giao diện Sáng (Light Mode)'}
              aria-label={isLight ? 'Chuyển sang chế độ Tối' : 'Chuyển sang chế độ Sáng'}
            >
              {isLight ? (
                <Moon className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
              ) : (
                <Sun className="w-3.5 h-3.5 text-gold-400 shrink-0" aria-hidden />
              )}
              <span className="hidden sm:inline">{isLight ? 'Tối' : 'Sáng'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setChangelogOpen(true);
                trackEvent('changelog_open', { tab, userRole: roleKey });
              }}
              className="chip hidden sm:inline-flex"
              title="Xem Nhật ký cập nhật hệ thống (Changelog)"
            >
              <History className="w-3 h-3 text-gold-400" aria-hidden /> v4.4
            </button>
            <span className="chip chip-jade chip-dot hidden sm:inline-flex" title="Số tin rao bán thật trong kho">
              <span className="num">{nPosts.toLocaleString('vi-VN')}</span> tin
            </span>
            {isSuperAdmin && (
              <span className={`chip hidden sm:inline-flex ${settings.api_key ? 'chip-gold' : ''}`} title="Trạng thái kết nối AI">
                <Sparkles className="w-3 h-3" aria-hidden /> AI {settings.api_key ? 'đã nối' : 'chưa nối'}
              </span>
            )}
            {!user ? (
              <button type="button" onClick={() => openAuthModal('login')} className="chip chip-gold">
                <LogIn className="w-3 h-3" aria-hidden /> Đăng nhập
              </button>
            ) : (
              <button
                type="button"
                onClick={() => { logout(); setTab('lookup'); }}
                className="chip md:hidden"
                title={`Đăng xuất (${user.email})`}
              >
                <LogOut className="w-3 h-3" aria-hidden /> Thoát
              </button>
            )}
          </div>
        </header>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <Suspense fallback={<PanelSkeleton label={`Đang tải ${current.label}…`} />}>
              {tab === 'lookup' && (!user && ready && !guestEntered ? (
                <LandingShowcase
                  totalListings={nPosts}
                  totalLandPrices={nLandPrices}
                  onLogin={() => openAuthModal('login')}
                  onTryGuest={enterGuestWorkspace}
                  onOpenLegal={openLegal}
                />
              ) : (
                <Lookup />
              ))}
              {tab === 'project' && (user ? <Project /> : <MemberGate feature="project" />)}
              {tab === 'land' && (user ? <LandResearch /> : <MemberGate feature="land" />)}
              {tab === 'zoning' && (user ? <Zoning /> : <MemberGate feature="zoning" />)}
              {tab === 'market' && (user ? <Market /> : <MemberGate feature="market" />)}
              {tab === 'atlas' && (user ? <Atlas /> : <MemberGate feature="atlas" />)}
              {tab === 'news' && (user ? <News /> : <MemberGate feature="news" />)}
              {tab === 'analytics' && (isSuperAdmin ? <Analytics /> : <AdminGate what="thống kê Traffic" />)}
              {tab === 'data' && (isSuperAdmin ? <DataVault /> : <AdminGate what="kho bảng giá" />)}
              {tab === 'agents' && (isSuperAdmin ? <Agents /> : <AdminGate what="AI Agent" />)}
              {tab === 'settings' && (isSuperAdmin ? <Settings /> : <AdminGate what="cài đặt hệ thống" />)}
            </Suspense>
          </motion.div>
        </AnimatePresence>

        {/* Global Legal & Compliance Footer (Luật 91/2025/QH15 · Luật Giá 16/2023 · Luật Đất đai 31/2024) */}
        <footer className="mt-8 pt-4 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-mist-500 pb-4" style={{ fontSize: '11px' }}>
          <span>
            Định Giá Đất · Số liệu giá &amp; quy hoạch mang tính tham khảo (không phải Chứng thư thẩm định giá theo Luật Giá 16/2023/QH15).
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/gia-dat" className="hover:text-gold-400">Giá đất 34 tỉnh</a>
            <a href="/hoi-dap" className="hover:text-gold-400">Hỏi đáp</a>
            <a href="/llms.txt" className="hover:text-gold-400 font-mono">AI/LLMs</a>
            <button type="button" onClick={() => openLegal('privacy')} className="hover:text-gold-400">Bảo mật &amp; DLCN</button>
            <button type="button" onClick={() => openLegal('terms')} className="hover:text-gold-400">Điều khoản</button>
            <button type="button" onClick={() => openLegal('disclaimer')} className="hover:text-gold-400">Miễn trừ</button>
            <button
              type="button"
              onClick={() => {
                setChangelogOpen(true);
                trackEvent('changelog_open', { tab, userRole: roleKey });
              }}
              className="hover:text-gold-400 font-mono"
            >
              Changelog v4.4
            </button>
          </div>
        </footer>
      </main>

      <nav className="mobile-nav" ref={mobileNavRef} aria-label="Điều hướng (di động)">
        {visibleMobileNav.map((n) => {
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
              {active && (
                <motion.span
                  layoutId="mobile-active-pill"
                  className="absolute inset-0 rounded-[12px] bg-gold-500/15 border border-gold-400/25 pointer-events-none"
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <div className="relative z-[2] inline-flex items-center justify-center">
                <Icon className="mn-icon" aria-hidden />
                {!user && MEMBER_KEYS.includes(n.key) && (
                  <Lock className="w-2.5 h-2.5 text-gold-400 absolute -top-0.5 -right-2" aria-hidden />
                )}
              </div>
              <span className="relative z-[2]">{n.short}</span>
            </button>
          );
        })}
      </nav>

      <AuthModal onOpenLegal={openLegal} />
      <ChangelogModal open={changelogOpen} onClose={() => setChangelogOpen(false)} />
      <SoftWallModal />
      <GrowthRewardsModal />
      <LegalModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
      <ConsentBanner onOpenPrivacy={() => openLegal('privacy')} />
      <SuperAdminLiveChat />

      {rewardToast && (
        <div
          className="fixed top-16 right-3 left-3 sm:left-auto sm:right-5 sm:max-w-sm z-[1300] rounded-2xl px-4 py-3 border border-jade-400/45 shadow-2xl flex items-start gap-2.5 backdrop-blur-xl"
          style={{ background: 'var(--surface-raised)' }}
          role="status"
        >
          <Gift className="w-4 h-4 text-jade-400 shrink-0 mt-0.5" />
          <div className="text-xs font-medium text-mist-100 leading-snug flex-1">{rewardToast}</div>
          <button type="button" onClick={clearRewardToast} className="text-mist-400 hover:text-mist-100 p-0.5" aria-label="Đóng thông báo">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AdminProvider>
        <QuotaProvider>
          <FavoritesProvider>
            <DataProvider>
              <Shell />
            </DataProvider>
          </FavoritesProvider>
        </QuotaProvider>
      </AdminProvider>
    </ThemeProvider>
  );
}
