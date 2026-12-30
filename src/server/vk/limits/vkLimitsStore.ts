import crypto from 'crypto';
import { pgQuery, pgQueryOnHost } from '../../pg/client/pgHttpClient';
import {
  MIRROR_PROTALK_DB_URL,
  PRIMARY_PROTALK_DB_URL,
  PROTALK_DB_CONFIG
} from '../../pg/client/protalkConfig';
import {
  DAY_MS,
  DEFAULT_VK_LIMITS_POLICY,
  HOUR_MS,
  VkLimitsPolicy,
  VkPublishSource,
  VkRateEventType,
  formatMskDateTime,
  normalizeVkLimitsPolicy
} from './vkLimitsConfig';
import { getVkTokenCooldown } from './vkProtection';

export interface VkDeferredJobPayload {
  text: string;
  mediaUrls: string[];
  mediaItems?: Array<{ url?: string; type?: string }>;
  videoTitle?: string;
  videoDescription?: string;
  primaryAttachmentsMode?: 'carousel' | 'grid';
  videoKindMode?: 'auto' | 'video' | 'clip';
  autoConvertSquareToClip?: boolean;
  publishDate?: number;
  tgChatId?: string;
  tgMessageId?: string;
  photosCount?: number;
  videosCount?: number;
  docsCount?: number;
  /** Map of mediaUrl -> already uploaded VK attachment ID (e.g. video-123_456) for zero-reupload staggered delivery */
  reusableAttachments?: Record<string, string>;
}

export interface VkDeferredJobRow {
  id: string;
  requester_user_id: string;
  token_owner_id: string;
  target_id: string;
  target_owner_id: string;
  target_name: string;
  target_type: 'user' | 'group';
  source: VkPublishSource;
  payload_json: string;
  reason_code: string;
  reason_text: string;
  original_time_iso: string;
  scheduled_for_ms: number;
  scheduled_for_iso: string;
  status: 'queued' | 'processing' | 'done' | 'failed' | 'cancelled';
  attempts: number;
  last_error: string;
  vk_post_id: string;
  post_url: string;
  notified_at: string;
  created_at: string;
  updated_at: string;
}

export interface VkBudgetDecision {
  allowed: boolean;
  reasonCode: string;
  reasonText: string;
  scheduledForMs: number;
  scheduledForIso: string;
}

export interface VkUsageMetrics {
  postsLastHour: number;
  postsLastDay: number;
  videosLastHour: number;
  videosLastDay: number;
  photosLastHour: number;
  photosLastDay: number;
  docsLastHour: number;
  docsLastDay: number;
  storiesLastHour: number;
  storiesLastDay: number;
  queuedJobsForTarget: number;
  lastPostAtMs: number;
  nextPostSlotMs: number;
  isLimitedNow: boolean;
  limitNote: string;
}

function getHosts(): { active: string; peer: string } {
  const active = PROTALK_DB_CONFIG.baseUrl || PRIMARY_PROTALK_DB_URL;
  const peer =
    active.replace(/\/+$/, '') === PRIMARY_PROTALK_DB_URL.replace(/\/+$/, '')
      ? MIRROR_PROTALK_DB_URL
      : PRIMARY_PROTALK_DB_URL;
  return { active, peer };
}

async function dualWriteLimits(sql: string, params: unknown[] = []): Promise<void> {
  const { active, peer } = getHosts();
  await pgQueryOnHost(active, sql, params, { timeoutMs: 12000, retries: 1 });
  if (peer && peer !== active) {
    await pgQueryOnHost(peer, sql, params, { timeoutMs: 10000, retries: 1 }).catch((err) => {
      console.warn('[VK Limits DualWrite] Peer warning:', err instanceof Error ? err.message : String(err));
    });
  }
}

let ensureLimitsPromise: Promise<void> | null = null;

