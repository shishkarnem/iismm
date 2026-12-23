import { getVkServerConfig } from './vkConfig';
import {
  VkTargetRow,
  listVkTargets,
  recordCrosspostLink
} from './vkDb';
import { getValidVkAccessToken, sha256Hex } from './vkAuthService';
import {
  VK_MAX_VIDEO_BYTES,
  VkAttachmentLayoutMode,
  VkVideoKindMode,
  clampVkVideoMeta
} from './media/vkTextSanitizer';
import {
  convertVideoToVertical9x16,
  downloadMediaToTempFile,
  probeVideoFile,
  safeUnlink
} from './media/vkVideoProbe';
import { uploadVkClipStream, uploadVkVideoStream } from './media/vkClipsAndStreaming';

const VK_MAX_TEXT_LENGTH = 16350;
const VK_MAX_ATTACHMENTS = 10;
const VK_RATE_INTERVAL_MS = 360;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_VIDEO_BYTES = VK_MAX_VIDEO_BYTES; // 1 GB streaming
const MAX_DOC_BYTES = 50 * 1024 * 1024;

const globalRateStore = globalThis as typeof globalThis & {
  __vkRateLastCall?: Map<string, number>;
};
const rateLastCall = (globalRateStore.__vkRateLastCall ??= new Map<string, number>());

async function waitVkRateLimit(userId: string): Promise<void> {
  const key = String(userId || 'global');
  const now = Date.now();
  const prev = rateLastCall.get(key) || 0;
  const nextAllowed = Math.max(now, prev + VK_RATE_INTERVAL_MS);
  rateLastCall.set(key, nextAllowed);
  const delay = nextAllowed - now;
  if (delay > 0) {
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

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
  httpMethod: 'GET' | 'POST' = 'POST'
): Promise<T> {
  const token = await getValidVkAccessToken(userId);
  if (!token) {
    throw new VkApiError('Токен ВКонтакте недоступен или истек. Перепривяжите профиль в кабинете.', 5);
  }

  const cfg = await getVkServerConfig();
  await waitVkRateLimit(userId);

  const search = new URLSearchParams();
  search.set('access_token', token);
  search.set('v', cfg.apiVersion || '5.199');
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    search.set(k, typeof v === 'boolean' ? (v ? '1' : '0') : String(v));
  }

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
    let friendly = rawMsg;
    if (code === 15 || code === 7 || code === 27) {
      friendly = `Недостаточно прав для «${method}» (код ${code}). Дождитесь подтверждения расширенных доступов от поддержки ВКонтакте.`;
    } else if (code === 6) {
      friendly = 'Слишком много запросов к ВКонтакте в секунду. Повторите попытку чуть позже.';
    } else if (code === 14) {
      friendly = 'ВКонтакте запросил подтверждение капчи. Попробуйте позже.';
    } else if (code === 214) {
      friendly = 'Публикация на этой стене запрещена настройками приватности или ролью аккаунта.';
    } else if (code === 5) {
      friendly = 'Сессия ВКонтакте устарела. Нажмите «Перепривязать ВКонтакте».';
    }
    throw new VkApiError(friendly, code);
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

export async function fetchSafeMediaBuffer(
  mediaUrl: string,
  maxBytes: number
): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  let parsed: URL;
  try {
    parsed = new URL(String(mediaUrl || '').trim());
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
  const rawName = parsed.pathname.split('/').pop() || 'file';
  const safeName = decodeURIComponent(rawName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'media_file';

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

export async function uploadPhotoForWall(
  userId: string,
  groupId: string | null,
  mediaUrl: string
): Promise<string> {
  const server = await vkApiCall<{ upload_url: string }>(
    userId,
    'photos.getWallUploadServer',
    groupId ? { group_id: groupId } : {}
  );
  if (!server?.upload_url) {
    throw new VkApiError('VK API не вернул адрес загрузки фотографии.');
  }

  const file = await fetchSafeMediaBuffer(mediaUrl, MAX_IMAGE_BYTES);
  const ext = file.filename.includes('.') ? file.filename : `${file.filename}.jpg`;
  const form = new FormData();
  form.append('photo', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), ext);

  const upRes = await fetch(server.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(45_000)
  });
  const upJson = await upRes.json().catch(() => ({} as any));
  if (!upRes.ok || !upJson?.photo || upJson.photo === '[]') {
    throw new VkApiError('Не удалось загрузить фотографию на сервер ВКонтакте.');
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

export async function uploadVideoForWall(
  userId: string,
  groupId: string | null,
  mediaUrl: string,
  title?: string,
  description?: string
): Promise<string> {
  const saveRes = await vkApiCall<{ upload_url: string; video_id: number; owner_id: number }>(
    userId,
    'video.save',
    {
      name: (title || 'Видео из ИИSMM').slice(0, 128),
      description: (description || '').slice(0, 500),
      wallpost: 0,
      ...(groupId ? { group_id: groupId } : {})
    }
  );
  if (!saveRes?.upload_url || !saveRes?.video_id) {
    throw new VkApiError('VK API не вернул адрес загрузки видео.');
  }

  const file = await fetchSafeMediaBuffer(mediaUrl, MAX_VIDEO_BYTES);
  const ext = file.filename.includes('.') ? file.filename : `${file.filename}.mp4`;
  const form = new FormData();
  // Critical VK API requirement: multipart field name must be `video_file`
  form.append('video_file', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), ext);

  const upRes = await fetch(saveRes.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(120_000)
  });
  const upJson = await upRes.json().catch(() => ({} as any));
  if (!upRes.ok || upJson?.error) {
    throw new VkApiError(
      upJson?.error_msg || 'Не удалось загрузить видеофайл на сервер ВКонтакте.'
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
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(file.buffer)], { type: file.contentType }), file.filename);

  const upRes = await fetch(server.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(60_000)
  });
  const upJson = await upRes.json().catch(() => ({} as any));
  if (!upRes.ok || !upJson?.file) {
    throw new VkApiError('Не удалось загрузить документ на сервер ВКонтакте.');
  }

  const saved = await vkApiCall<{ type?: string; doc?: { owner_id: number; id: number } }>(
    userId,
    'docs.save',
    {
      file: upJson.file,
      title: (title || file.filename).slice(0, 128)
    }
  );
  const doc = saved?.doc;
  if (!doc?.id) {
    throw new VkApiError('VK API не сохранил загруженный документ.');
  }
  return `doc${doc.owner_id}_${doc.id}`;
}

