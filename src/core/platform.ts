import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core';
import type { RuntimePlatform } from '../types';

export interface DingNativePlugin {
  speak(options: { text: string; rate: number; volume: number }): Promise<void>;
  stopSpeaking(): Promise<void>;
  openNeteaseLogin(): Promise<{ cookie: string }>;
  setKeepAlive(options: { enabled: boolean; title: string; text: string }): Promise<void>;
  setIdleTimerDisabled(options: { disabled: boolean }): Promise<void>;
}

const DingNative = registerPlugin<DingNativePlugin>('DingNative');

export interface NativeHttpResponse {
  status: number;
  body: string;
  refreshedCookie?: string | null;
}

export function detectRuntimePlatform(): RuntimePlatform {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return 'tauri';
  }
  if (Capacitor.isNativePlatform()) {
    const p = Capacitor.getPlatform();
    if (p === 'ios') return 'capacitor-ios';
    return 'capacitor-android';
  }
  return 'web';
}

export function getRuntimeLabel(runtime: RuntimePlatform): string {
  switch (runtime) {
    case 'tauri':
      return 'Windows 桌面版';
    case 'capacitor-android':
      return 'Android 客户端';
    case 'capacitor-ios':
      return 'iOS 客户端';
    default:
      return 'Web 预览模式';
  }
}

export function supportsOfficialWebViewLogin(runtime: RuntimePlatform): boolean {
  return runtime === 'tauri' || runtime === 'capacitor-android' || runtime === 'capacitor-ios';
}

function extractNtesSessFromSetCookie(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const list = Array.isArray(raw) ? raw : [raw];
  for (const item of list) {
    const match = item.match(/(?:^|,\s*|;\s*)NTES_SESS=([^;,\s]+)/);
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

export async function platformHttpGet(
  baseUrl: string,
  pathWithQuery: string,
  cookieValue: string,
): Promise<NativeHttpResponse> {
  const runtime = detectRuntimePlatform();
  const fullUrl = `${baseUrl.replace(/\/$/, '')}${pathWithQuery.startsWith('/') ? '' : '/'}${pathWithQuery}`;

  if (runtime === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke<NativeHttpResponse>('netease_request', {
      url: fullUrl,
      cookie: cookieValue,
    });
  }

  if (runtime === 'capacitor-android' || runtime === 'capacitor-ios') {
    const res = await CapacitorHttp.get({
      url: fullUrl,
      headers: {
        Cookie: `NTES_SESS=${cookieValue}`,
        Accept: 'application/json, text/plain, */*',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      connectTimeout: 20000,
      readTimeout: 20000,
    });
    const body = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? {});
    const setCookieHeader =
      res.headers?.['Set-Cookie'] ??
      res.headers?.['set-cookie'] ??
      undefined;
    return {
      status: res.status,
      body,
      refreshedCookie: extractNtesSessFromSetCookie(setCookieHeader),
    };
  }

  // Web dev mode: go through Vite proxy (/netease-api)
  const resp = await fetch(`/netease-api${pathWithQuery.startsWith('/') ? '' : '/'}${pathWithQuery}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'x-netease-cookie': cookieValue,
    },
  });
  const body = await resp.text();
  return {
    status: resp.status,
    body,
    refreshedCookie: null,
  };
}

export async function platformOpenOfficialLogin(): Promise<string> {
  const runtime = detectRuntimePlatform();

  if (runtime === 'tauri') {
    const { invoke } = await import('@tauri-apps/api/core');
    const { listen } = await import('@tauri-apps/api/event');

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanups: Array<() => void> = [];

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        cleanups.forEach((unlisten) => unlisten());
        fn();
      };

      Promise.all([
        listen<string>('netease-login-cookie', (event) => {
          finish(() => resolve(event.payload));
        }),
        listen<string>('netease-login-closed', () => {
          finish(() => reject(new Error('已取消登录')));
        }),
      ])
        .then(([un1, un2]) => {
          cleanups.push(un1, un2);
          return invoke('open_netease_login');
        })
        .catch((err) => {
          finish(() => reject(err instanceof Error ? err : new Error(String(err))));
        });
    });
  }

  if (runtime === 'capacitor-android' || runtime === 'capacitor-ios') {
    const result = await DingNative.openNeteaseLogin();
    if (!result?.cookie) {
      throw new Error('未获取到登录凭证，请重试');
    }
    return result.cookie;
  }

  throw new Error('浏览器预览暂不支持内置网页登录，请使用 Cookie 登录或在 Windows / Android / iOS 客户端中使用');
}

export async function platformNativeSpeak(
  text: string,
  rate: number,
  volume: number,
): Promise<boolean> {
  const runtime = detectRuntimePlatform();

  if (runtime === 'capacitor-android' || runtime === 'capacitor-ios') {
    try {
      await DingNative.speak({ text, rate, volume });
      return true;
    } catch {
      return false;
    }
  }

  if (runtime === 'tauri') {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('native_speak', { text, rate, volume });
      return true;
    } catch {
      return false;
    }
  }

  return false;
}

export async function platformUpdateKeepAlive(
  enabled: boolean,
  title: string,
  text: string,
): Promise<void> {
  const runtime = detectRuntimePlatform();
  if (runtime === 'capacitor-android') {
    try {
      await DingNative.setKeepAlive({ enabled, title, text });
    } catch {
      // ignore if permission not granted yet
    }
  } else if (runtime === 'capacitor-ios') {
    try {
      await DingNative.setIdleTimerDisabled({ disabled: enabled });
    } catch {
      // ignore
    }
  }
}

export async function platformUpdateTray(tooltip: string, minimizeToTray: boolean): Promise<void> {
  const runtime = detectRuntimePlatform();
  if (runtime === 'tauri') {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('update_tray_state', { tooltip, minimizeToTray });
    } catch {
      // ignore
    }
  }
}
