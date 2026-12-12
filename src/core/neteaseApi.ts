import type { DeveloperProfile, ModIncomeSnapshot, ModItem, RealtimeOrder } from '../types';
import { getBeijingDayWindow } from './calc';
import { platformHttpGet } from './platform';

export const NETEASE_MC_DEV_API = 'https://mc-launcher.webapp.163.com';
export const NETEASE_LOGIN_PAGE = 'https://mcdev.webapp.163.com/#/login/';
export const NETEASE_COOKIE_NAME = 'NTES_SESS';
const PE_PREREQUISITE_PRI_TYPE = 9;

export class AuthExpiredError extends Error {
  constructor(message = '开发者登录态已失效，请重新登录') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

export class NeteaseApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NeteaseApiError';
  }
}

/**
 * Extract the NTES_SESS cookie value from either:
 *   - A full HTTP Cookie string (e.g. "Cookie: foo=1; NTES_SESS=abc...; bar=2")
 *   - Or a raw NTES_SESS value pasted directly
 */
export function extractSessionCookie(rawInput: string): string | null {
  const trimmed = rawInput.trim().replace(/^cookie\s*:\s*/i, '');
  if (!trimmed) return null;

  if (trimmed.includes('=')) {
    const parts = trimmed.split(';');
    for (const part of parts) {
      const eqIndex = part.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = part.slice(0, eqIndex).trim();
      const val = part.slice(eqIndex + 1).trim();
      if (key === NETEASE_COOKIE_NAME && val) {
        return val;
      }
    }
    return null;
  }

  // Raw token without key=value syntax
  return trimmed;
}

interface NeteaseEnvelope<T> {
  status?: string;
  data?: T | null;
  msg?: string | null;
  errors?: unknown;
}

function isOkStatus(status: string | undefined): boolean {
  if (!status) return false;
  const s = status.toLowerCase();
  return s === 'ok' || s === '200' || s === '201';
}

function isAuthExpiredStatus(status: string | undefined): boolean {
  if (!status) return false;
  const s = status.toLowerCase();
  return s === '401' || s === 'no_login';
}

async function requestNeteaseJson<T>(
  pathWithQuery: string,
  cookie: string,
  onCookieRefreshed?: (newCookie: string) => void,
  attempt = 0,
): Promise<T> {
  const res = await platformHttpGet(NETEASE_MC_DEV_API, pathWithQuery, cookie);

  if (res.refreshedCookie && res.refreshedCookie !== cookie) {
    onCookieRefreshed?.(res.refreshedCookie);
  }

  if (res.status === 401) {
    if (attempt === 0) {
      return requestNeteaseJson<T>(pathWithQuery, cookie, onCookieRefreshed, 1);
    }
    throw new AuthExpiredError();
  }
  if (res.status === 403) {
    throw new NeteaseApiError('请求过于频繁，请稍后重试');
  }
  if (res.status >= 400 || res.status === 0) {
    throw new NeteaseApiError(`网易接口返回异常状态 (${res.status})`);
  }

  let parsed: NeteaseEnvelope<T>;
  try {
    parsed = JSON.parse(res.body) as NeteaseEnvelope<T>;
  } catch {
    throw new NeteaseApiError('接口响应不是有效 JSON，请检查网络或重新登录');
  }

  if (isAuthExpiredStatus(parsed.status)) {
    if (attempt === 0) {
      return requestNeteaseJson<T>(pathWithQuery, cookie, onCookieRefreshed, 1);
    }
    throw new AuthExpiredError();
  }

  if (!isOkStatus(parsed.status)) {
    throw new NeteaseApiError(parsed.msg || `请求失败 (${parsed.status ?? 'unknown'})`);
  }

  return (parsed.data ?? {}) as T;
}

interface RawUserMe {
  nickname?: string;
  head_img?: string | null;
  level?: number;
  onsale_item_count?: number;
  unextract_income?: string;
}

