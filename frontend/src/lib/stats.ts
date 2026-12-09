export type Listing = {
  id: string;
  source: string;
  url: string;
  title: string;
  addr: string;
  district: string;
  ward?: string;
  land_type?: string;
  province: string;
  area_m2: number | null;
  price_vnd: number | null;
  price_per_m2: number | null;
  price_kind: string;
  posted_text: string;
  image: string;
  kind: string;
  collected_at: string;
  lat?: number | null;
  lng?: number | null;
};

export type LandPrice = {
  id: string;
  province: string;
  province_old: string;
  ward: string;
  district_old: string;
  road: string;
  segment: string;
  land_type: string;
  price_per_m2: number;
  decision_no: string;
  effective_date: string;
  source_url: string;
  note: string;
  is_sample: boolean;
};

export type MarketStats = {
  count: number;
  median: number;
  p25: number;
  p75: number;
  min: number;
  max: number;
  avg: number;
  spreadPct: number;
  distinctAreas: number;
  freshCount: number;
  byDistrict: { name: string; count: number; median: number }[];
};

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  return sorted[base];
}

export function computeMarket(listings: Listing[]): MarketStats | null {
  const valid = listings
    .filter((l) => l.price_per_m2 && isFinite(l.price_per_m2) && l.price_per_m2 > 100_000 && l.price_per_m2 < 3_000_000_000)
    .map((l) => l.price_per_m2 as number)
    .sort((a, b) => a - b);
  if (valid.length < 3) return null;
  const cut = valid.length >= 12 ? [quantile(valid, 0.05), quantile(valid, 0.95)] : [valid[0], valid[valid.length - 1]];
  const trimmed = valid.filter((v) => v >= cut[0] && v <= cut[1]);
  const median = quantile(trimmed, 0.5);
  const p25 = quantile(trimmed, 0.25);
  const p75 = quantile(trimmed, 0.75);
  const avg = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;

  const groups = new Map<string, number[]>();
  listings.forEach((l) => {
    if (!l.price_per_m2 || !l.district) return;
    const arr = groups.get(l.district) || [];
    arr.push(l.price_per_m2);
    groups.set(l.district, arr);
  });
  const byDistrict = [...groups.entries()]
    .filter(([, v]) => v.length >= 2)
    .map(([name, v]) => {
      const s = v.sort((a, b) => a - b);
      return { name, count: v.length, median: quantile(s, 0.5) };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return {
    count: trimmed.length,
    median,
    p25,
    p75,
    min: valid[0],
    max: valid[valid.length - 1],
    avg,
    spreadPct: p25 > 0 ? ((p75 - p25) / p25) * 100 : 0,
    distinctAreas: groups.size,
    freshCount: listings.filter((l) => /hôm nay|hôm qua|\d+\s*giờ|\d+\s*ngày/i.test(l.posted_text || '')).length,
    byDistrict,
  };
}

const nf = new Intl.NumberFormat('vi-VN');

export function formatVnd(v: number | null | undefined): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(v >= 10_000_000_000 ? 0 : 2).replace('.', ',')} tỷ`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 100_000_000 ? 0 : 1).replace('.', ',')} tr`;
  if (v >= 1_000) return `${nf.format(Math.round(v / 1_000))} nghìn`;
  return nf.format(Math.round(v));
}

export function formatPerM2(v: number | null | undefined): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return `${nf.format(Math.round(v))} đ/m²`;
}

export function formatPct(v: number | null | undefined, digits = 1): string {
  if (v === null || v === undefined || !isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits).replace('.', ',')}%`;
}

export function bandLabel(pct: number): { label: string; tone: 'gold' | 'jade' | 'clay' } {
  if (pct >= 1.6) return { label: 'Chênh rất cao', tone: 'clay' };
  if (pct >= 0.55) return { label: 'Chênh cao', tone: 'gold' };
  if (pct >= 0.15) return { label: 'Chênh vừa', tone: 'gold' };
  if (pct >= -0.1) return { label: 'Bám sát giá NN', tone: 'jade' };
  return { label: 'Thấp hơn giá NN', tone: 'clay' };
}
