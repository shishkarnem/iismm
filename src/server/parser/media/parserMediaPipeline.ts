import crypto from 'crypto';
import { getPgDB, pgQuery, savePgDB } from '../../db/postgres';
import { registerFileInStorage } from '../../db/filesTable';
import { uploadBufferToProTalkTgf } from '../../pg/client/tgfUploadClient';
import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { fetchTelegramBotFileBuffer } from '../../telegram/apiEndpointFallback';
import { callParserBotTelegramApi, getParserBotConfig } from '../parserBotConfig';
import { ensureParserSchema } from '../parserSchema';
import { RichMediaDownloadRequest, RichMediaDownloadResult } from '../extractors/parserRichBlocks';

export const MAX_BOT_API_DOWNLOAD_BYTES = 20 * 1024 * 1024; // 20 MB Telegram Bot API download limit

interface CachedMediaBufferEntry {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  cachedAt: number;
}

const recentMediaBufferCache = new Map<string, CachedMediaBufferEntry>();
const MAX_CACHE_ENTRIES = 24;
const MAX_CACHE_ENTRY_BYTES = 25 * 1024 * 1024;
const CACHE_TTL_MS = 10 * 60 * 1000;

export function cacheMediaBufferForImmediateDelivery(
  url: string,
  buffer: Buffer,
  mimeType: string,
  filename: string
): void {
  const cleanUrl = normalizeProTalkMediaUrl(String(url || '').trim());
  if (!cleanUrl || !buffer || buffer.length === 0 || buffer.length > MAX_CACHE_ENTRY_BYTES) return;
  const now = Date.now();
  for (const [k, v] of recentMediaBufferCache.entries()) {
    if (now - v.cachedAt > CACHE_TTL_MS) {
      recentMediaBufferCache.delete(k);
    }
  }
  while (recentMediaBufferCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = recentMediaBufferCache.keys().next().value;
    if (!oldestKey) break;
    recentMediaBufferCache.delete(oldestKey);
  }
  recentMediaBufferCache.set(cleanUrl, {
    buffer,
    mimeType,
    filename,
    cachedAt: now
  });
}

export function getCachedMediaBufferForDelivery(
  url: string
): { buffer: Buffer; mimeType: string; filename: string } | null {
  const cleanUrl = normalizeProTalkMediaUrl(String(url || '').trim());
  if (!cleanUrl) return null;
  const entry = recentMediaBufferCache.get(cleanUrl);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    recentMediaBufferCache.delete(cleanUrl);
    return null;
  }
  return {
    buffer: entry.buffer,
    mimeType: entry.mimeType,
    filename: entry.filename
  };
}

async function lookupExistingFileStorageUrl(params: {
  fileUniqueId?: string;
  sha256?: string;
  fileName?: string;
  mimeType?: string;
  expectedSize?: number;
}): Promise<string | null> {
  await ensureParserSchema();
  const uid = String(params.fileUniqueId || '').trim();
  const sha = String(params.sha256 || '').trim();
  const size = Number(params.expectedSize || 0);

  if (uid) {
    try {
      const res = await pgQuery<{ url: string; original_url: string }>(
        `SELECT url, original_url FROM file_storage WHERE description LIKE $1 LIMIT 1`,
        [`%[tg_uid:${uid}]%`],
        { safeMode: true, retries: 1 }
      );
      const hit = res.rows?.[0]?.url || res.rows?.[0]?.original_url;
      if (hit) return normalizeProTalkMediaUrl(hit);
    } catch {}
  }

  if (sha && size > 0) {
    try {
      const res = await pgQuery<{ url: string; original_url: string }>(
        `SELECT url, original_url FROM file_storage WHERE description LIKE $1 AND size_bytes = $2 LIMIT 1`,
        [`%[sha256:${sha}]%`, size],
        { safeMode: true, retries: 1 }
      );
      const hit = res.rows?.[0]?.url || res.rows?.[0]?.original_url;
      if (hit) return normalizeProTalkMediaUrl(hit);
    } catch {}
  }

  if (params.fileName && params.mimeType && size > 0) {
    try {
      const res = await pgQuery<{ url: string; original_url: string }>(
        `SELECT url, original_url FROM file_storage
         WHERE filename = $1 AND mime_type = $2 AND size_bytes = $3
         LIMIT 1`,
        [params.fileName, params.mimeType, size],
        { safeMode: true, retries: 1 }
      );
      const hit = res.rows?.[0]?.url || res.rows?.[0]?.original_url;
      if (hit) return normalizeProTalkMediaUrl(hit);
    } catch {}
  }

  return null;
}

