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

/** Chuẩn hoá giữ nguyên tiền tố xã/phường/thị trấn để phân biệt Xã Xuân Hòa (Xuân Lộc) vs Phường Xuân Hòa (Long Khánh) */
export function normalizeKeepPrefix(s: string | undefined): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalize(s: string | undefined): string {
  return normalizeKeepPrefix(s)
    .replace(/\b(tp|tinh|thanh pho|quan|huyen|phuong|xa|thi tran|thi xa|tt|q|p|h)\b\.?/g, ' ')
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
  const { neu, old, map } = await loadAdminData();
  const t = tokens(input);
  if (!t.length) return { confidence: 0 };

  const fullKeep = normalizeKeepPrefix(input);
  const fullNorm = normalize(input);
  let best: Resolved = { confidence: 0 };

  // 1) Khớp tên tỉnh cũ theo từng đoạn phân cách bởi dấu phẩy hoặc so khớp toàn chuỗi
  const segments = input.split(',').map((s) => s.trim()).filter(Boolean);
  for (const seg of [...segments].reverse()) {
    const sn = normalize(seg);
    if (!sn) continue;
    const exactOld = old.find((p) => normalize(p.name) === sn);
    if (exactOld) {
      best = { provinceOld: exactOld.name, provinceNew: undefined, confidence: 1 };
      break;
    }
  }

  if (!best.provinceOld) {
    for (const p of old) {
      const s = score(t, tokens(p.name));
      if (s > best.confidence) {
        best = { provinceOld: p.name, provinceNew: undefined, confidence: s };
      }
    }
  }

  const oldHit = best.provinceOld ? old.find((p) => p.name === best.provinceOld) : undefined;

  // 2) Khớp tỉnh mới trước để dùng tìm phường/xã mới nếu tỉnh cũ không có
  const neuExact = segments
    .slice()
    .reverse()
    .map((seg) => neu.find((p) => normalize(p.name) === normalize(seg)))
    .find(Boolean);
  const neuHit = neuExact || neu.find((p) => score(t, tokens(p.name)) > 0.6);
  if (neuHit) best.provinceNew = neuHit.name;
  if (!best.provinceNew && oldHit) {
    best.provinceNew = map[oldHit.name]?.new;
  }

  // 3) Tìm quận/huyện cũ và xã/phường trong tỉnh cũ (ưu tiên khớp đúng cả tiền tố Xã vs Phường!)
  if (oldHit) {
    for (const seg of segments) {
      const sn = normalize(seg);
      if (!sn) continue;
      const dHit = oldHit.districts.find((d) => normalize(d.name) === sn);
      if (dHit) { best.districtOld = dHit.name; break; }
    }
    if (!best.districtOld) {
      for (const d of oldHit.districts) {
        if (score(t, tokens(d.name)) > 0.7) { best.districtOld = d.name; break; }
      }
    }

    const districtPool = best.districtOld
      ? oldHit.districts.filter((d) => d.name === best.districtOld)
      : oldHit.districts;

    // Ưu tiên 1: khớp chính xác cả tiền tố (VD "xa xuan hoa" != "phuong xuan hoa")
    for (const seg of segments) {
      const sk = normalizeKeepPrefix(seg);
      if (!sk) continue;
      for (const d of districtPool) {
        const wHit = d.wards.find((w) => normalizeKeepPrefix(w) === sk);
        if (wHit) {
          best.districtOld = best.districtOld || d.name;
          best.ward = wHit;
          break;
        }
      }
      if (best.ward) break;
    }

    // Ưu tiên 2: chuỗi đầy đủ chứa chính xác tên xã/phường có tiền tố
    if (!best.ward) {
      for (const d of districtPool) {
        const wHit = d.wards.find((w) => {
          const wk = normalizeKeepPrefix(w);
          return wk.length > 4 && fullKeep.includes(wk);
        });
        if (wHit) {
          best.districtOld = best.districtOld || d.name;
          best.ward = wHit;
          break;
        }
      }
    }

    // Ưu tiên 3: khớp không cần tiền tố
    if (!best.ward) {
      for (const d of districtPool) {
        for (const w of d.wards) {
          if (score(t, tokens(w)) > 0.75 || (normalize(w).length > 3 && segments.some((seg) => normalize(seg) === normalize(w)))) {
            best.districtOld = best.districtOld || d.name;
            best.ward = w;
            break;
          }
        }
        if (best.ward) break;
      }
    }
  }

  // 4) Nếu tỉnh mới có danh sách phường/xã mới mà vẫn chưa ra ward (xã/phường mới sáp nhập 2025)
  if (!best.ward && best.provinceNew) {
    const pNew = neu.find((p) => p.name === best.provinceNew);
    if (pNew) {
      const exactKeep = pNew.wards.find((w) => segments.some((seg) => normalizeKeepPrefix(seg) === normalizeKeepPrefix(w.name)));
      const exactBare = !exactKeep ? pNew.wards.find((w) => segments.some((seg) => normalize(seg) === normalize(w.name))) : undefined;
      const inFull = !exactKeep && !exactBare ? pNew.wards.find((w) => {
        const wk = normalizeKeepPrefix(w.name);
        return wk.length > 4 && fullKeep.includes(wk);
      }) : undefined;
      const hit = exactKeep || exactBare || inFull;
      if (hit) best.ward = hit.name;
    }
  }

  // 5) Nếu address chỉ có tên phường mới (không ghi tỉnh)
  if (!best.provinceNew) {
    for (const p of neu) {
      const hit = p.wards.find((w) => {
        const wk = normalizeKeepPrefix(w.name);
        return (wk.length > 4 && fullKeep.includes(wk)) || (normalize(w.name).length > 4 && fullNorm === normalize(w.name)) || score(t, tokens(w.name)) > 0.8;
      });
      if (hit) { best.provinceNew = p.name; best.ward = hit.name; best.confidence = 0.6; break; }
    }
  }

  return best;
}

export async function findOldDistrict(wardName: string, provinceOld?: string): Promise<string | undefined> {
  if (!wardName) return undefined;
  const { old } = await loadAdminData();
  const targetKeep = normalizeKeepPrefix(wardName);
  const targetBare = normalize(wardName);
  const pool = provinceOld ? old.filter((p) => normalize(p.name) === normalize(provinceOld)) : old;

  // Ưu tiên khớp đúng tiền tố (Xã Xuân Hòa -> Huyện Xuân Lộc, không nhầm Phường Xuân Hòa -> TP Long Khánh)
  for (const p of pool) {
    for (const d of p.districts) {
      if (d.wards.some((w) => normalizeKeepPrefix(w) === targetKeep)) return d.name;
    }
  }
  for (const p of pool) {
    for (const d of p.districts) {
      if (d.wards.some((w) => normalize(w) === targetBare)) return d.name;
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
