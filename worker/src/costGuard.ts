/**
 * Cloudflare Budget Cost-Shield & Hard Kill-Switch (< $20/tháng)
 *
 * Cơ chế bảo vệ đa tầng (KHÔNG bao giờ để bill Cloudflare D1/Workers vượt $20):
 *  1. Cron 15 phút (`* /15 * * * *`) gọi Cloudflare GraphQL Analytics API đo chính xác:
 *     - D1 rowsRead (free 25 tỷ/tháng, vượt $0.001/1M)
 *     - D1 rowsWritten (free 50 triệu/tháng, vượt $1.00/1M)
 *     - Workers requests (free 10 triệu/tháng, vượt $0.30/1M)
 *  2. Ngưỡng CẢNH BÁO (WARN):
 *     - D1 reads >= 5 tỷ (20% gói free) HOẶC D1 writes >= 15 triệu HOẶC est_bill >= $8
 *  3. Ngưỡng CẮT CẦU DAO CỨNG (AUTO-KILL → trả HTTP 503 TRƯỚC KHI chạm D1):
 *     - D1 reads >= 18 tỷ (vẫn trong 25 tỷ FREE = $0 overage!)
 *     - HOẶC D1 writes >= 40 triệu (vẫn trong 50 triệu FREE = $0 overage!)
 *     - HOẶC Workers requests >= 9 triệu (vẫn trong 10 triệu FREE!)
 *     - HOẶC est_bill >= $12 (dư biên an toàn $8 dưới trần cứng $20!)
 *  4. Đọc cờ từ Cloudflare KV (`COST_GUARD_KV`) kèm cache RAM 45 giây/isolate → < 1ms, $0 chi phí KV.
 */

import type { Env } from './index';

export interface CostGuardThresholds {
  warn_d1_reads: number;
  kill_d1_reads: number;
  warn_d1_writes: number;
  kill_d1_writes: number;
  kill_workers_req: number;
  warn_bill_usd: number;
  kill_bill_usd: number;
  hard_cap_usd: number;
}

export const DEFAULT_THRESHOLDS: CostGuardThresholds = {
  warn_d1_reads: 5_000_000_000,   // 5 tỷ (20% của 25 tỷ free)
  kill_d1_reads: 18_000_000_000,  // 18 tỷ (vẫn 0$ overage dưới 25 tỷ free!)
  warn_d1_writes: 15_000_000,     // 15 triệu (30% của 50 triệu free)
  kill_d1_writes: 40_000_000,     // 40 triệu (vẫn 0$ overage dưới 50 triệu free!)
  kill_workers_req: 9_000_000,    // 9 triệu (vẫn dưới 10 triệu free!)
  warn_bill_usd: 8,               // cảnh báo khi ước tính >= $8
  kill_bill_usd: 12,              // TỰ NGẮT CỨNG tại $12 (dư $8 an toàn dưới trần $20)
  hard_cap_usd: 20,               // trần tuyệt đối của chủ sở hữu
};

export interface CostGuardDailyPoint {
  date: string;
  read_queries: number;
  rows_read: number;
  write_queries: number;
  rows_written: number;
  workers_requests: number;
}

export interface CostGuardState {
  status: 'ok' | 'warn' | 'killed';
  killed: boolean;
  manual_kill: boolean;
  auto_kill_enabled: boolean;
  kill_reason: string;
  checked_at: string;
  billing_period_start: string;
  d1_rows_read: number;
  d1_rows_written: number;
  d1_read_queries: number;
  d1_write_queries: number;
  workers_requests: number;
  avg_rows_per_read_query: number;
  est_base_usd: number;
  est_overage_usd: number;
  est_bill_usd: number;
  thresholds: CostGuardThresholds;
  daily: CostGuardDailyPoint[];
  last_error?: string;
}

const KV_KEY = 'cost_guard:state:v1';
const CACHE_TTL_MS = 45_000;

let memCache: { state: CostGuardState | null; fetchedAt: number } = { state: null, fetchedAt: 0 };

const BASE_USD = 5.0;
const FREE_D1_READS = 25_000_000_000;
const FREE_D1_WRITES = 50_000_000;
const FREE_WORKERS_REQ = 10_000_000;

export function estimateMonthlyBill(d1Reads: number, d1Writes: number, workersReq: number) {
  const overReads = Math.max(0, d1Reads - FREE_D1_READS);
  const overWrites = Math.max(0, d1Writes - FREE_D1_WRITES);
  const overReq = Math.max(0, workersReq - FREE_WORKERS_REQ);

  const readUsd = (overReads / 1_000_000) * 0.001;
  const writeUsd = (overWrites / 1_000_000) * 1.0;
  const reqUsd = (overReq / 1_000_000) * 0.3;
  const overage = Math.round((readUsd + writeUsd + reqUsd) * 100) / 100;
  return {
    base_usd: BASE_USD,
    overage_usd: overage,
    total_usd: Math.round((BASE_USD + overage) * 100) / 100,
  };
}

