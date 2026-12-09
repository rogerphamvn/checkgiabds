// Lớp truy cập kho dữ liệu (PocketBase, cùng domain nên không vướng CORS)
import { getSession } from './session';

const BASE = '/api';

export type Paged<T> = { page: number; perPage: number; totalItems: number; totalPages: number; items: T[] };

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getSession()?.token;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: token } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 403 || res.status === 400) {
      throw new Error('Không có quyền ghi dữ liệu — cần đăng nhập quản trị.');
    }
    throw new Error(`${res.status} ${body.slice(0, 200)}`);
  }
  return (await res.json()) as T;
}

export async function fetchPage<T>(collection: string, page = 1, perPage = 200, filter?: string, sort = '-created'): Promise<Paged<T>> {
  const qs = new URLSearchParams({ page: String(page), perPage: String(perPage) });
  if (filter) qs.set('filter', filter);
  if (sort) qs.set('sort', sort);
  return req<Paged<T>>(`/collections/${collection}/records?${qs.toString()}`);
}

export async function fetchAll<T>(collection: string, filter?: string, sort = '-created', maxPages = 6): Promise<T[]> {
  const perPage = 500;
  const out: T[] = [];
  let page = 1;
  for (let guard = 0; guard < maxPages; guard += 1) {
    const data = await fetchPage<T>(collection, page, perPage, filter, sort);
    out.push(...data.items);
    if (page >= data.totalPages || data.items.length === 0) break;
    page += 1;
  }
  return out;
}

export function createRecord<T>(collection: string, body: Record<string, unknown>) {
  return req<T>(`/collections/${collection}/records`, { method: 'POST', body: JSON.stringify(body) });
}

export function updateRecord<T>(collection: string, id: string, body: Record<string, unknown>) {
  return req<T>(`/collections/${collection}/records/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
}

export function deleteRecord(collection: string, id: string) {
  return req<{ ok: boolean }>(`/collections/${collection}/records/${id}`, { method: 'DELETE' });
}

export type Settings = {
  id?: string;
  provider: string;
  model: string;
  api_key: string;
  base_url: string;
  auto_agents: boolean;
  max_listings: number;
};

export const DEFAULT_SETTINGS: Settings = {
  provider: 'gemini',
  model: 'gemini-2.5-flash',
  api_key: '',
  base_url: '',
  auto_agents: false,
  max_listings: 60,
};

/**
 * Cấu hình AI (kể cả API key) lưu ngay trong trình duyệt của người dùng,
 * không đẩy lên máy chủ — tránh lộ key ở một URL công khai.
 */

export type AppConfig = {
  pocketbase_url?: string;
  admin_email?: string;
  ai?: { provider?: string; model?: string; base_url?: string; api_key?: string };
  map?: { google_api_key?: string };
  collector?: { endpoint?: string };
  brand?: { name?: string; video_watermark?: string };
};

let configPromise: Promise<AppConfig> | null = null;

/**
 * Cấu hình triển khai (public/config/app-config.json).
 * Người triển khai sửa file này sau khi deploy để điền provider/model/endpoint —
 * không cần build lại. localStorage của người dùng vẫn được ưu tiên hơn.
 */
export function loadAppConfig(): Promise<AppConfig> {
  if (!configPromise) {
    configPromise = fetch('/config/app-config.json')
      .then((r) => (r.ok ? (r.json() as Promise<AppConfig>) : {}))
      .catch(() => ({}));
  }
  return configPromise;
}

const SETTINGS_KEY = 'dinhgiadat.settings.v1';

export async function loadSettings(): Promise<Settings> {
  const cfg = await loadAppConfig().catch(() => ({} as AppConfig));
  const fromFile: Partial<Settings> = cfg.ai
    ? {
        provider: cfg.ai.provider || DEFAULT_SETTINGS.provider,
        model: cfg.ai.model || DEFAULT_SETTINGS.model,
        base_url: cfg.ai.base_url || '',
        api_key: cfg.ai.api_key || '',
      }
    : {};
  const base: Settings = { ...DEFAULT_SETTINGS, ...fromFile };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...base, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    /* localStorage bị chặn -> dùng cấu hình từ file */
  }
  return base;
}

export async function saveSettings(s: Settings): Promise<Settings> {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  return s;
}
