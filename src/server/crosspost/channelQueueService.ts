import { DB, DayRequest } from '../db';
import { pgQuery, savePgDB } from '../db/postgres';
import { sendPromptToTelegram } from '../telegram';
import { syncPublishedPostToPlatformBlog } from '../social/blogFeedSyncHelper';
import {
  getZonedPartsInTimezone,
  parseScheduleDateTimeInTimezone
} from '../domains/posts/postStatusHelpers';
import { canonicalizeTelegramTarget } from '../telegram/publishDedupGuard';
export { canonicalizeTelegramTarget };
import { ensureParserSchema } from '../parser/parserSchema';

export interface ChannelQueueSettings {
  channelKey: string;
  userId: string;
  channelLabel: string;
  enabled: boolean;
  timezone: string;
  slots: string[]; // HH:MM sorted
  daysOfWeek: number[]; // 1..7 ISO (Mon..Sun)
  minIntervalMinutes: number;
  defaultDeliveryMode: 'immediate' | 'queue';
  updatedAt: string;
  isConfigured?: boolean;
}

const DEFAULT_QUEUE_SLOTS = ['09:00', '13:00', '17:00', '21:00'];
const DEFAULT_DAYS = [1, 2, 3, 4, 5, 6, 7];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function normalizeSlotList(raw: any): string[] {
  const arr = Array.isArray(raw) ? raw : [];
  const valid = arr
    .map((s) => {
      const m = String(s || '').trim().match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return null;
      const h = Math.min(23, Math.max(0, Number(m[1])));
      const min = Math.min(59, Math.max(0, Number(m[2])));
      return `${pad2(h)}:${pad2(min)}`;
    })
    .filter((v): v is string => Boolean(v));
  const unique = Array.from(new Set(valid)).sort();
  return unique.length > 0 ? unique : [...DEFAULT_QUEUE_SLOTS];
}

export function normalizeDaysList(raw: any): number[] {
  const arr = Array.isArray(raw) ? raw : [];
  const valid = arr
    .map((d) => Number(d))
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7);
  const unique = Array.from(new Set(valid)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [...DEFAULT_DAYS];
}

function mapQueueRow(row: any): ChannelQueueSettings {
  let slots = [...DEFAULT_QUEUE_SLOTS];
  let days = [...DEFAULT_DAYS];
  try {
    slots = normalizeSlotList(JSON.parse(String(row.slots_json || '[]')));
  } catch {}
  try {
    days = normalizeDaysList(JSON.parse(String(row.days_of_week_json || '[]')));
  } catch {}
  return {
    channelKey: String(row.channel_key || ''),
    userId: String(row.user_id || ''),
    channelLabel: String(row.channel_label || row.channel_key || ''),
    enabled: row.enabled !== 0,
    timezone: String(row.timezone || 'Europe/Moscow'),
    slots,
    daysOfWeek: days,
    minIntervalMinutes: Math.max(5, Math.min(720, Number(row.min_interval_minutes || 30))),
    defaultDeliveryMode: row.default_delivery_mode === 'immediate' ? 'immediate' : 'queue',
    updatedAt: String(row.updated_at || new Date().toISOString()),
    isConfigured: true
  };
}

