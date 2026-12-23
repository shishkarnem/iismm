import { normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';
import { isVideoMediaUrl } from '../../../utils/urlUtils';
import { registerFileInStorage } from '../../db/filesTable';
import { flushPendingPgWrites, getPgDB, savePgDB } from '../../db/postgres';
import { uploadBufferToProTalkTgf } from '../../pg/client/tgfUploadClient';
import { isJunkRssMediaUrl } from '../rssFeedParser';
import {
  AUTO_COMPRESS_MAX_DURATION_SEC,
  AUTO_COMPRESS_MAX_INPUT_BYTES,
  TG_SAFE_VIDEO_MAX_BYTES,
  TG_SAFE_VIDEO_TARGET_MB,
  isTemporaryS3Url
} from '../../media/s3TtlClient';
import { processAndStoreCompressedVideo } from '../../media/videoCompressService';
import { downloadMediaToTempFile, probeVideoFile, safeUnlink } from '../../vk/media/vkVideoProbe';

export function inspectMediaBufferSafety(
  buffer: Buffer,
  contentType: string,
  cleanUrl: string
): { valid: boolean; kind: 'photo' | 'video'; mimeType: string; ext: string } {
  if (!buffer || buffer.length < 400 || buffer.length > 20 * 1024 * 1024) {
    return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  }
  const ctype = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (
    ctype.startsWith('text/') ||
    ctype.includes('html') ||
    ctype.includes('xml') ||
    ctype.includes('json') ||
    ctype.includes('svg') ||
    ctype.includes('icon')
  ) {
    return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  }

  // Reject HTML / XML / SVG masquerading with wrong header
  const headAscii = buffer.subarray(0, Math.min(256, buffer.length)).toString('utf8').trim().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<?xml')
  ) {
    return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  }

  // Check MP4 / MOV / WebM magic bytes
  const hasFtyp = buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  const hasEbml =
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3;
  if (hasFtyp || hasEbml) {
    const ext = hasEbml ? 'webm' : ctype.includes('quicktime') ? 'mov' : 'mp4';
    const mimeType = ctype.startsWith('video/') ? ctype : hasEbml ? 'video/webm' : 'video/mp4';
    return { valid: true, kind: 'video', mimeType, ext };
  }

  let width = 0;
  let height = 0;
  let ext = '';
  let mimeType = '';

  // PNG: 89 50 4E 47, IHDR width@16, height@20
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    width = buffer.readUInt32BE(16);
    height = buffer.readUInt32BE(20);
    ext = 'png';
    mimeType = 'image/png';
  }
  // GIF: GIF87a / GIF89a, width@6, height@8 (LE)
  else if (buffer.length >= 10 && buffer.subarray(0, 3).toString('ascii') === 'GIF') {
    width = buffer.readUInt16LE(6);
    height = buffer.readUInt16LE(8);
    ext = 'gif';
    mimeType = 'image/gif';
  }
  // BMP: BM, width@18, height@22 (LE)
  else if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    width = Math.abs(buffer.readInt32LE(18));
    height = Math.abs(buffer.readInt32LE(22));
    ext = 'bmp';
    mimeType = 'image/bmp';
  }
  // WebP: RIFF....WEBP
  else if (
    buffer.length >= 30 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const chunk = buffer.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X' && buffer.length >= 30) {
      width = 1 + buffer.readUIntLE(24, 3);
      height = 1 + buffer.readUIntLE(27, 3);
    } else if (chunk === 'VP8L' && buffer.length >= 25) {
      const b0 = buffer[21];
      const b1 = buffer[22];
      const b2 = buffer[23];
      const b3 = buffer[24];
      width = 1 + (((b1 & 0x3f) << 8) | b0);
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    } else if (chunk === 'VP8 ' && buffer.length >= 30) {
      width = buffer.readUInt16LE(26) & 0x3fff;
      height = buffer.readUInt16LE(28) & 0x3fff;
    }
    ext = 'webp';
    mimeType = 'image/webp';
  }
  // JPEG: FF D8
  else if (buffer.length >= 16 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    ext = 'jpg';
    mimeType = 'image/jpeg';
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const segLen = buffer.readUInt16BE(offset + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 < buffer.length) {
          height = buffer.readUInt16BE(offset + 5);
          width = buffer.readUInt16BE(offset + 7);
        }
        break;
      }
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  // Strictly reject unknown binary blobs (including application/octet-stream without raster magic)
  if (!mimeType || !ext) {
    if (ctype.startsWith('video/') && isVideoMediaUrl(cleanUrl)) {
      return { valid: true, kind: 'video', mimeType: ctype, ext: 'mp4' };
    }
    return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  }

  // Reject 1x1 tracking pixels / tiny icons / spacer images (<= 24px)
  if (width > 0 && width <= 24) return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  if (height > 0 && height <= 24) return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  if ((width === 0 || height === 0) && buffer.length < 1500) {
    return { valid: false, kind: 'photo', mimeType: '', ext: '' };
  }

  return { valid: true, kind: 'photo', mimeType, ext };
}

