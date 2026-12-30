import { getPgDB, normalizeUserId, pgQuery, savePgDB } from '../db/postgres';
import { formatMskDateTime } from '../vk/limits/vkLimitsConfig';
import {
  ensureOkTables,
  getOkTargetByIdInScope,
  getValidOkAuthForOwner,
  listOkTargetsInTeamScope
} from './okDb';
import { publishToOkMediatopic } from './okApi';

export interface OkLimitsPolicy {
  groupPostsPerDay: number;
  groupPostsPerHour: number;
  groupMinPostIntervalMin: number;
  userPostsPerDay: number;
  userPostsPerHour: number;
  userMinPostIntervalMin: number;
  videosPerDay: number;
  videosPerHour: number;
  photosPerDay: number;
  photosPerHour: number;
  multiTargetStaggerMin: number;
  multiTargetJitterSec: number;
}

export const DEFAULT_OK_LIMITS_POLICY: OkLimitsPolicy = {
  groupPostsPerDay: 30,
  groupPostsPerHour: 5,
  groupMinPostIntervalMin: 12,
  userPostsPerDay: 15,
  userPostsPerHour: 3,
  userMinPostIntervalMin: 15,
  videosPerDay: 8,
  videosPerHour: 2,
  photosPerDay: 200,
  photosPerHour: 60,
  multiTargetStaggerMin: 2,
  multiTargetJitterSec: 60
};

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeOkLimitsPolicy(raw?: Partial<OkLimitsPolicy> | null): OkLimitsPolicy {
  const b = DEFAULT_OK_LIMITS_POLICY;
  if (!raw || typeof raw !== 'object') return { ...b };
  return {
    groupPostsPerDay: clampInt(raw.groupPostsPerDay, b.groupPostsPerDay, 1, 100),
    groupPostsPerHour: clampInt(raw.groupPostsPerHour, b.groupPostsPerHour, 1, 25),
    groupMinPostIntervalMin: clampInt(raw.groupMinPostIntervalMin, b.groupMinPostIntervalMin, 1, 240),
    userPostsPerDay: clampInt(raw.userPostsPerDay, b.userPostsPerDay, 1, 50),
    userPostsPerHour: clampInt(raw.userPostsPerHour, b.userPostsPerHour, 1, 15),
    userMinPostIntervalMin: clampInt(raw.userMinPostIntervalMin, b.userMinPostIntervalMin, 2, 240),
    videosPerDay: clampInt(raw.videosPerDay, b.videosPerDay, 1, 40),
    videosPerHour: clampInt(raw.videosPerHour, b.videosPerHour, 1, 15),
    photosPerDay: clampInt(raw.photosPerDay, b.photosPerDay, 5, 500),
    photosPerHour: clampInt(raw.photosPerHour, b.photosPerHour, 1, 150),
    multiTargetStaggerMin: clampInt(raw.multiTargetStaggerMin, b.multiTargetStaggerMin, 1, 60),
    multiTargetJitterSec: clampInt(raw.multiTargetJitterSec, b.multiTargetJitterSec, 0, 300)
  };
}

export async function getOkLimitsPolicy(rawUserId: string): Promise<OkLimitsPolicy> {
  const userId = normalizeUserId(rawUserId);
  if (!userId) return { ...DEFAULT_OK_LIMITS_POLICY };
  await ensureOkTables();
  try {
    const res = await pgQuery<{ policy_json: string }>(
      `SELECT policy_json FROM ok_limits_policy WHERE user_id = $1 LIMIT 1`,
      [userId],
      { safeMode: true, retries: 1 }
    );
    if (res.rows?.[0]?.policy_json) {
      return normalizeOkLimitsPolicy(JSON.parse(res.rows[0].policy_json));
    }
  } catch {}
  return { ...DEFAULT_OK_LIMITS_POLICY };
}