export async function fetchDeveloperProfile(
  cookie: string,
  onCookieRefreshed?: (newCookie: string) => void,
): Promise<DeveloperProfile> {
  const data = await requestNeteaseJson<RawUserMe>('/users/me', cookie, onCookieRefreshed);
  if (!data.nickname) {
    throw new AuthExpiredError('无法读取开发者信息，请检查登录 Cookie 是否有效');
  }
  return {
    nickname: data.nickname,
    headImg: data.head_img ?? null,
    level: data.level ?? 0,
    onSaleItemCount: data.onsale_item_count ?? 0,
    unExtractIncome: data.unextract_income,
    isDemo: false,
  };
}

interface RawResourceItem {
  item_id?: string;
  item_name?: string;
  online_time?: string;
  pri_type?: number;
  price?: number;
  price_type?: string;
  status?: string;
}

interface RawResourceList {
  count?: number;
  item?: RawResourceItem[];
}

interface RawLobbySummaryList {
  count?: number;
  items?: Array<{ item_id?: string; item_name?: string }>;
}

function hasEverBeenOnline(onlineTime: string | undefined): boolean {
  return Boolean(onlineTime && onlineTime !== 'UNKNOWN');
}

/**
 * Fetch all online revenue-eligible mods across:
 *   - PE standard resources (/items/categories/pe)
 *   - PE lobby commercialized resources (/goods/pe/summary)
 *   - PC / Comp resources (/items/categories/comp)
 *
 * Merges PE standard + PE lobby entries sharing the same item_id so each mod
 * appears once in the selector while querying both revenue channels cleanly.
 */
export async function fetchAllDeveloperMods(
  cookie: string,
  onCookieRefreshed?: (newCookie: string) => void,
): Promise<ModItem[]> {
  const [peRes, compRes, lobbyRes] = await Promise.allSettled([
    requestNeteaseJson<RawResourceList>(
      '/items/categories/pe?start=0&span=2147483647',
      cookie,
      onCookieRefreshed,
    ),
    requestNeteaseJson<RawResourceList>(
      '/items/categories/comp?start=0&span=2147483647',
      cookie,
      onCookieRefreshed,
    ),
    requestNeteaseJson<RawLobbySummaryList>(
      '/goods/pe/summary?start=0&span=2147483647',
      cookie,
      onCookieRefreshed,
    ),
  ]);

  // Propagate auth expiry immediately if any request hit 401/no_login
  for (const r of [peRes, compRes, lobbyRes]) {
    if (r.status === 'rejected' && r.reason instanceof AuthExpiredError) {
      throw r.reason;
    }
  }

  if (peRes.status === 'rejected' && compRes.status === 'rejected' && lobbyRes.status === 'rejected') {
    throw peRes.reason instanceof Error ? peRes.reason : new NeteaseApiError('获取模组列表失败');
  }

  const modMap = new Map<string, ModItem>();

  if (peRes.status === 'fulfilled') {
    for (const raw of peRes.value.item ?? []) {
      if (!raw.item_id || !hasEverBeenOnline(raw.online_time)) continue;
      if (raw.pri_type === PE_PREREQUISITE_PRI_TYPE) continue;
      const key = `pe:${raw.item_id}`;
      modMap.set(key, {
        id: raw.item_id,
        name: raw.item_name || `未命名作品 (${raw.item_id})`,
        platform: 'pe',
        hasNormalChannel: true,
        hasLobbyChannel: false,
        price: raw.price ?? 0,
        priceType: raw.price_type ?? '',
        status: raw.status ?? '',
        onlineTime: raw.online_time ?? '',
      });
    }
  }

  if (lobbyRes.status === 'fulfilled') {
    for (const raw of lobbyRes.value.items ?? []) {
      if (!raw.item_id) continue;
      const key = `pe:${raw.item_id}`;
      const existing = modMap.get(key);
      if (existing) {
        existing.hasLobbyChannel = true;
      } else {
        modMap.set(key, {
          id: raw.item_id,
          name: raw.item_name || `联机大厅作品 (${raw.item_id})`,
          platform: 'pe',
          hasNormalChannel: false,
          hasLobbyChannel: true,
          price: 0,
          priceType: 'diamond',
          status: 'online',
          onlineTime: 'lobby',
        });
      }
    }
  }

  if (compRes.status === 'fulfilled') {
    for (const raw of compRes.value.item ?? []) {
      if (!raw.item_id || !hasEverBeenOnline(raw.online_time)) continue;
      const key = `comp:${raw.item_id}`;
      modMap.set(key, {
        id: raw.item_id,
        name: raw.item_name || `端游作品 (${raw.item_id})`,
        platform: 'comp',
        hasNormalChannel: true,
        hasLobbyChannel: false,
        price: raw.price ?? 0,
        priceType: raw.price_type ?? '',
        status: raw.status ?? '',
        onlineTime: raw.online_time ?? '',
      });
    }
  }

  return Array.from(modMap.values()).sort((a, b) => {
    // Paid diamond mods first, then lobby commercialized, then alphabetically
    const aScore = (a.priceType === 'diamond' || a.hasLobbyChannel ? 2 : a.price > 0 ? 1 : 0);
    const bScore = (b.priceType === 'diamond' || b.hasLobbyChannel ? 2 : b.price > 0 ? 1 : 0);
    if (aScore !== bScore) return bScore - aScore;
    return a.name.localeCompare(b.name, 'zh-CN');
  });
}

