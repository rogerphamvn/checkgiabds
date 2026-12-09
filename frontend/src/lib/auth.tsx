import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  apiLogin,
  apiRefresh,
  clearSession,
  getSession,
  type AdminSession,
} from './session';

type Auth = {
  admin: AdminSession | null;
  ready: boolean;
  login: (identity: string, password: string) => Promise<void>;
  logout: () => void;
};

const Ctx = createContext<Auth | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminSession | null>(getSession());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    apiRefresh()
      .then((s) => setAdmin(s))
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (identity: string, password: string) => {
    const s = await apiLogin(identity, password);
    setAdmin(s);
  }, []);

  const logout = useCallback(() => {
    clearSession();
    setAdmin(null);
  }, []);

  const value = useMemo(() => ({ admin, ready, login, logout }), [admin, ready, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): Auth {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('Thiếu AdminProvider');
  return ctx;
}