export async function reuploadExternalMediaToCloud(
  rawUrls: string[],
  userId: string,
  refererPageUrl?: string
): Promise<Array<{ url: string; type: 'photo' | 'video' }>> {
  const out: Array<{ url: string; type: 'photo' | 'video' }> = [];
  const seen = new Set<string>();
  const pushItem = (url: string, kind: 'photo' | 'video') => {
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ url, type: kind });
  };
  let savedNewFilesToDb = false;

  for (const rawUrl of rawUrls.slice(0, 8)) {
    const clean = String(rawUrl || '').trim();
    if (isJunkRssMediaUrl(clean) || isTemporaryS3Url(clean)) continue;
    const guessedKind: 'photo' | 'video' = isVideoMediaUrl(clean) ? 'video' : 'photo';
    if (clean.includes('file.pro-talk.ru/tgf/')) {
      pushItem(clean, guessedKind);
      continue;
    }
    try {
      // Quick HEAD check for large RSS videos so we stream straight to disk instead of buffering in RAM
      if (guessedKind === 'video') {
        const headResp = await fetch(clean, {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(8000)
        }).catch(() => null);
        const headLen = Number(headResp?.headers.get('content-length') || 0);
        if (headLen > TG_SAFE_VIDEO_MAX_BYTES) {
          if (headLen > AUTO_COMPRESS_MAX_INPUT_BYTES) {
            continue;
          }
          let tempInput = '';
          try {
            const dl = await downloadMediaToTempFile(clean, AUTO_COMPRESS_MAX_INPUT_BYTES);
            tempInput = dl.filePath;
            const probe = await probeVideoFile(tempInput, 'auto', false).catch(() => null);
            if (!probe || probe.durationSec <= 0 || probe.durationSec > AUTO_COMPRESS_MAX_DURATION_SEC) {
              continue;
            }
            const compressed = await processAndStoreCompressedVideo({
              inputPath: tempInput,
              originalFilename: dl.filename,
              userId,
              targetMb: TG_SAFE_VIDEO_TARGET_MB,
              autoMode: true
            });
            if (compressed.isPermanent && compressed.permanentUrl) {
              pushItem(compressed.permanentUrl, 'video');
              savedNewFilesToDb = true;
            }
          } finally {
            await safeUnlink(tempInput);
          }
          continue;
        }
      }

      const fetchMediaWithFallback = async () => {
        const headers: Record<string, string> = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/*,video/*,*/*;q=0.8'
        };
        if (refererPageUrl && /^https?:\/\//i.test(refererPageUrl)) {
          headers.Referer = refererPageUrl;
        }
        let r = await fetch(clean, { headers, redirect: 'follow', signal: AbortSignal.timeout(12000) });
        if (!r.ok && headers.Referer) {
          r = await fetch(clean, {
            headers: { 'User-Agent': headers['User-Agent'], Accept: headers.Accept },
            redirect: 'follow',
            signal: AbortSignal.timeout(12000)
          });
        }
        return r;
      };
      const resp = await fetchMediaWithFallback();
      if (!resp.ok) {
        continue;
      }
      const ctype = (resp.headers.get('content-type') || '').toLowerCase();
      const declaredLen = Number(resp.headers.get('content-length') || 0);
      if (declaredLen > TG_SAFE_VIDEO_MAX_BYTES && (ctype.startsWith('video/') || guessedKind === 'video')) {
        if (declaredLen > AUTO_COMPRESS_MAX_INPUT_BYTES) continue;
        let tempInput = '';
        try {
          const dl = await downloadMediaToTempFile(clean, AUTO_COMPRESS_MAX_INPUT_BYTES);
          tempInput = dl.filePath;
          const probe = await probeVideoFile(tempInput, 'auto', false).catch(() => null);
          if (!probe || probe.durationSec <= 0 || probe.durationSec > AUTO_COMPRESS_MAX_DURATION_SEC) {
            continue;
          }
          const compressed = await processAndStoreCompressedVideo({
            inputPath: tempInput,
            originalFilename: dl.filename,
            userId,
            targetMb: TG_SAFE_VIDEO_TARGET_MB,
            autoMode: true
          });
          if (compressed.isPermanent && compressed.permanentUrl) {
            pushItem(compressed.permanentUrl, 'video');
            savedNewFilesToDb = true;
          }
        } finally {
          await safeUnlink(tempInput);
        }
        continue;
      }

      const arr = await resp.arrayBuffer();
      const buffer = Buffer.from(arr);
      const checked = inspectMediaBufferSafety(buffer, ctype, clean);
      if (!checked.valid) {
        continue;
      }
      const filename = `rss_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${checked.ext}`;
      const uploaded = await uploadBufferToProTalkTgf({
        buffer,
        filename,
        mimeType: checked.mimeType,
        preserveAlpha: checked.ext === 'png' || checked.ext === 'webp'
      });
      const canonical = normalizeProTalkMediaUrl(uploaded.url);
      if (!canonical) continue;
      pushItem(canonical, checked.kind);
      try {
        const db = await getPgDB();
        registerFileInStorage(db, {
          userId: String(userId || '16926299042'),
          name: filename,
          originalUrl: canonical,
          mimeType: checked.mimeType,
          fileSize: buffer.length
        });
        savedNewFilesToDb = true;
      } catch {}
    } catch {
      continue;
    }
  }
  if (savedNewFilesToDb) {
    try {
      savePgDB();
      await flushPendingPgWrites(5000);
    } catch {}
  }
  return out;
}
