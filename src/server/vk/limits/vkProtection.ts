import crypto from 'crypto';
import { pgQuery, pgQueryOnHost } from '../../pg/client/pgHttpClient';
import { MIRROR_PROTALK_DB_URL, PRIMARY_PROTALK_DB_URL, PROTALK_DB_CONFIG } from '../../pg/client/protalkConfig';
import { formatMskDateTime } from './vkLimitsConfig';

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

export interface VkTokenCooldownState {
  tokenOwnerId: string;
  untilMs: number;
  reasonCode: string;
  reasonText: string;
  updatedAtIso: string;
}

export interface VkReusableAttachmentEntry {
  attachmentId: string;
  kind: 'photo' | 'video' | 'clip' | 'doc';
  sourceUrl: string;
  ownerId: string;
  createdAtMs: number;
}

const TOKEN_COOLDOWN_KEY_PREFIX = 'vk_token_cooldown_';
const MEDIA_CACHE_TTL_MS = 6 * 3600_000;
const READ_CACHE_TTL_MS = 20_000;
const PUBLISH_LANE_INTERVAL_MS = 380;
const READ_LANE_INTERVAL_MS = 1200;

const g = globalThis as typeof globalThis & {
  __vkTokenCooldownMem?: Map<string, VkTokenCooldownState>;
  __vkLaneLastCall?: Map<string, number>;
  __vkMediaReuseCache?: Map<string, VkReusableAttachmentEntry>;
  __vkReadResponseCache?: Map<string, { data: any; expiresAt: number }>;
};

const cooldownMem = (g.__vkTokenCooldownMem ??= new Map<string, VkTokenCooldownState>());
const laneLastCall = (g.__vkLaneLastCall ??= new Map<string, number>());
const mediaReuseCache = (g.__vkMediaReuseCache ??= new Map<string, VkReusableAttachmentEntry>());
const readResponseCache = (g.__vkReadResponseCache ??= new Map<string, { data: any; expiresAt: number }>());

function getClusterHosts(): { active: string; peer: string } {
  const active = PROTALK_DB_CONFIG.baseUrl || PRIMARY_PROTALK_DB_URL;
  const peer =
    active.replace(/\/+$/, '') === PRIMARY_PROTALK_DB_URL.replace(/\/+$/, '')
      ? MIRROR_PROTALK_DB_URL
      : PRIMARY_PROTALK_DB_URL;
  return { active, peer };
}

/**
 * Classifies a VK API method as 'read' (parsing/listing) or 'publish' (posting/uploading).
 * Keeping these lanes isolated prevents heavy reading/parsing from starving publishing calls.
 */
export function classifyVkApiLane(method: string): 'read' | 'publish' {
  const m = String(method || '').trim().toLowerCase();
  if (m.includes('uploadserver') || m.includes('.save') || m.includes('.post') || m.includes('.create') || m.includes('.publish') || m.includes('.edit') || m.includes('.delete')) {
    return 'publish';
  }
  if (
    m.startsWith('wall.get') ||
    m.startsWith('groups.get') ||
    m.startsWith('users.get') ||
    m.startsWith('photos.get') ||
    m.startsWith('video.get') ||
    m.startsWith('docs.get') ||
    m.startsWith('utils.resolve')
  ) {
    return 'read';
  }
  return 'publish';
}

/**
 * Separate per-(tokenOwnerId, lane) rate pacing.
 * 'publish' uses ~380ms spacing; 'read' uses gentler ~1200ms spacing so parsing never bursts alongside posting.
 */
