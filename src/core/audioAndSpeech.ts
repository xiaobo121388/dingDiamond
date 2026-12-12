import type { BroadcastSettings, BroadcastUnit, DingStyleId, VoicePackId } from '../types';
import { convertDiamondsToRmb } from './calc';
import { buildAnnouncementTokens } from './numberSpeech';
import { detectRuntimePlatform, platformNativeSpeak } from './platform';

interface VoiceManifest {
  sampleRate: number;
  voices: Record<
    string,
    {
      file: string;
      tokens: Record<string, [number, number]>;
    }
  >;
}

let sharedAudioCtx: AudioContext | null = null;
let manifestPromise: Promise<VoiceManifest> | null = null;
const decodedAudioCache = new Map<string, Promise<AudioBuffer>>();
let playbackQueue: Promise<void> = Promise.resolve();

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

function loadVoiceManifest(): Promise<VoiceManifest> {
  if (!manifestPromise) {
    manifestPromise = fetch('/audio/voice_manifest.json').then((res) => {
      if (!res.ok) throw new Error(`Failed to load voice manifest: ${res.status}`);
      return res.json() as Promise<VoiceManifest>;
    });
  }
  return manifestPromise;
}

function loadDecodedAudio(url: string, ctx: AudioContext): Promise<AudioBuffer> {
  const existing = decodedAudioCache.get(url);
  if (existing) return existing;

  const task = fetch(url)
    .then((res) => {
      if (!res.ok) throw new Error(`Failed to load audio ${url}: ${res.status}`);
      return res.arrayBuffer();
    })
    .then((arr) => ctx.decodeAudioData(arr.slice(0)));

  decodedAudioCache.set(url, task);
  task.catch(() => decodedAudioCache.delete(url));
  return task;
}

function getSfxUrl(style: DingStyleId): string {
  switch (style) {
    case 'coin':
      return '/audio/ding_coin.mp3';
    case 'bell':
      return '/audio/ding_bell.mp3';
    case 'crystal':
    default:
      return '/audio/ding_crystal.mp3';
  }
}

/**
 * Play ONLY the standalone acoustic "叮！" chime sound effect (for SFX preview in Settings).
 */
export async function playDingSfxPreview(style: DingStyleId, volume = 1.0): Promise<void> {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const buf = await loadDecodedAudio(getSfxUrl(style), ctx);
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buf;
    gain.gain.value = Math.min(1, Math.max(0.08, volume)) * 0.92;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(ctx.currentTime + 0.01);
  } catch {
    // Ignore playback errors before user gesture
  }
}

/**
 * Sample-accurate offline neural voice + physical acoustic "叮！" chime playback.
 * Uses pre-rendered Xiaoxiao / Xiaoyi / Yunxi neural voice sprites so Windows,
 * Android, and iOS all sound 100% natural and human-like with zero robotic SAPI TTS!
 */
