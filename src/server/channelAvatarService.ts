import crypto from 'crypto';
import FormData from 'form-data';
import {
  getPgDB,
  savePgDB,
  getBotTokenFromPg,
  DEFAULT_TOKEN,
  getGalleryUploadTokenFromPg,
  updateRow
} from './db/postgres';
import { DB } from './db';
import { registerFileInStorage } from './db/filesTable';
import {
  BRAND_ASSETS,
  normalizeProTalkMediaUrl,
  isDefaultBrandAvatarUrl,
  isTelegramTempAvatarUrl
} from '../constants/proTalkStorage';
import { getTelegramBotConfig } from './telegram';
import { fetchTelegramBotApi, fetchTelegramBotFileBuffer } from './telegram/apiEndpointFallback';

const PROTALK_UPLOAD_URL = 'https://file.pro-talk.ru/tgf';
const PROTALK_DEFAULT_TOKEN = DEFAULT_TOKEN;

// Memory cache & in-flight deduplication to prevent redundant Telegram and ProTalk network calls
const avatarMemoryCache = new Map<string, { url: string; timestamp: number }>();
const userAvatarMemoryCache = new Map<string, { url: string; timestamp: number }>();
const inFlightChannelAvatars = new Map<string, Promise<string>>();
const inFlightUserAvatars = new Map<string, Promise<string>>();
const inFlightBgProfileSync = new Map<string, Promise<BgProfileSyncResult>>();
const lastBgProfileSyncAt = new Map<string, number>();

export interface BgProfileSyncResult {
  success: boolean;
  changed: boolean;
  changedFields: string[];
  user?: {
    id: string;
    telegramId: number;
    firstName: string;
    lastName: string;
    name: string;
    username: string;
    telegramUsername: string;
    bio: string;
    isPremium: boolean;
    is_premium: number;
    photoUrl: string;
    userAvatar: string;
    avatarUrl: string;
    tgPhotoUniqueId: string;
  };
}

/**
 * Checks whether a URL is already a full direct permanent URL from our ProTalk gallery storage.
 */
export function isFullGalleryDirectUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const clean = rawUrl.trim();
  return clean.startsWith('https://file.pro-talk.ru/tgf/');
}

/**
 * Checks whether a URL is a real permanent ProTalk gallery image and NOT a generic brand/heart placeholder.
 */
export function isRealNonDefaultGalleryUrl(rawUrl?: string | null): boolean {
  return isFullGalleryDirectUrl(rawUrl) && !isDefaultBrandAvatarUrl(rawUrl);
}

/**
 * Determines if a user's `user_avatar` field represents a genuine manually uploaded or AI-generated custom avatar,
 * rather than a default heart/logo placeholder or an automatically synced Telegram profile photo.
 */
function isSameAvatarOwner(fileUserId: string, ownerUserId: string): boolean {
  const f = String(fileUserId || '').trim().toLowerCase();
  const o = String(ownerUserId || '').trim().toLowerCase();
  if (!f || !o) return true;
  if (f === o) return true;
  const adminAliases = new Set(['16926299042', '169262990', 'admin']);
  if (adminAliases.has(f) && adminAliases.has(o)) return true;
  return false;
}

export function isUserCustomManualAvatar(
  db: any,
  userAvatar?: string | null,
  photoUrl?: string | null,
  ownerUserId?: string | null
): boolean {
  if (!userAvatar || typeof userAvatar !== 'string') return false;
  const trimmed = userAvatar.trim();
  if (!trimmed) return false;

  const expandedUA =
    (db ? expandShortGalleryUrlToFull(db, trimmed) : '') || normalizeProTalkMediaUrl(trimmed);
  if (!expandedUA || isDefaultBrandAvatarUrl(expandedUA) || isTelegramTempAvatarUrl(expandedUA)) {
    return false;
  }
  if (expandedUA.startsWith('/f/') || expandedUA.includes('/file/')) {
    return false;
  }

  if (db) {
    try {
      const fsRows = db.exec(
        `SELECT filename, name, user_id FROM file_storage WHERE original_url = ? LIMIT 1`,
        [expandedUA]
      );
      const fname = String(fsRows[0]?.values?.[0]?.[0] || fsRows[0]?.values?.[0]?.[1] || '').toLowerCase();
      const fileOwner = String(fsRows[0]?.values?.[0]?.[2] || '').trim();
      if (fname.startsWith('tg_profile_')) {
        return false;
      }
      if (ownerUserId && fileOwner && !isSameAvatarOwner(fileOwner, ownerUserId)) {
        return false;
      }
      if (fname) {
        return true;
      }
    } catch {}
  }

  const expandedPhoto =
    (db ? expandShortGalleryUrlToFull(db, photoUrl) : '') || normalizeProTalkMediaUrl(photoUrl || '');
  if (expandedPhoto && expandedUA === expandedPhoto) {
    // Same URL copied to both fields without a non-tg_profile file_storage record -> treat as synced TG avatar
    return false;
  }

  return true;
}

/**
 * Resolves any shortened (/f/<key>, /file/<id_or_key>/..., or filestore) URL stored in DB
 * into its full permanent original_url (https://file.pro-talk.ru/tgf/...).
 */
