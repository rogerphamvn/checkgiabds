export type Listing = {
  id: string;
  source: string;
  url: string;
  title: string;
  addr: string;
  district: string;
  ward?: string;
  land_type?: string;
  land_group?: string;
  province: string;
  province_new?: string;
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
  distance_km?: number | null;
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

export type LandBucketKey = 'all' | 'o' | 'cln' | 'nn_other' | 'pnn';

export const LAND_BUCKETS: { key: LandBucketKey; label: string; short: string; codes: string[] }[] = [
  { key: 'all', label: 'Tất cả loại đất', short: 'Tất cả', codes: [] },
  { key: 'o', label: 'Đất ở / Thổ cư (ODT, ONT)', short: 'Thổ cư (ODT/ONT)', codes: ['ODT', 'ONT', 'O'] },
  { key: 'cln', label: 'Đất trồng cây lâu năm (CLN)', short: 'Cây lâu năm (CLN)', codes: ['CLN'] },
  { key: 'nn_other', label: 'Nông nghiệp khác (LUC, HNK, NTS, RSX)', short: 'Nông nghiệp khác', codes: ['LUC', 'HNK', 'NTS', 'RSX', 'LNP', 'DAT_NN'] },
  { key: 'pnn', label: 'TMD / SXKD / KCN', short: 'TMD / SXKD', codes: ['TMD', 'SKC', 'KCN', 'DVH'] },
];

export const LAND_TYPE_LABELS: Record<string, string> = {
  ODT: 'Đất ở đô thị',
  ONT: 'Đất ở nông thôn',
  O: 'Đất ở / thổ cư',
  CLN: 'Cây lâu năm (CLN)',
  LUC: 'Đất trồng lúa (LUC)',
  HNK: 'Cây hằng năm (HNK)',
  NTS: 'Nuôi trồng thủy sản (NTS)',
  RSX: 'Rừng sản xuất (RSX)',
  LNP: 'Đất lâm nghiệp',
  DAT_NN: 'Đất nông nghiệp',
  TMD: 'Thương mại dịch vụ (TMD)',
  SKC: 'Sản xuất kinh doanh (SKC)',
  KCN: 'Đất KCN',
  DVH: 'Đất xây dựng',
  DAT: 'Đất (chưa rõ loại)',
  KHAC: 'Chưa xác định',
};

export function landTypeLabel(code?: string): string {
  if (!code) return 'Chưa rõ loại';
  const u = code.toUpperCase().trim();
  return LAND_TYPE_LABELS[u] || code;
}

export function landBucketOfCode(code?: string, group?: string): Exclude<LandBucketKey, 'all'> | 'other' {
  const u = (code || '').toUpperCase().trim();
  if (u === 'CLN' || /cây lâu năm|cay lau nam/i.test(code || '')) return 'cln';
  if (['ODT', 'ONT', 'O'].includes(u) || /đất ở|thổ cư/i.test(code || '') || group === 'o') return 'o';
  if (['LUC', 'HNK', 'NTS', 'RSX', 'LNP', 'DAT_NN'].includes(u) || /nông nghiệp|lúa|hằng năm|thủy sản|rừng/i.test(code || '') || group === 'nn') return 'nn_other';
  if (['TMD', 'SKC', 'KCN', 'DVH'].includes(u) || /thương mại|sản xuất|kinh doanh|công nghiệp/i.test(code || '') || group === 'pnn') return 'pnn';
  return 'other';
}

export function matchesLandBucket(bucket: LandBucketKey, code?: string, group?: string): boolean {
  if (bucket === 'all') return true;
  return landBucketOfCode(code, group) === bucket;
}

export type LandTypeSummary = {
  bucket: Exclude<LandBucketKey, 'all'>;
  label: string;
  count: number;
  median: number;
  p25: number;
  p75: number;
};

export function computeByLandType(listings: Listing[]): LandTypeSummary[] {
  const out: LandTypeSummary[] = [];
  for (const b of LAND_BUCKETS) {
    if (b.key === 'all') continue;
    const vals = listings
      .filter((l) => matchesLandBucket(b.key, l.land_type || l.kind, l.land_group))
      .map((l) => l.price_per_m2)
      .filter((v): v is number => typeof v === 'number' && isFinite(v) && v >= 20_000 && v < 3_000_000_000)
      .sort((a, b2) => a - b2);
    if (!vals.length) continue;
    out.push({
      bucket: b.key,
      label: b.short,
      count: vals.length,
      median: quantile(vals, 0.5),
      p25: quantile(vals, 0.25),
      p75: quantile(vals, 0.75),
    });
  }
  return out;
}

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
    .filter((l) => l.price_per_m2 && isFinite(l.price_per_m2) && l.price_per_m2 >= 20_000 && l.price_per_m2 < 3_000_000_000)
    .map((l) => l.price_per_m2 as number)
    .sort((a, b) => a - b);
  if (valid.length < 2) return null;
  const cut = valid.length >= 12 ? [quantile(valid, 0.05), quantile(valid, 0.95)] : [valid[0], valid[valid.length - 1]];
  const trimmed = valid.filter((v) => v >= cut[0] && v <= cut[1]);
  const median = quantile(trimmed, 0.5);
  const p25 = quantile(trimmed, 0.25);
  const p75 = quantile(trimmed, 0.75);
  const avg = trimmed.reduce((s, v) => s + v, 0) / trimmed.length;

  const groups = new Map<string, number[]>();
  listings.forEach((l) => {
    const key = l.ward || l.district;
    if (!l.price_per_m2 || !key) return;
    const arr = groups.get(key) || [];
    arr.push(l.price_per_m2);
    groups.set(key, arr);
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
    freshCount: listings.filter((l) => /phút|hôm nay|hôm qua|\d+\s*giờ|\d+\s*ngày/i.test(l.posted_text || '')).length,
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

export function bandLabel(pct: number, mode: 'nn' | 'market' = 'nn'): { label: string; tone: 'gold' | 'jade' | 'clay' } {
  if (mode === 'market') {
    if (pct >= 0.5) return { label: 'Cao hơn nhiều mặt bằng tỉnh', tone: 'clay' };
    if (pct >= 0.15) return { label: 'Cao hơn mặt bằng tỉnh', tone: 'gold' };
    if (pct >= -0.15) return { label: 'Bám sát mặt bằng tỉnh', tone: 'jade' };
    return { label: 'Thấp hơn mặt bằng tỉnh', tone: 'jade' };
  }
  if (pct >= 1.6) return { label: 'Chênh rất cao vs giá công bố', tone: 'clay' };
  if (pct >= 0.55) return { label: 'Chênh cao vs giá công bố', tone: 'gold' };
  if (pct >= 0.15) return { label: 'Chênh vừa vs giá công bố', tone: 'gold' };
  if (pct >= -0.1) return { label: 'Bám sát giá công bố', tone: 'jade' };
  return { label: 'Thấp hơn giá công bố', tone: 'clay' };
}