/**
 * Converts Telegram/Rich/Markdown text into clean plain text acceptable by VK `wall.post`.
 * Preserves links, line breaks, and emoji while capping at 16,350 chars and 10 media URLs.
 */
export function convertTelegramToVkPost(
  rawText: string,
  mediaUrls: string[] = []
): { text: string; mediaUrls: string[] } {
  let out = String(rawText || '');

  // Preserve anchor href alongside text
  out = out.replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
    const cleanLabel = String(label || '').replace(/<[^>]+>/g, '').trim();
    const cleanHref = String(href || '').trim();
    if (!cleanHref) return cleanLabel;
    if (!cleanLabel || cleanLabel === cleanHref) return cleanHref;
    return `${cleanLabel} (${cleanHref})`;
  });

  // Unwrap Telegram custom containers & common HTML tags
  out = out
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote|details|summary)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<\/?(tg-collage|tg-slideshow|tg-spoiler|strong|b|em|i|u|s|code|pre|span|p|div|ul|ol|h[1-6]|blockquote|details|summary|figure|figcaption)[^>]*>/gi, '')
    .replace(/<img[^>]*>/gi, '')
    .replace(/<[^>]+>/g, '');

  // Decode common HTML entities
  out = out
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  // Convert Markdown links & strip formatting syntax
  out = out
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/~~([^~]+)~~/g, '$1')
    .replace(/\|\|([^|]+)\|\|/g, '$1')
    .replace(/`{3}[\s\S]*?`{3}/g, (block) => block.replace(/`{3}[a-zA-Z0-9_-]*\n?|`{3}/g, '').trim())
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (out.length > VK_MAX_TEXT_LENGTH) {
    out = `${out.slice(0, VK_MAX_TEXT_LENGTH - 3).trimEnd()}...`;
  }

  const cleanUrls = Array.from(
    new Set(
      (mediaUrls || [])
        .map((u) => String(u || '').trim())
        .filter((u) => /^https?:\/\//i.test(u))
    )
  ).slice(0, VK_MAX_ATTACHMENTS);

  return { text: out, mediaUrls: cleanUrls };
}