export async function saveOkLimitsPolicy(rawUserId: string, patch: Partial<OkLimitsPolicy>): Promise<OkLimitsPolicy> {
  const userId = normalizeUserId(rawUserId);
  await ensureOkTables();
  const normalized = normalizeOkLimitsPolicy(patch);
  const nowIso = new Date().toISOString();
  const json = JSON.stringify(normalized);
  await pgQuery(
    `INSERT INTO ok_limits_policy (user_id, policy_json, updated_at)
     VALUES ($1,$2,$3)
     ON CONFLICT (user_id) DO UPDATE SET policy_json = EXCLUDED.policy_json, updated_at = EXCLUDED.updated_at`,
    [userId, json, nowIso],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.runLocal(
    `INSERT OR REPLACE INTO ok_limits_policy (user_id, policy_json, updated_at) VALUES (?,?,?)`,
    [userId, json, nowIso]
  );
  savePgDB();
  return normalized;
}

export async function recordOkRateEvent(params: {
  userId: string;
  targetId: string;
  eventType: 'post' | 'photo' | 'video' | 'story';
  count?: number;
}): Promise<void> {
  const cnt = Math.max(1, Number(params.count || 1));
  await ensureOkTables();
  const id = `oke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const nowMs = Date.now();
  await pgQuery(
    `INSERT INTO ok_rate_events (id, user_id, target_id, event_type, count, created_ms)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
    [id, normalizeUserId(params.userId), params.targetId, params.eventType, cnt, nowMs],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
}

export interface OkTargetUsageCheck {
  allowed: boolean;
  reasonText: string;
  nextSlotMs: number;
  usage: {
    postsLastHour: number;
    postsLastDay: number;
    photosLastHour: number;
    photosLastDay: number;
    videosLastHour: number;
    videosLastDay: number;
    queuedJobs: number;
  };
}

export async function checkOkTargetLimits(params: {
  ownerUserId: string;
  targetId: string;
  targetType: 'user' | 'group';
  photosCount?: number;
  videosCount?: number;
}): Promise<OkTargetUsageCheck> {
  await ensureOkTables();
  const policy = await getOkLimitsPolicy(params.ownerUserId);
  const now = Date.now();
  const hourAgo = now - 60 * 60 * 1000;
  const dayAgo = now - 24 * 60 * 60 * 1000;

  const evRes = await pgQuery<{ event_type: string; count: number; created_ms: number }>(
    `SELECT event_type, count, created_ms FROM ok_rate_events
     WHERE target_id = $1 AND created_ms >= $2 ORDER BY created_ms DESC LIMIT 500`,
    [params.targetId, dayAgo],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as Array<{ event_type: string; count: number; created_ms: number }> }));

  const qRes = await pgQuery<{ id: string }>(
    `SELECT id FROM ok_deferred_jobs WHERE target_id = $1 AND status = 'queued' LIMIT 100`,
    [params.targetId],
    { safeMode: true, retries: 1 }
  ).catch(() => ({ rows: [] as Array<{ id: string }> }));

  let postsLastHour = 0;
  let postsLastDay = 0;
  let photosLastHour = 0;
  let photosLastDay = 0;
  let videosLastHour = 0;
  let videosLastDay = 0;
  let lastPostMs = 0;

  for (const r of evRes.rows || []) {
    const c = Number(r.count || 1);
    const ts = Number(r.created_ms || 0);
    if (r.event_type === 'post') {
      postsLastDay += c;
      if (ts >= hourAgo) postsLastHour += c;
      if (ts > lastPostMs) lastPostMs = ts;
    } else if (r.event_type === 'photo') {
      photosLastDay += c;
      if (ts >= hourAgo) photosLastHour += c;
    } else if (r.event_type === 'video') {
      videosLastDay += c;
      if (ts >= hourAgo) videosLastHour += c;
    }
  }

  const maxDay = params.targetType === 'group' ? policy.groupPostsPerDay : policy.userPostsPerDay;
  const maxHour = params.targetType === 'group' ? policy.groupPostsPerHour : policy.userPostsPerHour;
  const minIntervalMs =
    (params.targetType === 'group' ? policy.groupMinPostIntervalMin : policy.userMinPostIntervalMin) * 60_000;

  const usage = {
    postsLastHour,
    postsLastDay,
    photosLastHour,
    photosLastDay,
    videosLastHour,
    videosLastDay,
    queuedJobs: (qRes.rows || []).length
  };

  if (postsLastDay >= maxDay) {
    return {
      allowed: false,
      reasonText: `Достигнут суточный лимит постов (${postsLastDay}/${maxDay})`,
      nextSlotMs: now + 60 * 60_000,
      usage
    };
  }
  if (postsLastHour >= maxHour) {
    return {
      allowed: false,
      reasonText: `Достигнут часовой лимит постов (${postsLastHour}/${maxHour})`,
      nextSlotMs: now + 20 * 60_000,
      usage
    };
  }
  if (lastPostMs > 0 && now - lastPostMs < minIntervalMs) {
    const waitMs = minIntervalMs - (now - lastPostMs);
    return {
      allowed: false,
      reasonText: `Пауза между постами (осталось ~${Math.ceil(waitMs / 60_000)} мин.)`,
      nextSlotMs: lastPostMs + minIntervalMs,
      usage
    };
  }
  if ((params.videosCount || 0) > 0 && videosLastDay >= policy.videosPerDay) {
    return {
      allowed: false,
      reasonText: `Достигнут суточный лимит видео (${videosLastDay}/${policy.videosPerDay})`,
      nextSlotMs: now + 2 * 60 * 60_000,
      usage
    };
  }
  if ((params.photosCount || 0) > 0 && photosLastHour >= policy.photosPerHour) {
    return {
      allowed: false,
      reasonText: `Достигнут часовой лимит фото (${photosLastHour}/${policy.photosPerHour})`,
      nextSlotMs: now + 15 * 60_000,
      usage
    };
  }

  return { allowed: true, reasonText: '', nextSlotMs: now, usage };
}

