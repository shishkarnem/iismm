import fs from 'fs';
import FormDataPkg from 'form-data';
import { uploadBufferToProTalkTgf } from '../../pg/client/tgfUploadClient';
import { assertSafeExternalUrl } from './vkVideoProbe';
import { VK_MAX_IMAGE_BYTES, clampVkVideoMeta } from './vkTextSanitizer';

export interface VkStreamUploadResult {
  attachmentId: string;
  kind: 'video' | 'clip';
  ownerId: number;
  videoId: number;
  convertedToVertical?: boolean;
}

function guessVideoContentType(filename: string): string {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  return 'video/mp4';
}

function summarizeVkUploadBody(rawText: string): string {
  const text = String(rawText || '').trim();
  if (!text) return '';
  if (/<!doctype|<html/i.test(text)) {
    const titleMatch = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      return titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 160);
    }
    const h1Match = text.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    if (h1Match?.[1]) {
      return h1Match[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
    }
    return 'Внутренняя ошибка сервера загрузки ВКонтакте';
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, 220);
}

class VkUploadHttpError extends Error {
  statusCode: number;
  retryable: boolean;
  constructor(message: string, statusCode: number, retryable: boolean) {
    super(message);
    this.name = 'VkUploadHttpError';
    this.statusCode = statusCode;
    this.retryable = retryable;
  }
}

/**
 * Streams a file from disk to a VK upload server URL without buffering up to 1 GB in RAM.
 * Always sends explicit Content-Length and video MIME Content-Type because VK/OKCDN Tomcat
 * endpoints (e.g. `vum.okcdn.ru/upload.do`) reject chunked multipart uploads with HTTP 500.
 */
async function postFileStreamToVk(
  uploadUrl: string,
  fieldName: string,
  filePath: string,
  filename: string
): Promise<any> {
  assertSafeExternalUrl(uploadUrl);
  const stat = await fs.promises.stat(filePath);
  const safeAsciiName = /^[a-zA-Z0-9._-]{1,40}$/.test(filename || '') ? filename : 'video.mp4';
  const contentType = guessVideoContentType(safeAsciiName);
  const form = new FormDataPkg();
  const readStream = fs.createReadStream(filePath);
  form.append(fieldName, readStream, {
    filename: safeAsciiName,
    contentType,
    knownLength: stat.size
  });

  const contentLength = await new Promise<number>((resolve, reject) => {
    form.getLength((err, length) => (err ? reject(err) : resolve(length)));
  }).catch(() => 0);

  const headers: Record<string, string | number> = {
    ...form.getHeaders()
  };
  if (contentLength > 0) {
    headers['Content-Length'] = contentLength;
  }

  const parsed = new URL(uploadUrl);
  const isHttps = parsed.protocol === 'https:';
  const httpMod = isHttps ? await import('https') : await import('http');

  return await new Promise((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      readStream.destroy();
      reject(err);
    };

    const req = httpMod.request(
      uploadUrl,
      {
        method: 'POST',
        headers,
        timeout: 300_000
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          if (settled) return;
          const status = res.statusCode || 500;
          const text = Buffer.concat(chunks).toString('utf8');
          const snippet = summarizeVkUploadBody(text);
          const isRetryableStatus = status >= 500 || status === 429 || status === 408;
          try {
            const json = JSON.parse(text);
            if (status >= 400 || json?.error) {
              const codePart = json?.error_code ? ` (код ${json.error_code})` : '';
              const msgPart =
                json?.error_msg ||
                (typeof json?.error === 'string' ? json.error : json?.error?.error_msg) ||
                snippet ||
                `HTTP ${status}`;
              settled = true;
              reject(
                new VkUploadHttpError(
                  `Ошибка загрузки видео на сервер ВК (HTTP ${status})${codePart}: ${msgPart}`,
                  status,
                  isRetryableStatus
                )
              );
              return;
            }
            settled = true;
            resolve(json);
          } catch {
            if (status >= 400) {
              settled = true;
              reject(
                new VkUploadHttpError(
                  `Ошибка загрузки видео на сервер ВК (HTTP ${status})${snippet ? `: ${snippet}` : ''}`,
                  status,
                  isRetryableStatus
                )
              );
              return;
            }
            settled = true;
            resolve({ raw: text });
          }
        });
      }
    );
    readStream.on('error', (err) => fail(err));
    req.on('timeout', () => {
      req.destroy(new VkUploadHttpError('Превышено время ожидания загрузки видео во ВКонтакте.', 408, true));
    });
    req.on('error', (err) => {
      const retryable = err instanceof VkUploadHttpError ? err.retryable : true;
      fail(
        err instanceof VkUploadHttpError
          ? err
          : new VkUploadHttpError(
              `Ошибка соединения при загрузке видео в ВК: ${err.message}`,
              0,
              retryable
            )
      );
    });
    form.pipe(req);
  });
}