function defaultState(): CostGuardState {
  const now = new Date();
  const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  return {
    status: 'ok',
    killed: false,
    manual_kill: false,
    auto_kill_enabled: true,
    kill_reason: '',
    checked_at: '',
    billing_period_start: ym,
    d1_rows_read: 0,
    d1_rows_written: 0,
    d1_read_queries: 0,
    d1_write_queries: 0,
    workers_requests: 0,
    avg_rows_per_read_query: 0,
    est_base_usd: BASE_USD,
    est_overage_usd: 0,
    est_bill_usd: BASE_USD,
    thresholds: { ...DEFAULT_THRESHOLDS },
    daily: [],
  };
}

/** Đọc trạng thái cầu dao từ KV (có cache RAM 45 giây — KHÔNG chạm D1) */
export async function getCostGuardState(env: Env, bypassMem = false): Promise<CostGuardState> {
  const now = Date.now();
  if (!bypassMem && memCache.state && now - memCache.fetchedAt < CACHE_TTL_MS) {
    return memCache.state;
  }
  if (!env.COST_GUARD_KV) {
    return memCache.state || defaultState();
  }
  try {
    const raw = await env.COST_GUARD_KV.get(KV_KEY, 'json');
    const parsed = raw ? ({ ...defaultState(), ...(raw as Partial<CostGuardState>) } as CostGuardState) : defaultState();
    memCache = { state: parsed, fetchedAt: now };
    return parsed;
  } catch {
    return memCache.state || defaultState();
  }
}

async function saveCostGuardState(env: Env, state: CostGuardState): Promise<void> {
  memCache = { state, fetchedAt: Date.now() };
  if (env.COST_GUARD_KV) {
    await env.COST_GUARD_KV.put(KV_KEY, JSON.stringify(state));
  }
}

/** Kiểm tra nhanh trước khi chạm D1 — nếu cầu dao đang NGẮT → trả 503 ngay lập tức! */
export async function checkKillSwitchResponse(env: Env, path: string): Promise<Response | null> {
  // Luôn mở các route cứu hộ để Super Admin đăng nhập & tắt/bật cầu dao
  if (
    path === '/api/health' ||
    path === '/api/auth/login' ||
    path === '/api/collections/users/auth-with-password' ||
    path.startsWith('/api/admin/cost-guard')
  ) {
    return null;
  }
  const st = await getCostGuardState(env);
  if (!st.killed) return null;

  return new Response(
    JSON.stringify({
      ok: false,
      code: 503,
      error: 'budget_guard_active',
      message:
        'Hệ thống tạm ngắt truy vấn cơ sở dữ liệu theo cơ chế Bảo vệ Ngân sách (< $20/tháng) để ngăn phát sinh chi phí bất thường. Quản trị viên đã được cảnh báo và sẽ mở lại sớm.',
      reason: st.kill_reason || 'Ngưỡng bảo vệ chi phí Cloudflare đã kích hoạt.',
      checked_at: st.checked_at,
    }),
    {
      status: 503,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': '900',
        'Cache-Control': 'no-store',
        'X-Cost-Guard': 'KILLED',
      },
    },
  );
}

/** Chặn bot/crawler rác quét D1 (trả 403/429 trước khi chạm D1) */
const BAD_BOT_RE = /scrapy|python-requests|go-http-client|httpclient|ahrefsbot|semrushbot|mj12bot|dotbot|bytespider|petalbot|gptbot|claudebot|ccbot|bingpreview|dataforseobot|masscan|sqlmap|nikto|nuclei|zgrab/i;

export function checkBotShield(req: Request, path: string): Response | null {
  if (!path.startsWith('/api/')) return null;
  // Cho phép healthcheck & verify-live & daily-update agent nội bộ
  if (path === '/api/health' || path === '/api/mcp') return null;
  const ua = (req.headers.get('User-Agent') || '').trim();
  if (!ua || BAD_BOT_RE.test(ua)) {
    return new Response(
      JSON.stringify({ ok: false, code: 403, message: 'Truy cập tự động bị chặn bởi lớp bảo vệ chống crawler.' }),
      { status: 403, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } },
    );
  }
  return null;
}

/**
 * Cron 15 phút (`runCostGuardAudit`):
 * Truy vấn Cloudflare GraphQL Analytics API để đo chính xác D1 rowsRead/rowsWritten + Workers requests tháng hiện tại.
 * Nếu chạm ngưỡng AUTO-KILL → tự động bật `killed = true` trong KV!
 */