export interface VkPublishTargetResult {
  targetId: string;
  name: string;
  ownerId: string;
  targetType: 'user' | 'group';
  ok: boolean;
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
  videoTitle?: string;
  videoDescription?: string;
  primaryAttachmentsMode?: VkAttachmentLayoutMode;
  videoKindMode?: VkVideoKindMode;
  autoConvertSquareToClip?: boolean;
  publishDate?: number;
}): Promise<{
  total: number;
  succeeded: number;
  failed: number;
  results: VkPublishTargetResult[];
}> {
  const allTargets = await listVkTargets(params.userId);
  let selected: VkTargetRow[];

  if (Array.isArray(params.targetIds) && params.targetIds.length > 0) {
    const idSet = new Set(params.targetIds.map(String));
    selected = allTargets.filter((t) => idSet.has(t.id) || idSet.has(String(t.owner_id)));
  } else {
    selected = allTargets.filter((t) => Number(t.is_selected || 0) === 1);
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

  const contentHash = normalized.text ? sha256Hex(normalized.text.slice(0, 500)) : '';
  const results: VkPublishTargetResult[] = [];

  for (const target of selected) {
    const isGroup = target.target_type === 'group';
    const groupId = isGroup ? target.group_id : null;
    const ownerId = String(target.owner_id);

    try {
      const attachmentIds: string[] = [];
      for (const mediaUrl of cappedUrls) {
        const kind = classifyMediaUrl(mediaUrl);
        if (kind === 'photo') {
          attachmentIds.push(await uploadPhotoForWall(params.userId, groupId, mediaUrl));
        } else if (kind === 'video') {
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
                vkApiCall,
                userId: params.userId,
                groupId,
                filePath: uploadPath,
                filename: downloaded.filename,
                title: sharedVideoMeta.title,
                description: sharedVideoMeta.description,
                convertedToVertical: converted
              });
              attachmentIds.push(up.attachmentId);
            } else {
              const up = await uploadVkVideoStream({
                vkApiCall,
                userId: params.userId,
                groupId,
                filePath: uploadPath,
                filename: downloaded.filename,
                title: sharedVideoMeta.title,
                description: sharedVideoMeta.description
              });
              attachmentIds.push(up.attachmentId);
            }
          } finally {
            await safeUnlink(rawTempPath);
            await safeUnlink(convertedTempPath);
          }
        } else {
          attachmentIds.push(await uploadDocForWall(params.userId, groupId, mediaUrl));
        }
      }

      const wallParams: Record<string, string | number | undefined> = {
        owner_id: ownerId,
        from_group: isGroup ? 1 : undefined,
        message: normalized.text || undefined,
        attachments: attachmentIds.length > 0 ? attachmentIds.join(',') : undefined,
        primary_attachments_mode: attachmentIds.length > 1 ? layoutMode : undefined,
        publish_date:
          params.publishDate && params.publishDate > Math.floor(Date.now() / 1000) + 60
            ? Math.floor(params.publishDate)
            : undefined
      };

      const wallRes = await vkApiCall<{ post_id: number }>(params.userId, 'wall.post', wallParams);
      const vkPostId = String(wallRes?.post_id || '');
      const postUrl = vkPostId ? `https://vk.com/wall${ownerId}_${vkPostId}` : undefined;

      await recordCrosspostLink({
        userId: params.userId,
        targetOwnerId: ownerId,
        vkPostId,
        direction: 'tg_to_vk',
        contentHash
      }).catch(() => null);

      results.push({
        targetId: target.id,
        name: target.name,
        ownerId,
        targetType: isGroup ? 'group' : 'user',
        ok: true,
        vkPostId,
        postUrl,
        attachmentsUploaded: attachmentIds.length
      });
    } catch (err) {
      results.push({
        targetId: target.id,
        name: target.name,
        ownerId,
        targetType: isGroup ? 'group' : 'user',
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        errorCode: err instanceof VkApiError ? err.code : undefined
      });
    }
  }

  const succeeded = results.filter((r) => r.ok).length;
  return {
    total: results.length,
    succeeded,
    failed: results.length - succeeded,
    results
  };
}
