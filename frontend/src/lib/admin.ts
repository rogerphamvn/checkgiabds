// Dữ liệu hành chính: 34 tỉnh mới (2 cấp) + 63 tỉnh cũ (3 cấp) + bảng ghép cũ -> mới

export type NewProvince = { name: string; wards: { name: string }[] };
export type OldProvince = { name: string; districts: { name: string; wards: string[] }[] };
export type OldToNew = Record<string, { new: string; score: number; total: number }>;

let cache: {
  neu: NewProvince[];
  old: OldProvince[];
  map: OldToNew;
} | null = null;
let loading: Promise<{ neu: NewProvince[]; old: OldProvince[]; map: OldToNew }> | null = null;

export async function loadAdminData() {
  if (cache) return cache;
  if (!loading) {
    loading = (async () => {
      const [neu, old, map] = await Promise.all([
        fetch('/data/provinces_new.json').then((r) => r.json()),
        fetch('/data/provinces_old.json').then((r) => r.json()),
        fetch('/data/old_to_new.json').then((r) => r.json()),
      ]);
      cache = { neu, old, map };
      return cache;
    })();
  }
  const data = await loading;
  if (!data) throw new Error('Không nạp được dữ liệu hành chính');
  return data;
}

export function normalize(s: string | undefined): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(tp|tinh|thanh pho|quan|huyen|phuong|xa|thi tran|thi xa|tt|q|p|h)\b\.?/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP = new Set(['tinh', 'thanh', 'pho', 'tp', 'quan', 'huyen', 'phuong', 'xa', 'thi', 'tran', 'viet', 'nam']);

function tokens(s: string): string[] {
  return normalize(s).split(' ').filter((t) => t.length > 1 && !STOP.has(t));
}

function score(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  let hit = 0;
  a.forEach((t) => { if (setB.has(t)) hit += 1; });
  return hit / Math.max(a.length, b.length);
}

export type Resolved = {
  provinceNew?: string;
  provinceOld?: string;
  districtOld?: string;
  ward?: string;
  confidence: number;
};

/** Đoán tỉnh/thành + phường/xã từ chuỗi địa chỉ tự do */
export async function resolveAddress(input: string): Promise<Resolved> {
  const { neu, old } = await loadAdminData();
  const t = tokens(input);
  if (!t.length) return { confidence: 0 };

  let best: Resolved = { confidence: 0 };

  for (const p of old) {
    const s = score(t, tokens(p.name));
    if (s > best.confidence) {
      best = { provinceOld: p.name, provinceNew: undefined, confidence: s };
    }
  }
  const oldHit = best.provinceOld ? old.find((p) => p.name === best.provinceOld) : undefined;

  if (oldHit) {
    for (const d of oldHit.districts) {
      if (score(t, tokens(d.name)) > 0.7) { best.districtOld = d.name; break; }
    }
    if (!best.districtOld) {
      for (const d of oldHit.districts) {
        for (const w of d.wards) {
          if (score(t, tokens(w)) > 0.75) { best.districtOld = d.name; best.ward = w; break; }
        }
        if (best.ward) break;
      }
    }
  }

  // tỉnh mới có thể trùng tên với tỉnh cũ (Hà Nội, Huế, ...)
  const neuHit = neu.find((p) => score(t, tokens(p.name)) > 0.6);
  if (neuHit) best.provinceNew = neuHit.name;

  if (!best.provinceNew && oldHit) {
    const { map } = await loadAdminData();
    best.provinceNew = map[oldHit.name]?.new;
  }

  if (oldHit && !best.provinceNew) {
    const { map } = await loadAdminData();
    best.provinceNew = map[oldHit.name]?.new;
  }

  // nếu address chỉ có tên phường mới
  if (!best.provinceNew) {
    for (const p of neu) {
      const hit = p.wards.find((w) => score(t, tokens(w.name)) > 0.8);
      if (hit) { best.provinceNew = p.name; best.ward = hit.name; best.confidence = 0.6; break; }
    }
  }

  return best;
}

export async function findOldDistrict(wardName: string, provinceOld?: string): Promise<string | undefined> {
  if (!wardName) return undefined;
  const { old } = await loadAdminData();
  const target = normalize(wardName);
  const pool = provinceOld ? old.filter((p) => normalize(p.name) === normalize(provinceOld)) : old;
  for (const p of pool) {
    for (const d of p.districts) {
      if (d.wards.some((w) => normalize(w) === target)) return d.name;
    }
  }
  return undefined;
}

export async function provinceUnit(name: string) {
  const { neu } = await loadAdminData();
  return neu.find((p) => normalize(p.name) === normalize(name));
}

export async function oldToNewProvince(name: string): Promise<string | undefined> {
  const { map, neu } = await loadAdminData();
  const direct = map[name]?.new;
  if (direct) return direct;
  return neu.find((p) => normalize(p.name) === normalize(name))?.name;
}

/** Danh sách tỉnh mới để dựng bộ lọc */
export async function newProvinceNames(): Promise<string[]> {
  const { neu } = await loadAdminData();
  return neu.map((p) => p.name);
}