async function downloadThumbPosterUrl(
  req: RichMediaDownloadRequest,
  userId?: string
): Promise<string | undefined> {
  const thumbObj =
    (Array.isArray(req.cover) && req.cover.length > 0 ? req.cover[req.cover.length - 1] : null) ||
    req.thumbnail ||
    req.thumb;
  if (!thumbObj?.file_id) return undefined;

  const res = await downloadAndPersistTelegramMediaWithDedup(
    {
      fileId: thumbObj.file_id,
      fileUniqueId: thumbObj.file_unique_id,
      expectedSize: Number(thumbObj.file_size || 0),
      fileType: 'photo',
      defaultExt: 'jpg',
      defaultMime: 'image/jpeg',
      width: thumbObj.width,
      height: thumbObj.height
    },
    userId
  );
  return res.ok ? res.url : undefined;
}

/**
 * Downloads Telegram media (<= 20 MB) with 3-level deduplication:
 * 1) Before getFile: [tg_uid:<id>] or (filename, mime_type, size_bytes)
 * 2) After getFile: re-check exact file_unique_id & file_size before downloading bytes
 * 3) After byte download: SHA-256 + size_bytes check; persist tags into file_storage.description
 * Videos exceeding 20 MB cleanly return { ok: true, tooLarge: true, posterUrl, sizeMb }.
 */
