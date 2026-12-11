import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchPage, loadSettings, DEFAULT_SETTINGS, type Settings } from './api';
import type { LandPrice, Listing } from './stats';
import { loadAdminData, normalize } from './admin';

type Store = {
  listings: Listing[];
  listingsTotal: number;
  landPrices: LandPrice[];
  landPricesTotal: number;
  settings: Settings;
  setSettings: (s: Settings) => void;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  newProvinceOfOld: (name: string) => string;
};

const Ctx = createContext<Store | null>(null);

export function DataProvider({ children }: { children: ReactNode }) {
  const [listings, setListings] = useState<Listing[]>([]);
  const [listingsTotal, setListingsTotal] = useState(0);
  const [landPrices, setLandPrices] = useState<LandPrice[]>([]);
  const [landPricesTotal, setLandPricesTotal] = useState(0);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [oldMap, setOldMap] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Chỉ lấy tổng số dòng (perPage=1) khi mở app — vừa bảo mật chống lộ dữ liệu thô, vừa tiết kiệm D1 rows_read.
      // Tra cứu chi tiết gọi trực tiếp các API có index & phân quyền (/api/search, /api/land-prices/lookup, /api/market/recent).
      const [lsPage, lpPage] = await Promise.all([
        fetchPage<Listing>('listings', 1, 1, '', '-created'),
        fetchPage<LandPrice>('land_prices', 1, 1, 'is_sample = false', '-created'),
      ]);
      setListings(lsPage.items);
      setListingsTotal(lsPage.totalItems);
      setLandPrices(lpPage.items.filter((p) => !p.is_sample));
      setLandPricesTotal(lpPage.totalItems);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không đọc được kho dữ liệu');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    loadSettings().then(setSettings).catch(() => undefined);
    loadAdminData()
      .then(({ map, old }) => {
        const dict: Record<string, string> = {};
        old.forEach((p) => {
          const target = map[p.name]?.new;
          if (target) dict[normalize(p.name)] = target;
        });
        setOldMap(dict);
      })
      .catch(() => undefined);
  }, [reload]);

  const newProvinceOfOld = useCallback(
    (name: string) => oldMap[normalize(name)] || name,
    [oldMap],
  );

  const value = useMemo(
    () => ({ listings, listingsTotal, landPrices, landPricesTotal, settings, setSettings, loading, error, reload, newProvinceOfOld }),
    [listings, listingsTotal, landPrices, landPricesTotal, settings, loading, error, reload, newProvinceOfOld],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('Thiếu DataProvider');
  return ctx;
}
