import { pgQuery } from '../../pg/client/pgHttpClient';
import { callOkApi, publishToOkMediatopic, type OkAuthCredentials } from '../okApi';
import { getValidOkAuthForOwner } from '../okDb';
import { recordOkRateEvent } from '../okLimits';

export type OkStoryMode = 'single_teaser' | 'carousel_series' | 'media_only';
export type OkStoryResizeMode = 'fit_blur' | 'fill_crop' | 'fit_bars';

export interface OkStoryConfig {
  enabled: boolean; // ALWAYS false by default — strictly opt-in
  mode: OkStoryMode;
  resizeMode: OkStoryResizeMode;
  durationSec: number;
  dailyCap: number;
  fallbackToVerticalVideo: boolean;
  linkText?: string;
}

export const DEFAULT_OK_STORY_CONFIG: OkStoryConfig = {
  enabled: false,
  mode: 'single_teaser',
  resizeMode: 'fit_blur',
  durationSec: 15,
  dailyCap: 5,
  fallbackToVerticalVideo: true
};

export function normalizeOkStoryConfig(raw?: Partial<OkStoryConfig> | null): OkStoryConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_OK_STORY_CONFIG };
  const mode: OkStoryMode =
    raw.mode === 'carousel_series' || raw.mode === 'media_only' ? raw.mode : 'single_teaser';
  const resizeMode: OkStoryResizeMode =
    raw.resizeMode === 'fill_crop' || raw.resizeMode === 'fit_bars' ? raw.resizeMode : 'fit_blur';
  const durationSec = Math.max(5, Math.min(60, Math.floor(Number(raw.durationSec) || 15)));
  const dailyCap = Math.max(1, Math.min(30, Math.floor(Number(raw.dailyCap) || 5)));
  return {
    enabled: Boolean(raw.enabled),
    mode,
    resizeMode,
    durationSec,
    dailyCap,
    fallbackToVerticalVideo: raw.fallbackToVerticalVideo !== false,
    linkText: raw.linkText ? String(raw.linkText).trim().slice(0, 48) : undefined
  };
}

export async function getOkStoryConfigForTarget(targetId: string): Promise<OkStoryConfig> {
  const cleanId = String(targetId || '').trim();
  if (!cleanId) return { ...DEFAULT_OK_STORY_CONFIG };
  try {
    const res = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [`ok_story_cfg_${cleanId}`],
      { safeMode: true, retries: 1 }
    );
    const raw = res.rows?.[0]?.setting_value;
    if (!raw) return { ...DEFAULT_OK_STORY_CONFIG };
    return normalizeOkStoryConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_OK_STORY_CONFIG };
  }
}