export async function ensureVkLimitsTables(): Promise<void> {
  if (ensureLimitsPromise) return ensureLimitsPromise;
  ensureLimitsPromise = (async () => {
    const ddls = [
      `CREATE TABLE IF NOT EXISTS vk_rate_events (
        id TEXT PRIMARY KEY,
        token_owner_id TEXT NOT NULL,
        target_owner_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        created_at_ms INT8 NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_vk_rate_events_owner_time ON vk_rate_events (token_owner_id, created_at_ms)`,
      `CREATE INDEX IF NOT EXISTS idx_vk_rate_events_target_time ON vk_rate_events (target_owner_id, created_at_ms)`,
      `CREATE TABLE IF NOT EXISTS vk_deferred_jobs (
        id TEXT PRIMARY KEY,
        requester_user_id TEXT NOT NULL,
        token_owner_id TEXT NOT NULL,
        target_id TEXT NOT NULL,
        target_owner_id TEXT NOT NULL,
        target_name TEXT DEFAULT '',
        target_type TEXT DEFAULT 'group',
        source TEXT DEFAULT 'manual',
        payload_json TEXT NOT NULL DEFAULT '{}',
        reason_code TEXT DEFAULT '',
        reason_text TEXT DEFAULT '',
        original_time_iso TEXT NOT NULL,
        scheduled_for_ms INT8 NOT NULL,
        scheduled_for_iso TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        attempts INT4 NOT NULL DEFAULT 0,
        last_error TEXT DEFAULT '',
        vk_post_id TEXT DEFAULT '',
        post_url TEXT DEFAULT '',
        notified_at TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_due ON vk_deferred_jobs (status, scheduled_for_ms)`,
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_user ON vk_deferred_jobs (requester_user_id, status)`,
      `CREATE INDEX IF NOT EXISTS idx_vk_deferred_target ON vk_deferred_jobs (target_owner_id, status, scheduled_for_ms)`
    ];
    for (const ddl of ddls) {
      await pgQuery(ddl);
    }
  })().catch((err) => {
    ensureLimitsPromise = null;
    throw err;
  });
  return ensureLimitsPromise;
}

export async function getUserVkLimitsPolicy(userId: string): Promise<VkLimitsPolicy> {
  const cleanId = String(userId || '').trim();
  if (!cleanId) return { ...DEFAULT_VK_LIMITS_POLICY };
  try {
    const res = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [`vk_limits_user_${cleanId}`]
    );
    const raw = res.rows?.[0]?.setting_value;
    if (!raw) return { ...DEFAULT_VK_LIMITS_POLICY };
    return normalizeVkLimitsPolicy(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_VK_LIMITS_POLICY };
  }
}

export async function saveUserVkLimitsPolicy(
  userId: string,
  patch: Partial<VkLimitsPolicy>
): Promise<VkLimitsPolicy> {
  const cleanId = String(userId || '').trim();
  const current = await getUserVkLimitsPolicy(cleanId);
  const next = normalizeVkLimitsPolicy({ ...current, ...patch });
  await dualWriteLimits(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
    [`vk_limits_user_${cleanId}`, JSON.stringify(next), new Date().toISOString()]
  );
  return next;
}

export async function recordVkUsageEvents(params: {
  tokenOwnerId: string;
  targetOwnerId: string;
  events: VkRateEventType[];
}): Promise<void> {
  if (!params.events.length) return;
  await ensureVkLimitsTables();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  for (const eventType of params.events) {
    const id = `vkr_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;
    await dualWriteLimits(
      `INSERT INTO vk_rate_events (id, token_owner_id, target_owner_id, event_type, created_at_ms, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, String(params.tokenOwnerId), String(params.targetOwnerId), eventType, nowMs, nowIso]
    );
  }
  // Best-effort cleanup of events older than 48 hours
  if (Math.random() < 0.08) {
    await pgQuery(`DELETE FROM vk_rate_events WHERE created_at_ms < $1`, [nowMs - 2 * DAY_MS]).catch(() => null);
  }
}

function findNextWindowSlot(timestamps: number[], windowMs: number, limit: number, incomingCount: number, nowMs: number): number {
  const active = timestamps.filter((t) => t > nowMs - windowMs).sort((a, b) => a - b);
  const needToFree = active.length + Math.max(1, incomingCount) - limit;
  if (needToFree <= 0) return nowMs;
  const idx = Math.min(active.length - 1, needToFree - 1);
  return active[idx] + windowMs + 60_000;
}

export async function evaluateVkPublishBudget(params: {
  tokenOwnerId: string;
  targetOwnerId: string;
  targetType: 'user' | 'group';
  photosCount: number;
  videosCount: number;
  docsCount: number;
  storiesCount?: number;
  policy?: VkLimitsPolicy;
  nowMs?: number;
}): Promise<{ decision: VkBudgetDecision; metrics: VkUsageMetrics }> {
  await ensureVkLimitsTables();
  const nowMs = params.nowMs ?? Date.now();
  const policy = params.policy ?? (await getUserVkLimitsPolicy(params.tokenOwnerId));
  const since24h = nowMs - DAY_MS;

  const [evRes, queuedRes, tokenCooldown] = await Promise.all([
    pgQuery<{ token_owner_id: string; target_owner_id: string; event_type: string; created_at_ms: number }>(
      `SELECT token_owner_id, target_owner_id, event_type, created_at_ms
       FROM vk_rate_events
       WHERE (token_owner_id = $1 OR target_owner_id = $2)
         AND created_at_ms >= $3
       ORDER BY created_at_ms ASC`,
      [String(params.tokenOwnerId), String(params.targetOwnerId), since24h]
    ),
    pgQuery<{ token_owner_id: string; target_owner_id: string; scheduled_for_ms: number; payload_json: string }>(
      `SELECT token_owner_id, target_owner_id, scheduled_for_ms, payload_json
       FROM vk_deferred_jobs
       WHERE (token_owner_id = $1 OR target_owner_id = $2)
         AND status IN ('queued', 'processing')
       ORDER BY scheduled_for_ms ASC`,
      [String(params.tokenOwnerId), String(params.targetOwnerId)]
    ),
    getVkTokenCooldown(params.tokenOwnerId).catch(() => null)
  ]);

  const events = evRes.rows || [];
  const queued = queuedRes.rows || [];

  const targetPostTimes: number[] = [];
  const ownerPostTimes: number[] = [];
  const ownerVideoTimes: number[] = [];
  const ownerPhotoTimes: number[] = [];
  const ownerDocTimes: number[] = [];
  const ownerStoryTimes: number[] = [];

  for (const e of events) {
    const tMs = Number(e.created_at_ms || 0);
    if (!tMs) continue;
    if (e.event_type === 'post') {
      if (String(e.target_owner_id) === String(params.targetOwnerId)) {
        targetPostTimes.push(tMs);
      }
      if (String(e.token_owner_id) === String(params.tokenOwnerId)) {
        ownerPostTimes.push(tMs);
      }
    }
    if (e.event_type === 'video' || e.event_type === 'clip') ownerVideoTimes.push(tMs);
    if (e.event_type === 'photo') ownerPhotoTimes.push(tMs);
    if (e.event_type === 'doc') ownerDocTimes.push(tMs);
    if (e.event_type === 'story') ownerStoryTimes.push(tMs);
  }

  let queuedForTarget = 0;
  let maxQueuedForTargetMs = 0;
  let maxQueuedForOwnerMs = 0;
  for (const q of queued) {
    const qMs = Number(q.scheduled_for_ms || 0);
    if (String(q.target_owner_id) === String(params.targetOwnerId)) {
      queuedForTarget += 1;
      if (qMs > maxQueuedForTargetMs) maxQueuedForTargetMs = qMs;
    }
    if (String(q.token_owner_id) === String(params.tokenOwnerId) && qMs > maxQueuedForOwnerMs) {
      maxQueuedForOwnerMs = qMs;
    }
  }

  const isGroup = params.targetType === 'group';
  const postsPerDay = isGroup ? policy.groupPostsPerDay : policy.userPostsPerDay;
  const postsPerHour = isGroup ? policy.groupPostsPerHour : policy.userPostsPerHour;
  const minPostGapMs = (isGroup ? policy.groupMinPostIntervalMin : policy.userMinPostIntervalMin) * 60_000;
  const tokenPostGapMs = Math.max(15_000, (policy.tokenMinPostIntervalSec || 90) * 1000);

  const postsLastHour = targetPostTimes.filter((t) => t > nowMs - HOUR_MS).length;
  const postsLastDay = targetPostTimes.length;
  const videosLastHour = ownerVideoTimes.filter((t) => t > nowMs - HOUR_MS).length;
  const videosLastDay = ownerVideoTimes.length;
  const photosLastHour = ownerPhotoTimes.filter((t) => t > nowMs - HOUR_MS).length;
  const photosLastDay = ownerPhotoTimes.length;
  const docsLastHour = ownerDocTimes.filter((t) => t > nowMs - HOUR_MS).length;
  const docsLastDay = ownerDocTimes.length;
  const storiesLastHour = ownerStoryTimes.filter((t) => t > nowMs - HOUR_MS).length;
  const storiesLastDay = ownerStoryTimes.length;

  const lastPostAtMs = targetPostTimes.length > 0 ? Math.max(...targetPostTimes) : 0;
  const lastOwnerPostAtMs = ownerPostTimes.length > 0 ? Math.max(...ownerPostTimes) : 0;
  const lastVideoAtMs = ownerVideoTimes.length > 0 ? Math.max(...ownerVideoTimes) : 0;

  let candidateMs = nowMs;
  let reasonCode = '';
  let reasonText = '';

  const bump = (targetMs: number, code: string, text: string) => {
    if (targetMs > candidateMs) {
      candidateMs = targetMs;
      reasonCode = code;
      reasonText = text;
    }
  };

  if (tokenCooldown && tokenCooldown.untilMs > nowMs) {
    bump(
      tokenCooldown.untilMs,
      tokenCooldown.reasonCode || 'vk_token_cooldown',
      tokenCooldown.reasonText || 'Аккаунт ВКонтакте временно на паузе из-за ограничений API.'
    );
  }
  if (lastOwnerPostAtMs > 0 && nowMs - lastOwnerPostAtMs < tokenPostGapMs) {
    bump(
      lastOwnerPostAtMs + tokenPostGapMs,
      'token_post_pacing',
      `Плавная отправка по аккаунту: пауза ${Math.round(tokenPostGapMs / 1000)} сек. между постами в разные группы/личку.`
    );
  }
  if (lastPostAtMs > 0 && nowMs - lastPostAtMs < minPostGapMs) {
    const minLabel = isGroup ? policy.groupMinPostIntervalMin : policy.userMinPostIntervalMin;
    bump(
      lastPostAtMs + minPostGapMs,
      'min_post_interval',
      `Защита от спама: минимальная пауза между постами ${minLabel} мин.`
    );
  }
  if (postsLastHour + 1 > postsPerHour) {
    bump(
      findNextWindowSlot(targetPostTimes, HOUR_MS, postsPerHour, 1, nowMs),
      'hourly_post_limit',
      `Достигнут часовой лимит постов (${postsLastHour}/${postsPerHour} за час).`
    );
  }
  if (postsLastDay + 1 > postsPerDay) {
    bump(
      findNextWindowSlot(targetPostTimes, DAY_MS, postsPerDay, 1, nowMs),
      'daily_post_limit',
      `Достигнут суточный лимит постов (${postsLastDay}/${postsPerDay} за 24 часа).`
    );
  }

  if (params.videosCount > 0) {
    if (lastVideoAtMs > 0 && nowMs - lastVideoAtMs < policy.minVideoIntervalMin * 60_000) {
      bump(
        lastVideoAtMs + policy.minVideoIntervalMin * 60_000,
        'min_video_interval',
        `Пауза между загрузками видео ВК (${policy.minVideoIntervalMin} мин.).`
      );
    }
    if (videosLastHour + params.videosCount > policy.videosPerHour) {
      bump(
        findNextWindowSlot(ownerVideoTimes, HOUR_MS, policy.videosPerHour, params.videosCount, nowMs),
        'hourly_video_limit',
        `Достигнут часовой лимит видео ВК (${videosLastHour}/${policy.videosPerHour} за час).`
      );
    }
    if (videosLastDay + params.videosCount > policy.videosPerDay) {
      bump(
        findNextWindowSlot(ownerVideoTimes, DAY_MS, policy.videosPerDay, params.videosCount, nowMs),
        'daily_video_limit',
        `Достигнут суточный лимит видео ВК (${videosLastDay}/${policy.videosPerDay} за 24 часа).`
      );
    }
  }

  if (params.photosCount > 0) {
    if (photosLastHour + params.photosCount > policy.photosPerHour) {
      bump(
        findNextWindowSlot(ownerPhotoTimes, HOUR_MS, policy.photosPerHour, params.photosCount, nowMs),
        'hourly_photo_limit',
        `Достигнут часовой лимит фото ВК (${photosLastHour}/${policy.photosPerHour} за час).`
      );
    }
    if (photosLastDay + params.photosCount > policy.photosPerDay) {
      bump(
        findNextWindowSlot(ownerPhotoTimes, DAY_MS, policy.photosPerDay, params.photosCount, nowMs),
        'daily_photo_limit',
        `Достигнут суточный лимит фото ВК (${photosLastDay}/${policy.photosPerDay} за 24 часа).`
      );
    }
  }

  if (params.docsCount > 0) {
    if (docsLastHour + params.docsCount > policy.docsPerHour) {
      bump(
        findNextWindowSlot(ownerDocTimes, HOUR_MS, policy.docsPerHour, params.docsCount, nowMs),
        'hourly_doc_limit',
        `Достигнут часовой лимит документов ВК (${docsLastHour}/${policy.docsPerHour} за час).`
      );
    }
    if (docsLastDay + params.docsCount > policy.docsPerDay) {
      bump(
        findNextWindowSlot(ownerDocTimes, DAY_MS, policy.docsPerDay, params.docsCount, nowMs),
        'daily_doc_limit',
        `Достигнут суточный лимит документов ВК (${docsLastDay}/${policy.docsPerDay} за 24 часа).`
      );
    }
  }

  const storiesIncoming = Number(params.storiesCount || 0);
  if (storiesIncoming > 0) {
    const storiesPerHour = policy.storiesPerHour || 5;
    const storiesPerDay = policy.storiesPerDay || 15;
    if (storiesLastHour + storiesIncoming > storiesPerHour) {
      bump(
        findNextWindowSlot(ownerStoryTimes, HOUR_MS, storiesPerHour, storiesIncoming, nowMs),
        'hourly_story_limit',
        `Достигнут часовой лимит историй ВК (${storiesLastHour}/${storiesPerHour} за час).`
      );
    }
    if (storiesLastDay + storiesIncoming > storiesPerDay) {
      bump(
        findNextWindowSlot(ownerStoryTimes, DAY_MS, storiesPerDay, storiesIncoming, nowMs),
        'daily_story_limit',
        `Достигнут суточный лимит историй ВК (${storiesLastDay}/${storiesPerDay} за 24 часа).`
      );
    }
  }

  const allowed = !reasonCode;
  // Space deferred jobs after any already queued job on this wall AND after this token's last queued slot!
  if (!allowed && maxQueuedForTargetMs > 0 && candidateMs <= maxQueuedForTargetMs + minPostGapMs) {
    candidateMs = maxQueuedForTargetMs + minPostGapMs;
  }
  if (!allowed && maxQueuedForOwnerMs > 0 && candidateMs <= maxQueuedForOwnerMs + tokenPostGapMs) {
    candidateMs = maxQueuedForOwnerMs + tokenPostGapMs;
  }

  const scheduledForIso = new Date(candidateMs).toISOString();
  const metrics: VkUsageMetrics = {
    postsLastHour,
    postsLastDay,
    videosLastHour,
    videosLastDay,
    photosLastHour,
    photosLastDay,
    docsLastHour,
    docsLastDay,
    storiesLastHour,
    storiesLastDay,
    queuedJobsForTarget: queuedForTarget,
    lastPostAtMs,
    nextPostSlotMs: candidateMs,
    isLimitedNow: !allowed,
    limitNote: allowed ? '' : `${reasonText} Следующее окно: ${formatMskDateTime(candidateMs)}.`
  };

  return {
    decision: {
      allowed,
      reasonCode,
      reasonText,
      scheduledForMs: candidateMs,
      scheduledForIso
    },
    metrics
  };
}

export async function enqueueVkDeferredJob(params: {
  requesterUserId: string;
  tokenOwnerId: string;
  targetId: string;
  targetOwnerId: string;
  targetName: string;
  targetType: 'user' | 'group';
  source: VkPublishSource;
  payload: VkDeferredJobPayload;
  reasonCode: string;
  reasonText: string;
  scheduledForMs: number;
}): Promise<VkDeferredJobRow> {
  await ensureVkLimitsTables();
  const nowIso = new Date().toISOString();
  const id = `vkdf_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const scheduledForIso = new Date(params.scheduledForMs).toISOString();
  const payloadJson = JSON.stringify(params.payload || {});

  await dualWriteLimits(
    `INSERT INTO vk_deferred_jobs (
       id, requester_user_id, token_owner_id, target_id, target_owner_id, target_name, target_type,
       source, payload_json, reason_code, reason_text, original_time_iso,
       scheduled_for_ms, scheduled_for_iso, status, attempts, last_error,
       vk_post_id, post_url, notified_at, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'queued',0,'','','',$15,$16,$17)`,
    [
      id,
      String(params.requesterUserId),
      String(params.tokenOwnerId),
      String(params.targetId),
      String(params.targetOwnerId),
      String(params.targetName || ''),
      params.targetType === 'user' ? 'user' : 'group',
      params.source || 'manual',
      payloadJson,
      String(params.reasonCode || ''),
      String(params.reasonText || ''),
      nowIso,
      Math.floor(params.scheduledForMs),
      scheduledForIso,
      nowIso,
      nowIso,
      nowIso
    ]
  );

  return {
    id,
    requester_user_id: String(params.requesterUserId),
    token_owner_id: String(params.tokenOwnerId),
    target_id: String(params.targetId),
    target_owner_id: String(params.targetOwnerId),
    target_name: String(params.targetName || ''),
    target_type: params.targetType === 'user' ? 'user' : 'group',
    source: params.source || 'manual',
    payload_json: payloadJson,
    reason_code: String(params.reasonCode || ''),
    reason_text: String(params.reasonText || ''),
    original_time_iso: nowIso,
    scheduled_for_ms: Math.floor(params.scheduledForMs),
    scheduled_for_iso: scheduledForIso,
    status: 'queued',
    attempts: 0,
    last_error: '',
    vk_post_id: '',
    post_url: '',
    notified_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso
  };
}

export async function listVkDeferredJobsForUsers(userIds: string[]): Promise<VkDeferredJobRow[]> {
  await ensureVkLimitsTables();
  const cleanIds = Array.from(new Set(userIds.map((u) => String(u || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return [];
  const ph1 = cleanIds.map((_, i) => `$${i + 1}`).join(',');
  const ph2 = cleanIds.map((_, i) => `$${i + 1 + cleanIds.length}`).join(',');
  const res = await pgQuery<VkDeferredJobRow>(
    `SELECT * FROM vk_deferred_jobs
     WHERE requester_user_id IN (${ph1}) OR token_owner_id IN (${ph2})
     ORDER BY CASE WHEN status = 'queued' THEN 0 WHEN status = 'processing' THEN 1 ELSE 2 END,
              scheduled_for_ms ASC
     LIMIT 100`,
    [...cleanIds, ...cleanIds]
  );
  return res.rows || [];
}

export async function updateVkDeferredJobStatus(
  id: string,
  patch: {
    status: VkDeferredJobRow['status'];
    scheduledForMs?: number;
    reasonCode?: string;
    reasonText?: string;
    attempts?: number;
    lastError?: string;
    vkPostId?: string;
    postUrl?: string;
  }
): Promise<void> {
  await ensureVkLimitsTables();
  const nowIso = new Date().toISOString();
  const nextMs = patch.scheduledForMs !== undefined ? Math.floor(patch.scheduledForMs) : null;
  const nextIso = nextMs !== null ? new Date(nextMs).toISOString() : null;
  await dualWriteLimits(
    `UPDATE vk_deferred_jobs
     SET status = $2,
         scheduled_for_ms = COALESCE($3, scheduled_for_ms),
         scheduled_for_iso = COALESCE($4, scheduled_for_iso),
         reason_code = COALESCE($5, reason_code),
         reason_text = COALESCE($6, reason_text),
         attempts = COALESCE($7, attempts),
         last_error = COALESCE($8, last_error),
         vk_post_id = COALESCE($9, vk_post_id),
         post_url = COALESCE($10, post_url),
         updated_at = $11
     WHERE id = $1`,
    [
      id,
      patch.status,
      nextMs,
      nextIso,
      patch.reasonCode ?? null,
      patch.reasonText ?? null,
      patch.attempts ?? null,
      patch.lastError ?? null,
      patch.vkPostId ?? null,
      patch.postUrl ?? null,
      nowIso
    ]
  );
}
