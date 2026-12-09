import type { Listing } from './stats';

export type Agg = {
  n: number;
  median: number;
  p25?: number;
  p75?: number;
  min?: number;
  max?: number;
  by_group?: Record<string, { n: number; median: number }>;
};
export type WardAgg = Agg & { name: string };
export type DistrictAgg = Agg & { name: string; wards: WardAgg[] };
export type RawRow = {
  id: string; u: string; t: string; a?: string; w?: string; d?: string;
  lt: string; g: string; ar: number; p: number; pm: number; pt?: string; at?: string; img?: string; src?: string;
};
export type ProvData = { slug: string; province: string; stats: Agg; districts: DistrictAgg[]; listings: RawRow[] };
export type IndexData = {
  generated_at: string;
  n_posts: number;
  n_ward: number;
  n_province: number;
  provinces: { slug: string; name: string; n: number; median: number; n_ward: number; n_district: number; by_group?: Record<string, { n: number; median: number }> }[];
  groups: { code: string; label: string }[];
};

export function slugify(s: string): string {
  return (s || '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}

let indexPromise: Promise<IndexData> | null = null;
export function loadIndex(): Promise<IndexData> {
  if (!indexPromise) {
    indexPromise = fetch('/data/v2/index.json').then((r) => {
      if (!r.ok) throw new Error(`index ${r.status}`);
      return r.json();
    });
  }
  return indexPromise;
}

const provCache = new Map<string, Promise<ProvData>>();
export function loadProvince(slug: string): Promise<ProvData> {
  let p = provCache.get(slug);
  if (!p) {
    p = fetch(`/data/v2/prov/${slug}.json`).then((r) => {
      if (!r.ok) throw new Error(`prov ${r.status}`);
      return r.json();
    });
    provCache.set(slug, p);
  }
  return p;
}

export async function provinceFor(name?: string | null): Promise<ProvData | null> {
  if (!name) return null;
  const idx = await loadIndex();
  const want = slugify(name);
  const bare = want.replace(/^(tinh|thanh-pho)-/, '');
  const hit =
    idx.provinces.find((p) => p.slug === want) ||
    idx.provinces.find((p) => p.slug === bare) ||
    idx.provinces.find((p) => slugify(p.name) === want) ||
    idx.provinces.find((p) => slugify(p.name) === bare);
  if (!hit) return null;
  try {
    return await loadProvince(hit.slug);
  } catch {
    return null;
  }
}

export function toListing(r: RawRow, province: string): Listing {
  return {
    id: r.id,
    source: r.src || 'mogi.vn',
    url: r.u,
    title: r.t,
    addr: r.a || '',
    district: r.d || '',
    ward: r.w || '',
    land_type: r.lt || '',
    province,
    area_m2: r.ar ?? null,
    price_vnd: r.p ?? null,
    price_per_m2: r.pm ?? null,
    price_kind: 'total',
    posted_text: r.at || '',
    image: r.img || '',
    kind: r.lt,
    collected_at: r.at || '',
  };
}

const norm = (s?: string) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Tim ban ghi xa/phuong gan nhat trong du lieu thi truong. */
export function findWard(data: ProvData | null, ward?: string | null): WardAgg | null {
  if (!data || !ward) return null;
  const w = norm(ward);
  for (const d of data.districts) {
    for (const x of d.wards) {
      if (norm(x.name) === w) return x;
    }
  }
  for (const d of data.districts) {
    for (const x of d.wards) {
      if (w && (norm(x.name).includes(w) || w.includes(norm(x.name)))) return x;
    }
  }
  return null;
}

export function findDistrict(data: ProvData | null, district?: string | null): DistrictAgg | null {
  if (!data || !district) return null;
  const d0 = norm(district);
  return data.districts.find((d) => norm(d.name) === d0)
    || data.districts.find((d) => d0 && (norm(d.name).includes(d0) || d0.includes(norm(d.name))))
    || null;
}