export function expandShortGalleryUrlToFull(db: any, rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const normalized = normalizeProTalkMediaUrl(rawUrl);
  if (!normalized) return '';
  if (isFullGalleryDirectUrl(normalized)) return normalized;

  // Match /f/<shortKey> or https://.../f/<shortKey>
  const fMatch = normalized.match(/(?:^|https?:\/\/[^/]+)\/f\/([^/?#.]+)/i);
  if (fMatch && fMatch[1]) {
    const shortKey = fMatch[1];
    try {
      const legacy = DB.getFileByShortKey(shortKey);
      if (legacy?.fullUrl && legacy.fullUrl.startsWith('https://')) {
        return normalizeProTalkMediaUrl(legacy.fullUrl);
      }
    } catch {}
    if (db) {
      try {
        const rows = db.exec(
          'SELECT original_url FROM file_storage WHERE file_key = ? LIMIT 1',
          [shortKey]
        );
        const found = normalizeProTalkMediaUrl(String(rows[0]?.values?.[0]?.[0] || ''));
        if (found.startsWith('https://')) return found;
      } catch {}
      try {
        const rows2 = db.exec(
          'SELECT full_url FROM files WHERE short_key = ? LIMIT 1',
          [shortKey]
        );
        const found2 = normalizeProTalkMediaUrl(String(rows2[0]?.values?.[0]?.[0] || ''));
        if (found2.startsWith('https://')) return found2;
      } catch {}
    }
  }

  // Match /file/<idOrKey> or /file/<idOrKey>/<slug>
  const fileMatch = normalized.match(/(?:^|https?:\/\/[^/]+)\/file\/([^/?#]+)(?:\/([^/?#]+))?/i);
  if (fileMatch && fileMatch[1] && db) {
    const paramId = fileMatch[1];
    const paramSlug = fileMatch[2] || '';
    try {
      if (paramSlug) {
        const bySlug = db.exec(
          'SELECT original_url FROM file_storage WHERE LOWER(slug_name) = LOWER(?) OR LOWER(name) = LOWER(?) LIMIT 1',
          [paramSlug, paramSlug]
        );
        const foundBySlug = normalizeProTalkMediaUrl(String(bySlug[0]?.values?.[0]?.[0] || ''));
        if (foundBySlug.startsWith('https://')) return foundBySlug;
      }
      if (/^\d+$/.test(paramId)) {
        const num = parseInt(paramId, 10);
        const byId = db.exec(
          'SELECT original_url FROM file_storage WHERE legacy_id = ? OR id = ? ORDER BY CASE WHEN legacy_id = ? THEN 0 ELSE 1 END LIMIT 1',
          [num, num, num]
        );
        const foundById = normalizeProTalkMediaUrl(String(byId[0]?.values?.[0]?.[0] || ''));
        if (foundById.startsWith('https://')) return foundById;
      }
      const byKey = db.exec(
        'SELECT original_url FROM file_storage WHERE file_key = ? OR slug_name = ? LIMIT 1',
        [paramId, paramId]
      );
      const foundByKey = normalizeProTalkMediaUrl(String(byKey[0]?.values?.[0]?.[0] || ''));
      if (foundByKey.startsWith('https://')) return foundByKey;
    } catch {}
  }

  return '';
}

/**
 * Uploads any binary image buffer to ProTalk gallery (https://file.pro-talk.ru/tgf),
 * registers it in file_storage for the given userId, and returns the full direct URL.
 */
export async function uploadImageBufferToGallery(
  imgBuffer: Buffer,
  filename: string,
  mimeType: string = 'image/jpeg',
  userId: string = 'admin'
): Promise<string> {
  if (!imgBuffer || imgBuffer.length === 0) return '';

  const form = new FormData();
  form.append('file', imgBuffer, {
    filename: filename || 'avatar.jpg',
    contentType: mimeType || 'image/jpeg'
  });

  const uploadRes = await fetch(PROTALK_UPLOAD_URL, {
    method: 'POST',
    headers: {
      'X-Upload-Token': getGalleryUploadTokenFromPg(PROTALK_DEFAULT_TOKEN),
      'X-Preserve-Alpha': 'true',
      ...form.getHeaders()
    },
    body: form.getBuffer(),
    signal: AbortSignal.timeout(15000)
  });

  if (!uploadRes.ok) return '';

  const resText = await uploadRes.text();
  let upData: any = {};
  try {
    upData = JSON.parse(resText);
  } catch {
    const trimmed = resText.trim().replace(/^["']|["']$/g, '');
    if (trimmed.startsWith('http')) {
      upData = { url: trimmed };
    }
  }

  const uploadedUrl = String(
    upData.url || upData.link || (typeof upData === 'string' ? upData : '')
  ).trim();

  if (uploadedUrl && uploadedUrl.startsWith('https://')) {
    try {
      const db = await getPgDB();
      registerFileInStorage(db, {
        userId: String(userId || 'admin').trim() || 'admin',
        name: filename || 'avatar.jpg',
        originalUrl: uploadedUrl,
        mimeType: mimeType || 'image/jpeg',
        fileSize: imgBuffer.length
      });
      savePgDB();
    } catch (regErr: any) {
      console.warn('[uploadImageBufferToGallery] file_storage registration warning:', regErr?.message);
    }
    return uploadedUrl;
  }

  return '';
}

/**
 * Downloads channel avatar from Telegram or external source,
 * uploads it to our ProTalk media gallery (https://file.pro-talk.ru/tgf),
 * registers it in file_storage under ownerUserId, updates channels and promo_selection_channels,
 * and returns the full permanent public ProTalk URL.
 */
export async function ensureChannelAvatarInGallery(
  identifier: string,
  fallbackUrl?: string,
  ownerUserId?: string,
  forceRefresh: boolean = false
): Promise<string> {
  const rawId = (identifier || '').trim();
  const cleanHandle = rawId.replace(/^@/, '').replace(/\.(jpg|png|jpeg|webp)$/i, '').trim();
  const cacheKey = cleanHandle.toLowerCase();

  if (!forceRefresh && cacheKey && inFlightChannelAvatars.has(cacheKey)) {
    return inFlightChannelAvatars.get(cacheKey)!;
  }

  const runPromise = (async (): Promise<string> => {
    const db = await getPgDB();

    // If fallback URL is already a ProTalk permanent URL, use it directly
    if (!forceRefresh && fallbackUrl && typeof fallbackUrl === 'string') {
      const expandedFallback = expandShortGalleryUrlToFull(db, fallbackUrl);
      if (expandedFallback && isFullGalleryDirectUrl(expandedFallback)) {
        return expandedFallback;
      }
    }

    if (!forceRefresh && cacheKey) {
      const cached = avatarMemoryCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 3600000 * 24 && isFullGalleryDirectUrl(cached.url)) {
        return cached.url;
      }
    }

    let resolvedOwnerId = String(ownerUserId || '').trim();

    // 1. Check if DB already has a ProTalk URL (or expandable short URL) for this channel
    if (cleanHandle) {
      try {
        const rows = db.exec(
          `SELECT photo_url, user_id, id FROM channels WHERE username = ? OR username = ? OR id = ? OR telegram_id = ? LIMIT 1`,
          [cleanHandle, '@' + cleanHandle, cleanHandle, cleanHandle]
        );
        if (rows[0]?.values?.[0]) {
          const dbPhoto = String(rows[0].values[0][0] || '').trim();
          const dbUserId = String(rows[0].values[0][1] || '').trim();
          const dbChanId = String(rows[0].values[0][2] || '').trim();
          if (!resolvedOwnerId && dbUserId) resolvedOwnerId = dbUserId;

          if (!forceRefresh && dbPhoto) {
            const expanded = expandShortGalleryUrlToFull(db, dbPhoto);
            if (expanded && isFullGalleryDirectUrl(expanded)) {
              if (expanded !== dbPhoto && dbChanId) {
                try {
                  db.run('UPDATE channels SET photo_url = ? WHERE id = ?', [expanded, dbChanId]);
                  DB.updateChannel(dbChanId, { photoUrl: expanded });
                  savePgDB();
                } catch {}
              }
              avatarMemoryCache.set(cacheKey, { url: expanded, timestamp: Date.now() });
              return expanded;
            }
          }
        }
      } catch {}

      // 1b. Also check if file_storage already has this channel's avatar registered
      if (!forceRefresh) {
        try {
          const expectedFilename = `${cleanHandle.replace(/[^a-zA-Z0-9_-]/g, '') || 'channel'}_avatar.jpg`;
          const fsRows = db.exec(
            `SELECT original_url FROM file_storage WHERE LOWER(filename) = LOWER(?) AND original_url LIKE 'https://file.pro-talk.ru/tgf/%' ORDER BY id ASC LIMIT 1`,
            [expectedFilename]
          );
          const existingStoredUrl = String(fsRows[0]?.values?.[0]?.[0] || '').trim();
          if (existingStoredUrl && isFullGalleryDirectUrl(existingStoredUrl)) {
            avatarMemoryCache.set(cacheKey, { url: existingStoredUrl, timestamp: Date.now() });
            return existingStoredUrl;
          }
        } catch {}
      }
    }

    // 2. Fetch image buffer from Telegram Bot API
    let imgBuffer: Buffer | null = null;
    const filename = `${cleanHandle.replace(/[^a-zA-Z0-9_-]/g, '') || 'channel'}_avatar.jpg`;
    let mimeType = 'image/jpeg';

  const settings = DB.getSettings();
  const token =
    getBotTokenFromPg() ||
    settings.telegramBotToken ||
    '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';

  if (token && cleanHandle) {
    try {
      let chatId = cleanHandle;
      if (!chatId.startsWith('-') && !chatId.startsWith('@') && !/^\d+$/.test(chatId)) {
        chatId = '@' + chatId;
      }

      const tgConfig = await getTelegramBotConfig().catch(() => null);
      const chatData = await fetchTelegramBotApi({
        primaryBase: tgConfig?.apiBaseUrl,
        proxyType: tgConfig?.proxyType,
        token,
        endpoint: `getChat?chat_id=${encodeURIComponent(chatId)}`,
        timeoutMs: 8000
      });

      if (chatData.ok && chatData.result?.photo) {
        const fileId = chatData.result.photo.big_file_id || chatData.result.photo.small_file_id;
        if (fileId) {
          const fileData = await fetchTelegramBotApi({
            primaryBase: tgConfig?.apiBaseUrl,
            proxyType: tgConfig?.proxyType,
            token,
            endpoint: `getFile?file_id=${encodeURIComponent(fileId)}`,
            timeoutMs: 8000
          });

          if (fileData.ok && fileData.result?.file_path) {
            const downloaded = await fetchTelegramBotFileBuffer({
              primaryBase: tgConfig?.apiBaseUrl,
              proxyType: tgConfig?.proxyType,
              token,
              filePath: fileData.result.file_path,
              timeoutMs: 12000
            });
            if (downloaded) {
              imgBuffer = downloaded.buffer;
              mimeType = downloaded.mimeType;
            }
          }
        }
      }
    } catch (tgErr: any) {
      console.warn(`[ensureChannelAvatarInGallery] Telegram fetch failed for ${cleanHandle}:`, tgErr?.message);
    }
  }

  // 2b. Fallback external HTTP source if Telegram didn't return a photo
  if (!imgBuffer && fallbackUrl && typeof fallbackUrl === 'string') {
    const cleanFb = fallbackUrl.trim();
    if (
      (cleanFb.startsWith('http://') || cleanFb.startsWith('https://')) &&
      !cleanFb.includes('/channel-avatar/') &&
      !cleanFb.includes('/api/avatar/')
    ) {
      try {
        const fbRes = await fetch(cleanFb, { signal: AbortSignal.timeout(8000) });
        if (fbRes.ok) {
          const arrayBuf = await fbRes.arrayBuffer();
          imgBuffer = Buffer.from(arrayBuf);
          mimeType = fbRes.headers.get('content-type') || 'image/jpeg';
        }
      } catch (fbErr: any) {
        console.warn('[ensureChannelAvatarInGallery] External fetch failed:', fbErr?.message);
      }
    }
  }

  // 3. Upload buffer to ProTalk Gallery and persist full URL
  if (imgBuffer && imgBuffer.length > 0) {
    try {
      const uploadedUrl = await uploadImageBufferToGallery(
        imgBuffer,
        filename,
        mimeType,
        resolvedOwnerId || 'admin'
      );

      if (uploadedUrl && isFullGalleryDirectUrl(uploadedUrl)) {
        if (cleanHandle) {
          try {
            db.run(
              `UPDATE channels SET photo_url = ? WHERE username = ? OR username = ? OR id = ? OR telegram_id = ?`,
              [uploadedUrl, cleanHandle, '@' + cleanHandle, cleanHandle, cleanHandle]
            );
            db.run(
              `UPDATE promo_selection_channels SET channel_avatar_url = ? WHERE channel_username = ? OR channel_username = ? OR channel_id = ?`,
              [uploadedUrl, cleanHandle, '@' + cleanHandle, cleanHandle]
            );
            const allCh = DB.getChannels();
            for (const ch of allCh) {
              const uClean = String(ch.username || '').replace(/^@/, '');
              if (
                uClean.toLowerCase() === cleanHandle.toLowerCase() ||
                ch.id === cleanHandle ||
                String(ch.telegramId || '') === cleanHandle
              ) {
                DB.updateChannel(ch.id, { photoUrl: uploadedUrl });
              }
            }
            savePgDB();
          } catch (dbErr: any) {
            console.warn('[ensureChannelAvatarInGallery] DB update warning:', dbErr?.message);
          }
        }

        if (cacheKey) {
          avatarMemoryCache.set(cacheKey, { url: uploadedUrl, timestamp: Date.now() });
        }
        return uploadedUrl;
      }
    } catch (upErr: any) {
      console.warn('[ensureChannelAvatarInGallery] ProTalk upload failed:', upErr?.message);
    }
  }

    return '';
  })();

  if (cacheKey) {
    inFlightChannelAvatars.set(cacheKey, runPromise);
  }
  try {
    return await runPromise;
  } finally {
    if (cacheKey) {
      inFlightChannelAvatars.delete(cacheKey);
    }
  }
}

async function fetchPublicTelegramWebAvatar(usernameRaw?: string | null): Promise<{
  buffer: Buffer;
  mimeType: string;
  uniqueId: string;
} | null> {
  const cleanHandle = String(usernameRaw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_]/g, '');
  if (!cleanHandle || cleanHandle.length < 3 || /^(?:id\d+|user_\d+)$/i.test(cleanHandle)) {
    return null;
  }

  try {
    const htmlRes = await fetch(`https://t.me/${encodeURIComponent(cleanHandle)}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; IISMMBot/1.0)'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!htmlRes.ok) return null;
    const html = await htmlRes.text();
    const imgMatch =
      html.match(/<img[^>]+class="[^"]*tgme_page_photo_image[^"]*"[^>]+src="([^"]+)"/i) ||
      html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
    const imgUrl = imgMatch?.[1] ? String(imgMatch[1]).trim() : '';
    if (
      !imgUrl ||
      !imgUrl.startsWith('https://') ||
      imgUrl.includes('telegram.org/img/t_logo') ||
      imgUrl.startsWith('data:')
    ) {
      return null;
    }

    const imgRes = await fetch(imgUrl, { signal: AbortSignal.timeout(8000) });
    const cType = imgRes.headers.get('content-type') || '';
    if (!imgRes.ok || !cType.startsWith('image/') || cType.includes('svg')) return null;

    const arrBuf = await imgRes.arrayBuffer();
    const buffer = Buffer.from(arrBuf);
    if (!buffer.length) return null;

    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 20);
    return {
      buffer,
      mimeType: cType || 'image/jpeg',
      uniqueId: `tme:${hash}`
    };
  } catch {
    return null;
  }
}

/**
 * Downloads a Telegram user's profile avatar via Bot API (getUserProfilePhotos / getChat)
 * or public t.me/<username> preview if Bot API is unreachable (e.g. blocked),
 * diffs tg_photo_unique_id so identical photos are NEVER re-uploaded,
 * uploads new photos into ProTalk media gallery (https://file.pro-talk.ru/tgf),
 * saves photo_url + tg_photo_unique_id in users while preserving manual user_avatar.
 */
export async function ensureUserTelegramAvatarInGallery(
  telegramId: number | string,
  userId?: string,
  fallbackUrl?: string,
  forceRefresh: boolean = false
): Promise<string> {
  const tgNum = parseInt(String(telegramId || '').replace(/\D/g, ''), 10);
  if (!tgNum || isNaN(tgNum) || tgNum <= 0) return '';

  const cacheKey = String(tgNum);
  if (!forceRefresh && inFlightUserAvatars.has(cacheKey)) {
    return inFlightUserAvatars.get(cacheKey)!;
  }

  const runUserPromise = (async (): Promise<string> => {
    const db = await getPgDB();

    if (!forceRefresh) {
      const cached = userAvatarMemoryCache.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < 3600000 * 12 && isRealNonDefaultGalleryUrl(cached.url)) {
        return cached.url;
      }
    }

    let resolvedUserId = '';
    let existingUserAvatar = '';
    let existingPhotoUrl = '';
    let existingUniqueId = '';
    let existingUsername = '';
    const candidateUserId = String(userId || '').trim();

    try {
      // Strictly match by telegram_id FIRST so a mismatched/default userId (e.g. admin ID from initial client state)
      // can NEVER read or overwrite another user's avatar!
      let rows = db.exec(
        `SELECT id, telegram_id, photo_url, user_avatar, tg_photo_unique_id, username FROM users WHERE telegram_id = ? LIMIT 1`,
        [tgNum]
      );
      if (!rows[0]?.values?.[0] && candidateUserId) {
        const byId = db.exec(
          `SELECT id, telegram_id, photo_url, user_avatar, tg_photo_unique_id, username FROM users WHERE id = ? LIMIT 1`,
          [candidateUserId]
        );
        const byIdRow = byId[0]?.values?.[0];
        const byIdTg = byIdRow ? Number(byIdRow[1] || 0) : 0;
        // Only accept id fallback if that user has no conflicting telegram_id
        if (byIdRow && (!byIdTg || byIdTg === tgNum)) {
          rows = byId;
        }
      }
      if (rows[0]?.values?.[0]) {
        const dbId = String(rows[0].values[0][0] || '').trim();
        existingPhotoUrl = String(rows[0].values[0][2] || '').trim();
        existingUserAvatar = String(rows[0].values[0][3] || '').trim();
        existingUniqueId = String(rows[0].values[0][4] || '').trim();
        existingUsername = String(rows[0].values[0][5] || '').trim();
        resolvedUserId = dbId;
      }
    } catch {}

    const expandedExistingPhoto =
      expandShortGalleryUrlToFull(db, existingPhotoUrl) || normalizeProTalkMediaUrl(existingPhotoUrl);
    const hasManualCustom = isUserCustomManualAvatar(
      db,
      existingUserAvatar,
      existingPhotoUrl,
      resolvedUserId || undefined
    );

    if (!forceRefresh) {
      if (expandedExistingPhoto && isRealNonDefaultGalleryUrl(expandedExistingPhoto)) {
        userAvatarMemoryCache.set(cacheKey, { url: expandedExistingPhoto, timestamp: Date.now() });
        return expandedExistingPhoto;
      }
      try {
        const fsRows = db.exec(
          `SELECT original_url FROM file_storage WHERE LOWER(filename) = LOWER(?) AND original_url LIKE 'https://file.pro-talk.ru/tgf/%' ORDER BY id DESC LIMIT 1`,
          [`tg_profile_${tgNum}.jpg`]
        );
        const storedUrl = String(fsRows[0]?.values?.[0]?.[0] || '').trim();
        if (storedUrl && isRealNonDefaultGalleryUrl(storedUrl)) {
          if (isDefaultBrandAvatarUrl(existingPhotoUrl) && resolvedUserId) {
            try {
              const nextUA = hasManualCustom ? existingUserAvatar : '';
              db.run(`UPDATE users SET photo_url = ?, user_avatar = ? WHERE id = ?`, [
                storedUrl,
                nextUA,
                resolvedUserId
              ]);
              DB.updateUser(resolvedUserId, { photoUrl: storedUrl, userAvatar: nextUA });
              savePgDB();
            } catch {}
          }
          userAvatarMemoryCache.set(cacheKey, { url: storedUrl, timestamp: Date.now() });
          return storedUrl;
        }
      } catch {}
    }

    const settings = DB.getSettings();
    const token =
      getBotTokenFromPg() ||
      settings.telegramBotToken ||
      '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';

    let imgBuffer: Buffer | null = null;
    let mimeType = 'image/jpeg';
    let currentUniqueId = '';
    let botApiReportedNoPhoto = false;

    if (token) {
      try {
        const tgConfig = await getTelegramBotConfig().catch(() => null);
        let fileId = '';
        // 1. Try getUserProfilePhotos first
        const photosData = await fetchTelegramBotApi({
          primaryBase: tgConfig?.apiBaseUrl,
          proxyType: tgConfig?.proxyType,
          token,
          endpoint: `getUserProfilePhotos?user_id=${tgNum}&limit=1`,
          timeoutMs: 8000
        });
        if (photosData.ok && photosData.result?.total_count > 0 && Array.isArray(photosData.result.photos?.[0])) {
          const sizes = photosData.result.photos[0];
          const largest = sizes[sizes.length - 1];
          if (largest?.file_id) {
            fileId = String(largest.file_id);
            currentUniqueId = String(largest.file_unique_id || '');
          }
        }

        // 2. Fallback to getChat photo if getUserProfilePhotos returned empty
        if (!fileId) {
          const chatData = await fetchTelegramBotApi({
            primaryBase: tgConfig?.apiBaseUrl,
            proxyType: tgConfig?.proxyType,
            token,
            endpoint: `getChat?chat_id=${tgNum}`,
            timeoutMs: 8000
          });
          if (chatData.ok && chatData.result?.photo) {
            fileId = String(chatData.result.photo.big_file_id || chatData.result.photo.small_file_id || '');
            currentUniqueId = String(
              chatData.result.photo.big_file_unique_id || chatData.result.photo.small_file_unique_id || ''
            );
          } else if (photosData.ok && (photosData.result?.total_count ?? 0) === 0) {
            botApiReportedNoPhoto = true;
          }
        }

        // 3. Diff check: if Telegram unique ID is identical to what we already stored, skip getFile & ProTalk upload!
        if (
          currentUniqueId &&
          existingUniqueId &&
          currentUniqueId === existingUniqueId &&
          isRealNonDefaultGalleryUrl(expandedExistingPhoto)
        ) {
          userAvatarMemoryCache.set(cacheKey, { url: expandedExistingPhoto, timestamp: Date.now() });
          return expandedExistingPhoto;
        }

        if (fileId) {
          const fileData = await fetchTelegramBotApi({
            primaryBase: tgConfig?.apiBaseUrl,
            proxyType: tgConfig?.proxyType,
            token,
            endpoint: `getFile?file_id=${encodeURIComponent(fileId)}`,
            timeoutMs: 8000
          });
          if (fileData.ok && fileData.result?.file_path) {
            const downloaded = await fetchTelegramBotFileBuffer({
              primaryBase: tgConfig?.apiBaseUrl,
              proxyType: tgConfig?.proxyType,
              token,
              filePath: fileData.result.file_path,
              timeoutMs: 12000
            });
            if (downloaded) {
              imgBuffer = downloaded.buffer;
              mimeType = downloaded.mimeType;
            }
          }
        }
      } catch (err: any) {
        console.warn(`[ensureUserTelegramAvatarInGallery] Telegram photo fetch warning (${tgNum}):`, err?.message);
      }
    }

    // 4. Fallback to public https://t.me/<username> profile photo if Bot API didn't return a file
    if (!imgBuffer && existingUsername) {
      const pubImg = await fetchPublicTelegramWebAvatar(existingUsername);
      if (pubImg) {
        if (
          pubImg.uniqueId &&
          existingUniqueId &&
          pubImg.uniqueId === existingUniqueId &&
          isRealNonDefaultGalleryUrl(expandedExistingPhoto)
        ) {
          userAvatarMemoryCache.set(cacheKey, { url: expandedExistingPhoto, timestamp: Date.now() });
          return expandedExistingPhoto;
        }
        imgBuffer = pubImg.buffer;
        mimeType = pubImg.mimeType;
        if (!currentUniqueId) currentUniqueId = pubImg.uniqueId;
      }
    }

    // 5. Fallback external HTTP avatar (e.g. from Telegram WebApp photo_url) if Bot API & t.me had none
    if (!imgBuffer && fallbackUrl && typeof fallbackUrl === 'string') {
      const cleanFb = fallbackUrl.trim();
      if (
        (cleanFb.startsWith('http://') || cleanFb.startsWith('https://')) &&
        !isDefaultBrandAvatarUrl(cleanFb) &&
        !isRealNonDefaultGalleryUrl(cleanFb)
      ) {
        try {
          const fbRes = await fetch(cleanFb, { signal: AbortSignal.timeout(8000) });
          const cType = fbRes.headers.get('content-type') || '';
          if (fbRes.ok && cType.startsWith('image/') && !cType.includes('svg')) {
            const arrayBuf = await fbRes.arrayBuffer();
            imgBuffer = Buffer.from(arrayBuf);
            mimeType = cType || 'image/jpeg';
            if (!currentUniqueId && imgBuffer.length > 0) {
              currentUniqueId = `fb:${crypto.createHash('sha256').update(imgBuffer).digest('hex').slice(0, 20)}`;
              if (existingUniqueId === currentUniqueId && isRealNonDefaultGalleryUrl(expandedExistingPhoto)) {
                userAvatarMemoryCache.set(cacheKey, { url: expandedExistingPhoto, timestamp: Date.now() });
                return expandedExistingPhoto;
              }
            }
          }
        } catch {}
      }
    }

    if (imgBuffer && imgBuffer.length > 0) {
      try {
        const filename = `tg_profile_${tgNum}.jpg`;
        const uploadedUrl = await uploadImageBufferToGallery(
          imgBuffer,
          filename,
          mimeType,
          resolvedUserId || String(tgNum)
        );

        if (uploadedUrl && isRealNonDefaultGalleryUrl(uploadedUrl)) {
          const nextUserAvatar = hasManualCustom ? existingUserAvatar : '';
          try {
            if (resolvedUserId) {
              db.run(
                `UPDATE users SET photo_url = ?, user_avatar = ?, tg_photo_unique_id = ? WHERE id = ?`,
                [uploadedUrl, nextUserAvatar, currentUniqueId, resolvedUserId]
              );
            } else {
              db.run(
                `UPDATE users SET photo_url = ?, user_avatar = ?, tg_photo_unique_id = ? WHERE telegram_id = ?`,
                [uploadedUrl, nextUserAvatar, currentUniqueId, tgNum]
              );
            }
            // Also refresh stale subscriptions target_avatar if empty or heart placeholder
            db.run(
              `UPDATE user_subscriptions SET target_avatar = ? WHERE target_id IN (?, ?) AND (target_avatar IS NULL OR target_avatar = '' OR target_avatar LIKE '%GgMpJwQ9JCkYKlJzP2IIL1oQCjoELmkj%')`,
              [nextUserAvatar || uploadedUrl, resolvedUserId || String(tgNum), String(tgNum)]
            );
            const legacyByTg = DB.getUserByTelegramId(tgNum);
            const legacyById = resolvedUserId ? DB.getUserById(resolvedUserId) : undefined;
            const legacyUser =
              legacyByTg ||
              (legacyById && (!legacyById.telegramId || Number(legacyById.telegramId) === tgNum)
                ? legacyById
                : undefined);
            if (legacyUser) {
              DB.updateUser(legacyUser.id, {
                photoUrl: uploadedUrl,
                userAvatar: nextUserAvatar,
                tgPhotoUniqueId: currentUniqueId
              });
              updateRow('users', legacyUser.id, {
                photo_url: uploadedUrl,
                user_avatar: nextUserAvatar,
                tg_photo_unique_id: currentUniqueId
              }).catch(() => null);
            }
            savePgDB();
          } catch {}

          userAvatarMemoryCache.set(cacheKey, { url: uploadedUrl, timestamp: Date.now() });
          return uploadedUrl;
        }
      } catch (err: any) {
        console.warn('[ensureUserTelegramAvatarInGallery] Gallery upload failed:', err?.message);
      }
    }

    // If user already had a valid non-default gallery photo_url and Telegram simply didn't give us a new one, preserve it unless TG explicitly confirmed total_count === 0 & no public t.me photo
    if (!botApiReportedNoPhoto && isRealNonDefaultGalleryUrl(expandedExistingPhoto)) {
      return expandedExistingPhoto;
    }

    // Replace legacy/empty placeholder with default mascot avatar while keeping user_avatar empty when not custom
    const fallbackPhoto = BRAND_ASSETS.defaultMascotAvatar;
    const needsPhotoClean = isDefaultBrandAvatarUrl(existingPhotoUrl) && existingPhotoUrl !== fallbackPhoto;
    const needsAvatarClean = !hasManualCustom && existingUserAvatar !== '';
    if ((needsPhotoClean || needsAvatarClean) && resolvedUserId) {
      try {
        const cleanPhoto = isDefaultBrandAvatarUrl(existingPhotoUrl) ? fallbackPhoto : expandedExistingPhoto;
        const cleanAvatar = hasManualCustom ? existingUserAvatar : '';
        db.run(`UPDATE users SET photo_url = ?, user_avatar = ? WHERE id = ?`, [
          cleanPhoto,
          cleanAvatar,
          resolvedUserId
        ]);
        DB.updateUser(resolvedUserId, { photoUrl: cleanPhoto, userAvatar: cleanAvatar });
        updateRow('users', resolvedUserId, { photo_url: cleanPhoto, user_avatar: cleanAvatar }).catch(() => null);
        savePgDB();
      } catch {}
    }

    return isRealNonDefaultGalleryUrl(expandedExistingPhoto) ? expandedExistingPhoto : fallbackPhoto;
  })();

  inFlightUserAvatars.set(cacheKey, runUserPromise);
  try {
    return await runUserPromise;
  } finally {
    inFlightUserAvatars.delete(cacheKey);
  }
}

/**
 * Non-blocking real-time background sync for Telegram user profile:
 * Checks and updates first_name, last_name, username, bio, is_premium, and avatar (only if tg_photo_unique_id changed).
 * Runs asynchronously without delaying login or page renders.
 */
export async function syncTelegramUserProfileInBackground(
  telegramId: number | string,
  userId?: string,
  options?: {
    initDataUser?: {
      first_name?: string;
      last_name?: string;
      username?: string;
      is_premium?: boolean;
      photo_url?: string;
    } | null;
    forcePhotoCheck?: boolean;
    bypassCooldown?: boolean;
  }
): Promise<BgProfileSyncResult> {
  const tgNum = parseInt(String(telegramId || '').replace(/\D/g, ''), 10);
  if (!tgNum || isNaN(tgNum) || tgNum <= 0) {
    return { success: false, changed: false, changedFields: [] };
  }

  const syncKey = String(tgNum);
  if (inFlightBgProfileSync.has(syncKey)) {
    return inFlightBgProfileSync.get(syncKey)!;
  }

  const runPromise = (async (): Promise<BgProfileSyncResult> => {
    const db = await getPgDB();
    let rows = db.exec(
      `SELECT id, telegram_id, first_name, last_name, username, bio, is_premium, photo_url, user_avatar, tg_photo_unique_id
       FROM users WHERE telegram_id = ? LIMIT 1`,
      [tgNum]
    );
    if (!rows[0]?.values?.[0] && userId) {
      const byId = db.exec(
        `SELECT id, telegram_id, first_name, last_name, username, bio, is_premium, photo_url, user_avatar, tg_photo_unique_id
         FROM users WHERE id = ? LIMIT 1`,
        [String(userId).trim()]
      );
      const byIdRow = byId[0]?.values?.[0];
      const byIdTg = byIdRow ? Number(byIdRow[1] || 0) : 0;
      if (byIdRow && (!byIdTg || byIdTg === tgNum)) {
        rows = byId;
      }
    }
    const rowVals = rows[0]?.values?.[0];
    if (!rowVals) {
      return { success: false, changed: false, changedFields: [] };
    }

    const resolvedId = String(rowVals[0] || '').trim();
    const existingFirst = String(rowVals[2] || '').trim();
    const existingLast = String(rowVals[3] || '').trim();
    const existingUsername = String(rowVals[4] || '').trim();
    const existingBio = String(rowVals[5] || '').trim();
    const existingPremium = Number(rowVals[6] || 0) ? 1 : 0;
    const rawPhotoUrl = String(rowVals[7] || '').trim();
    const rawUserAvatar = String(rowVals[8] || '').trim();
    const existingUniqueId = String(rowVals[9] || '').trim();

    const cleanExistingPhoto = !isDefaultBrandAvatarUrl(rawPhotoUrl)
      ? expandShortGalleryUrlToFull(db, rawPhotoUrl) || normalizeProTalkMediaUrl(rawPhotoUrl)
      : '';
    const hasManualCustom = isUserCustomManualAvatar(db, rawUserAvatar, rawPhotoUrl, resolvedId);
    const cleanCustomAvatar = hasManualCustom
      ? expandShortGalleryUrlToFull(db, rawUserAvatar) || normalizeProTalkMediaUrl(rawUserAvatar)
      : '';

    const nowMs = Date.now();
    const lastRun = lastBgProfileSyncAt.get(syncKey) || 0;
    const initUser = options?.initDataUser || null;
    const hasInitDataPremiumDiff =
      initUser?.is_premium !== undefined && (initUser.is_premium ? 1 : 0) !== existingPremium;
    const hasInitDataNameDiff = Boolean(
      initUser &&
        ((initUser.first_name !== undefined && String(initUser.first_name || '').trim() !== existingFirst) ||
          (initUser.last_name !== undefined && String(initUser.last_name || '').trim() !== existingLast) ||
          (initUser.username !== undefined &&
            (initUser.username ? `@${String(initUser.username).replace(/^@+/, '').trim()}` : '') !== existingUsername))
    );

    if (
      !options?.bypassCooldown &&
      !options?.forcePhotoCheck &&
      !hasInitDataPremiumDiff &&
      !hasInitDataNameDiff &&
      nowMs - lastRun < 60_000 &&
      isRealNonDefaultGalleryUrl(cleanExistingPhoto)
    ) {
      const displayAvatar = cleanCustomAvatar || cleanExistingPhoto || '';
      return {
        success: true,
        changed: false,
        changedFields: [],
        user: {
          id: resolvedId,
          telegramId: tgNum,
          firstName: existingFirst,
          lastName: existingLast,
          name: `${existingFirst} ${existingLast}`.trim() || existingUsername || `User_${resolvedId}`,
          username: existingUsername.replace(/^@+/, ''),
          telegramUsername: existingUsername,
          bio: existingBio,
          isPremium: existingPremium === 1,
          is_premium: existingPremium,
          photoUrl: cleanExistingPhoto,
          userAvatar: cleanCustomAvatar,
          avatarUrl: displayAvatar,
          tgPhotoUniqueId: existingUniqueId
        }
      };
    }

    lastBgProfileSyncAt.set(syncKey, nowMs);

    const settings = DB.getSettings();
    const token =
      getBotTokenFromPg() ||
      settings.telegramBotToken ||
      '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o';

    let nextFirst = existingFirst;
    let nextLast = existingLast;
    let nextUsername = existingUsername;
    let nextBio = existingBio;
    let nextPremium = existingPremium;

    if (initUser) {
      if (initUser.first_name !== undefined) {
        const fn = String(initUser.first_name || '').trim();
        if (fn) nextFirst = fn;
      }
      if (initUser.last_name !== undefined) {
        nextLast = String(initUser.last_name || '').trim();
      }
      if (initUser.username !== undefined) {
        const cleanU = String(initUser.username || '').replace(/^@+/, '').trim();
        nextUsername = cleanU ? `@${cleanU}` : '';
      }
      if (initUser.is_premium !== undefined) {
        nextPremium = initUser.is_premium ? 1 : 0;
      }
    }

    if (token) {
      try {
        const tgConfig = await getTelegramBotConfig().catch(() => null);
        const chatData = await fetchTelegramBotApi({
          primaryBase: tgConfig?.apiBaseUrl,
          proxyType: tgConfig?.proxyType,
          token,
          endpoint: `getChat?chat_id=${tgNum}`,
          timeoutMs: 7000
        });
        if (chatData?.ok && chatData.result) {
          const ch = chatData.result;
          if (!initUser?.first_name && ch.first_name) {
            nextFirst = String(ch.first_name).trim();
          }
          if (initUser?.last_name === undefined && ch.last_name !== undefined) {
            nextLast = String(ch.last_name || '').trim();
          }
          if (initUser?.username === undefined && ch.username !== undefined) {
            const cleanU = String(ch.username || '').replace(/^@+/, '').trim();
            nextUsername = cleanU ? `@${cleanU}` : '';
          }
          if (ch.bio !== undefined) {
            nextBio = String(ch.bio || '').trim();
          }
          if (initUser?.is_premium === undefined && typeof ch.is_premium === 'boolean') {
            nextPremium = ch.is_premium ? 1 : 0;
          }
        }
      } catch {}
    }

    let nextPhoto = cleanExistingPhoto;
    try {
      const syncedPhoto = await ensureUserTelegramAvatarInGallery(
        tgNum,
        resolvedId,
        initUser?.photo_url && !isDefaultBrandAvatarUrl(initUser.photo_url) ? initUser.photo_url : undefined,
        true
      );
      if (syncedPhoto && isRealNonDefaultGalleryUrl(syncedPhoto)) {
        nextPhoto = syncedPhoto;
      }
    } catch {}

    let nextUniqueId = existingUniqueId;
    try {
      const uidRow = db.exec(`SELECT tg_photo_unique_id FROM users WHERE id = ? LIMIT 1`, [resolvedId]);
      nextUniqueId = String(uidRow[0]?.values?.[0]?.[0] || existingUniqueId || '');
    } catch {}

    const changedFields: string[] = [];
    if (nextFirst !== existingFirst) changedFields.push('firstName');
    if (nextLast !== existingLast) changedFields.push('lastName');
    if (nextUsername !== existingUsername) changedFields.push('username');
    if (nextBio !== existingBio) changedFields.push('bio');
    if (nextPremium !== existingPremium) changedFields.push('isPremium');
    if (nextPhoto !== cleanExistingPhoto) changedFields.push('photoUrl');

    if (changedFields.length > 0) {
      const fullName = `${nextFirst} ${nextLast}`.trim() || nextUsername || `User_${resolvedId}`;
      try {
        db.run(
          `UPDATE users
           SET first_name = ?,
               last_name = ?,
               username = ?,
               name = ?,
               bio = ?,
               is_premium = ?,
               photo_url = ?,
               user_avatar = ?
           WHERE id = ?`,
          [nextFirst, nextLast, nextUsername, fullName, nextBio, nextPremium, nextPhoto, cleanCustomAvatar, resolvedId]
        );
      } catch {}

      try {
        DB.updateUser(resolvedId, {
          firstName: nextFirst,
          lastName: nextLast,
          username: nextUsername,
          telegramUsername: nextUsername,
          bio: nextBio,
          isPremium: nextPremium === 1,
          is_premium: nextPremium,
          photoUrl: nextPhoto,
          userAvatar: cleanCustomAvatar,
          tgPhotoUniqueId: nextUniqueId
        });
      } catch {}

      updateRow('users', resolvedId, {
        first_name: nextFirst,
        last_name: nextLast,
        username: nextUsername,
        name: fullName,
        bio: nextBio,
        is_premium: nextPremium,
        photo_url: nextPhoto,
        user_avatar: cleanCustomAvatar,
        tg_photo_unique_id: nextUniqueId
      }).catch(() => null);

      savePgDB();
    }

    const displayAvatar = cleanCustomAvatar || nextPhoto || '';
    return {
      success: true,
      changed: changedFields.length > 0,
      changedFields,
      user: {
        id: resolvedId,
        telegramId: tgNum,
        firstName: nextFirst,
        lastName: nextLast,
        name: `${nextFirst} ${nextLast}`.trim() || nextUsername || `User_${resolvedId}`,
        username: nextUsername.replace(/^@+/, ''),
        telegramUsername: nextUsername,
        bio: nextBio,
        isPremium: nextPremium === 1,
        is_premium: nextPremium,
        photoUrl: nextPhoto,
        userAvatar: cleanCustomAvatar,
        avatarUrl: displayAvatar,
        tgPhotoUniqueId: nextUniqueId
      }
    };
  })();

  inFlightBgProfileSync.set(syncKey, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightBgProfileSync.delete(syncKey);
  }
}

/**
 * Self-healing startup & migration routine:
 * 1) Converts any shortened (/f/..., /file/...) URLs in users and channels into full permanent gallery URLs.
 * 2) Removes fake default heartAvatar/logo placeholders from users.photo_url and users.user_avatar
 *    so they are never misidentified as manually uploaded custom avatars.
 * 3) Restores real Telegram profile photos from file_storage (`tg_profile_<tgId>.jpg`) or photo_url when available,
 *    while preserving genuine manually uploaded/generated custom avatars in user_avatar.
 */
export async function normalizeStoredGalleryAvatarUrlsInDb(): Promise<{ cleanedUsers: number; restoredFromGallery: number }> {
  let cleanedUsers = 0;
  let restoredFromGallery = 0;
  try {
    const db = await getPgDB();
    let changed = false;

    // Build lookup map of existing real Telegram photos in file_storage
    const tgProfileUrlByTgId = new Map<string, string>();
    try {
      const fsRows = db.exec(
        `SELECT filename, name, original_url FROM file_storage WHERE original_url LIKE 'https://file.pro-talk.ru/tgf/%' ORDER BY id ASC`
      );
      if (fsRows[0]?.values) {
        for (const vals of fsRows[0].values) {
          const fname = String(vals[0] || vals[1] || '').trim();
          const url = normalizeProTalkMediaUrl(String(vals[2] || '').trim());
          const match = fname.match(/^tg_profile_(\d+)\./i);
          if (match && match[1] && isRealNonDefaultGalleryUrl(url)) {
            tgProfileUrlByTgId.set(match[1], url);
          }
        }
      }
    } catch {}

    const userRows = db.exec(`SELECT id, telegram_id, photo_url, user_avatar FROM users`);
    if (userRows[0]?.values) {
      for (const vals of userRows[0].values) {
        const id = String(vals[0] || '');
        const tgIdStr = vals[1] ? String(vals[1]).replace(/\D/g, '') : '';
        const photoUrl = String(vals[2] || '').trim();
        const userAvatar = String(vals[3] || '').trim();

        const fullPhoto = expandShortGalleryUrlToFull(db, photoUrl) || normalizeProTalkMediaUrl(photoUrl);
        const fullAvatar = expandShortGalleryUrlToFull(db, userAvatar) || normalizeProTalkMediaUrl(userAvatar);

        const hasManualCustom = isUserCustomManualAvatar(db, fullAvatar, fullPhoto, id);
        let nextPhoto = isDefaultBrandAvatarUrl(fullPhoto) ? '' : fullPhoto;
        const nextAvatar = hasManualCustom ? fullAvatar : '';

        // If user_avatar held a real tg_profile_* image while photo_url was heart/empty, move it to photo_url
        if (!nextPhoto && fullAvatar && isRealNonDefaultGalleryUrl(fullAvatar) && !hasManualCustom) {
          nextPhoto = fullAvatar;
        }

        // Recover real Telegram photo from file_storage if photo_url is empty/default
        if (!nextPhoto && tgIdStr && tgProfileUrlByTgId.has(tgIdStr)) {
          nextPhoto = tgProfileUrlByTgId.get(tgIdStr)!;
          restoredFromGallery += 1;
        }
        if (!nextPhoto) {
          nextPhoto = BRAND_ASSETS.defaultMascotAvatar;
        }

        if (nextPhoto !== photoUrl || nextAvatar !== userAvatar) {
          db.run(`UPDATE users SET photo_url = ?, user_avatar = ? WHERE id = ?`, [
            nextPhoto,
            nextAvatar,
            id
          ]);
          try {
            DB.updateUser(id, {
              photoUrl: nextPhoto,
              userAvatar: nextAvatar
            });
          } catch {}
          updateRow('users', id, {
            photo_url: nextPhoto,
            user_avatar: nextAvatar
          }).catch(() => null);
          cleanedUsers += 1;
          changed = true;
        }
      }
    }

    const chanRows = db.exec(`SELECT id, photo_url FROM channels`);
    if (chanRows[0]?.values) {
      for (const vals of chanRows[0].values) {
        const id = String(vals[0] || '');
        const photoUrl = String(vals[1] || '').trim();
        const fullPhoto = expandShortGalleryUrlToFull(db, photoUrl);
        if (fullPhoto && fullPhoto !== photoUrl) {
          db.run(`UPDATE channels SET photo_url = ? WHERE id = ?`, [fullPhoto, id]);
          try {
            DB.updateChannel(id, { photoUrl: fullPhoto });
          } catch {}
          changed = true;
        }
      }
    }

    // Clean any stale heartAvatar snapshots in user_subscriptions
    try {
      const subRows = db.exec(`SELECT id, target_id, target_avatar FROM user_subscriptions`);
      if (subRows[0]?.values) {
        for (const vals of subRows[0].values) {
          const subId = String(vals[0] || '');
          const tId = String(vals[1] || '');
          const tAvatar = String(vals[2] || '').trim();
          const normalizedSub = expandShortGalleryUrlToFull(db, tAvatar) || normalizeProTalkMediaUrl(tAvatar);
          if (tAvatar && isDefaultBrandAvatarUrl(normalizedSub)) {
            let realTargetPhoto = '';
            try {
              const uRes = db.exec(
                `SELECT user_avatar, photo_url FROM users WHERE id = ? OR CAST(COALESCE(telegram_id, 0) AS TEXT) = ? LIMIT 1`,
                [tId, tId]
              );
              const ua = String(uRes[0]?.values?.[0]?.[0] || '');
              const pu = String(uRes[0]?.values?.[0]?.[1] || '');
              realTargetPhoto =
                (!isDefaultBrandAvatarUrl(ua) ? normalizeProTalkMediaUrl(ua) : '') ||
                (!isDefaultBrandAvatarUrl(pu) ? normalizeProTalkMediaUrl(pu) : '');
            } catch {}
            db.run(`UPDATE user_subscriptions SET target_avatar = ? WHERE id = ?`, [realTargetPhoto, subId]);
            updateRow('user_subscriptions', subId, { target_avatar: realTargetPhoto }).catch(() => null);
            changed = true;
          }
        }
      }
    } catch {}

    if (changed) {
      savePgDB();
    }
  } catch (err: any) {
    console.warn('[normalizeStoredGalleryAvatarUrlsInDb] Warning:', err?.message);
  }
  return { cleanedUsers, restoredFromGallery };
}
