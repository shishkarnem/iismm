import {
  getPgDB,
  normalizeUserId,
  savePgDB,
  DEFAULT_TOKEN,
  getGalleryUploadTokenFromPg
} from '../db/postgres';
import { registerFileInStorage } from '../db/filesTable';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';
import { uploadBufferToProTalkTgf as uploadBufferToTgfClient } from '../pg/client/tgfUploadClient';
import { assertSafeExternalUrl } from '../vk/media/vkVideoProbe';
import { isTemporaryS3Url } from '../media/s3TtlClient';

const DEFAULT_TGF_UPLOAD_TOKEN = DEFAULT_TOKEN;
const MAX_GENERATED_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB database/Telegram limit

export function isPermanentProTalkTgfUrl(rawUrl: unknown): boolean {
  const clean = String(rawUrl || '').trim();
  if (!clean) return false;
  if (isTemporaryS3Url(clean)) return false;
  return /^https?:\/\/file\.pro-talk\.ru\/tgf\/[A-Za-z0-9._-]+/i.test(clean);
}

export function formatImageLogChatId(fnNumber: number | string, rawUserId?: string | number): string {
  const cleanFn = Number(fnNumber) || 829;
  const cleanUid = normalizeUserId(rawUserId || '16926299042');
  if (cleanFn === 829) {
    return `banana${cleanUid}`;
  }
  if (cleanFn === 818) {
    return `muse${cleanUid}`;
  }
  if (cleanFn === 826) {
    return `flux${cleanUid}`;
  }
  return `img${cleanFn}_${cleanUid}`;
}

function resolveMimeAndExt(mimeHint?: string, urlHint?: string): { mimeType: string; ext: string } {
  const m = String(mimeHint || '').toLowerCase().trim();
  if (m.includes('webp')) return { mimeType: 'image/webp', ext: 'webp' };
  if (m.includes('jpeg') || m.includes('jpg')) return { mimeType: 'image/jpeg', ext: 'jpg' };
  if (m.includes('gif')) return { mimeType: 'image/gif', ext: 'gif' };
  if (m.includes('png')) return { mimeType: 'image/png', ext: 'png' };

  const u = String(urlHint || '').split('?')[0].toLowerCase();
  if (u.endsWith('.webp')) return { mimeType: 'image/webp', ext: 'webp' };
  if (u.endsWith('.jpg') || u.endsWith('.jpeg')) return { mimeType: 'image/jpeg', ext: 'jpg' };
  if (u.endsWith('.gif')) return { mimeType: 'image/gif', ext: 'gif' };
  return { mimeType: 'image/png', ext: 'png' };
}

async function uploadBufferToPermanentTgf(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<string> {
  const token = getGalleryUploadTokenFromPg(DEFAULT_TGF_UPLOAD_TOKEN);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const uploaded = await uploadBufferToTgfClient({
        buffer,
        filename,
        mimeType,
        uploadToken: token,
        preserveAlpha: true
      });
      const canonical = normalizeProTalkMediaUrl(uploaded.url);
      if (isPermanentProTalkTgfUrl(canonical)) {
        return canonical;
      }
    } catch (err: any) {
      console.warn(
        `[persistGeneratedImageToGallery] TGF upload attempt ${attempt}/3 failed:`,
        err?.message || err
      );
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 900));
      }
    }
  }
  return '';
}

async function mirrorRemoteUrlViaTgfIngest(sourceUrl: string): Promise<string> {
  const token = getGalleryUploadTokenFromPg(DEFAULT_TGF_UPLOAD_TOKEN);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const parsed = assertSafeExternalUrl(sourceUrl);
      const response = await fetch('https://file.pro-talk.ru/tgf', {
        method: 'POST',
        headers: {
          'X-Upload-Token': token,
          'X-Preserve-Alpha': 'true',
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({ url: parsed.toString() }).toString(),
        signal: AbortSignal.timeout(35_000)
      });
      if (!response.ok) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200));
          continue;
        }
        return '';
      }
      const resText = await response.text();
      let candidate = '';
      try {
        const parsedJson = JSON.parse(resText);
        candidate = String(
          parsedJson?.url || parsedJson?.file_url || parsedJson?.link || parsedJson?.data?.url || ''
        ).trim();
      } catch {
        candidate = resText.trim().replace(/^["']|["']$/g, '');
      }
      const canonical = normalizeProTalkMediaUrl(candidate);
      if (isPermanentProTalkTgfUrl(canonical)) return canonical;
    } catch (err: any) {
      console.warn(
        `[persistGeneratedImageToGallery] TGF URL-ingest attempt ${attempt}/2 failed:`,
        err?.message || err
      );
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
  }
  return '';
}

