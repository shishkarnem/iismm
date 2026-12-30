import crypto from 'crypto';
import { getSyncPgDB } from '../pg/cache/pgMemAdapter';
import { pgQuery } from '../pg/client/pgHttpClient';

const DEFAULT_LOOKBACK_HOURS = 72;
const MIN_CANONICAL_LEN = 20;
const MIN_TITLE_LEN = 15;

export interface DuplicatePostMatch {
  id: string;
  userId: string;
  title: string;
  status: string;
  matchReason: 'canonical_text' | 'title_and_media' | 'source_url';
  createdAt: string;
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Normalizes Telegram HTML, Markdown, VK markup, footers, links, and formatting noise
 * into a stable canonical alphanumeric string for cross-platform & cross-account deduplication.
 */
export function normalizeForContentDedup(rawText: string): string {
  let s = String(rawText || '');
  if (!s.trim()) return '';

  // Remove known auto-crosspost footers and URLs that differ between TG and VK
  s = s
    .replace(/Открыть\s+пост\s+во\s+ВКонтакте/gi, ' ')
    .replace(/Источник:\s*https?:\/\/\S+/gi, ' ')
    .replace(/https?:\/\/vk\.(?:com|ru)\/wall-?\d+_\d+\S*/gi, ' ')
    .replace(/```[a-zA-Z0-9_-]*\s*/g, ' ')
    .replace(/```/g, ' ')
    // Decode common HTML entities
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    // Strip HTML tags
    .replace(/<[^>]+>/g, ' ')
    // Strip markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Strip raw URLs so shorteners / UTM / trailing TG/VK links don't break matching
    .replace(/https?:\/\/\S+/gi, ' ')
    // Strip zero-width & control chars
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/g, '')
    // Lowercase and retain letters/digits across all scripts (Cyrillic + Latin + numbers)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

export function computeCanonicalContentHash(rawText: string): string {
  const norm = normalizeForContentDedup(rawText);
  if (norm.length < MIN_CANONICAL_LEN) return '';
  return sha256(`c1:${norm.slice(0, 600)}`);
}

export function computeCanonicalTitleHash(rawTitle: string): string {
  const norm = normalizeForContentDedup(rawTitle);
  if (norm.length < MIN_TITLE_LEN) return '';
  return sha256(`t1:${norm.slice(0, 180)}`);
}

export function hasVkCrosspostFooterMarker(rawText: string): boolean {
  const s = String(rawText || '');
  if (!s) return false;
  return /Открыть\s+пост\s+во\s+ВКонтакте/i.test(s) && /vk\.(?:com|ru)\/wall-?\d+_\d+/i.test(s);
}

function normalizeMediaKey(url?: string | null): string {
  const s = String(url || '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return '';
  return s.split('?')[0].split('#')[0].toLowerCase();
}

/**
 * Checks if a post with identical canonical text (or identical title + primary media)
 * already exists in `posts` within the lookback window.
 *
 * Cross-account safety:
 * - When `checkAllAccounts` is true (e.g. social feed publishing, automated crossposting,
 *   parser webhook ingestion), duplicates are detected across ALL user accounts.
 * - Even when saving drafts for a specific user, matching already-published social-feed
 *   posts from any account are detected so TG->VK/parser chains cannot duplicate them.
 */
export async function findExistingDuplicatePost(params: {
  text?: string;
  title?: string;
  mediaUrl?: string;
  sourceUrl?: string;
  userId?: string;
  excludePostId?: string;
  publishToSocialFeed?: boolean;
  lookbackHours?: number;
  checkAllAccounts?: boolean;
}): Promise<DuplicatePostMatch | null> {
  const textHash = computeCanonicalContentHash(String(params.text || ''));
  const titleHash = computeCanonicalTitleHash(String(params.title || ''));
  const mediaKey = normalizeMediaKey(params.mediaUrl);
  const cleanSourceUrl = String(params.sourceUrl || '').trim();
  const cleanUserId = String(params.userId || '').trim();
  const excludeId = String(params.excludePostId || '').trim();

  if (!textHash && !titleHash && !cleanSourceUrl) return null;

  const lookbackMs = Math.max(1, Number(params.lookbackHours ?? DEFAULT_LOOKBACK_HOURS)) * 3600_000;
  const cutoffIso = new Date(Date.now() - lookbackMs).toISOString();
  const crossAccount = Boolean(params.checkAllAccounts || params.publishToSocialFeed);

  const inspectRow = (row: any): DuplicatePostMatch | null => {
    const id = String(row?.id || '').trim();
    if (!id || (excludeId && id === excludeId)) return null;

    const rowUserId = String(row?.user_id || row?.userId || '').trim();
    const rowCreated = String(row?.created_at || row?.createdAt || row?.updated_at || '');
    if (rowCreated && rowCreated < cutoffIso) return null;

    const rowStatus = String(row?.status || '').toLowerCase();
    const rowMetaRaw = String(row?.style_meta_json || '');
    const rowScheduleRaw = String(row?.trigger_schedule || '');
    const rowIsSocialFeed =
      id.startsWith('blog_') ||
      rowMetaRaw.includes('"publishToSocialFeed":true') ||
      rowScheduleRaw.includes('"publishToSocialFeed":true') ||
      rowStatus === 'published';

    // Scope guard: always compare within same account OR against public social-feed / cross-account checks
    if (!crossAccount && cleanUserId && rowUserId && rowUserId !== cleanUserId && !rowIsSocialFeed) {
      return null;
    }

    if (cleanSourceUrl && rowMetaRaw && rowMetaRaw.includes(cleanSourceUrl)) {
      return {
        id,
        userId: rowUserId,
        title: String(row?.title || ''),
        status: String(row?.status || ''),
        matchReason: 'source_url',
        createdAt: rowCreated
      };
    }

    const rowText = String(row?.post_text || row?.content || row?.postText || '');
    if (textHash && rowText) {
      const candidateHash = computeCanonicalContentHash(rowText);
      if (candidateHash && candidateHash === textHash) {
        return {
          id,
          userId: rowUserId,
          title: String(row?.title || ''),
          status: String(row?.status || ''),
          matchReason: 'canonical_text',
          createdAt: rowCreated
        };
      }
    }

    if (titleHash && mediaKey) {
      const rowTitleHash = computeCanonicalTitleHash(String(row?.title || ''));
      const rowMediaKey = normalizeMediaKey(String(row?.attachment_url || row?.image_url || ''));
      if (rowTitleHash && rowTitleHash === titleHash && rowMediaKey && rowMediaKey === mediaKey) {
        return {
          id,
          userId: rowUserId,
          title: String(row?.title || ''),
          status: String(row?.status || ''),
          matchReason: 'title_and_media',
          createdAt: rowCreated
        };
      }
    }

    return null;
  };

  // Fast path: in-memory SQLite mirror (already hydrated on server start)
  try {
    const syncDb = getSyncPgDB();
    if (syncDb) {
      const sqlRes = syncDb.exec(
        `SELECT id, user_id, title, post_text, content, status, attachment_url, image_url, style_meta_json, trigger_schedule, created_at
         FROM posts
         WHERE COALESCE(created_at, updated_at, '') >= ?
         ORDER BY created_at DESC
         LIMIT 250`,
        [cutoffIso]
      );
      if (sqlRes[0]?.values?.length) {
        const cols = sqlRes[0].columns;
        for (const vals of sqlRes[0].values) {
          const obj: Record<string, any> = {};
          cols.forEach((c: string, i: number) => {
            obj[c] = vals[i];
          });
          const hit = inspectRow(obj);
          if (hit) return hit;
        }
      }
    }
  } catch {
    // Fall through to cloud PostgreSQL query
  }

  // Authoritative path: cloud PostgreSQL (catches writes made by another server/container!)
  try {
    const pgRes = await pgQuery<any>(
      `SELECT id, user_id, title, post_text, content, status, attachment_url, image_url, style_meta_json, trigger_schedule, created_at
       FROM posts
       WHERE COALESCE(created_at, updated_at, '') >= $1
       ORDER BY created_at DESC
       LIMIT 250`,
      [cutoffIso],
      { safeMode: true, retries: 1, timeoutMs: 7000 }
    );
    for (const row of pgRes.rows || []) {
      const hit = inspectRow(row);
      if (hit) return hit;
    }
  } catch {
    // Non-fatal fallback: do not block publishing on transient DB read timeout
  }

  return null;
}

/**
 * Global (cross-account!) check preventing TG <-> VK ping-pong loops and duplicate crossposts.
 */
export async function isCrosspostHashRecentlySeen(params: {
  targetOwnerId?: string;
  tgChatId?: string;
  direction?: 'tg_to_vk' | 'vk_to_tg';
  contentHashes: string[];
  lookbackHours?: number;
}): Promise<boolean> {
  const hashes = Array.from(new Set(params.contentHashes.map((h) => String(h || '').trim()).filter(Boolean)));
  if (hashes.length === 0) return false;

  const lookbackMs = Math.max(1, Number(params.lookbackHours ?? DEFAULT_LOOKBACK_HOURS)) * 3600_000;
  const cutoffIso = new Date(Date.now() - lookbackMs).toISOString();

  const clauses: string[] = [`created_at > $1`];
  const values: any[] = [cutoffIso];

  const hashPh = hashes.map((_, i) => `$${values.length + i + 1}`).join(',');
  clauses.push(`content_hash IN (${hashPh})`);
  values.push(...hashes);

  if (params.targetOwnerId) {
    values.push(String(params.targetOwnerId));
    clauses.push(`target_owner_id = $${values.length}`);
  }
  if (params.direction) {
    values.push(params.direction);
    clauses.push(`direction = $${values.length}`);
  }
  if (params.tgChatId) {
    values.push(String(params.tgChatId).toLowerCase());
    clauses.push(`LOWER(tg_chat_id) = $${values.length}`);
  }

  try {
    const r = await pgQuery<{ id: string }>(
      `SELECT id FROM vk_crosspost_links WHERE ${clauses.join(' AND ')} LIMIT 1`,
      values,
      { safeMode: true, retries: 1, timeoutMs: 6000 }
    );
    return (r.rows || []).length > 0;
  } catch {
    return false;
  }
}

/**
 * Returns true when an incoming Telegram channel_post looks like an echo of our own
 * VK -> TG crosspost or an already-recent post published by any scenario/account.
 */
export async function shouldSkipIncomingTgWebhookForLoop(params: {
  text: string;
  tgChatId?: string;
  tgUsername?: string;
}): Promise<{ skip: boolean; reason?: string }> {
  const raw = String(params.text || '');
  if (!raw.trim()) return { skip: false };

  if (hasVkCrosspostFooterMarker(raw)) {
    return { skip: true, reason: 'vk_to_tg_footer_echo' };
  }

  const canonicalHash = computeCanonicalContentHash(raw);
  if (!canonicalHash) return { skip: false };

  const chatTargets = [params.tgChatId, params.tgUsername]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  for (const ch of chatTargets) {
    const seen = await isCrosspostHashRecentlySeen({
      tgChatId: ch,
      direction: 'vk_to_tg',
      contentHashes: [canonicalHash],
      lookbackHours: 72
    });
    if (seen) {
      return { skip: true, reason: 'vk_to_tg_hash_loop_guard' };
    }
  }

  return { skip: false };
}

/**
 * Looks up a recent post in `posts` with matching canonical text that has more valid media URLs
 * than an incoming Telegram parser payload (e.g., when Telegram delivers only 1 captioned item
 * of a multi-photo carousel via delayed webhook or edited_channel_post).
 */
export async function findCompleteMediaForCanonicalPost(params: {
  text: string;
  currentMediaCount: number;
  lookbackHours?: number;
  userId?: string;
}): Promise<{
  postId: string;
  attachmentUrls: string[];
  attachmentType: 'photo' | 'album' | 'video';
} | null> {
  const textHash = computeCanonicalContentHash(String(params.text || ''));
  if (!textHash) return null;

  const lookbackMs = Math.max(1, Number(params.lookbackHours ?? 48)) * 3600_000;
  const cutoffIso = new Date(Date.now() - lookbackMs).toISOString();
  const minRequired = Math.max(1, Number(params.currentMediaCount || 0)) + 1;
  const cleanUserId = String(params.userId || '').trim();

  const parseUrls = (raw: unknown): string[] => {
    if (Array.isArray(raw)) {
      return raw.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u));
    }
    const s = String(raw || '').trim();
    if (!s) return [];
    try {
      const parsed = JSON.parse(s);
      if (Array.isArray(parsed)) {
        return parsed.map((u) => String(u || '').trim()).filter((u) => /^https?:\/\//i.test(u));
      }
    } catch {
      // ignore invalid JSON
    }
    return /^https?:\/\//i.test(s) ? [s] : [];
  };

  let best: { postId: string; attachmentUrls: string[]; attachmentType: 'photo' | 'album' | 'video' } | null = null;
  const considerRow = (row: any) => {
    const rowUserId = String(row?.user_id || row?.userId || '').trim();
    if (cleanUserId && rowUserId && rowUserId !== cleanUserId) return;
    const rowText = String(row?.post_text || row?.content || row?.postText || '');
    if (!rowText) return;
    const candidateHash = computeCanonicalContentHash(rowText);
    if (!candidateHash || candidateHash !== textHash) return;

    const urls = Array.from(
      new Set([
        ...parseUrls(row?.attachment_urls),
        ...parseUrls(row?.attachment_urls_json),
        ...parseUrls(row?.attachment_url)
      ])
    ).slice(0, 10);

    if (urls.length < minRequired) return;
    if (!best || urls.length > best.attachmentUrls.length) {
      const hasVideo = urls.some((u) => /\.(mp4|mov|webm|mkv|avi|m4v)(\?|$)/i.test(u));
      best = {
        postId: String(row?.id || ''),
        attachmentUrls: urls,
        attachmentType: urls.length > 1 ? 'album' : hasVideo ? 'video' : 'photo'
      };
    }
  };

  try {
    const syncDb = getSyncPgDB();
    if (syncDb) {
      const sqlRes = syncDb.exec(
        `SELECT id, user_id, post_text, content, attachment_url, attachment_urls, created_at
         FROM posts
         WHERE COALESCE(created_at, updated_at, '') >= ?
         ORDER BY created_at DESC
         LIMIT 200`,
        [cutoffIso]
      );
      if (sqlRes[0]?.values?.length) {
        const cols = sqlRes[0].columns;
        for (const vals of sqlRes[0].values) {
          const obj: Record<string, any> = {};
          cols.forEach((c: string, i: number) => {
            obj[c] = vals[i];
          });
          considerRow(obj);
        }
      }
    }
  } catch {
    // Fall through to cloud PostgreSQL query
  }

  if (!best) {
    try {
      const pgRes = await pgQuery<any>(
        `SELECT id, user_id, post_text, content, attachment_url, attachment_urls, created_at
         FROM posts
         WHERE COALESCE(created_at, updated_at, '') >= $1
         ORDER BY created_at DESC
         LIMIT 200`,
        [cutoffIso],
        { safeMode: true, retries: 1, timeoutMs: 7000 }
      );
      for (const row of pgRes.rows || []) {
        considerRow(row);
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return best;
}