export async function runCostGuardAudit(env: Env): Promise<CostGuardState> {
  const prev = await getCostGuardState(env, true);
  const now = new Date();
  const checkedAt = now.toISOString().replace('T', ' ').slice(0, 19);
  const monthStart = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
  const tomorrow = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);

  const token = (env.CF_ANALYTICS_TOKEN || '').trim();
  const accountId = (env.CF_ACCOUNT_ID || '').trim();

  if (!token || !accountId) {
    const next: CostGuardState = {
      ...prev,
      checked_at: checkedAt,
      billing_period_start: monthStart,
      last_error: 'Chưa cấu hình secret CF_ANALYTICS_TOKEN / CF_ACCOUNT_ID.',
    };
    await saveCostGuardState(env, next);
    return next;
  }

  const gql = {
    query: `query($acc: String!, $start: Date!, $end: Date!) {
      viewer {
        accounts(filter: { accountTag: $acc }) {
          d1AnalyticsAdaptiveGroups(limit: 62, filter: { date_geq: $start, date_leq: $end }) {
            sum { readQueries writeQueries rowsRead rowsWritten }
            dimensions { date }
          }
          workersInvocationsAdaptive(limit: 62, filter: { date_geq: $start, date_leq: $end }) {
            sum { requests subrequests errors }
            dimensions { date }
          }
        }
      }
    }`,
    variables: { acc: accountId, start: monthStart, end: tomorrow },
  };

  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(gql),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const next: CostGuardState = { ...prev, checked_at: checkedAt, last_error: `GraphQL HTTP ${res.status}: ${txt.slice(0, 180)}` };
      await saveCostGuardState(env, next);
      return next;
    }

    const body = (await res.json()) as {
      data?: {
        viewer?: {
          accounts?: {
            d1AnalyticsAdaptiveGroups?: {
              dimensions?: { date?: string };
              sum?: { readQueries?: number; writeQueries?: number; rowsRead?: number; rowsWritten?: number };
            }[];
            workersInvocationsAdaptive?: {
              dimensions?: { date?: string };
              sum?: { requests?: number };
            }[];
          }[];
        };
      };
      errors?: { message?: string }[] | null;
    };

    const acc = body.data?.viewer?.accounts?.[0];
    if (!acc) {
      const errMsg = body.errors?.[0]?.message || 'Không đọc được tài khoản từ Cloudflare GraphQL.';
      const next: CostGuardState = { ...prev, checked_at: checkedAt, last_error: errMsg };
      await saveCostGuardState(env, next);
      return next;
    }

    const byDate = new Map<string, CostGuardDailyPoint>();
    for (const g of acc.d1AnalyticsAdaptiveGroups || []) {
      const d = g.dimensions?.date || '';
      if (!d) continue;
      const cur = byDate.get(d) || { date: d, read_queries: 0, rows_read: 0, write_queries: 0, rows_written: 0, workers_requests: 0 };
      cur.read_queries += Number(g.sum?.readQueries || 0);
      cur.rows_read += Number(g.sum?.rowsRead || 0);
      cur.write_queries += Number(g.sum?.writeQueries || 0);
      cur.rows_written += Number(g.sum?.rowsWritten || 0);
      byDate.set(d, cur);
    }
    for (const g of acc.workersInvocationsAdaptive || []) {
      const d = g.dimensions?.date || '';
      if (!d) continue;
      const cur = byDate.get(d) || { date: d, read_queries: 0, rows_read: 0, write_queries: 0, rows_written: 0, workers_requests: 0 };
      cur.workers_requests += Number(g.sum?.requests || 0);
      byDate.set(d, cur);
    }

    const daily = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
    let d1Reads = 0, d1Writes = 0, d1ReadQ = 0, d1WriteQ = 0, wReq = 0;
    for (const pt of daily) {
      d1Reads += pt.rows_read;
      d1Writes += pt.rows_written;
      d1ReadQ += pt.read_queries;
      d1WriteQ += pt.write_queries;
      wReq += pt.workers_requests;
    }

    const bill = estimateMonthlyBill(d1Reads, d1Writes, wReq);
    const th = prev.thresholds || DEFAULT_THRESHOLDS;

    let autoKillReason = '';
    if (prev.auto_kill_enabled) {
      if (d1Reads >= th.kill_d1_reads) {
        autoKillReason = `D1 rows read chạm ${(d1Reads / 1e9).toFixed(2)} tỷ (ngưỡng ngắt cứng ${(th.kill_d1_reads / 1e9).toFixed(0)} tỷ — còn trong 25 tỷ miễn phí)`;
      } else if (d1Writes >= th.kill_d1_writes) {
        autoKillReason = `D1 rows written chạm ${(d1Writes / 1e6).toFixed(2)} triệu (ngưỡng ngắt cứng ${(th.kill_d1_writes / 1e6).toFixed(0)} triệu)`;
      } else if (wReq >= th.kill_workers_req) {
        autoKillReason = `Workers requests chạm ${(wReq / 1e6).toFixed(2)} triệu (ngưỡng ngắt cứng ${(th.kill_workers_req / 1e6).toFixed(0)} triệu)`;
      } else if (bill.total_usd >= th.kill_bill_usd) {
        autoKillReason = `Chi phí ước tính $${bill.total_usd.toFixed(2)} chạm ngưỡng ngắt cứng $${th.kill_bill_usd} (trần $${th.hard_cap_usd})`;
      }
    }

    const killed = Boolean(prev.manual_kill || autoKillReason);
    const isWarn =
      !killed &&
      (d1Reads >= th.warn_d1_reads || d1Writes >= th.warn_d1_writes || bill.total_usd >= th.warn_bill_usd);

    const next: CostGuardState = {
      status: killed ? 'killed' : isWarn ? 'warn' : 'ok',
      killed,
      manual_kill: prev.manual_kill,
      auto_kill_enabled: prev.auto_kill_enabled,
      kill_reason: prev.manual_kill ? (prev.kill_reason || 'Super Admin bật cầu dao thủ công') : autoKillReason,
      checked_at: checkedAt,
      billing_period_start: monthStart,
      d1_rows_read: d1Reads,
      d1_rows_written: d1Writes,
      d1_read_queries: d1ReadQ,
      d1_write_queries: d1WriteQ,
      workers_requests: wReq,
      avg_rows_per_read_query: d1ReadQ > 0 ? Math.round(d1Reads / d1ReadQ) : 0,
      est_base_usd: bill.base_usd,
      est_overage_usd: bill.overage_usd,
      est_bill_usd: bill.total_usd,
      thresholds: th,
      daily: daily.slice(-31),
    };
    await saveCostGuardState(env, next);
    return next;
  } catch (e) {
    const next: CostGuardState = {
      ...prev,
      checked_at: checkedAt,
      last_error: e instanceof Error ? e.message : 'audit_failed',
    };
    await saveCostGuardState(env, next);
    return next;
  }
}