async function downloadRemoteImageSafely(remoteUrl: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const parsed = assertSafeExternalUrl(remoteUrl);
      const dlRes = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(35_000)
      });
      if (!dlRes.ok) {
        if (attempt < 3 && (dlRes.status >= 500 || dlRes.status === 429 || dlRes.status === 404)) {
          await new Promise((r) => setTimeout(r, attempt * 900));
          continue;
        }
        return null;
      }
      if (dlRes.url) {
        assertSafeExternalUrl(dlRes.url);
      }
      const declaredLen = Number(dlRes.headers.get('content-length') || 0);
      if (declaredLen > MAX_GENERATED_IMAGE_BYTES) {
        console.warn('[persistGeneratedImageToGallery] Image exceeds 20 MB limit:', declaredLen);
        return null;
      }
      const contentType = (dlRes.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        console.warn('[persistGeneratedImageToGallery] Unexpected non-image content-type:', contentType);
        return null;
      }
      const arrBuf = await dlRes.arrayBuffer();
      const buffer = Buffer.from(arrBuf);
      if (buffer.length === 0 || buffer.length > MAX_GENERATED_IMAGE_BYTES) {
        return null;
      }
      return { buffer, contentType };
    } catch (err: any) {
      console.warn(
        `[persistGeneratedImageToGallery] Download attempt ${attempt}/3 failed:`,
        err?.message || err
      );
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, attempt * 900));
      }
    }
  }
  return null;
}

export interface PersistGeneratedImageParams {
  imageUrl: string;
  originalUrl?: string;
  userId?: string | number;
  fnNumber: number;
  mimeTypeHint?: string;
  width?: number;
  height?: number;
  prompt?: string;
  hostProtocol?: { host: string; protocol: string };
}

export interface PersistGeneratedImageResult {
  publicUrl: string;
  galleryShortUrl?: string;
  fileId?: number;
  isPermanent?: boolean;
}

/**
 * Downloads every AI-generated image (829, 787 Free, 621 Grok, 826 Flux, 791 GPT, 818 Muse),
 * including temporary ProTalk S3 (/s3f/) links, external CDN URLs, and base64 data URIs,
 * uploads it permanently to ProTalk TGF storage (https://file.pro-talk.ru/tgf/...),
 * and registers the permanent URL in `file_storage` + `files` (folder «Картинки»).
 */
