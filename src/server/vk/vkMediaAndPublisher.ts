import { getVkServerConfig } from './vkConfig';
import {
  VkTargetRow,
  hasCrosspostLink,
  listTeamVkTargetRows,
  listVkTargets,
  recordCrosspostLink
} from './vkDb';
import { getValidVkAccessToken, sha256Hex } from './vkAuthService';
import { computeCanonicalContentHash } from '../dedup/contentDedupGuard';
import {
  VK_MAX_VIDEO_BYTES,
  VkAttachmentLayoutMode,
  VkVideoKindMode,
  buildSafeAsciiUploadFilename,
  clampVkVideoMeta,
  extractAndSanitizeForVk,
  resolveVkMediaUrl
} from './media/vkTextSanitizer';
import {
  convertVideoToVertical9x16,
  downloadMediaToTempFile,
  probeVideoFile,
  safeUnlink
} from './media/vkVideoProbe';
import {
  postVkWallWithMixedFallback,
  uploadVkClipStream,
  uploadVkVideoStream,
  waitForVkVideosReady
} from './media/vkClipsAndStreaming';
import {
  VkPublishSource,
  VkRateEventType,
  formatMskDateTime,
  getCooldownMsForVkApiError
} from './limits/vkLimitsConfig';
import {
  enqueueVkDeferredJob,
  evaluateVkPublishBudget,
  recordVkUsageEvents
} from './limits/vkLimitsStore';
import { notifyVkDeferred } from './limits/vkLimitsNotify';
import {
  classifyVkApiLane,
  computeMultiTargetStaggerMs,
  formatVkCooldownLabel,
  getCachedVkReadResponse,
  getReusableVkAttachment,
  getVkTokenCooldown,
  saveReusableVkAttachment,
  setCachedVkReadResponse,
  setVkTokenCooldown,
  waitVkLaneRateLimit
} from './limits/vkProtection';

const VK_MAX_TEXT_LENGTH = 16350;
const VK_MAX_ATTACHMENTS = 10;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = VK_MAX_VIDEO_BYTES; // 1 GB streaming
const MAX_DOC_BYTES = 50 * 1024 * 1024;

export class VkApiError extends Error {
  code: number;
  constructor(message: string, code = 0) {
    super(message);
    this.name = 'VkApiError';
    this.code = code;
  }
}