export async function downloadAndPersistTelegramMediaWithDedup(
  req: RichMediaDownloadRequest,
  userId?: string
): Promise<RichMediaDownloadResult> {
  const expectedSize = Number(req.expectedSize || 0);
  const sizeMb = expectedSize > 0 ? Number((expectedSize / (1024 * 1024)).toFixed(2)) : undefined;

  if (expectedSize > MAX_BOT_API_DOWNLOAD_BYTES) {
    const posterUrl =
      req.fileType === 'video' || req.fileType === 'animation'
        ? await downloadThumbPosterUrl(req, userId)
        : undefined;
    return { ok: true, tooLarge: true, posterUrl, sizeMb, sizeBytes: expectedSize };
  }

  // Level 1 dedup before getFile
  const level1Url = await lookupExistingFileStorageUrl({
    fileUniqueId: req.fileUniqueId,
    fileName: req.fileName,
    mimeType: req.defaultMime,
    expectedSize
  });
  if (level1Url) {
    return { ok: true, url: level1Url, tooLarge: false, sizeMb, sizeBytes: expectedSize };
  }

  try {
    const cfg = await getParserBotConfig(false);
    if (!cfg.botToken || !req.fileId) {
      return { ok: false };
    }

    let fileMeta: any = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        fileMeta = await callParserBotTelegramApi({
          endpoint: `getFile?file_id=${encodeURIComponent(req.fileId)}`,
          timeoutMs: 20000
        });
        const descCheck = String(fileMeta?.description || '');
        if (fileMeta?.ok || /too big|file is too large|wrong file_id/i.test(descCheck)) {
          break;
        }
      } catch (metaErr) {
        if (attempt === 3) throw metaErr;
      }
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 800));
      }
    }

    const desc = String(fileMeta?.description || '');
    if (!fileMeta?.ok && /too big|file is too large/i.test(desc)) {
      const posterUrl =
        req.fileType === 'video' || req.fileType === 'animation'
          ? await downloadThumbPosterUrl(req, userId)
          : undefined;
      return { ok: true, tooLarge: true, posterUrl, sizeMb, sizeBytes: expectedSize };
    }

    const filePath = fileMeta?.result?.file_path;
    const realUid = String(fileMeta?.result?.file_unique_id || req.fileUniqueId || '').trim();
    const realSize = Number(fileMeta?.result?.file_size || expectedSize || 0);
    const realSizeMb = realSize > 0 ? Number((realSize / (1024 * 1024)).toFixed(2)) : sizeMb;

    if (!fileMeta?.ok || !filePath) {
      return { ok: false, tooLarge: false };
    }

    if (realSize > MAX_BOT_API_DOWNLOAD_BYTES) {
      const posterUrl =
        req.fileType === 'video' || req.fileType === 'animation'
          ? await downloadThumbPosterUrl(req, userId)
          : undefined;
      return { ok: true, tooLarge: true, posterUrl, sizeMb: realSizeMb, sizeBytes: realSize };
    }

    // Level 2 dedup after getFile exact metadata, before downloading binary payload
    const level2Url = await lookupExistingFileStorageUrl({
      fileUniqueId: realUid,
      fileName: req.fileName,
      mimeType: req.defaultMime,
      expectedSize: realSize
    });
    if (level2Url) {
      return { ok: true, url: level2Url, tooLarge: false, sizeMb: realSizeMb, sizeBytes: realSize };
    }

    const downloadTimeoutMs = Math.min(180000, Math.max(45000, 30000 + Math.ceil((realSize / (1024 * 1024)) * 6000)));
    let downloaded: { buffer: Buffer; mimeType: string } | null = null;
    for (let dlAttempt = 1; dlAttempt <= 3; dlAttempt++) {
      downloaded = await fetchTelegramBotFileBuffer({
        primaryBase: cfg.apiBaseUrl,
        proxyType: cfg.proxyType,
        token: cfg.botToken,
        filePath,
        timeoutMs: downloadTimeoutMs
      });
      if (downloaded?.buffer && downloaded.buffer.length > 0) {
        break;
      }
      if (dlAttempt < 3) {
        await new Promise((r) => setTimeout(r, dlAttempt * 1000));
      }
    }

    if (!downloaded?.buffer || downloaded.buffer.length === 0) {
      return { ok: false, tooLarge: false, sizeMb: realSizeMb, sizeBytes: realSize };
    }

    const sha256 = crypto.createHash('sha256').update(downloaded.buffer).digest('hex');
    const actualSize = downloaded.buffer.length;
    const actualSizeMb = Number((actualSize / (1024 * 1024)).toFixed(2));

    // Level 3 dedup by buffer SHA-256 + byte size before uploading to TGF
    const level3Url = await lookupExistingFileStorageUrl({
      sha256,
      expectedSize: actualSize
    });
    if (level3Url) {
      cacheMediaBufferForImmediateDelivery(
        level3Url,
        downloaded.buffer,
        req.defaultMime,
        req.fileName || `parsed.${req.defaultExt}`
      );
      return { ok: true, url: level3Url, tooLarge: false, sizeMb: actualSizeMb, sizeBytes: actualSize };
    }

    const extFromPath = String(filePath).split('.').pop()?.replace(/[^a-z0-9]/gi, '') || req.defaultExt;
    const filename =
      req.fileName && /\.[a-z0-9]{2,5}$/i.test(req.fileName)
        ? req.fileName
        : `parsed_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${extFromPath}`;
    const mimeType =
      downloaded.mimeType && !downloaded.mimeType.includes('octet-stream')
        ? downloaded.mimeType
        : req.defaultMime;

    const uploaded = await uploadBufferToProTalkTgf({
      buffer: downloaded.buffer,
      filename,
      mimeType,
      preserveAlpha: true
    });
    const canonicalUrl = normalizeProTalkMediaUrl(uploaded.url);
    if (!canonicalUrl) return { ok: false };

    cacheMediaBufferForImmediateDelivery(canonicalUrl, downloaded.buffer, mimeType, filename);

    const descTags = [realUid ? `[tg_uid:${realUid}]` : '', `[sha256:${sha256}]`].filter(Boolean).join(' ');
    try {
      const db = await getPgDB();
      const reg = registerFileInStorage(db, {
        userId: String(userId || '16926299042'),
        name: filename,
        originalUrl: canonicalUrl,
        mimeType,
        fileSize: actualSize,
        width: req.width,
        height: req.height
      });
      if (reg?.id && descTags) {
        await pgQuery(
          `UPDATE file_storage SET description = $1 WHERE id = $2`,
          [descTags, Number(reg.id)],
          { safeMode: true, retries: 1 }
        ).catch(() => null);
      }
      savePgDB();
    } catch {}

    return {
      ok: true,
      url: canonicalUrl,
      tooLarge: false,
      sizeMb: actualSizeMb,
      sizeBytes: actualSize
    };
  } catch (err: any) {
    console.warn('[ParserMediaPipeline] Media download/dedup failed:', err?.message || err);
    return { ok: false };
  }
}

export async function runWithBoundedConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}