export async function persistGeneratedImageToGallery(
  params: PersistGeneratedImageParams
): Promise<PersistGeneratedImageResult> {
  const rawImageUrl = String(params.imageUrl || '').trim();
  if (!rawImageUrl) {
    return { publicUrl: '', isPermanent: false };
  }

  const cleanUid = normalizeUserId(params.userId || '16926299042');
  const fnNum = Number(params.fnNumber) || 621;
  const stamp = Date.now();
  const rand = Math.random().toString(36).substring(2, 7);

  const fallbackHost = (process.env.APP_URL || 'https://iismm.ru')
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  const resolvedHost =
    params.hostProtocol?.host && !params.hostProtocol.host.includes('localhost')
      ? params.hostProtocol.host
      : params.hostProtocol?.host || fallbackHost || 'iismm.ru';
  const resolvedProtocol =
    params.hostProtocol?.protocol || (resolvedHost.includes('localhost') ? 'http' : 'https');

  let finalPublicUrl = rawImageUrl;
  let detectedMime = params.mimeTypeHint || 'image/png';
  let detectedSize = 0;
  let filename = `ai_${fnNum}_${stamp}_${rand}.png`;
  let isPermanent = false;

  try {
    // Case 1: Base64 data URI (e.g. function 787 with response_format = b64_json)
    const dataMatch = rawImageUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
    if (dataMatch) {
      const { mimeType, ext } = resolveMimeAndExt(dataMatch[1]);
      detectedMime = mimeType;
      filename = `ai_${fnNum}_${stamp}_${rand}.${ext}`;
      const buf = Buffer.from(dataMatch[2], 'base64');
      detectedSize = buf.length;

      const tgfUrl = await uploadBufferToPermanentTgf(buf, filename, mimeType);
      if (tgfUrl) {
        finalPublicUrl = tgfUrl;
        isPermanent = true;
      } else {
        throw new Error('Не удалось сохранить сгенерированное изображение в постоянное хранилище.');
      }
    } else if (/^https?:\/\//i.test(rawImageUrl)) {
      // Case 2: Remote HTTP(S) URL (including temporary https://file.pro-talk.ru/s3f/...!)
      const normalizedCandidate = normalizeProTalkMediaUrl(rawImageUrl);
      const { mimeType, ext } = resolveMimeAndExt(params.mimeTypeHint, normalizedCandidate);
      detectedMime = mimeType;
      filename = `ai_${fnNum}_${stamp}_${rand}.${ext}`;
      finalPublicUrl = normalizedCandidate;

      if (isPermanentProTalkTgfUrl(normalizedCandidate)) {
        // Already on permanent /tgf/ storage — only check file size optionally
        isPermanent = true;
        try {
          const parsed = assertSafeExternalUrl(normalizedCandidate);
          const headRes = await fetch(parsed.toString(), {
            method: 'HEAD',
            signal: AbortSignal.timeout(8000)
          });
          if (headRes.ok) {
            const len = Number(headRes.headers.get('content-length') || 0);
            if (len > 0) detectedSize = len;
            const ct = headRes.headers.get('content-type');
            if (ct) {
              const resolved = resolveMimeAndExt(ct, normalizedCandidate);
              detectedMime = resolved.mimeType;
              filename = `ai_${fnNum}_${stamp}_${rand}.${resolved.ext}`;
            }
          }
        } catch {}
      } else {
        // Temporary URL (/s3f/, filestore, or external AI CDN) — download & re-upload to permanent /tgf/
        const downloaded = await downloadRemoteImageSafely(normalizedCandidate);
        if (downloaded) {
          const resolved = resolveMimeAndExt(downloaded.contentType || mimeType, normalizedCandidate);
          detectedMime = resolved.mimeType;
          filename = `ai_${fnNum}_${stamp}_${rand}.${resolved.ext}`;
          detectedSize = downloaded.buffer.length;

          const mirrored = await uploadBufferToPermanentTgf(
            downloaded.buffer,
            filename,
            detectedMime
          );
          if (mirrored) {
            finalPublicUrl = mirrored;
            isPermanent = true;
          }
        }

        // Secondary fallback: ask ProTalk TGF server to fetch & persist the URL directly
        if (!isPermanent) {
          const ingestUrl = await mirrorRemoteUrlViaTgfIngest(normalizedCandidate);
          if (ingestUrl) {
            finalPublicUrl = ingestUrl;
            isPermanent = true;
          }
        }
      }
    } else if (rawImageUrl.startsWith('/')) {
      finalPublicUrl =
        normalizeProTalkMediaUrl(rawImageUrl) || `${resolvedProtocol}://${resolvedHost}${rawImageUrl}`;
      isPermanent = isPermanentProTalkTgfUrl(finalPublicUrl);
    }

    // Never register temporary /s3f/ URLs or raw data URIs as permanent records in file_storage/files
    if (!finalPublicUrl || isTemporaryS3Url(finalPublicUrl) || /^data:/i.test(finalPublicUrl)) {
      console.warn(
        `[persistGeneratedImageToGallery] Skipped registering non-permanent URL for fn=${fnNum}:`,
        finalPublicUrl.slice(0, 120)
      );
      return {
        publicUrl: finalPublicUrl,
        isPermanent: false
      };
    }

    const pgDb = await getPgDB();
    const record = registerFileInStorage(pgDb, {
      userId: cleanUid,
      name: filename,
      originalUrl: finalPublicUrl,
      mimeType: detectedMime,
      fileSize: detectedSize,
      hostProtocol: { host: resolvedHost, protocol: resolvedProtocol }
    });
    savePgDB();

    return {
      publicUrl: finalPublicUrl,
      galleryShortUrl: record?.short_url,
      fileId: record?.id,
      isPermanent: true
    };
  } catch (err: any) {
    console.warn('[persistGeneratedImageToGallery] Warning:', err?.message || err);
    return { publicUrl: finalPublicUrl, isPermanent };
  }
}
