import type { BroadcastSettings } from '../types';

export const DEFAULT_DIAMOND_PER_RMB = 100;
export const DEFAULT_MULTIPLIER = 0.3;

export function clampIntervalMinutes(value: number): number {
  if (!Number.isFinite(value)) return 5;
  return Math.min(1440, Math.max(1, Math.round(value)));
}

export function clampMultiplier(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MULTIPLIER;
  const clamped = Math.min(10, Math.max(0.01, value));
  return Math.round(clamped * 1000) / 1000;
}

/**
 * Convert diamonds to RMB:
 *   rawRmb = diamonds / diamondPerRmb (default 100:1)
 *   finalRmb = applyMultiplier ? rawRmb * multiplier : rawRmb
 *
 * Uses exact rounding to 2 decimal places normally; preserves up to 3 decimal
 * places only when a non-zero revenue would otherwise round down to 0.00.
 */
export function convertDiamondsToRmb(
  diamonds: number,
  options: Pick<BroadcastSettings, 'diamondPerRmb' | 'applyMultiplier' | 'multiplier'>,
): number {
  if (!Number.isFinite(diamonds) || diamonds <= 0) return 0;
  const rate = options.diamondPerRmb > 0 ? options.diamondPerRmb : DEFAULT_DIAMOND_PER_RMB;
  const factor = options.applyMultiplier ? clampMultiplier(options.multiplier) : 1;
  const raw = (diamonds / rate) * factor;
  const rounded2 = Math.round((raw + Number.EPSILON) * 100) / 100;
  if (rounded2 > 0) return rounded2;
  const rounded3 = Math.round((raw + Number.EPSILON) * 1000) / 1000;
  return rounded3;
}

/**
 * Natural spoken number format for Chinese TTS:
 *   5.00 -> "5"
 *   1.80 -> "1.8"
 *   1.25 -> "1.25"
 *   0.003 -> "0.003"
 */
export function formatRmbForSpeech(rmb: number): string {
  if (!Number.isFinite(rmb) || rmb <= 0) return '0';
  if (Number.isInteger(rmb)) return String(rmb);
  // Trim trailing zeros cleanly
  return String(Number(rmb.toFixed(3)));
}

/**
 * UI display format for RMB amounts (2 decimals, or 3 decimals if < 0.01 and > 0).
 */
export function formatRmbForDisplay(rmb: number): string {
  if (!Number.isFinite(rmb) || rmb <= 0) return '0.00';
  if (rmb < 0.01) return rmb.toFixed(3);
  return rmb.toFixed(2);
}

/**
 * Build the human-readable broadcast summary:
 *   - Diamond mode: "叮！我的世界到账xx钻石" (where "叮！" represents the chime SFX)
 *   - RMB mode:     "叮！我的世界到账xx元"
 */
export function buildBroadcastText(
  diamonds: number,
  settings: Pick<
    BroadcastSettings,
    'unit' | 'diamondPerRmb' | 'applyMultiplier' | 'multiplier' | 'playDingChime'
  >,
): string {
  const safeDiamonds = Math.max(0, Math.round(diamonds));
  const prefix = settings.playDingChime ? '叮！' : '';
  if (settings.unit === 'diamond') {
    return `${prefix}我的世界到账${safeDiamonds}钻石`;
  }
  const rmb = convertDiamondsToRmb(safeDiamonds, settings);
  return `${prefix}我的世界到账${formatRmbForSpeech(rmb)}元`;
}

/**
 * Compute Beijing (UTC+8) calendar date key and NetEase realtime API UTC window:
 *   Beijing 00:00:00.000 -> prevDay T16:00:00.000Z
 *   Beijing 23:59:59.999 -> today   T15:59:59.999Z
 */
export function getBeijingDayWindow(nowMs: number = Date.now()): {
  dateKey: string;
  beginTime: string;
  endTime: string;
} {
  const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000;
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  const bjDate = new Date(nowMs + BEIJING_OFFSET_MS);
  const year = bjDate.getUTCFullYear();
  const month = String(bjDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(bjDate.getUTCDate()).padStart(2, '0');
  const dateKey = `${year}-${month}-${day}`;

  const prevBjDate = new Date(nowMs + BEIJING_OFFSET_MS - ONE_DAY_MS);
  const prevYear = prevBjDate.getUTCFullYear();
  const prevMonth = String(prevBjDate.getUTCMonth() + 1).padStart(2, '0');
  const prevDay = String(prevBjDate.getUTCDate()).padStart(2, '0');
  const prevDateKey = `${prevYear}-${prevMonth}-${prevDay}`;

  return {
    dateKey,
    beginTime: `${prevDateKey}T16:00:00.000Z`,
    endTime: `${dateKey}T15:59:59.999Z`,
  };
}