async function playNeuralRevenueMix(
  amount: number,
  unit: BroadcastUnit,
  settings: Pick<
    BroadcastSettings,
    'playDingChime' | 'dingStyle' | 'voiceId' | 'speechRate' | 'speechVolume'
  >,
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const manifest = await loadVoiceManifest();
    const voiceId: VoicePackId = settings.voiceId || 'xiaoxiao';
    const voiceMeta = manifest.voices[voiceId] ?? manifest.voices.xiaoxiao;
    if (!voiceMeta) return false;

    const [sfxBuf, voiceBuf] = await Promise.all([
      settings.playDingChime
        ? loadDecodedAudio(getSfxUrl(settings.dingStyle || 'crystal'), ctx)
        : Promise.resolve(null),
      loadDecodedAudio(`/audio/${voiceMeta.file}`, ctx),
    ]);

    const tokens = buildAnnouncementTokens(amount, unit);
    const masterGain = ctx.createGain();
    const safeVol = Math.min(1.0, Math.max(0.1, settings.speechVolume));
    masterGain.gain.value = safeVol;
    masterGain.connect(ctx.destination);

    const startBase = ctx.currentTime + 0.02;
    let cursor = startBase;
    let totalEnd = startBase;

    // 1. Acoustic "叮！" sound effect plays first; voice enters smoothly while bell shimmer decays
    if (sfxBuf) {
      const sfxSrc = ctx.createBufferSource();
      const sfxGain = ctx.createGain();
      sfxSrc.buffer = sfxBuf;
      sfxGain.gain.value = 0.85;
      sfxSrc.connect(sfxGain);
      sfxGain.connect(masterGain);
      sfxSrc.start(startBase);
      totalEnd = Math.max(totalEnd, startBase + sfxBuf.duration);
      // Enter voice while the warm chime ring blooms naturally underneath
      cursor = startBase + (settings.dingStyle === 'coin' ? 0.38 : 0.34);
    }

    // 2. Schedule neural speech tokens with sample-accurate micro-crossfades
    const rate = Math.min(1.45, Math.max(0.7, settings.speechRate || 1.0));
    const fadeSec = 0.011;

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      const range = voiceMeta.tokens[tok];
      if (!range) continue;

      const [rawStart, rawEnd] = range;
      const rawDur = Math.max(0.03, rawEnd - rawStart);
      const scaledDur = rawDur / rate;

      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = voiceBuf;
      src.playbackRate.value = rate;

      const fade = Math.min(fadeSec, scaledDur * 0.25);
      g.gain.setValueAtTime(0.001, cursor);
      g.gain.linearRampToValueAtTime(1.0, cursor + fade);
      g.gain.setValueAtTime(1.0, Math.max(cursor + fade, cursor + scaledDur - fade));
      g.gain.linearRampToValueAtTime(0.001, cursor + scaledDur);

      src.connect(g);
      g.connect(masterGain);
      src.start(cursor, rawStart, rawDur);

      totalEnd = Math.max(totalEnd, cursor + scaledDur);

      // Natural Mandarin cadence spacing: slight micro-breath after "我的世界到账", tight flow inside numbers
      if (tok === 'prefix') {
        cursor += scaledDur - 0.006;
      } else {
        cursor += Math.max(0.02, scaledDur - 0.028 / rate);
      }
    }

    const waitMs = Math.max(120, Math.ceil((totalEnd - ctx.currentTime) * 1000) + 60);
    await new Promise<void>((resolve) => window.setTimeout(resolve, waitMs));
    return true;
  } catch {
    return false;
  }
}

function speakFallbackOsTts(text: string, rate: number, volume: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const cleanText = text.replace(/^叮[！!，,\s]*/, '');
    const runtime = detectRuntimePlatform();
    if (runtime === 'capacitor-android' || runtime === 'capacitor-ios') {
      platformNativeSpeak(cleanText, rate, volume).then(() => resolve(), () => resolve());
      return;
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }
    try {
      const u = new SpeechSynthesisUtterance(cleanText);
      u.lang = 'zh-CN';
      u.rate = rate;
      u.volume = volume;
      u.onend = () => resolve();
      u.onerror = () => resolve();
      window.speechSynthesis.speak(u);
    } catch {
      resolve();
    }
  });
}

/**
 * Queue and play a revenue arrival announcement:
 *   [Realistic Acoustic "叮！" SFX] + [Offline Studio Neural Voice: "我的世界到账 xx 钻石/元"]
 */
export function announceRevenue(
  diamonds: number,
  settings: Pick<
    BroadcastSettings,
    'unit' | 'diamondPerRmb' | 'applyMultiplier' | 'multiplier' | 'playDingChime' | 'dingStyle' | 'voiceId' | 'speechRate' | 'speechVolume'
  >,
  fallbackText?: string,
): Promise<void> {
  const safeDiamonds = Math.max(0, Math.round(diamonds));
  const amount =
    settings.unit === 'diamond'
      ? safeDiamonds
      : convertDiamondsToRmb(safeDiamonds, settings);

  const run = async () => {
    const ok = await playNeuralRevenueMix(amount, settings.unit, settings);
    if (!ok && fallbackText) {
      await speakFallbackOsTts(fallbackText, settings.speechRate, settings.speechVolume);
    }
  };

  playbackQueue = playbackQueue.then(run, run);
  return playbackQueue;
}