export async function vkApiCall<T = any>(
  userId: string,
  method: string,
  params: Record<string, string | number | boolean | undefined | null> = {},
  httpMethod: 'GET' | 'POST' = 'POST',
  retriedAuth = false
): Promise<T> {
  const token = await getValidVkAccessToken(userId, retriedAuth ? { forceRefresh: true } : undefined);
  if (!token) {
    throw new VkApiError('Токен ВКонтакте недоступен или истек. Перепривяжите профиль в кабинете.', 5);
  }

  const cfg = await getVkServerConfig();
  const lane = classifyVkApiLane(method);

  const search = new URLSearchParams();
  search.set('v', cfg.apiVersion || '5.199');
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    search.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }
  const readCacheKey =
    httpMethod === 'GET' && lane === 'read' ? `vkread:${userId}:${method}:${search.toString()}` : '';
  if (readCacheKey) {
    const cached = getCachedVkReadResponse<T>(readCacheKey);
    if (cached !== undefined) return cached;
  }

  await waitVkLaneRateLimit(userId, lane);
  search.set('access_token', token);

  let res: Response;
  if (httpMethod === 'GET') {
    res = await fetch(`https://api.vk.ru/method/${method}?${search.toString()}`, {
      method: 'GET',
      signal: AbortSignal.timeout(20_000)
    });
  } else {
    res = await fetch(`https://api.vk.ru/method/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: search.toString(),
      signal: AbortSignal.timeout(20_000)
    });
  }

  const json = await res.json().catch(() => ({} as any));
  if (!res.ok) {
    throw new VkApiError(`Ошибка сети VK API (HTTP ${res.status})`, res.status);
  }

  // VK API returns HTTP 200 OK even when the method fails — always inspect json.error
  if (json?.error) {
    const code = Number(json.error?.error_code || 0);
    const rawMsg = String(json.error?.error_msg || 'Неизвестная ошибка VK API');

    // Recover once from transient/rotated token invalidation (error_code 5) via mutex-locked refresh
    if (code === 5 && !retriedAuth) {
      try {
        const refreshed = await getValidVkAccessToken(userId, { forceRefresh: true });
        if (refreshed && refreshed !== token) {
          return vkApiCall<T>(userId, method, params, httpMethod, true);
        }
      } catch {
        // Fall through to report exact VK error below
      }
    }

    let friendly = rawMsg;
    if (code === 15 || code === 7 || code === 27) {
      friendly = `Недостаточно прав для «${method}» (код ${code}). Дождитесь подтверждения расширенных доступов от поддержки ВКонтакте.`;
    } else if (code === 6) {
      friendly = 'Слишком много запросов к ВКонтакте в секунду (код 6). Аккаунт кратко поставлен на паузу.';
    } else if (code === 9) {
      friendly = 'ВКонтакте включил защиту от флуда (код 9). Пауза 1 час для безопасности аккаунта.';
    } else if (code === 29) {
      friendly = 'Достигнут суточный лимит запросов ВКонтакте (код 29). Пауза 6 часов.';
    } else if (code === 14) {
      friendly = 'ВКонтакте запросил подтверждение капчи (код 14). Публикация отложена на 3 часа.';
    } else if (code === 214) {
      friendly = 'Публикация на этой стене запрещена настройками приватности или ролью аккаунта.';
    } else if (code === 5) {
      friendly = `Сессия ВКонтакте устарела (${rawMsg}). Нажмите «Перепривязать ВКонтакте».`;
    }
    throw new VkApiError(friendly, code);
  }

  if (readCacheKey) {
    setCachedVkReadResponse(readCacheKey, json.response);
  }
  return json.response as T;
}

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;

  // IPv6 loopback / unique-local / link-local
  if (
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return true;
  }

  // IPv4 literal checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
  }

  return false;
}

function formatVkUploadError(label: string, status: number, rawBody: string, parsedJson: any): string {
  const raw = String(rawBody || '').trim();
  let snippet = '';
  if (/<!doctype|<html/i.test(raw)) {
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const h1Match = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    snippet = (titleMatch?.[1] || h1Match?.[1] || 'Внутренняя ошибка сервера загрузки ВКонтакте')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
  } else {
    snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 220);
  }
  const code = parsedJson?.error?.error_code || parsedJson?.error_code;
  const msg =
    parsedJson?.error?.error_msg ||
    parsedJson?.error_msg ||
    (typeof parsedJson?.error === 'string' ? parsedJson.error : '') ||
    (parsedJson?.photo === '[]' ? 'сервер ВК отклонил файл фото (пустой массив photo=[])' : '') ||
    snippet;
  const codePart = code ? `, код ${code}` : '';
  return `${label} (HTTP ${status}${codePart})${msg ? `: ${msg}` : '.'}`;
}

export async function fetchSafeMediaBuffer(
  mediaUrl: string,
  maxBytes: number
): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(resolveVkMediaUrl(mediaUrl));
  } catch {
    throw new Error('Некорректный адрес медиафайла.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Разрешены только внешние ссылки http/https.');
  }
  if (isBlockedPrivateHost(parsed.hostname)) {
    throw new Error('Указанный адрес медиафайла заблокирован из соображений безопасности.');
  }

  const res = await fetch(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(45_000)
  });
  if (!res.ok) {
    throw new Error(`Не удалось скачать медиафайл (HTTP ${res.status}).`);
  }

  // Re-check final URL after redirects against private hosts
  if (res.url) {
    try {
      const finalUrl = new URL(res.url);
      if (finalUrl.protocol !== 'http:' && finalUrl.protocol !== 'https:') {
        throw new Error('Недопустимый протокол после перенаправления.');
      }
      if (isBlockedPrivateHost(finalUrl.hostname)) {
        throw new Error('Перенаправление на внутренний адрес запрещено.');
      }
    } catch (e) {
      if (e instanceof Error && e.message.includes('запрещено')) throw e;
      if (e instanceof Error && e.message.includes('протокол')) throw e;
    }
  }

  const declaredLen = Number(res.headers.get('content-length') || 0);
  if (declaredLen > maxBytes) {
    throw new Error(`Размер файла превышает допустимый лимит (${Math.round(maxBytes / 1024 / 1024)} МБ).`);
  }

  const arrayBuf = await res.arrayBuffer();
  if (arrayBuf.byteLength > maxBytes) {
    throw new Error(`Размер файла превышает допустимый лимит (${Math.round(maxBytes / 1024 / 1024)} МБ).`);
  }
  if (arrayBuf.byteLength === 0) {
    throw new Error('Получен пустой медиафайл.');
  }

  const contentType = res.headers.get('content-type') || 'application/octet-stream';
  const safeName = buildSafeAsciiUploadFilename('doc', contentType, parsed.toString());

  return {
    buffer: Buffer.from(arrayBuf),
    filename: safeName,
    contentType
  };
}

export type VkMediaKind = 'photo' | 'video' | 'doc';

export function classifyMediaUrl(url: string): VkMediaKind {
  const clean = String(url || '').split('?')[0].split('#')[0].toLowerCase();
  if (/\.(mp4|mov|webm|mkv|avi|m4v)$/.test(clean)) return 'video';
  if (/\.(jpg|jpeg|png|webp|gif|bmp)$/.test(clean)) return 'photo';
  return 'doc';
}

async function resolveMediaKindForVk(url: string): Promise<VkMediaKind> {
  const byExt = classifyMediaUrl(url);
  if (byExt !== 'doc') return byExt;

  // Extensionless URLs (e.g., ProTalk TGF / CDN links) — probe Content-Type safely
  const fullUrl = resolveVkMediaUrl(url);
  try {
    const parsed = new URL(fullUrl);
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !isBlockedPrivateHost(parsed.hostname)) {
      const headRes = await fetch(parsed.toString(), {
        method: 'HEAD',
        redirect: 'follow',
        signal: AbortSignal.timeout(8_000)
      });
      const ct = String(headRes.headers.get('content-type') || '').toLowerCase();
      if (ct.startsWith('image/')) return 'photo';
      if (ct.startsWith('video/')) return 'video';
      const rangeRes = await fetch(parsed.toString(), {
        method: 'GET',
        headers: { Range: 'bytes=0-0' },
        redirect: 'follow',
        signal: AbortSignal.timeout(8_000)
      });
      const rct = String(rangeRes.headers.get('content-type') || '').toLowerCase();
      if (rct.startsWith('image/')) return 'photo';
      if (rct.startsWith('video/')) return 'video';
    }
  } catch {
    // ignore probe errors and fall back to extension classification
  }
  return 'doc';
}

export async function uploadPhotoForWall(
  userId: string,
  groupId: string | null,
  mediaUrl: string
): Promise<string> {
  const file = await fetchSafeMediaBuffer(mediaUrl, MAX_IMAGE_BYTES);
  const uploadName = buildSafeAsciiUploadFilename('photo', file.contentType, mediaUrl);
  let lastErrorMsg = '';

  // pu.vk.ru upload servers occasionally return HTTP 200 with empty `photo: ""`;
  // retrying with a fresh upload server resolves this transient VK edge hiccup cleanly.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const server = await vkApiCall<{ upload_url: string }>(
      userId,
      'photos.getWallUploadServer',
      groupId ? { group_id: groupId } : {}
    );
    if (!server?.upload_url) {
      throw new VkApiError('VK API не вернул адрес загрузки фотографии.');
    }

    const form = new FormData();
    form.append('photo', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), uploadName);

    const upRes = await fetch(server.upload_url, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(45_000)
    });
    const rawBody = await upRes.text().catch(() => '');
    let upJson: any = {};
    try {
      upJson = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      upJson = {};
    }

    if (!upRes.ok || !upJson?.photo || upJson.photo === '[]') {
      lastErrorMsg = formatVkUploadError(
        'Не удалось загрузить фотографию на сервер ВКонтакте',
        upRes.status,
        rawBody,
        upJson
      );
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 450));
        continue;
      }
      throw new VkApiError(lastErrorMsg);
    }

    const saved = await vkApiCall<Array<{ owner_id: number; id: number }>>(
      userId,
      'photos.saveWallPhoto',
      {
        ...(groupId ? { group_id: groupId } : {}),
        server: upJson.server,
        photo: upJson.photo,
        hash: upJson.hash
      }
    );
    const item = Array.isArray(saved) ? saved[0] : null;
    if (!item?.id) {
      throw new VkApiError('VK API не сохранил загруженную фотографию.');
    }
    return `photo${item.owner_id}_${item.id}`;
  }

  throw new VkApiError(lastErrorMsg || 'Не удалось загрузить фотографию на сервер ВКонтакте.');
}

export async function uploadVideoForWall(
  userId: string,
  groupId: string | null,
  mediaUrl: string,
  title?: string,
  description?: string
): Promise<string> {
  const meta = clampVkVideoMeta(title, description);
  const saveRes = await vkApiCall<{ upload_url: string; video_id: number; owner_id: number }>(
    userId,
    'video.save',
    {
      name: meta.title,
      description: meta.description,
      wallpost: 0,
      ...(groupId ? { group_id: groupId } : {})
    }
  );
  if (!saveRes?.upload_url || !saveRes?.video_id) {
    throw new VkApiError('VK API не вернул адрес загрузки видео.');
  }

  const file = await fetchSafeMediaBuffer(mediaUrl, MAX_VIDEO_BYTES);
  const uploadName = buildSafeAsciiUploadFilename('video', file.contentType, mediaUrl);
  const form = new FormData();
  // Critical VK API requirement: multipart field name must be `video_file`
  form.append('video_file', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), uploadName);

  const upRes = await fetch(saveRes.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(120_000)
  });
  const rawBody = await upRes.text().catch(() => '');
  let upJson: any = {};
  try {
    upJson = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    upJson = {};
  }
  if (!upRes.ok || upJson?.error) {
    throw new VkApiError(
      formatVkUploadError('Не удалось загрузить видеофайл на сервер ВКонтакте', upRes.status, rawBody, upJson)
    );
  }
  return `video${saveRes.owner_id}_${saveRes.video_id}`;
}

export async function uploadDocForWall(
  userId: string,
  groupId: string | null,
  mediaUrl: string,
  title?: string
): Promise<string> {
  const server = await vkApiCall<{ upload_url: string }>(
    userId,
    'docs.getWallUploadServer',
    groupId ? { group_id: groupId } : {}
  );
  if (!server?.upload_url) {
    throw new VkApiError('VK API не вернул адрес загрузки документа.');
  }

  const file = await fetchSafeMediaBuffer(mediaUrl, MAX_DOC_BYTES);
  const uploadName = buildSafeAsciiUploadFilename('doc', file.contentType, mediaUrl);
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), uploadName);

  const upRes = await fetch(server.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000)
  });
  const rawBody = await upRes.text().catch(() => '');
  let upJson: any = {};
  try {
    upJson = rawBody ? JSON.parse(rawBody) : {};
  } catch {
    upJson = {};
  }
  if (!upRes.ok || !upJson?.file) {
    throw new VkApiError(
      formatVkUploadError('Не удалось загрузить документ на сервер ВКонтакте', upRes.status, rawBody, upJson)
    );
  }

  const saved = await vkApiCall<{ type?: string; doc?: { owner_id: number; id: number } }>(
    userId,
    'docs.save',
    {
      file: upJson.file,
      title: (title || uploadName).slice(0, 128)
    }
  );
  const doc = saved?.doc;
  if (!doc?.id) {
    throw new VkApiError('VK API не сохранил загруженный документ.');
  }
  return `doc${doc.owner_id}_${doc.id}`;
}

/**
 * Converts Telegram/Rich/Markdown text into clean plain text acceptable by VK `wall.post`
 * and automatically extracts inline media URLs (`tg-video`, `tg-gallery`, `tg-collage`, `tg-slideshow`, etc.).
 */
export function convertTelegramToVkPost(
  rawText: string,
  mediaUrls: string[] = []
): { text: string; mediaUrls: string[] } {
  const sanitized = extractAndSanitizeForVk(rawText, mediaUrls, VK_MAX_TEXT_LENGTH);
  return {
    text: sanitized.text,
    mediaUrls: sanitized.mediaUrls
  };
}

export interface VkPublishTargetResult {
  targetId: string;
  name: string;
  ownerId: string;
  targetType: 'user' | 'group';
  ok: boolean;
  deferred?: boolean;
  deferredJobId?: string;
  deferredUntilMs?: number;
  deferredUntilIso?: string;
  deferredUntilLabel?: string;
  deferredReasonCode?: string;
  deferredReason?: string;
  vkPostId?: string;
  postUrl?: string;
  attachmentsUploaded?: number;
  error?: string;
  errorCode?: number;
}

export async function publishToVkTargets(params: {
  userId: string;
  targetIds?: string[];
  text: string;
  mediaUrls?: string[];
  mediaItems?: Array<{ url?: string; type?: string }>;
  videoTitle?: string;
  videoDescription?: string;
  primaryAttachmentsMode?: VkAttachmentLayoutMode;
  videoKindMode?: VkVideoKindMode;
  autoConvertSquareToClip?: boolean;
  publishDate?: number;
  tgChatId?: string;
  tgMessageId?: string;
  source?: VkPublishSource;
  deferOnLimit?: boolean;
  reusableAttachments?: Record<string, string>;
}): Promise<{
  total: number;
  succeeded: number;
  deferred: number;
  failed: number;
  results: VkPublishTargetResult[];
}> {
  let selected: VkTargetRow[];

  if (Array.isArray(params.targetIds) && params.targetIds.length > 0) {
    const { rows: teamTargets } = await listTeamVkTargetRows(params.userId);
    const idSet = new Set(params.targetIds.map(String));
    selected = teamTargets.filter((t) => idSet.has(t.id) || idSet.has(String(t.owner_id)));
  } else {
    const ownTargets = await listVkTargets(params.userId);
    selected = ownTargets.filter((t) => Number(t.is_selected || 0) === 1);
  }

  if (selected.length === 0) {
    throw new Error('Не выбрано ни одной страницы или сообщества ВКонтакте для публикации.');
  }

  const normalized = convertTelegramToVkPost(params.text, params.mediaUrls || []);
  if (!normalized.text && normalized.mediaUrls.length === 0) {
    throw new Error('Добавьте текст поста или ссылку на медиафайл перед публикацией.');
  }

  // Strictly take the first 10 attachments per wall.post limit
  const cappedUrls = normalized.mediaUrls.slice(0, VK_MAX_ATTACHMENTS);
  // One shared title & description for all videos in an album
  const sharedVideoMeta = clampVkVideoMeta(
    params.videoTitle || '',
    params.videoDescription !== undefined ? params.videoDescription : normalized.text
  );
  const layoutMode: VkAttachmentLayoutMode =
    params.primaryAttachmentsMode === 'grid' ? 'grid' : 'carousel';
  const videoKindMode: VkVideoKindMode = params.videoKindMode || 'auto';
  const autoConvertSquare = params.autoConvertSquareToClip !== false;

  const source: VkPublishSource = params.source || 'manual';
  const shouldDefer = params.deferOnLimit !== false;
  const classifiedMedia: Array<{ url: string; kind: VkMediaKind }> = [];
  for (const mediaUrl of cappedUrls) {
    const hint = (params.mediaItems || []).find((m) => String(m?.url || '').trim() === mediaUrl);
    const ht = String(hint?.type || '').toLowerCase();
    const kind: VkMediaKind =
      ht === 'video' || ht === 'animation'
        ? 'video'
        : ht === 'photo' || ht === 'image'
        ? 'photo'
        : await resolveMediaKindForVk(mediaUrl);
    classifiedMedia.push({ url: mediaUrl, kind });
  }
  const photosCount = classifiedMedia.filter((m) => m.kind === 'photo').length;
  const videosCount = classifiedMedia.filter((m) => m.kind === 'video').length;
  const docsCount = classifiedMedia.filter((m) => m.kind === 'doc').length;

  const legacyHash = normalized.text ? sha256Hex(normalized.text.slice(0, 500)) : '';
  const canonicalHash = computeCanonicalContentHash(normalized.text || params.text);
  const contentHash = canonicalHash || legacyHash;
  const dedupHashes = [canonicalHash, legacyHash].filter(Boolean);
  const results: VkPublishTargetResult[] = [];
  const ownerHandledInBatch = new Map<string, { lastSlotMs: number; cooldownUntilMs?: number; cooldownCode?: string; cooldownText?: string }>();
  const ownerReusableMap = new Map<string, Record<string, string>>();

  const uploadSingleMedia = async (
    tokenOwnerId: string,
    groupId: string | null,
    item: { url: string; kind: VkMediaKind }
  ): Promise<{ attachmentId: string; event: VkRateEventType }> => {
    const { url: mediaUrl, kind } = item;
    if (kind === 'photo') {
      const attachmentId = await uploadPhotoForWall(tokenOwnerId, groupId, mediaUrl);
      return { attachmentId, event: 'photo' };
    }
    if (kind === 'video') {
      let rawTempPath = '';
      let convertedTempPath = '';
      try {
        const downloaded = await downloadMediaToTempFile(mediaUrl, MAX_VIDEO_BYTES);
        rawTempPath = downloaded.filePath;
        const probe = await probeVideoFile(rawTempPath, videoKindMode, autoConvertSquare).catch(() => null);
        let uploadPath = rawTempPath;
        let isClip = false;
        let converted = false;
        if (probe?.suggestedKind === 'clip') {
          isClip = true;
          if (probe.needsSquareToVerticalConvert) {
            convertedTempPath = await convertVideoToVertical9x16(rawTempPath);
            uploadPath = convertedTempPath;
            converted = true;
          }
        }
        if (isClip) {
          const up = await uploadVkClipStream({
            vkApiCall, userId: tokenOwnerId, groupId, filePath: uploadPath,
            filename: downloaded.filename, title: sharedVideoMeta.title,
            description: sharedVideoMeta.description, convertedToVertical: converted
          });
          return { attachmentId: up.attachmentId, event: 'clip' };
        }
        const up = await uploadVkVideoStream({
          vkApiCall, userId: tokenOwnerId, groupId, filePath: uploadPath,
          filename: downloaded.filename, title: sharedVideoMeta.title,
          description: sharedVideoMeta.description
        });
        return { attachmentId: up.attachmentId, event: 'video' };
      } finally {
        await safeUnlink(rawTempPath);
        await safeUnlink(convertedTempPath);
      }
    }
    const attachmentId = await uploadDocForWall(tokenOwnerId, groupId, mediaUrl);
    return { attachmentId, event: 'doc' };
  };

  // Lazy policy cache per tokenOwnerId inside this batch
  const { getUserVkLimitsPolicy } = await import('./limits/vkLimitsStore');
  const ownerPolicyCache = new Map<string, Awaited<ReturnType<typeof getUserVkLimitsPolicy>>>();
  const loadOwnerPolicy = async (uid: string) => {
    const cached = ownerPolicyCache.get(uid);
    if (cached) return cached;
    const pol = await getUserVkLimitsPolicy(uid);
    ownerPolicyCache.set(uid, pol);
    return pol;
  };

  for (const target of selected) {
    const isGroup = target.target_type === 'group';
    const groupId = isGroup ? target.group_id : null;
    const ownerId = String(target.owner_id);
    const tokenOwnerId = String(target.user_id || params.userId);
    const targetType: 'user' | 'group' = isGroup ? 'group' : 'user';
    const uploadedEvents: VkRateEventType[] = [];
    const ownerPolicy = await loadOwnerPolicy(tokenOwnerId);
    const allowReuse = ownerPolicy.reuseMediaAcrossTargets !== false;

    const currentReusable: Record<string, string> = {
      ...(params.reusableAttachments || {}),
      ...(ownerReusableMap.get(tokenOwnerId) || {})
    };

    // Determine how many files actually need fresh upload (reused files do NOT burn upload quota)
    const missingMedia = classifiedMedia.filter((item) => {
      if (!allowReuse) return true;
      if (currentReusable[item.url]) return false;
      const cacheHit = getReusableVkAttachment(tokenOwnerId, item.url, item.kind);
      if (cacheHit) {
        currentReusable[item.url] = cacheHit.attachmentId;
        return false;
      }
      return true;
    });
    const freshPhotosCount = missingMedia.filter((m) => m.kind === 'photo').length;
    const freshVideosCount = missingMedia.filter((m) => m.kind === 'video').length;
    const freshDocsCount = missingMedia.filter((m) => m.kind === 'doc').length;

    const buildDeferredPayload = () => ({
      text: params.text,
      mediaUrls: cappedUrls,
      mediaItems: Array.isArray(params.mediaItems) && params.mediaItems.length > 0 ? params.mediaItems : undefined,
      videoTitle: params.videoTitle,
      videoDescription: params.videoDescription,
      primaryAttachmentsMode: layoutMode,
      videoKindMode,
      autoConvertSquareToClip: autoConvertSquare,
      publishDate: params.publishDate,
      tgChatId: params.tgChatId,
      tgMessageId: params.tgMessageId,
      photosCount: freshPhotosCount,
      videosCount: freshVideosCount,
      docsCount: freshDocsCount,
      reusableAttachments: allowReuse && Object.keys(currentReusable).length > 0 ? currentReusable : undefined
    });

    const deferTarget = async (reasonCode: string, reasonText: string, scheduledForMs: number) => {
      let jobId = '';
      if (shouldDefer) {
        const job = await enqueueVkDeferredJob({
          requesterUserId: params.userId,
          tokenOwnerId,
          targetId: target.id,
          targetOwnerId: ownerId,
          targetName: target.name,
          targetType,
          source,
          payload: buildDeferredPayload(),
          reasonCode,
          reasonText,
          scheduledForMs
        });
        jobId = job.id;
        void notifyVkDeferred({
          requesterUserId: params.userId,
          tokenOwnerId,
          targetName: target.name,
          targetType,
          source,
          reasonText,
          scheduledForMs,
          jobId: job.id,
          textPreview: normalized.text,
          photosCount: freshPhotosCount,
          videosCount: freshVideosCount
        }).catch(() => null);
      }
      results.push({
        targetId: target.id,
        name: target.name,
        ownerId,
        targetType,
        ok: true,
        deferred: true,
        deferredJobId: jobId || undefined,
        deferredUntilMs: scheduledForMs,
        deferredUntilIso: new Date(scheduledForMs).toISOString(),
        deferredUntilLabel: formatMskDateTime(scheduledForMs),
        deferredReasonCode: reasonCode,
        deferredReason: reasonText
      });
    };

    try {
      // Idempotent duplicate guard for automated pipelines
      if (
        dedupHashes.length > 0 &&
        (source === 'crosspost' || source === 'scenario' || source === 'parser' || source === 'rss')
      ) {
        const isDuplicate = await hasCrosspostLink(ownerId, '', dedupHashes).catch(() => false);
        if (isDuplicate) {
          results.push({
            targetId: target.id,
            name: target.name,
            ownerId,
            targetType,
            ok: true,
            attachmentsUploaded: 0,
            error: 'Пропущено: этот пост уже опубликован в данном сообществе за последние 72 часа.'
          });
          continue;
        }
      }

      // If an earlier target in this batch hit a VK cooldown error (6/9/14/29), defer immediately without hitting VK again
      const batchOwnerState = ownerHandledInBatch.get(tokenOwnerId);
      if (batchOwnerState?.cooldownUntilMs && batchOwnerState.cooldownUntilMs > Date.now()) {
        await deferTarget(
          batchOwnerState.cooldownCode || 'vk_token_cooldown',
          batchOwnerState.cooldownText || 'Аккаунт ВКонтакте временно на паузе из-за ограничений API.',
          batchOwnerState.cooldownUntilMs
        );
        continue;
      }

      // Check persisted token cooldown BEFORE uploading or staggering
      const activeCooldown = await getVkTokenCooldown(tokenOwnerId).catch(() => null);
      if (activeCooldown && activeCooldown.untilMs > Date.now()) {
        await deferTarget(
          activeCooldown.reasonCode || 'vk_token_cooldown',
          formatVkCooldownLabel(activeCooldown),
          activeCooldown.untilMs
        );
        continue;
      }

      // Automatic randomized stagger when publishing to multiple groups/profile from the SAME token
      if (batchOwnerState && shouldDefer) {
        const staggerMs = computeMultiTargetStaggerMs(
          ownerPolicy.multiTargetStaggerMin,
          ownerPolicy.multiTargetJitterSec
        );
        const scheduledMs = Math.max(Date.now(), batchOwnerState.lastSlotMs) + staggerMs;
        ownerHandledInBatch.set(tokenOwnerId, { lastSlotMs: scheduledMs });
        await deferTarget(
          'multi_target_stagger',
          `Защита от антиспама при мультипостинге: плавный сдвиг ${Math.round(staggerMs / 60_000 * 10) / 10} мин. от предыдущей стены.`,
          scheduledMs
        );
        continue;
      }

      // Pre-check rolling VK rate limits (posts / fresh media / min wall & token intervals)
      const budget = await evaluateVkPublishBudget({
        tokenOwnerId,
        targetOwnerId: ownerId,
        targetType,
        photosCount: freshPhotosCount,
        videosCount: freshVideosCount,
        docsCount: freshDocsCount,
        policy: ownerPolicy
      }).catch(() => null);

      if (budget && !budget.decision.allowed) {
        ownerHandledInBatch.set(tokenOwnerId, { lastSlotMs: budget.decision.scheduledForMs });
        await deferTarget(
          budget.decision.reasonCode,
          budget.decision.reasonText,
          budget.decision.scheduledForMs
        );
        continue;
      }

      const attachmentIds: string[] = [];
      let usedAnyCached = false;
      for (const item of classifiedMedia) {
        const cachedId = allowReuse ? currentReusable[item.url] : '';
        if (cachedId) {
          attachmentIds.push(cachedId);
          usedAnyCached = true;
          continue;
        }
        const up = await uploadSingleMedia(tokenOwnerId, groupId, item);
        attachmentIds.push(up.attachmentId);
        uploadedEvents.push(up.event);
        if (allowReuse && up.event !== 'post') {
          currentReusable[item.url] = up.attachmentId;
          saveReusableVkAttachment(tokenOwnerId, {
            attachmentId: up.attachmentId,
            kind: item.kind,
            sourceUrl: item.url,
            ownerId,
            createdAtMs: Date.now()
          });
        }
      }
      if (allowReuse && Object.keys(currentReusable).length > 0) {
        ownerReusableMap.set(tokenOwnerId, currentReusable);
      }

      if (attachmentIds.length > 1 && attachmentIds.some((a) => a.startsWith('video'))) {
        await waitForVkVideosReady(vkApiCall, tokenOwnerId, attachmentIds);
      }
      const wallBaseParams: Record<string, string | number | undefined> = {
        owner_id: ownerId,
        from_group: isGroup ? 1 : undefined,
        message: normalized.text || undefined,
        publish_date:
          params.publishDate && params.publishDate > Math.floor(Date.now() / 1000) + 60
            ? Math.floor(params.publishDate)
            : undefined
      };
      let wallRes: { post_id: number };
      try {
        wallRes = await postVkWallWithMixedFallback(vkApiCall, tokenOwnerId, wallBaseParams, attachmentIds, layoutMode);
      } catch (wallErr) {
        const wCode = wallErr instanceof VkApiError ? wallErr.code : 0;
        if (usedAnyCached && (wCode === 15 || wCode === 100 || wCode === 214)) {
          const freshIds: string[] = [];
          for (const item of classifiedMedia) {
            const up = await uploadSingleMedia(tokenOwnerId, groupId, item);
            freshIds.push(up.attachmentId);
            uploadedEvents.push(up.event);
          }
          if (freshIds.length > 1 && freshIds.some((a) => a.startsWith('video'))) {
            await waitForVkVideosReady(vkApiCall, tokenOwnerId, freshIds);
          }
          wallRes = await postVkWallWithMixedFallback(vkApiCall, tokenOwnerId, wallBaseParams, freshIds, layoutMode);
        } else {
          throw wallErr;
        }
      }

      const vkPostId = String(wallRes?.post_id || '');
      const postUrl = vkPostId ? `https://vk.com/wall${ownerId}_${vkPostId}` : undefined;
      uploadedEvents.push('post');
      ownerHandledInBatch.set(tokenOwnerId, { lastSlotMs: Date.now() });

      await recordVkUsageEvents({
        tokenOwnerId,
        targetOwnerId: ownerId,
        events: uploadedEvents
      }).catch(() => null);

      await recordCrosspostLink({
        userId: params.userId,
        targetOwnerId: ownerId,
        vkPostId,
        tgChatId: params.tgChatId,
        tgMessageId: params.tgMessageId,
        direction: 'tg_to_vk',
        contentHash
      }).catch(() => null);

      results.push({
        targetId: target.id,
        name: target.name,
        ownerId,
        targetType,
        ok: true,
        vkPostId,
        postUrl,
        attachmentsUploaded: attachmentIds.length
      });
    } catch (err) {
      // Persist any media uploads that already succeeded before failure so rolling quotas stay accurate
      if (uploadedEvents.length > 0) {
        await recordVkUsageEvents({
          tokenOwnerId,
          targetOwnerId: ownerId,
          events: uploadedEvents
        }).catch(() => null);
      }

      const errCode = err instanceof VkApiError ? err.code : 0;
      const cooldown = errCode ? getCooldownMsForVkApiError(errCode) : null;
      if (cooldown) {
        const persisted = await setVkTokenCooldown({
          tokenOwnerId,
          cooldownMs: cooldown.cooldownMs,
          reasonCode: cooldown.reasonCode,
          reasonText: cooldown.reasonText
        }).catch(() => null);
        const untilMs = persisted?.untilMs || Date.now() + cooldown.cooldownMs;
        ownerHandledInBatch.set(tokenOwnerId, {
          lastSlotMs: untilMs,
          cooldownUntilMs: untilMs,
          cooldownCode: cooldown.reasonCode,
          cooldownText: cooldown.reasonText
        });
        await deferTarget(cooldown.reasonCode, cooldown.reasonText, untilMs);
        continue;
      }

      results.push({
        targetId: target.id,
        name: target.name,
        ownerId,
        targetType,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        errorCode: errCode || undefined
      });
    }
  }

  const deferred = results.filter((r) => r.deferred).length;
  const succeeded = results.filter((r) => r.ok && !r.deferred).length;
  const failed = results.filter((r) => !r.ok).length;
  return {
    total: results.length,
    succeeded,
    deferred,
    failed,
    results
  };
}
