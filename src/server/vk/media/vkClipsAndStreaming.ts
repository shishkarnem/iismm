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

/**
 * Streams a file from disk to a VK upload server URL without buffering up to 1 GB in RAM.
 */
async function postFileStreamToVk(
  uploadUrl: string,
  fieldName: string,
  filePath: string,
  filename: string
): Promise<any> {
  assertSafeExternalUrl(uploadUrl);
  const stat = await fs.promises.stat(filePath);
  const form = new FormDataPkg();
  form.append(fieldName, fs.createReadStream(filePath), {
    filename: filename || 'video.mp4',
    knownLength: stat.size
  });

  const parsed = new URL(uploadUrl);
  const isHttps = parsed.protocol === 'https:';
  const httpMod = isHttps ? await import('https') : await import('http');

  return await new Promise((resolve, reject) => {
    const req = httpMod.request(
      uploadUrl,
      {
        method: 'POST',
        headers: form.getHeaders(),
        timeout: 300_000
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          try {
            const json = JSON.parse(text);
            if ((res.statusCode || 500) >= 400 || json?.error) {
              reject(new Error(json?.error_msg || `Ошибка загрузки видео (HTTP ${res.statusCode})`));
              return;
            }
            resolve(json);
          } catch {
            if ((res.statusCode || 500) >= 400) {
              reject(new Error(`Ошибка загрузки видео (HTTP ${res.statusCode})`));
              return;
            }
            resolve({ raw: text });
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Превышено время ожидания загрузки видео во ВКонтакте.'));
    });
    req.on('error', reject);
    form.pipe(req);
  });
}

/**
 * Streams a regular VK Video (up to 1 GB) using `video.save` with `video_file` field.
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

  await postFileStreamToVk(saveRes.upload_url, 'video_file', params.filePath, params.filename);

  return {
    attachmentId: `video${saveRes.owner_id}_${saveRes.video_id}`,
    kind: 'video',
    ownerId: Number(saveRes.owner_id),
    videoId: Number(saveRes.video_id)
  };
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

    await postFileStreamToVk(createRes.upload_url, 'video_file', params.filePath, params.filename);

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
    console.warn(
      '[VK Clips] shortVideo fallback to video.save:',
      err instanceof Error ? err.message : String(err)
    );
    const fallback = await uploadVkVideoStream(params);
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
