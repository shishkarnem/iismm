export type VkRateEventType = 'post' | 'photo' | 'video' | 'clip' | 'doc' | 'story';

export type VkPublishSource = 'manual' | 'crosspost' | 'scenario' | 'parser' | 'rss' | 'deferred';

export interface VkLimitsPolicy {
  groupPostsPerDay: number;
  groupPostsPerHour: number;
  groupMinPostIntervalMin: number;
  userPostsPerDay: number;
  userPostsPerHour: number;
  userMinPostIntervalMin: number;
  videosPerDay: number;
  videosPerHour: number;
  minVideoIntervalMin: number;
  photosPerDay: number;
  photosPerHour: number;
  docsPerDay: number;
  docsPerHour: number;
  storiesPerDay: number;
  storiesPerHour: number;
  tokenMinPostIntervalSec: number;
  multiTargetStaggerMin: number;
  multiTargetJitterSec: number;
  reuseMediaAcrossTargets: boolean;
}

export const DEFAULT_VK_LIMITS_POLICY: VkLimitsPolicy = {
  // Conservative safe thresholds below VK anti-spam limits
  groupPostsPerDay: 45,
  groupPostsPerHour: 6,
  groupMinPostIntervalMin: 10,
  userPostsPerDay: 15,
  userPostsPerHour: 3,
  userMinPostIntervalMin: 15,
  videosPerDay: 10,
  videosPerHour: 3,
  minVideoIntervalMin: 5,
  photosPerDay: 400,
  photosPerHour: 120,
  docsPerDay: 80,
  docsPerHour: 25,
  storiesPerDay: 15,
  storiesPerHour: 5,
  tokenMinPostIntervalSec: 90,
  multiTargetStaggerMin: 2,
  multiTargetJitterSec: 90,
  reuseMediaAcrossTargets: true
};

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeVkLimitsPolicy(raw?: Partial<VkLimitsPolicy> | null): VkLimitsPolicy {
  const base = DEFAULT_VK_LIMITS_POLICY;
  if (!raw || typeof raw !== 'object') return { ...base };
  return {
    groupPostsPerDay: clampInt(raw.groupPostsPerDay, base.groupPostsPerDay, 1, 100),
    groupPostsPerHour: clampInt(raw.groupPostsPerHour, base.groupPostsPerHour, 1, 30),
    groupMinPostIntervalMin: clampInt(raw.groupMinPostIntervalMin, base.groupMinPostIntervalMin, 1, 240),
    userPostsPerDay: clampInt(raw.userPostsPerDay, base.userPostsPerDay, 1, 50),
    userPostsPerHour: clampInt(raw.userPostsPerHour, base.userPostsPerHour, 1, 15),
    userMinPostIntervalMin: clampInt(raw.userMinPostIntervalMin, base.userMinPostIntervalMin, 2, 240),
    videosPerDay: clampInt(raw.videosPerDay, base.videosPerDay, 1, 50),
    videosPerHour: clampInt(raw.videosPerHour, base.videosPerHour, 1, 15),
    minVideoIntervalMin: clampInt(raw.minVideoIntervalMin, base.minVideoIntervalMin, 1, 120),
    photosPerDay: clampInt(raw.photosPerDay, base.photosPerDay, 5, 1000),
    photosPerHour: clampInt(raw.photosPerHour, base.photosPerHour, 1, 300),
    docsPerDay: clampInt(raw.docsPerDay, base.docsPerDay, 1, 300),
    docsPerHour: clampInt(raw.docsPerHour, base.docsPerHour, 1, 100),
    storiesPerDay: clampInt(raw.storiesPerDay, base.storiesPerDay, 1, 100),
    storiesPerHour: clampInt(raw.storiesPerHour, base.storiesPerHour, 1, 30),
    tokenMinPostIntervalSec: clampInt(raw.tokenMinPostIntervalSec, base.tokenMinPostIntervalSec, 15, 1800),
    multiTargetStaggerMin: clampInt(raw.multiTargetStaggerMin, base.multiTargetStaggerMin, 1, 60),
    multiTargetJitterSec: clampInt(raw.multiTargetJitterSec, base.multiTargetJitterSec, 0, 600),
    reuseMediaAcrossTargets:
      raw.reuseMediaAcrossTargets !== undefined ? Boolean(raw.reuseMediaAcrossTargets) : base.reuseMediaAcrossTargets
  };
}

export function formatMskDateTime(ms: number): string {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(ms)) + ' МСК';
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

export function sourceLabelRu(source?: string): string {
  switch (source) {
    case 'crosspost':
      return 'автокросспостинг TG → ВК';
    case 'parser':
      return 'парсер';
    case 'rss':
      return 'RSS-лента';
    case 'scenario':
      return 'сценарий';
    case 'manual':
    default:
      return 'редактор постов';
  }
}

export function getCooldownMsForVkApiError(code: number): {
  cooldownMs: number;
  reasonCode: string;
  reasonText: string;
} | null {
  if (code === 6) {
    return {
      cooldownMs: 3 * 60_000,
      reasonCode: 'vk_error_6',
      reasonText: 'ВКонтакте временно ограничил частоту запросов (код 6 — слишком много запросов в секунду).'
    };
  }
  if (code === 9) {
    return {
      cooldownMs: 60 * 60_000,
      reasonCode: 'vk_error_9',
      reasonText: 'ВКонтакте включил защиту от флуда (код 9 — пауза 1 час для безопасности аккаунта).'
    };
  }
  if (code === 29) {
    return {
      cooldownMs: 6 * 3600_000,
      reasonCode: 'vk_error_29',
      reasonText: 'Достигнут системный лимит запросов ВКонтакте (код 29 — перенос на 6 часов).'
    };
  }
  if (code === 14) {
    return {
      cooldownMs: 3 * 3600_000,
      reasonCode: 'vk_error_14',
      reasonText: 'ВКонтакте запросил капчу (код 14 — публикация перенесена на 3 часа).'
    };
  }
  return null;
}

export const HOUR_MS = 3600_000;
export const DAY_MS = 24 * 3600_000;
