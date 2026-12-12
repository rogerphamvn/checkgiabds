import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getSession } from './session';
import { useAdmin } from './auth';

export type FavoriteItem = {
  id?: string;
  target_key: string;
  target_type: 'province' | 'district' | 'ward' | 'road' | 'point' | 'area';
  label: string;
  province?: string;
  price_m2?: number;
  created_at?: string;
};

type FavCtx = {
  items: FavoriteItem[];
  isFav: (targetKey: string) => boolean;
  toggleFav: (item: Omit<FavoriteItem, 'id' | 'created_at'>) => Promise<boolean>;
  refreshFavs: () => Promise<void>;
};

const Ctx = createContext<FavCtx>({
  items: [],
  isFav: () => false,
  toggleFav: async () => false,
  refreshFavs: async () => {},
});

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAdmin();
  const [items, setItems] = useState<FavoriteItem[]>([]);

  const refreshFavs = useCallback(async () => {
    try {
      const token = getSession()?.token;
      const r = await fetch('/api/favorites', {
        credentials: 'same-origin',
        headers: token ? { Authorization: token } : {},
      });
      if (r.ok) {
        const d = (await r.json()) as { ok?: boolean; items?: FavoriteItem[] };
        if (d.ok && Array.isArray(d.items)) setItems(d.items);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    refreshFavs();
  }, [ready, user?.id, refreshFavs]);

  const keySet = useMemo(() => new Set(items.map((x) => x.target_key)), [items]);

  const isFav = useCallback((k: string) => keySet.has(k), [keySet]);

  const toggleFav = useCallback(async (item: Omit<FavoriteItem, 'id' | 'created_at'>): Promise<boolean> => {
    const currently = keySet.has(item.target_key);
    // Optimistic update
    setItems((prev) =>
      currently
        ? prev.filter((x) => x.target_key !== item.target_key)
        : [{ ...item, created_at: new Date().toISOString() }, ...prev],
    );
    try {
      const token = getSession()?.token;
      const r = await fetch('/api/favorites/toggle', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: token } : {}),
        },
        body: JSON.stringify(item),
      });
      if (r.ok) {
        const d = (await r.json()) as { ok?: boolean; favorited?: boolean };
        return Boolean(d.favorited);
      }
    } catch {
      /* revert if needed */
    }
    return !currently;
  }, [keySet]);

  const value = useMemo(() => ({ items, isFav, toggleFav, refreshFavs }), [items, isFav, toggleFav, refreshFavs]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useFavorites(): FavCtx {
  return useContext(Ctx);
}