/**
 * Streams a regular VK Video (up to 1 GB) using `video.save` with `video_file` field.
 * Retries once with a fresh upload server on transient 5xx/network errors and cleans up orphaned video IDs.
 */
export async function uploadVkVideoStream(params: {
  vkApiCall: <T = any>(userId: string, method: string, params?: Record<string, any>) => Promise<T>;
  userId: string;
  groupId: string | null;
  filePath: string;
  filename: string;
  title?: string;
  description?: string;
}): Promise<VkStreamUploadResult> {
  const meta = clampVkVideoMeta(params.title, params.description);
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const saveRes = await params.vkApiCall<{ upload_url: string; video_id: number; owner_id: number }>(
      params.userId,
      'video.save',
      {
        name: meta.title,
        description: meta.description,
        wallpost: 0,
        ...(params.groupId ? { group_id: params.groupId } : {})
      }
    );
    if (!saveRes?.upload_url || !saveRes?.video_id) {
      throw new Error('VK API не вернул адрес загрузки видео.');
    }

    try {
      await postFileStreamToVk(saveRes.upload_url, 'video_file', params.filePath, params.filename || 'video.mp4');
      return {
        attachmentId: `video${saveRes.owner_id}_${saveRes.video_id}`,
        kind: 'video',
        ownerId: Number(saveRes.owner_id),
        videoId: Number(saveRes.video_id)
      };
    } catch (err) {
      lastError = err;
      // Remove orphaned placeholder video created by `video.save`
      await params
        .vkApiCall(params.userId, 'video.delete', {
          owner_id: saveRes.owner_id,
          video_id: saveRes.video_id
        })
        .catch(() => null);

      const retryable = !(err instanceof VkUploadHttpError) || err.retryable;
      if (attempt < 2 && retryable) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Не удалось загрузить видео во ВКонтакте.');
}

/**
 * Streams a vertical VK Clip (9:16, 3–180s, <= 1 GB) using `shortVideo.create` -> upload -> edit -> publish.
 * Falls back gracefully to `video.save` if VK app lacks `shortVideo` permissions.
 */
export async function uploadVkClipStream(params: {
  vkApiCall: <T = any>(userId: string, method: string, params?: Record<string, any>) => Promise<T>;
  userId: string;
  groupId: string | null;
  filePath: string;
  filename: string;
  title?: string;
  description?: string;
  convertedToVertical?: boolean;
}): Promise<VkStreamUploadResult> {
  const stat = await fs.promises.stat(params.filePath);
  const meta = clampVkVideoMeta(params.title, params.description);
  const clipDesc = (meta.description || meta.title).slice(0, 5000);
  let createdClip: { owner_id: number; video_id: number } | null = null;

  try {
    const createRes = await params.vkApiCall<{ upload_url: string; video_id: number; owner_id: number }>(
      params.userId,
      'shortVideo.create',
      {
        file_size: stat.size,
        description: clipDesc,
        ...(params.groupId ? { group_id: params.groupId } : {})
      }
    );
    if (!createRes?.upload_url || !createRes?.video_id) {
      throw new Error('shortVideo.create не вернул upload_url');
    }
    createdClip = { owner_id: createRes.owner_id, video_id: createRes.video_id };

    await postFileStreamToVk(createRes.upload_url, 'video_file', params.filePath, 'clip.mp4');

    // Wait briefly for VK clip encoding pipeline before edit/publish
    await new Promise((r) => setTimeout(r, 2500));
    await params.vkApiCall(params.userId, 'shortVideo.edit', {
      owner_id: createRes.owner_id,
      video_id: createRes.video_id,
      description: clipDesc
    }).catch(() => null);

    await params.vkApiCall(params.userId, 'shortVideo.publish', {
      owner_id: createRes.owner_id,
      video_id: createRes.video_id,
      wallpost: 0,
      copyright: 0
    }).catch(() => null);

    return {
      attachmentId: `video${createRes.owner_id}_${createRes.video_id}`,
      kind: 'clip',
      ownerId: Number(createRes.owner_id),
      videoId: Number(createRes.video_id),
      convertedToVertical: params.convertedToVertical
    };
  } catch (err) {
    if (createdClip) {
      await params
        .vkApiCall(params.userId, 'video.delete', {
          owner_id: createdClip.owner_id,
          video_id: createdClip.video_id
        })
        .catch(() => null);
    }
    console.warn(
      '[VK Clips] shortVideo fallback to video.save:',
      err instanceof Error ? err.message : String(err)
    );
    const fallback = await uploadVkVideoStream({
      ...params,
      filename: 'video.mp4'
    });
    return { ...fallback, convertedToVertical: params.convertedToVertical };
  }
}

/**
 * Downloads a temporary VK photo URL (`vkuserphoto.net`) and saves it to permanent ProTalk TGF storage
 * so links never expire and can be safely used as Image Builder reference images.
 */
export async function persistVkImageToGallery(vkImageUrl: string): Promise<string> {
  const parsed = assertSafeExternalUrl(vkImageUrl);
  const res = await fetch(parsed.toString(), {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000)
  });
  if (!res.ok) {
    throw new Error(`Не удалось скачать картинку из ВКонтакте (HTTP ${res.status}).`);
  }
  const len = Number(res.headers.get('content-length') || 0);
  if (len > VK_MAX_IMAGE_BYTES) {
    throw new Error('Картинка превышает допустимый размер (20 МБ).');
  }
  const arrayBuf = await res.arrayBuffer();
  if (arrayBuf.byteLength > VK_MAX_IMAGE_BYTES || arrayBuf.byteLength === 0) {
    throw new Error('Некорректный размер картинки из ВКонтакте.');
  }
  const contentType = res.headers.get('content-type') || 'image/jpeg';
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  const uploaded = await uploadBufferToProTalkTgf({
    buffer: Buffer.from(arrayBuf),
    filename: `vk_import_${Date.now()}.${ext}`,
    mimeType: contentType
  });
  if (!uploaded?.url) {
    throw new Error('Не удалось сохранить картинку в постоянную галерею.');
  }
  return uploaded.url;
}

