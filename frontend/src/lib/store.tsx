import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { fetchAll, loadSettings, DEFAULT_SETTINGS, type Settings } from './api';
import type { LandPrice, Listing } from './stats';
import { loadAdminData, normalize } from './admin';

type Store = {
  listings: Listing[];
  landPrices: LandPrice[];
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
  const [landPrices, setLandPrices] = useState<LandPrice[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [oldMap, setOldMap] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ls, lp] = await Promise.all([fetchAll<Listing>('listings'), fetchAll<LandPrice>('land_prices')]);
      setListings(ls);
      // khong bao gio hien bang gia mau (is_sample) nhu du lieu that
      setLandPrices(lp.filter((p) => !p.is_sample));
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
    () => ({ listings, landPrices, settings, setSettings, loading, error, reload, newProvinceOfOld }),
    [listings, landPrices, settings, loading, error, reload, newProvinceOfOld],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('Thiếu DataProvider');
  return ctx;
}