export async function getChannelQueueSettings(
  rawChannel: string,
  userId?: string
): Promise<ChannelQueueSettings> {
  await ensureParserSchema();
  const channelKey = canonicalizeTelegramTarget(rawChannel);
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM channel_queue_settings WHERE channel_key = $1 LIMIT 1`,
      [channelKey],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]) {
      return mapQueueRow(res.rows[0]);
    }
  } catch {}

  return {
    channelKey,
    userId: String(userId || '16926299042'),
    channelLabel: String(rawChannel || channelKey).trim(),
    enabled: false,
    timezone: 'Europe/Moscow',
    slots: [...DEFAULT_QUEUE_SLOTS],
    daysOfWeek: [...DEFAULT_DAYS],
    minIntervalMinutes: 30,
    defaultDeliveryMode: 'queue',
    updatedAt: new Date().toISOString(),
    isConfigured: false
  };
}

export async function listChannelQueueSettingsForUser(userId: string): Promise<ChannelQueueSettings[]> {
  await ensureParserSchema();
  try {
    const res = await pgQuery<any>(
      `SELECT * FROM channel_queue_settings WHERE user_id = $1 ORDER BY updated_at DESC`,
      [String(userId)],
      { safeMode: true, retries: 1 }
    );
    return (res.rows || []).map(mapQueueRow);
  } catch {
    return [];
  }
}

export async function saveChannelQueueSettings(params: {
  rawChannel: string;
  userId: string;
  channelLabel?: string;
  enabled?: boolean;
  timezone?: string;
  slots?: string[];
  daysOfWeek?: number[];
  minIntervalMinutes?: number;
  defaultDeliveryMode?: 'immediate' | 'queue';
}): Promise<ChannelQueueSettings> {
  await ensureParserSchema();
  const channelKey = canonicalizeTelegramTarget(params.rawChannel);
  const existing = await getChannelQueueSettings(params.rawChannel, params.userId);
  const nowIso = new Date().toISOString();

  const next: ChannelQueueSettings = {
    channelKey,
    userId: String(params.userId),
    channelLabel: String(params.channelLabel ?? existing.channelLabel ?? params.rawChannel).trim(),
    enabled: params.enabled !== undefined ? Boolean(params.enabled) : existing.enabled,
    timezone: String(params.timezone || existing.timezone || 'Europe/Moscow').trim(),
    slots: params.slots ? normalizeSlotList(params.slots) : existing.slots,
    daysOfWeek: params.daysOfWeek ? normalizeDaysList(params.daysOfWeek) : existing.daysOfWeek,
    minIntervalMinutes: Math.max(
      5,
      Math.min(720, Number(params.minIntervalMinutes ?? existing.minIntervalMinutes ?? 30))
    ),
    defaultDeliveryMode:
      params.defaultDeliveryMode === 'immediate'
        ? 'immediate'
        : params.defaultDeliveryMode === 'queue'
        ? 'queue'
        : existing.defaultDeliveryMode,
    updatedAt: nowIso
  };

  await pgQuery(
    `INSERT INTO channel_queue_settings (
       channel_key, user_id, channel_label, enabled, timezone,
       slots_json, days_of_week_json, min_interval_minutes, default_delivery_mode, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (channel_key) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       channel_label = EXCLUDED.channel_label,
       enabled = EXCLUDED.enabled,
       timezone = EXCLUDED.timezone,
       slots_json = EXCLUDED.slots_json,
       days_of_week_json = EXCLUDED.days_of_week_json,
       min_interval_minutes = EXCLUDED.min_interval_minutes,
       default_delivery_mode = EXCLUDED.default_delivery_mode,
       updated_at = EXCLUDED.updated_at`,
    [
      next.channelKey,
      next.userId,
      next.channelLabel,
      next.enabled ? 1 : 0,
      next.timezone,
      JSON.stringify(next.slots),
      JSON.stringify(next.daysOfWeek),
      next.minIntervalMinutes,
      next.defaultDeliveryMode,
      nowIso
    ],
    { safeMode: false, retries: 2 }
  );

  return next;
}

function collectOccupiedEpochMinutesForChannel(targetChannelKey: string): number[] {
  const occupiedMins: number[] = [];

  try {
    const drafts = DB.getDayRequests?.() || [];
    for (const d of drafts) {
      if (d.status !== 'запланирован' && !d.triggerSchedule?.enabled) continue;
      const chans = Array.isArray(d.channels) && d.channels.length > 0 ? d.channels : d.channel ? [d.channel] : [];
      const matches = chans.some((c) => canonicalizeTelegramTarget(c) === targetChannelKey);
      if (!matches) continue;

      let tsMs = d.scheduledTime ? Date.parse(String(d.scheduledTime)) : NaN;
      if (Number.isNaN(tsMs) && d.triggerSchedule?.exactDateTime) {
        const tz = String(d.triggerSchedule?.timezone || 'Europe/Moscow');
        const parsed = parseScheduleDateTimeInTimezone(String(d.triggerSchedule.exactDateTime), tz);
        if (parsed) tsMs = parsed.getTime();
      }
      if (!Number.isNaN(tsMs) && tsMs > Date.now() - 5 * 60 * 1000) {
        occupiedMins.push(Math.floor(tsMs / 60000));
      }
    }
  } catch {}

  try {
    const pubs = DB.getPublications?.() || [];
    for (const p of pubs) {
      if (p.statusType !== 'scheduled') continue;
      const chans = String(p.channel || '')
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      const matches = chans.some((c) => canonicalizeTelegramTarget(c) === targetChannelKey);
      if (!matches) continue;
      const tsMs = Date.parse(String(p.scheduledFor || p.publishedAt || ''));
      if (!Number.isNaN(tsMs) && tsMs > Date.now() - 5 * 60 * 1000) {
        occupiedMins.push(Math.floor(tsMs / 60000));
      }
    }
  } catch {}

  return occupiedMins;
}

/**
 * Finds the earliest unoccupied queue time slot for the given channel without collisions.
 */
export async function allocateNextFreeChannelSlot(params: {
  rawChannel: string;
  userId?: string;
  fromDate?: Date;
  extraOccupiedMs?: number[];
}): Promise<{
  channelKey: string;
  scheduledDate: Date;
  scheduledIso: string;
  exactDateTimeLocal: string;
  timezone: string;
  humanLabel: string;
}> {
  const settings = await getChannelQueueSettings(params.rawChannel, params.userId);
  const startDate = params.fromDate || new Date();
  const minEpochMs = startDate.getTime() + 90 * 1000;
  const tz = settings.timezone || 'Europe/Moscow';

  const occupiedMins = collectOccupiedEpochMinutesForChannel(settings.channelKey);
  if (Array.isArray(params.extraOccupiedMs)) {
    for (const ms of params.extraOccupiedMs) {
      occupiedMins.push(Math.floor(ms / 60000));
    }
  }

  const startZoned = getZonedPartsInTimezone(startDate, tz);
  const minBufferMins = Math.max(5, Math.min(25, Math.floor(settings.minIntervalMinutes / 2)));

  // Search up to 30 days ahead for an unoccupied slot matching configured slots + allowed weekdays
  for (let dayOffset = 0; dayOffset < 30; dayOffset++) {
    const dayRefUtc = new Date(Date.UTC(startZoned.year, startZoned.month - 1, startZoned.day + dayOffset, 12, 0, 0));
    const dayParts = getZonedPartsInTimezone(dayRefUtc, tz);
    const isoDow = new Date(Date.UTC(dayParts.year, dayParts.month - 1, dayParts.day)).getUTCDay();
    const isoDayNum = isoDow === 0 ? 7 : isoDow;

    if (!settings.daysOfWeek.includes(isoDayNum)) {
      continue;
    }

    for (const slot of settings.slots) {
      const [hhStr, mmStr] = slot.split(':');
      const hh = Number(hhStr);
      const mm = Number(mmStr);
      const localInput = `${dayParts.year}-${pad2(dayParts.month)}-${pad2(dayParts.day)}T${pad2(hh)}:${pad2(mm)}`;
      const candidate = parseScheduleDateTimeInTimezone(localInput, tz);
      if (!candidate || candidate.getTime() < minEpochMs) continue;

      const candMin = Math.floor(candidate.getTime() / 60000);
      const hasCollision = occupiedMins.some((occMin) => Math.abs(occMin - candMin) < minBufferMins);
      if (!hasCollision) {
        return {
          channelKey: settings.channelKey,
          scheduledDate: candidate,
          scheduledIso: candidate.toISOString(),
          exactDateTimeLocal: localInput,
          timezone: tz,
          humanLabel: `${candidate.toLocaleString('ru-RU', {
            timeZone: tz,
            day: '2-digit',
            month: '2-digit',
            hour: '2-digit',
            minute: '2-digit'
          })} (${tz === 'Europe/Moscow' ? 'МСК' : tz})`
        };
      }
    }
  }

  // Fallback: next interval if all slots across 30 days are packed
  const fallbackMs = Math.max(minEpochMs, (occupiedMins.length > 0 ? Math.max(...occupiedMins) * 60000 : minEpochMs) + settings.minIntervalMinutes * 60000);
  const fallbackDate = new Date(fallbackMs);
  const zFb = getZonedPartsInTimezone(fallbackDate, tz);
  const fbLocal = `${zFb.year}-${pad2(zFb.month)}-${pad2(zFb.day)}T${pad2(zFb.hours)}:${pad2(zFb.minutes)}`;
  return {
    channelKey: settings.channelKey,
    scheduledDate: fallbackDate,
    scheduledIso: fallbackDate.toISOString(),
    exactDateTimeLocal: fbLocal,
    timezone: tz,
    humanLabel: fallbackDate.toLocaleString('ru-RU', {
      timeZone: tz,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  };
}

export async function previewNextChannelSlots(
  rawChannel: string,
  userId?: string,
  count = 5
): Promise<Array<{ scheduledIso: string; exactDateTimeLocal: string; humanLabel: string }>> {
  const results: Array<{ scheduledIso: string; exactDateTimeLocal: string; humanLabel: string }> = [];
  const extraMs: number[] = [];
  for (let i = 0; i < count; i++) {
    const slot = await allocateNextFreeChannelSlot({
      rawChannel,
      userId,
      extraOccupiedMs: extraMs
    });
    extraMs.push(slot.scheduledDate.getTime());
    results.push({
      scheduledIso: slot.scheduledIso,
      exactDateTimeLocal: slot.exactDateTimeLocal,
      humanLabel: slot.humanLabel
    });
  }
  return results;
}

/**
 * Publishes immediately OR places a post into the channel's next unoccupied time queue slot.
 */
export async function deliverOrQueuePost(params: {
  existingPostId?: string;
  userId: string;
  title: string;
  text: string;
  category?: string;
  targetChannel: string;
  deliveryMode: 'immediate' | 'queue' | 'draft_only';
  messageFormat?: 'v2' | 'rich';
  attachmentType?: string;
  attachmentUrls?: string[];
  signature?: string;
  inlineButtons?: any[];
  publishToSocialFeed?: boolean;
  publishToRss?: boolean;
  styleMeta?: Record<string, any>;
}): Promise<{
  post: DayRequest;
  published: boolean;
  queued: boolean;
  scheduledLabel?: string;
  scheduledIso?: string;
  messageId?: string;
  error?: string;
}> {
  const urls = Array.isArray(params.attachmentUrls) ? params.attachmentUrls.filter(Boolean) : [];
  const attType = (params.attachmentType || (urls.length > 1 ? 'album' : urls[0] ? 'photo' : 'none')) as any;
  const resolvedAudioFormat: 'audio' | 'voice' = attType === 'voice' ? 'voice' : 'audio';
  const fmt: 'v2' | 'rich' = params.messageFormat === 'rich' ? 'rich' : 'v2';
  const allowRss = params.publishToRss !== false;
  const baseStyleMeta = {
    ...(params.styleMeta || {}),
    publishToRss: allowRss
  };

  if (params.deliveryMode === 'draft_only') {
    const basePayload = {
      userId: params.userId,
      title: params.title,
      category: params.category || 'Кросспостинг',
      postText: params.text,
      channel: params.targetChannel,
      channels: [params.targetChannel],
      messageFormat: fmt,
      attachmentType: attType === 'voice' ? 'audio' : attType,
      audioFormat: resolvedAudioFormat,
      attachmentUrl: urls[0] || '',
      attachmentUrls: urls,
      signature: params.signature || '',
      inlineButtons: params.inlineButtons || [],
      publishToSocialFeed: params.publishToSocialFeed !== false,
      publishToRss: allowRss,
      styleMeta: baseStyleMeta,
      status: 'создается',
      triggerSchedule: {
        enabled: false,
        publishToSocialFeed: params.publishToSocialFeed !== false,
        publishToRss: allowRss
      }
    };
    const saved = params.existingPostId
      ? await DB.updateDayRequestAsync(params.existingPostId, basePayload)
      : await DB.addDayRequestAsync(basePayload);
    savePgDB();
    return { post: saved, published: false, queued: false };
  }

  if (params.deliveryMode === 'queue') {
    const slot = await allocateNextFreeChannelSlot({
      rawChannel: params.targetChannel,
      userId: params.userId
    });
    const scheduleObj = {
      enabled: true,
      frequency: 'once',
      exactDateTime: slot.exactDateTimeLocal,
      timezone: slot.timezone,
      notifyUser: true,
      publishToSocialFeed: params.publishToSocialFeed !== false,
      publishToRss: allowRss
    };
    const queuePayload = {
      userId: params.userId,
      title: params.title,
      category: params.category || 'Очередь канала',
      postText: params.text,
      channel: params.targetChannel,
      channels: [params.targetChannel],
      messageFormat: fmt,
      attachmentType: attType === 'voice' ? 'audio' : attType,
      audioFormat: resolvedAudioFormat,
      attachmentUrl: urls[0] || '',
      attachmentUrls: urls,
      signature: params.signature || '',
      inlineButtons: params.inlineButtons || [],
      publishToSocialFeed: params.publishToSocialFeed !== false,
      publishToRss: allowRss,
      styleMeta: baseStyleMeta,
      status: 'запланирован',
      scheduledTime: slot.scheduledIso,
      triggerSchedule: scheduleObj
    };
    const saved = params.existingPostId
      ? await DB.updateDayRequestAsync(params.existingPostId, queuePayload)
      : await DB.addDayRequestAsync(queuePayload);

    DB.addPublication({
      id: saved.id,
      userId: params.userId,
      promptId: saved.id,
      promptTitle: params.title,
      category: params.category || 'Очередь канала',
      text: params.text,
      channel: params.targetChannel,
      status: false,
      statusType: 'scheduled',
      scheduledFor: slot.scheduledIso,
      publishedAt: slot.scheduledIso,
      response: `Поставлено в очередь канала (${slot.humanLabel})`,
      attachmentType: attType === 'voice' ? 'audio' : attType,
      attachmentUrl: urls[0] || '',
      attachmentUrls: urls,
      inlineButtons: params.inlineButtons || [],
      messageFormat: fmt,
      signature: params.signature || '',
      triggerSchedule: scheduleObj,
      publishToSocialFeed: params.publishToSocialFeed !== false,
      skipPostsTable: true
    });
    savePgDB();

    return {
      post: saved,
      published: false,
      queued: true,
      scheduledLabel: slot.humanLabel,
      scheduledIso: slot.scheduledIso
    };
  }

  // Immediate delivery
  const immPayload = {
    userId: params.userId,
    title: params.title,
    category: params.category || 'Кросспостинг',
    postText: params.text,
    channel: params.targetChannel,
    channels: [params.targetChannel],
    messageFormat: fmt,
    attachmentType: attType === 'voice' ? 'audio' : attType,
    audioFormat: resolvedAudioFormat,
    attachmentUrl: urls[0] || '',
    attachmentUrls: urls,
    signature: params.signature || '',
    inlineButtons: params.inlineButtons || [],
    publishToSocialFeed: params.publishToSocialFeed !== false,
    publishToRss: allowRss,
    styleMeta: baseStyleMeta,
    status: 'создается',
    triggerSchedule: {
      enabled: false,
      publishToSocialFeed: params.publishToSocialFeed !== false,
      publishToRss: allowRss
    }
  };
  const draft = params.existingPostId
    ? await DB.updateDayRequestAsync(params.existingPostId, immPayload)
    : await DB.addDayRequestAsync(immPayload);

  const sendRes = await sendPromptToTelegram(params.title, params.text || params.title, draft as any, {
    signature: params.signature || '',
    messageFormat: fmt,
    attachmentType: attType,
    attachmentUrl: urls[0] || '',
    attachmentUrls: urls,
    mediaItems: params.styleMeta?.mediaItems,
    inlineButtons: params.inlineButtons || [],
    channels: [params.targetChannel],
    dedupKey: `crosspost:${draft.id}:${Date.now()}`
  });

  const nowIso = new Date().toISOString();
  await DB.updateDayRequestAsync(draft.id, {
    status: sendRes.ok ? 'опубликован' : 'ошибка',
    publishedAt: sendRes.ok ? nowIso : undefined
  });

  DB.addPublication({
    id: draft.id,
    userId: params.userId,
    promptId: draft.id,
    promptTitle: params.title,
    category: params.category || 'Кросспостинг',
    text: params.text,
    channel: params.targetChannel,
    status: sendRes.ok,
    statusType: sendRes.ok ? 'published' : 'failed',
    publishedAt: nowIso,
    messageId: sendRes.messageId,
    response: sendRes.ok ? 'Опубликовано сразу' : sendRes.error || 'Ошибка отправки',
    attachmentType: attType === 'voice' ? 'audio' : attType,
    attachmentUrl: urls[0] || '',
    attachmentUrls: urls,
    inlineButtons: params.inlineButtons || [],
    messageFormat: fmt,
    signature: params.signature || '',
    publishToSocialFeed: params.publishToSocialFeed !== false,
    skipPostsTable: true
  });

  if (sendRes.ok && params.publishToSocialFeed !== false) {
    syncPublishedPostToPlatformBlog({
      sourcePostId: draft.id,
      userId: params.userId,
      title: params.title,
      content: params.text || params.title,
      attachmentType: attType === 'voice' ? 'audio' : attType,
      attachmentUrl: urls[0] || '',
      attachmentUrls: urls,
      inlineButtons: params.inlineButtons || [],
      messageFormat: fmt,
      category: params.category || 'Кросспостинг',
      channel: params.targetChannel,
      styleMeta: params.styleMeta
    });
  }
  savePgDB();

  return {
    post: draft,
    published: sendRes.ok,
    queued: false,
    messageId: sendRes.messageId,
    error: sendRes.error
  };
}
