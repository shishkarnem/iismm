import crypto from 'crypto';
import { pgQuery, savePgDB } from '../../db/postgres';
import { ensureParserSchema } from '../parserSchema';

export interface ExistingSyncedPostRow {
  dedupKey: string;
  rawHash: string;
  savedPostId: string;
  articleSlug: string;
  postUrl: string;
  status: string;
}

const inFlightPostGroups = new Map<string, Promise<any>>();
const STALE_RESERVATION_MS = 45_000;

/**
 * Coalesces concurrent processing of the exact same post/album (syncKey + edit/new)
 * in-memory so duplicate webhooks or overlapping polling ticks share one promise.
 */
export async function runWithInFlightPostDeduplication<T>(
  syncKey: string,
  isEdit: boolean,
  fn: () => Promise<T>
): Promise<{ coalesced: boolean; result: T }> {
  const mapKey = `${syncKey}:${isEdit ? 'edit' : 'new'}`;
  const active = inFlightPostGroups.get(mapKey);
  if (active) {
    const result = await active;
    return { coalesced: true, result };
  }

  const p = (async () => {
    try {
      return await fn();
    } finally {
      inFlightPostGroups.delete(mapKey);
    }
  })();
  inFlightPostGroups.set(mapKey, p);
  const result = await p;
  return { coalesced: false, result };
}

/**
 * Recursively collects file_unique_id from rich_message.blocks & nested subblocks
 * so raw_hash accurately reflects rich media changes.
 */
export function collectRichMessageFileUniqueIds(blocks: any[]): string[] {
  const ids: string[] = [];
  if (!Array.isArray(blocks)) return ids;

  const walk = (arr: any[]) => {
    for (const b of arr) {
      if (!b || typeof b !== 'object') continue;
      if (Array.isArray(b.photo) && b.photo.length > 0) {
        const last = b.photo[b.photo.length - 1];
        if (last?.file_unique_id) ids.push(String(last.file_unique_id));
        else if (last?.file_id) ids.push(String(last.file_id));
      }
      for (const field of ['video', 'animation', 'document', 'audio', 'voice_note']) {
        const m = b[field];
        if (m?.file_unique_id) ids.push(String(m.file_unique_id));
        else if (m?.file_id) ids.push(String(m.file_id));
      }
      if (Array.isArray(b.blocks)) walk(b.blocks);
      if (Array.isArray(b.items)) {
        for (const it of b.items) {
          if (Array.isArray(it?.blocks)) walk(it.blocks);
        }
      }
    }
  };
  walk(blocks);
  return ids;
}

export function computeParsedRawHash(messages: any[]): string {
  const sorted = [...(Array.isArray(messages) ? messages : [])].sort(
    (a, b) => Number(a?.message_id || 0) - Number(b?.message_id || 0)
  );
  const msgIds = sorted.map((m) => String(m?.message_id || ''));
  const mediaIds: string[] = [];

  let bestText = '';
  let bestEntities: any[] = [];
  let bestRich: any = null;
  let bestChecklist: any = null;
  let bestMarkup: any = null;

  for (const m of sorted) {
    const raw = String(m?.text ?? m?.caption ?? '');
    if (raw.length > bestText.length) {
      bestText = raw;
      bestEntities = m?.entities || m?.caption_entities || [];
    }
    if (!bestRich && Array.isArray(m?.rich_message?.blocks) && m.rich_message.blocks.length > 0) {
      bestRich = m.rich_message;
    }
    if (!bestChecklist && Array.isArray(m?.checklist?.tasks) && m.checklist.tasks.length > 0) {
      bestChecklist = m.checklist;
    }
    if (!bestMarkup && m?.reply_markup?.inline_keyboard) {
      bestMarkup = m.reply_markup;
    }
    if (Array.isArray(m?.photo) && m.photo.length > 0) {
      const largest = m.photo[m.photo.length - 1];
      if (largest?.file_unique_id) mediaIds.push(String(largest.file_unique_id));
    }
    for (const k of ['video', 'animation', 'document', 'audio', 'voice', 'video_note']) {
      if (m?.[k]?.file_unique_id) mediaIds.push(String(m[k].file_unique_id));
    }
    if (Array.isArray(m?.rich_message?.blocks)) {
      mediaIds.push(...collectRichMessageFileUniqueIds(m.rich_message.blocks));
    }
  }

  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify({
        text: bestText,
        entities: bestEntities,
        richMessage: bestRich,
        checklist: bestChecklist,
        markup: bestMarkup,
        msgIds,
        mediaIds
      })
    )
    .digest('hex');
}

export async function findExistingSyncedPost(
  dedupKey: string,
  postUrl?: string
): Promise<ExistingSyncedPostRow | null> {
  await ensureParserSchema();
  try {
    const res = await pgQuery<any>(
      `SELECT dedup_key, raw_hash, saved_post_id, article_slug, post_url, status
       FROM parser_seen_posts
       WHERE dedup_key = $1
       LIMIT 1`,
      [dedupKey],
      { safeMode: true, retries: 1 }
    );
    const row = res.rows?.[0];
    if (row) {
      return {
        dedupKey: String(row.dedup_key || dedupKey),
        rawHash: String(row.raw_hash || ''),
        savedPostId: String(row.saved_post_id || ''),
        articleSlug: String(row.article_slug || ''),
        postUrl: String(row.post_url || ''),
        status: String(row.status || '')
      };
    }
  } catch {}

  if (postUrl) {
    try {
      const urlLike = `%${postUrl}%`;
      const blogRes = await pgQuery<any>(
        `SELECT id, slug FROM blog_posts WHERE source_url = $1 OR content LIKE $2 LIMIT 1`,
        [postUrl, urlLike],
        { safeMode: true, retries: 1 }
      );
      if (blogRes.rows?.[0]?.id) {
        return {
          dedupKey,
          rawHash: '',
          savedPostId: String(blogRes.rows[0].id),
          articleSlug: String(blogRes.rows[0].slug || ''),
          postUrl,
          status: 'processed'
        };
      }
    } catch {}
  }
  return null;
}