export async function waitVkLaneRateLimit(userId: string, lane: 'read' | 'publish'): Promise<void> {
  const intervalMs = lane === 'read' ? READ_LANE_INTERVAL_MS : PUBLISH_LANE_INTERVAL_MS;
  const key = `${lane}:${String(userId || 'global')}`;
  const now = Date.now();
  const prev = laneLastCall.get(key) || 0;
  const nextAllowed = Math.max(now, prev + intervalMs);
  laneLastCall.set(key, nextAllowed);
  const delay = nextAllowed - now;
  if (delay > 0) {
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

export function getCachedVkReadResponse<T = any>(cacheKey: string): T | undefined {
  const entry = readResponseCache.get(cacheKey);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    readResponseCache.delete(cacheKey);
    return undefined;
  }
  return entry.data as T;
}

export function setCachedVkReadResponse(cacheKey: string, data: any, ttlMs = READ_CACHE_TTL_MS): void {
  readResponseCache.set(cacheKey, { data, expiresAt: Date.now() + ttlMs });
  if (readResponseCache.size > 400) {
    const now = Date.now();
    for (const [k, v] of readResponseCache.entries()) {
      if (v.expiresAt <= now) readResponseCache.delete(k);
    }
  }
}

export async function getVkTokenCooldown(tokenOwnerId: string): Promise<VkTokenCooldownState | null> {
  const cleanId = String(tokenOwnerId || '').trim();
  if (!cleanId) return null;
  const now = Date.now();

  const mem = cooldownMem.get(cleanId);
  if (mem) {
    if (mem.untilMs > now) return mem;
    cooldownMem.delete(cleanId);
  }

  try {
    const res = await pgQuery<{ setting_value: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [`${TOKEN_COOLDOWN_KEY_PREFIX}${cleanId}`]
    );
    const raw = res.rows?.[0]?.setting_value;
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VkTokenCooldownState;
    if (parsed && Number(parsed.untilMs) > now) {
      cooldownMem.set(cleanId, parsed);
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export async function setVkTokenCooldown(params: {
  tokenOwnerId: string;
  cooldownMs: number;
  reasonCode: string;
  reasonText: string;
}): Promise<VkTokenCooldownState> {
  const cleanId = String(params.tokenOwnerId || '').trim();
  const now = Date.now();
  const existing = await getVkTokenCooldown(cleanId);
  const nextUntil = Math.max(existing?.untilMs || 0, now + Math.max(10_000, params.cooldownMs));
  const state: VkTokenCooldownState = {
    tokenOwnerId: cleanId,
    untilMs: nextUntil,
    reasonCode: params.reasonCode,
    reasonText: params.reasonText,
    updatedAtIso: new Date(now).toISOString()
  };

  cooldownMem.set(cleanId, state);
  const { active, peer } = getClusterHosts();
  const sql = `INSERT INTO app_settings (setting_key, setting_value, updated_at)
               VALUES ($1, $2, $3)
               ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`;
  const args = [`${TOKEN_COOLDOWN_KEY_PREFIX}${cleanId}`, JSON.stringify(state), state.updatedAtIso];
  await pgQueryOnHost(active, sql, args, { timeoutMs: 8000, retries: 1 }).catch(() => null);
  if (peer && peer !== active) {
    await pgQueryOnHost(peer, sql, args, { timeoutMs: 6000, retries: 0 }).catch(() => null);
  }
  return state;
}

export async function clearVkTokenCooldown(tokenOwnerId: string): Promise<void> {
  const cleanId = String(tokenOwnerId || '').trim();
  if (!cleanId) return;
  cooldownMem.delete(cleanId);
  const { active, peer } = getClusterHosts();
  const sql = `DELETE FROM app_settings WHERE setting_key = $1`;
  const args = [`${TOKEN_COOLDOWN_KEY_PREFIX}${cleanId}`];
  await pgQueryOnHost(active, sql, args, { timeoutMs: 6000, retries: 0 }).catch(() => null);
  if (peer && peer !== active) {
    await pgQueryOnHost(peer, sql, args, { timeoutMs: 5000, retries: 0 }).catch(() => null);
  }
}

export function formatVkCooldownLabel(state: VkTokenCooldownState | null): string {
  if (!state || state.untilMs <= Date.now()) return '';
  return `${state.reasonText} Пауза аккаунта до ${formatMskDateTime(state.untilMs)}.`;
}

function buildMediaCacheKey(tokenOwnerId: string, sourceUrl: string, kind: string): string {
  return `${String(tokenOwnerId)}:${kind}:${sha256Hex(String(sourceUrl || '').trim())}`;
}

export function getReusableVkAttachment(
  tokenOwnerId: string,
  sourceUrl: string,
  kind: 'photo' | 'video' | 'clip' | 'doc'
): VkReusableAttachmentEntry | null {
  const key = buildMediaCacheKey(tokenOwnerId, sourceUrl, kind);
  const entry = mediaReuseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.createdAtMs > MEDIA_CACHE_TTL_MS) {
    mediaReuseCache.delete(key);
    return null;
  }
  return entry;
}

export function saveReusableVkAttachment(
  tokenOwnerId: string,
  entry: VkReusableAttachmentEntry
): void {
  const key = buildMediaCacheKey(tokenOwnerId, entry.sourceUrl, entry.kind);
  mediaReuseCache.set(key, entry);
  if (mediaReuseCache.size > 500) {
    const now = Date.now();
    for (const [k, v] of mediaReuseCache.entries()) {
      if (now - v.createdAtMs > MEDIA_CACHE_TTL_MS) mediaReuseCache.delete(k);
    }
  }
}

/**
 * Computes randomized stagger delay between consecutive targets belonging to the same VK user token.
 * Example: staggerMin=2, jitterSec=90 -> between 120s and 210s.
 */
export function computeMultiTargetStaggerMs(staggerMin: number, jitterSec: number): number {
  const baseMs = Math.max(15_000, Math.floor(Number(staggerMin || 2) * 60_000));
  const jitterMs = Math.max(0, Math.floor(Math.random() * Math.max(0, Number(jitterSec || 0)) * 1000));
  return baseMs + jitterMs;
}
