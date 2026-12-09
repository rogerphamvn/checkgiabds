import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  apiGoogleLogin,
  apiLogin,
  apiRefresh,
  apiRegister,
  clearSession,
  getSession,
  type UserSession,
} from './session';

type Auth = {
  user: UserSession | null;
  /** Chỉ có giá trị khi tài khoản hiện tại là Super Admin (giữ tương thích ngược) */
  admin: UserSession | null;
  isSuperAdmin: boolean;
  ready: boolean;
  authModalOpen: boolean;
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  authModalMode: 'login' | 'register';
  login: (identity: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  logout: () => void;
};

const Ctx = createContext<Auth | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(getSession());
  const [ready, setReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');

  useEffect(() => {
    apiRefresh()
      .then((s) => setUser(s))
      .finally(() => setReady(true));
  }, []);

  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  const login = useCallback(async (identity: string, password: string) => {
    const s = await apiLogin(identity, password);
    setUser(s);
    setAuthModalOpen(false);
  }, []);

  const register = useCallback(async (email: string, password: string, name?: string) => {
    const s = await apiRegister(email, password, name);
    setUser(s);
    setAuthModalOpen(false);
  }, []);

  const loginWithGoogle = useCallback(async (credential: string) => {
    const s = await apiGoogleLogin(credential);
    setUser(s);
    setAuthModalOpen(false);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setUser(null);
  }, []);

  const isSuperAdmin = user?.role === 'super_admin';
  const admin = isSuperAdmin ? user : null;

  const value = useMemo(
    () => ({
      user,
      admin,
      isSuperAdmin,
      ready,
      authModalOpen,
      authModalMode,
      openAuthModal,
      closeAuthModal,
      login,
      register,
      loginWithGoogle,
      logout,
    }),
    [user, admin, isSuperAdmin, ready, authModalOpen, authModalMode, openAuthModal, closeAuthModal, login, register, loginWithGoogle, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): Auth {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('Thiếu AdminProvider');
  return ctx;
}