/**
 * Atomic post lock (`RESERVED:<nonce>`):
 * 1) Inserts row cleanly with ON CONFLICT DO NOTHING.
 * 2) If row exists with stale RESERVED:<nonce> older than 45s, takes over lock atomically.
 * 3) Caller MUST finalize or call releasePostReservation in finally.
 */
export async function claimAtomicPostReservation(params: {
  dedupKey: string;
  chatKey: string;
  messageId: string;
  mediaGroupId: string;
  rawHash: string;
  channelUsername?: string;
  channelTitle?: string;
  postUrl?: string;
  isEdit?: boolean;
}): Promise<{
  acquired: boolean;
  reservationToken: string;
  alreadySynced?: ExistingSyncedPostRow | null;
  editTarget?: ExistingSyncedPostRow | null;
}> {
  await ensureParserSchema();
  const nonce = `RESERVED:${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // First try atomic insert
  try {
    const ins = await pgQuery<{ dedup_key: string }>(
      `INSERT INTO parser_seen_posts (
         dedup_key, chat_key, message_id, media_group_id, content_hash, raw_hash,
         saved_post_id, channel_username, channel_title, post_url, status, created_at_ms, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'reserved', $11, $12, $12)
       ON CONFLICT (dedup_key) DO NOTHING
       RETURNING dedup_key`,
      [
        params.dedupKey,
        params.chatKey,
        params.messageId,
        params.mediaGroupId || '',
        params.rawHash,
        params.rawHash,
        nonce,
        params.channelUsername || '',
        params.channelTitle || '',
        params.postUrl || '',
        nowMs,
        nowIso
      ],
      { safeMode: false, retries: 1 }
    );
    if ((ins.rows || []).length > 0) {
      return { acquired: true, reservationToken: nonce };
    }
  } catch {}

  const existing = await findExistingSyncedPost(params.dedupKey, params.postUrl);

  // If row is currently held by a stale reservation older than 45 seconds, take it over
  const staleThresholdMs = nowMs - STALE_RESERVATION_MS;
  try {
    const takeover = await pgQuery<{ dedup_key: string }>(
      `UPDATE parser_seen_posts
       SET saved_post_id = $1,
           raw_hash = $2,
           status = 'reserved',
           created_at_ms = $3,
           updated_at = $4
       WHERE dedup_key = $5
         AND saved_post_id LIKE 'RESERVED:%'
         AND created_at_ms < $6
       RETURNING dedup_key`,
      [nonce, params.rawHash, nowMs, nowIso, params.dedupKey, staleThresholdMs],
      { safeMode: false, retries: 1 }
    );
    if ((takeover.rows || []).length > 0) {
      return { acquired: true, reservationToken: nonce };
    }
  } catch {}

  // Already reserved by an active worker -> back off
  if (existing && existing.savedPostId.startsWith('RESERVED:')) {
    return { acquired: false, reservationToken: '', alreadySynced: existing };
  }

  // Exact same raw_hash & already synced -> skip duplicate
  if (existing && existing.rawHash && existing.rawHash === params.rawHash && existing.savedPostId) {
    return { acquired: false, reservationToken: '', alreadySynced: existing };
  }

  // Hash changed (edit_channel_post or updated post payload) -> allow controlled update
  if (existing && existing.savedPostId && (params.isEdit || existing.rawHash !== params.rawHash)) {
    return {
      acquired: true,
      reservationToken: existing.savedPostId,
      editTarget: existing
    };
  }

  return { acquired: false, reservationToken: '', alreadySynced: existing };
}

export async function finalizePostReservation(params: {
  dedupKey: string;
  reservationToken: string;
  savedPostId: string;
  articleSlug?: string;
  rawHash?: string;
  status?: 'processed' | 'skipped_own' | 'skipped_dup' | 'skipped_empty';
}): Promise<void> {
  await ensureParserSchema();
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_seen_posts
     SET saved_post_id = $1,
         article_slug = CASE WHEN $2 <> '' THEN $2 ELSE article_slug END,
         raw_hash = CASE WHEN $3 <> '' THEN $3 ELSE raw_hash END,
         status = $4,
         updated_at = $5
     WHERE dedup_key = $6 AND (saved_post_id = $7 OR saved_post_id = '' OR saved_post_id LIKE 'RESERVED:%')`,
    [
      params.savedPostId,
      params.articleSlug || '',
      params.rawHash || '',
      params.status || 'processed',
      nowIso,
      params.dedupKey,
      params.reservationToken
    ],
    { safeMode: false, retries: 1 }
  ).catch(() => null);
  savePgDB();
}

export async function releasePostReservation(dedupKey: string, reservationToken: string): Promise<void> {
  if (!dedupKey || !reservationToken || !reservationToken.startsWith('RESERVED:')) return;
  await pgQuery(
    `DELETE FROM parser_seen_posts WHERE dedup_key = $1 AND saved_post_id = $2`,
    [dedupKey, reservationToken],
    { safeMode: true, retries: 1 }
  ).catch(() => null);
}

/**
 * Extracts preserved tg-video / tg-gallery fenced blocks from existing article content
 * during text-only edits so media is never re-downloaded or lost.
 */
export function extractPreservedMediaBlocksFromContent(content: string): string[] {
  const blocks: string[] = [];
  const text = String(content || '');
  const regex = /```(tg-video|tg-gallery)\n[\s\S]*?```/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    blocks.push(match[0]);
  }
  return blocks;
}