/**
 * Waits briefly for newly uploaded VK videos/clips to finish initial registration on VK servers
 * before attaching them together in a single `wall.post` call (prevents VK from silently dropping
 * the 2nd+ video in multi-video or mixed photo+video albums).
 */
export async function waitForVkVideosReady(
  vkApiCall: <T = any>(userId: string, method: string, params?: Record<string, any>) => Promise<T>,
  userId: string,
  attachmentIds: string[]
): Promise<void> {
  const videoRefs = attachmentIds
    .filter((id) => /^video-?\d+_\d+$/.test(id))
    .map((id) => id.replace(/^video/, ''));
  if (videoRefs.length === 0) return;

  const deadline = Date.now() + 18_000;
  // Always allow a brief settling pause when attaching multiple media items with videos
  await new Promise((r) => setTimeout(r, 2000));

  while (Date.now() < deadline) {
    try {
      const resp = await vkApiCall<{ items?: Array<{ id?: number; owner_id?: number; processing?: number }> }>(
        userId,
        'video.get',
        { videos: videoRefs.join(','), count: videoRefs.length }
      );
      const items = Array.isArray(resp?.items) ? resp.items : [];
      const stillProcessing = items.some((it) => Number(it?.processing || 0) === 1);
      if (items.length >= videoRefs.length && !stillProcessing) {
        return;
      }
    } catch {
      // Non-fatal: continue with wall.post fallback if video.get is restricted
      return;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
}

/**
 * Executes `wall.post` and cleanly retries without `primary_attachments_mode` if VK rejects
 * `carousel` on mixed video+photo or multi-video albums.
 */
export async function postVkWallWithMixedFallback(
  vkApiCall: <T = any>(userId: string, method: string, params?: Record<string, any>) => Promise<T>,
  userId: string,
  baseParams: Record<string, string | number | undefined>,
  attachmentIds: string[],
  layoutMode: 'carousel' | 'grid'
): Promise<{ post_id: number }> {
  const hasVideo = attachmentIds.some((a) => a.startsWith('video'));
  const paramsWithMode: Record<string, string | number | undefined> = {
    ...baseParams,
    attachments: attachmentIds.length > 0 ? attachmentIds.join(',') : undefined,
    primary_attachments_mode: attachmentIds.length > 1 ? layoutMode : undefined
  };

  try {
    return await vkApiCall<{ post_id: number }>(userId, 'wall.post', paramsWithMode);
  } catch (err: any) {
    const code = Number(err?.code || 0);
    if (attachmentIds.length > 1 && (code === 100 || hasVideo)) {
      const fallbackParams: Record<string, string | number | undefined> = {
        ...baseParams,
        attachments: attachmentIds.join(',')
      };
      return await vkApiCall<{ post_id: number }>(userId, 'wall.post', fallbackParams);
    }
    throw err;
  }
}

