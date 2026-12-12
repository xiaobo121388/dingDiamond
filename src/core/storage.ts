import {
  DEFAULT_SETTINGS,
  type BroadcastRecord,
  type BroadcastSettings,
  type DeveloperProfile,
  type ModItem,
} from '../types';

const KEYS = {
  cookie: 'dsy_session_cookie_v1',
  profile: 'dsy_profile_v1',
  mods: 'dsy_mods_cache_v1',
  selectedModIds: 'dsy_selected_mod_ids_v1',
  settings: 'dsy_settings_v1',
  history: 'dsy_history_v1',
} as const;

const MAX_HISTORY_RECORDS = 120;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function loadSavedCookie(): string {
  try {
    return localStorage.getItem(KEYS.cookie) ?? '';
  } catch {
    return '';
  }
}

export function saveSessionCookie(cookie: string): void {
  try {
    if (!cookie) {
      localStorage.removeItem(KEYS.cookie);
    } else {
      localStorage.setItem(KEYS.cookie, cookie);
    }
  } catch {
    // ignore
  }
}

export function loadSavedProfile(): DeveloperProfile | null {
  return readJson<DeveloperProfile | null>(KEYS.profile, null);
}

export function saveProfile(profile: DeveloperProfile | null): void {
  if (!profile) {
    try {
      localStorage.removeItem(KEYS.profile);
    } catch {
      // ignore
    }
    return;
  }
  writeJson(KEYS.profile, profile);
}

export function loadSavedMods(): ModItem[] {
  return readJson<ModItem[]>(KEYS.mods, []);
}

export function saveMods(mods: ModItem[]): void {
  writeJson(KEYS.mods, mods);
}

export function loadSelectedModIds(): string[] {
  return readJson<string[]>(KEYS.selectedModIds, []);
}

export function saveSelectedModIds(ids: string[]): void {
  writeJson(KEYS.selectedModIds, ids);
}

export function loadSettings(): BroadcastSettings {
  const saved = readJson<Partial<BroadcastSettings>>(KEYS.settings, {});
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
  };
}

export function saveSettings(settings: BroadcastSettings): void {
  writeJson(KEYS.settings, settings);
}

export function loadHistory(): BroadcastRecord[] {
  return readJson<BroadcastRecord[]>(KEYS.history, []);
}

export function saveHistory(records: BroadcastRecord[]): void {
  writeJson(KEYS.history, records.slice(0, MAX_HISTORY_RECORDS));
}

export function clearAccountSessionStorage(): void {
  saveSessionCookie('');
  saveProfile(null);
  saveMods([]);
  saveSelectedModIds([]);
}