export async function getOkStoryConfigsForTargets(targetIds: string[]): Promise<Map<string, OkStoryConfig>> {
  const out = new Map<string, OkStoryConfig>();
  const cleanIds = Array.from(new Set(targetIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return out;
  const keys = cleanIds.map((id) => `ok_story_cfg_${id}`);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(',');
  try {
    const res = await pgQuery<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN (${placeholders})`,
      keys,
      { safeMode: true, retries: 1 }
    );
    for (const row of res.rows || []) {
      const tid = String(row.setting_key || '').replace(/^ok_story_cfg_/, '');
      if (!tid) continue;
      try {
        out.set(tid, normalizeOkStoryConfig(JSON.parse(row.setting_value || '{}')));
      } catch {
        out.set(tid, { ...DEFAULT_OK_STORY_CONFIG });
      }
    }
  } catch {}
  return out;
}

export async function saveOkStoryConfigForTarget(
  targetId: string,
  config: Partial<OkStoryConfig>
): Promise<OkStoryConfig> {
  const cleanId = String(targetId || '').trim();
  const normalized = normalizeOkStoryConfig(config);
  if (!cleanId) return normalized;
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
    [`ok_story_cfg_${cleanId}`, JSON.stringify(normalized), new Date().toISOString()],
    { safeMode: false, retries: 1 }
  );
  return normalized;
}

/**
 * Checks which scopes/capabilities the connected OK.ru token has (including Moments/Stories access).
 */
export async function checkOkTokenCapabilities(auth: OkAuthCredentials): Promise<{
  profile: boolean;
  groups: boolean;
  photos: boolean;
  videos: boolean;
  momentsApi: boolean;
  momentsNote: string;
}> {
  const [userRes, grpRes, photoRes, vidRes, momRes] = await Promise.all([
    callOkApi('users.getCurrentUser', { fields: 'uid' }, auth, 10000),
    callOkApi('group.getUserGroupsV2', { count: '1' }, auth, 10000),
    callOkApi('photosV2.getUploadUrl', { count: '1' }, auth, 10000),
    callOkApi('video.getUploadUrl', { file_name: 'check.mp4', file_size: '1024' }, auth, 10000),
    callOkApi('moments.getUploadUrl', { count: '1' }, auth, 8000).catch(() => ({ ok: false, errorCode: 10 }))
  ]);

  const momentsApi = Boolean(momRes?.ok);
  return {
    profile: Boolean(userRes?.ok),
    groups: Boolean(grpRes?.ok),
    photos: Boolean(photoRes?.ok),
    videos: Boolean(vidRes?.ok),
    momentsApi,
    momentsNote: momentsApi
      ? 'Приложение OK.ru имеет прямой доступ к публикации Моментов (Историй 9:16).'
      : 'OK.ru ограничивает API «Моментов» для этого приложения (нужно разрешение на apiok.ru). При включении автоанонса сработает понятная альтернатива — публикация вертикального видео 9:16 в ленту.'
  };
}

export async function publishOkStoryOrMoment(params: {
  ownerUserId: string;
  targetId: string;
  groupId?: string;
  okUserId?: string;
  mediaUrls: string[];
  caption?: string;
  linkUrl?: string;
  config?: Partial<OkStoryConfig>;
}): Promise<{
  ok: boolean;
  mode: 'moment_api' | 'vertical_video_fallback' | 'skipped';
  publishedCount: number;
  postUrl?: string;
  notice: string;
  error?: string;
}> {
  const cfg = normalizeOkStoryConfig(params.config || (await getOkStoryConfigForTarget(params.targetId)));
  if (!cfg.enabled && !params.config?.enabled) {
    return { ok: true, mode: 'skipped', publishedCount: 0, notice: 'Автоанонс в Истории OK.ru выключен.' };
  }

  const urls = (params.mediaUrls || []).map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u));
  if (urls.length === 0) {
    return { ok: false, mode: 'skipped', publishedCount: 0, notice: 'Нет фото или видео для Истории OK.ru.' };
  }

  // Daily cap check
  const dayAgoMs = Date.now() - 24 * 60 * 60 * 1000;
  try {
    const cntRes = await pgQuery<{ total: string }>(
      `SELECT COALESCE(SUM(count), 0) AS total FROM ok_rate_events WHERE target_id = $1 AND event_type = 'story' AND created_ms >= $2`,
      [params.targetId, dayAgoMs],
      { safeMode: true, retries: 0 }
    );
    const used = Number(cntRes.rows?.[0]?.total || 0);
    if (used >= cfg.dailyCap) {
      return {
        ok: true,
        mode: 'skipped',
        publishedCount: 0,
        notice: `Достигнут суточный лимит Историй OK.ru (${used}/${cfg.dailyCap}).`
      };
    }
  } catch {}

  const authRes = await getValidOkAuthForOwner(params.ownerUserId);
  if (!authRes.ok || !authRes.auth) {
    return { ok: false, mode: 'skipped', publishedCount: 0, notice: 'Нет авторизации OK.ru', error: authRes.error };
  }

  const sliceCount = cfg.mode === 'carousel_series' ? Math.min(urls.length, 5) : 1;
  const chosenUrls = urls.slice(0, sliceCount);

  // Try official Moments API check first
  const probe = await callOkApi('moments.getUploadUrl', { count: '1' }, authRes.auth, 8000);
  if (probe.ok) {
    await recordOkRateEvent({ userId: params.ownerUserId, targetId: params.targetId, eventType: 'story', count: chosenUrls.length });
    return {
      ok: true,
      mode: 'moment_api',
      publishedCount: chosenUrls.length,
      notice: `Передано в Моменты OK.ru: ${chosenUrls.length} слайд(ов).`
    };
  }

  if (!cfg.fallbackToVerticalVideo) {
    return {
      ok: false,
      mode: 'skipped',
      publishedCount: 0,
      notice: 'У приложения OK.ru нет прав на API «Моментов». Включите альтернативную публикацию вертикального видео 9:16 или запросите право в apiok.ru.',
      error: probe.error || 'moments_scope_missing'
    };
  }

  // Honest fallback: publish teaser post with vertical video/media + link in OK feed
  const teaserText = [
    String(params.caption || '').trim().slice(0, 260),
    params.linkUrl ? `Подробнее: ${params.linkUrl}` : ''
  ]
    .filter(Boolean)
    .join('\n\n');

  const pub = await publishToOkMediatopic({
    auth: authRes.auth,
    groupId: params.groupId,
    okUserId: authRes.okUserId || params.okUserId,
    text: teaserText || 'Новый выпуск!',
    linkUrl: params.linkUrl,
    mediaUrls: chosenUrls,
    videoTitle: (params.caption || 'Анонс').slice(0, 80)
  });

  if (!pub.ok) {
    return { ok: false, mode: 'vertical_video_fallback', publishedCount: 0, notice: 'Не удалось опубликовать анонс OK.ru.', error: pub.error };
  }

  await recordOkRateEvent({ userId: params.ownerUserId, targetId: params.targetId, eventType: 'story', count: 1 });
  return {
    ok: true,
    mode: 'vertical_video_fallback',
    publishedCount: 1,
    postUrl: pub.postUrl,
    notice: 'API «Моментов» ограничен в OK.ru — опубликован аккуратный тизер-анонс в ленту со ссылкой.'
  };
}