export async function enqueueOkDeferredJob(params: {
  userId: string;
  targetId: string;
  targetName: string;
  targetType: 'user' | 'group';
  source: string;
  payload: { text: string; linkUrl?: string; mediaUrls?: string[]; videoTitle?: string };
  reasonText: string;
  scheduledForMs: number;
}): Promise<any> {
  await ensureOkTables();
  const id = `okj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const row = {
    id,
    user_id: normalizeUserId(params.userId),
    target_id: params.targetId,
    target_name: params.targetName,
    target_type: params.targetType,
    source: params.source,
    payload_json: JSON.stringify(params.payload || {}),
    reason_text: params.reasonText.slice(0, 300),
    scheduled_for_ms: params.scheduledForMs,
    status: 'queued',
    last_error: '',
    post_url: '',
    created_at: nowIso,
    updated_at: nowIso
  };
  await pgQuery(
    `INSERT INTO ok_deferred_jobs (
      id, user_id, target_id, target_name, target_type, source, payload_json, reason_text,
      scheduled_for_ms, status, last_error, post_url, created_at, updated_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (id) DO NOTHING`,
    [
      row.id, row.user_id, row.target_id, row.target_name, row.target_type, row.source,
      row.payload_json, row.reason_text, row.scheduled_for_ms, row.status, row.last_error,
      row.post_url, row.created_at, row.updated_at
    ],
    { safeMode: false, retries: 2 }
  );
  return row;
}

export async function getOkLimitsDashboard(rawUserId: string) {
  const userId = normalizeUserId(rawUserId);
  await ensureOkTables();
  const policy = await getOkLimitsPolicy(userId);
  const { targets, memberIds } = await listOkTargetsInTeamScope(userId);

  const targetStatuses = await Promise.all(
    targets.map(async (t) => {
      const check = await checkOkTargetLimits({
        ownerUserId: t.ownerUserId,
        targetId: t.id,
        targetType: t.targetType
      });
      return {
        targetId: t.id,
        targetName: t.name,
        targetType: t.targetType,
        groupId: t.groupId,
        isOwn: t.isOwn,
        ownerName: t.ownerName,
        limits: {
          postsPerDay: t.targetType === 'group' ? policy.groupPostsPerDay : policy.userPostsPerDay,
          postsPerHour: t.targetType === 'group' ? policy.groupPostsPerHour : policy.userPostsPerHour,
          photosPerDay: policy.photosPerDay,
          photosPerHour: policy.photosPerHour,
          videosPerDay: policy.videosPerDay,
          videosPerHour: policy.videosPerHour
        },
        usage: check.usage,
        isLimitedNow: !check.allowed,
        limitNote: check.reasonText,
        nextPostSlotLabel: formatMskDateTime(check.nextSlotMs)
      };
    })
  );

  let jobs: any[] = [];
  if (memberIds.length > 0) {
    const placeholders = memberIds.map((_, i) => `$${i + 1}`).join(',');
    const jRes = await pgQuery<any>(
      `SELECT * FROM ok_deferred_jobs WHERE user_id IN (${placeholders}) ORDER BY created_at DESC LIMIT 60`,
      memberIds,
      { safeMode: true, retries: 1 }
    ).catch(() => ({ rows: [] as any[] }));
    jobs = (jRes.rows || []).map((j: any) => {
      let parsed: any = {};
      try { parsed = JSON.parse(String(j.payload_json || '{}')); } catch {}
      const media = Array.isArray(parsed.mediaUrls) ? parsed.mediaUrls : [];
      return {
        id: String(j.id),
        targetId: String(j.target_id),
        targetName: String(j.target_name || 'OK.ru'),
        targetType: j.target_type === 'group' ? 'group' : 'user',
        source: String(j.source || 'manual'),
        textPreview: String(parsed.text || '').slice(0, 140),
        mediaCount: media.length,
        reasonText: String(j.reason_text || ''),
        scheduledForLabel: formatMskDateTime(Number(j.scheduled_for_ms || Date.now())),
        status: String(j.status || 'queued'),
        lastError: String(j.last_error || ''),
        postUrl: String(j.post_url || '')
      };
    });
  }

  return { policy, targets: targetStatuses, jobs };
}

export async function runOkDeferredJobById(jobId: string, rawUserId: string): Promise<{ ok: boolean; error?: string; postUrl?: string }> {
  await ensureOkTables();
  const res = await pgQuery<any>(`SELECT * FROM ok_deferred_jobs WHERE id = $1 LIMIT 1`, [jobId], { safeMode: true, retries: 1 });
  const job = res.rows?.[0];
  if (!job) return { ok: false, error: 'Задача не найдена' };
  const target = await getOkTargetByIdInScope(rawUserId, String(job.target_id));
  if (!target) return { ok: false, error: 'Нет доступа к цели задачи' };

  const authRes = await getValidOkAuthForOwner(target.user_id);
  if (!authRes.ok || !authRes.auth) {
    return { ok: false, error: authRes.error || 'Нет активного токена OK.ru' };
  }
  let payload: any = {};
  try { payload = JSON.parse(String(job.payload_json || '{}')); } catch {}

  const pub = await publishToOkMediatopic({
    auth: authRes.auth,
    groupId: target.group_id,
    okUserId: authRes.okUserId || target.ok_user_id,
    text: String(payload.text || ''),
    linkUrl: String(payload.linkUrl || ''),
    mediaUrls: Array.isArray(payload.mediaUrls) ? payload.mediaUrls : [],
    videoTitle: String(payload.videoTitle || '')
  });

  const nowIso = new Date().toISOString();
  if (pub.ok) {
    await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'post', count: 1 });
    if (pub.uploadedPhotos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'photo', count: pub.uploadedPhotos });
    if (pub.uploadedVideos > 0) await recordOkRateEvent({ userId: target.user_id, targetId: target.id, eventType: 'video', count: pub.uploadedVideos });
    await pgQuery(
      `UPDATE ok_deferred_jobs SET status = 'done', post_url = $1, last_error = '', updated_at = $2 WHERE id = $3`,
      [pub.postUrl || '', nowIso, jobId],
      { safeMode: false, retries: 1 }
    ).catch(() => null);
    return { ok: true, postUrl: pub.postUrl };
  }
  await pgQuery(
    `UPDATE ok_deferred_jobs SET status = 'failed', last_error = $1, updated_at = $2 WHERE id = $3`,
    [String(pub.error || 'Ошибка публикации').slice(0, 400), nowIso, jobId],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
  return { ok: false, error: pub.error };
}

export async function processDueOkDeferredJobs(): Promise<number> {
  await ensureOkTables();
  const now = Date.now();
  const res = await pgQuery<any>(
    `SELECT id, user_id FROM ok_deferred_jobs WHERE status = 'queued' AND scheduled_for_ms <= $1 ORDER BY scheduled_for_ms ASC LIMIT 10`,
    [now],
    { safeMode: true, retries: 0 }
  ).catch(() => ({ rows: [] as any[] }));
  let processed = 0;
  for (const j of res.rows || []) {
    await runOkDeferredJobById(String(j.id), String(j.user_id)).catch(() => null);
    processed += 1;
  }
  return processed;
}