function jsonRes(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

export async function adminGetCostGuardApi(env: Env): Promise<Response> {
  let st = await getCostGuardState(env, true);
  // Nếu chưa kiểm tra lần nào, tự chạy 1 nhịp audit ngay để hiển thị số thật
  if (!st.checked_at) {
    st = await runCostGuardAudit(env);
  }
  return jsonRes({
    ok: true,
    ...st,
    free_tier: {
      d1_rows_read: FREE_D1_READS,
      d1_rows_written: FREE_D1_WRITES,
      workers_requests: FREE_WORKERS_REQ,
      pct_d1_reads: Math.round((st.d1_rows_read / FREE_D1_READS) * 10000) / 100,
      pct_d1_writes: Math.round((st.d1_rows_written / FREE_D1_WRITES) * 10000) / 100,
      pct_workers_req: Math.round((st.workers_requests / FREE_WORKERS_REQ) * 10000) / 100,
    },
  });
}

export async function adminRefreshCostGuardApi(env: Env): Promise<Response> {
  const st = await runCostGuardAudit(env);
  return jsonRes({ ok: true, ...st });
}

export async function adminToggleCostGuardApi(env: Env, req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as {
    manual_kill?: boolean;
    auto_kill_enabled?: boolean;
    reason?: string;
    kill_d1_reads?: number;
    kill_bill_usd?: number;
  };
  const prev = await getCostGuardState(env, true);
  const nextThresholds = { ...prev.thresholds };
  if (typeof body.kill_d1_reads === 'number' && body.kill_d1_reads >= 1_000_000_000 && body.kill_d1_reads <= 24_000_000_000) {
    nextThresholds.kill_d1_reads = Math.round(body.kill_d1_reads);
  }
  if (typeof body.kill_bill_usd === 'number' && body.kill_bill_usd >= 6 && body.kill_bill_usd <= 18) {
    nextThresholds.kill_bill_usd = Math.round(body.kill_bill_usd);
  }
  const manualKill = typeof body.manual_kill === 'boolean' ? body.manual_kill : prev.manual_kill;
  const autoKill = typeof body.auto_kill_enabled === 'boolean' ? body.auto_kill_enabled : prev.auto_kill_enabled;
  const next: CostGuardState = {
    ...prev,
    manual_kill: manualKill,
    auto_kill_enabled: autoKill,
    killed: manualKill,
    status: manualKill ? 'killed' : 'ok',
    kill_reason: manualKill ? (body.reason || 'Super Admin kích hoạt cầu dao ngắt D1 thủ công') : '',
    thresholds: nextThresholds,
  };
  await saveCostGuardState(env, next);
  return jsonRes({ ok: true, ...next });
}