interface RawRealtimeOrder {
  app_orderid?: string;
  product_name?: string;
  price?: number;
  price_type?: string;
  ship_time?: string;
  refund_status?: string;
}

interface RawRealtimeIncome {
  count?: number;
  total_diamonds?: number;
  total_points?: number;
  orders?: RawRealtimeOrder[];
}

function mapOrders(orders: RawRealtimeOrder[] | undefined): RealtimeOrder[] {
  return (orders ?? []).map((o) => ({
    orderId: o.app_orderid ?? '',
    productName: o.product_name ?? '',
    price: o.price ?? 0,
    priceType: o.price_type ?? '',
    shipTime: o.ship_time ?? '',
    refundStatus: o.refund_status ?? '',
  }));
}

/**
 * Fetch today's (Beijing UTC+8) realtime cumulative income for a single mod,
 * automatically combining standard sales and PE lobby commercialization sales.
 */
export async function fetchModTodayIncome(
  cookie: string,
  mod: ModItem,
  nowMs: number = Date.now(),
  onCookieRefreshed?: (newCookie: string) => void,
): Promise<ModIncomeSnapshot> {
  const { beginTime, endTime } = getBeijingDayWindow(nowMs);
  const query = `begin_time=${encodeURIComponent(beginTime)}&end_time=${encodeURIComponent(endTime)}`;

  let totalDiamonds = 0;
  let totalPoints = 0;
  let orderCount = 0;
  const orders: RealtimeOrder[] = [];

  const tasks: Array<Promise<RawRealtimeIncome>> = [];
  if (mod.hasNormalChannel) {
    tasks.push(
      requestNeteaseJson<RawRealtimeIncome>(
        `/items/categories/${mod.platform}/${encodeURIComponent(mod.id)}/incomes/?${query}`,
        cookie,
        onCookieRefreshed,
      ),
    );
  }
  if (mod.hasLobbyChannel && mod.platform === 'pe') {
    tasks.push(
      requestNeteaseJson<RawRealtimeIncome>(
        `/items/categories/pe/${encodeURIComponent(mod.id)}/lobby_incomes/?${query}`,
        cookie,
        onCookieRefreshed,
      ),
    );
  }

  const results = await Promise.all(tasks);
  for (const data of results) {
    totalDiamonds += data.total_diamonds ?? 0;
    totalPoints += data.total_points ?? 0;
    orderCount += data.count ?? 0;
    orders.push(...mapOrders(data.orders));
  }

  return {
    modId: mod.id,
    modName: mod.name,
    platform: mod.platform,
    todayDiamonds: totalDiamonds,
    todayPoints: totalPoints,
    orderCount,
    orders,
  };
}
