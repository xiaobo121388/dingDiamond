export type PlatformType = 'pe' | 'comp';

export type BroadcastUnit = 'diamond' | 'rmb';

export type VoicePackId = 'xiaoxiao' | 'xiaoyi' | 'yunxi';

export type DingStyleId = 'crystal' | 'coin' | 'bell';

export type RuntimePlatform = 'tauri' | 'capacitor-android' | 'capacitor-ios' | 'web';

export interface ModItem {
  id: string;
  name: string;
  platform: PlatformType;
  /** Whether this mod appears in standard items/categories/{platform} */
  hasNormalChannel: boolean;
  /** Whether this mod also has PE lobby commercialization revenue */
  hasLobbyChannel: boolean;
  price: number;
  priceType: string;
  status: string;
  onlineTime: string;
}

export interface DeveloperProfile {
  nickname: string;
  headImg?: string | null;
  level: number;
  onSaleItemCount: number;
  unExtractIncome?: string;
  isDemo?: boolean;
}

export interface RealtimeOrder {
  orderId: string;
  productName: string;
  price: number;
  priceType: string;
  shipTime: string;
  refundStatus: string;
}

export interface ModIncomeSnapshot {
  modId: string;
  modName: string;
  platform: PlatformType;
  todayDiamonds: number;
  todayPoints: number;
  orderCount: number;
  orders: RealtimeOrder[];
  failed?: boolean;
  errorMsg?: string;
}

export interface BroadcastSettings {
  /** Polling & statistics interval in minutes (X minutes) */
  intervalMinutes: number;
  /** Broadcast currency unit: diamonds or RMB */
  unit: BroadcastUnit;
  /** Conversion ratio: diamonds per 1 RMB (default 100) */
  diamondPerRmb: number;
  /** Whether to multiply converted RMB by custom multiplier factor */
  applyMultiplier: boolean;
  /** Multiplier applied after diamond->RMB conversion (default 0.3) */
  multiplier: number;
  /** Play realistic acoustic "叮!" chime sound effect before voice */
  playDingChime: boolean;
  /** Sound effect preset for the "叮!" chime */
  dingStyle: DingStyleId;
  /** Offline bundled neural voice pack */
  voiceId: VoicePackId;
  /** Legacy flag: kept false so TTS does not robotically read the word "叮" */
  speakDingPrefix: boolean;
  /** Stay silent if interval delta is 0 diamonds */
  silentWhenZero: boolean;
  /** Speech rate (0.6 ~ 1.6) */
  speechRate: number;
  /** Volume (0.1 ~ 1.0) */
  speechVolume: number;
  /** Windows: hide to tray on close */
  minimizeToTray: boolean;
  /** Mobile: keep foreground service / screen awake option */
  keepAwakeMobile: boolean;
  /** Theme preference */
  theme: 'dark' | 'light';
  /** Material You accent color preset */
  accent: 'blue' | 'amber' | 'emerald' | 'violet' | 'rose';
}

export interface ModDeltaDetail {
  modId: string;
  modName: string;
  deltaDiamonds: number;
  newOrders: number;
}

export interface BroadcastRecord {
  id: string;
  timestamp: number;
  windowStart: number;
  windowEnd: number;
  deltaDiamonds: number;
  convertedRmb: number;
  unit: BroadcastUnit;
  multiplierApplied: number | null;
  speechText: string;
  modDeltas: ModDeltaDetail[];
  isTest?: boolean;
}

export const DEFAULT_SETTINGS: BroadcastSettings = {
  intervalMinutes: 5,
  unit: 'diamond',
  diamondPerRmb: 100,
  applyMultiplier: true,
  multiplier: 0.3,
  playDingChime: true,
  dingStyle: 'crystal',
  voiceId: 'xiaoxiao',
  speakDingPrefix: false,
  silentWhenZero: true,
  speechRate: 1.05,
  speechVolume: 1.0,
  minimizeToTray: true,
  keepAwakeMobile: true,
  theme: 'light',
  accent: 'blue',
};
