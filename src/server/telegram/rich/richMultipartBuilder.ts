import NodeFormData from 'form-data';
import { isVideoMediaUrl } from '../../../utils/urlUtils';
import { convertWebpToPngIfNeeded } from '../v2ApiHelpers';
import type { InputRichMessageMediaItem } from '../richMediaHelper';

const MAX_RICH_MEDIA_ATTACHMENTS = 50;
const MAX_RICH_MULTIPART_BYTES = 20 * 1024 * 1024;
const MEDIA_CACHE_TTL_MS = 15 * 60 * 1000;
const HEAD_PROBE_CACHE_TTL_MS = 15 * 60 * 1000;
const MEDIA_CACHE_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MEDIA_CACHE_MAX_ITEM_BYTES = 4 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 6;

interface CachedMediaEntry {
  buffer: Buffer;
  contentType: string;
  filename: string;
  resolvedKind: RichMediaKind;
  expiresAt: number;
}

const gRichMp = globalThis as typeof globalThis & {
  __richMultipartMediaCache?: Map<string, CachedMediaEntry>;
  __richHeadProbeCache?: Map<string, { problematic: boolean; expiresAt: number }>;
};
const mediaDownloadCache = (gRichMp.__richMultipartMediaCache ??= new Map<string, CachedMediaEntry>());
const headProbeCache = (gRichMp.__richHeadProbeCache ??= new Map<string, { problematic: boolean; expiresAt: number }>());

function getCachedMedia(url: string): CachedMediaEntry | null {
  const entry = mediaDownloadCache.get(url);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    mediaDownloadCache.delete(url);
    return null;
  }
  return entry;
}

function setCachedMedia(url: string, entry: Omit<CachedMediaEntry, 'expiresAt'>): void {
  if (entry.buffer.byteLength > MEDIA_CACHE_MAX_ITEM_BYTES) return;
  const now = Date.now();
  let total = 0;
  for (const [k, v] of mediaDownloadCache.entries()) {
    if (v.expiresAt <= now) mediaDownloadCache.delete(k);
    else total += v.buffer.byteLength;
  }
  while (total + entry.buffer.byteLength > MEDIA_CACHE_MAX_TOTAL_BYTES && mediaDownloadCache.size > 0) {
    const oldestKey = mediaDownloadCache.keys().next().value;
    if (!oldestKey) break;
    total -= mediaDownloadCache.get(oldestKey)?.buffer.byteLength || 0;
    mediaDownloadCache.delete(oldestKey);
  }
  mediaDownloadCache.set(url, { ...entry, expiresAt: now + MEDIA_CACHE_TTL_MS });
}

type RichMediaKind = 'photo' | 'video' | 'audio' | 'voice_note' | 'document' | 'animation';

function sniffRichBufferKind(
  buf: Buffer,
  url: string,
  rawCt: string,
  fallbackKind: RichMediaKind
): { resolvedKind: RichMediaKind; sniffedMime?: string; sniffedExt?: string } {
  if (buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
      return { resolvedKind: 'photo', sniffedMime: 'image/png', sniffedExt: 'png' };
    }
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
      return { resolvedKind: 'photo', sniffedMime: 'image/jpeg', sniffedExt: 'jpg' };
    }
    if (buf.toString('ascii', 0, 4) === 'GIF8') {
      return {
        resolvedKind: fallbackKind === 'animation' ? 'animation' : 'photo',
        sniffedMime: 'image/gif',
        sniffedExt: 'gif'
      };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { resolvedKind: 'photo', sniffedMime: 'image/webp', sniffedExt: 'webp' };
    }
    if (
      buf.toString('ascii', 4, 8) === 'ftyp' ||
      ['moov', 'wide', 'mdat'].includes(buf.toString('ascii', 4, 8))
    ) {
      return {
        resolvedKind: fallbackKind === 'animation' ? 'animation' : 'video',
        sniffedMime: 'video/mp4',
        sniffedExt: 'mp4'
      };
    }
    if (buf[0] === 0x1A && buf[1] === 0x45 && buf[2] === 0xDF && buf[3] === 0xA3) {
      return { resolvedKind: 'video', sniffedMime: 'video/webm', sniffedExt: 'webm' };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'AVI ') {
      return { resolvedKind: 'video', sniffedMime: 'video/x-msvideo', sniffedExt: 'avi' };
    }
    if (buf.toString('ascii', 0, 4) === '%PDF') {
      return { resolvedKind: 'document', sniffedMime: 'application/pdf', sniffedExt: 'pdf' };
    }
    if (buf[0] === 0x50 && buf[1] === 0x4B && buf[2] === 0x03 && buf[3] === 0x04) {
      return { resolvedKind: 'document', sniffedMime: 'application/zip', sniffedExt: 'zip' };
    }
    if (buf.toString('ascii', 0, 4) === 'OggS') {
      return {
        resolvedKind: fallbackKind === 'voice_note' ? 'voice_note' : 'audio',
        sniffedMime: 'audio/ogg',
        sniffedExt: 'ogg'
      };
    }
    if ((buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) || (buf[0] === 0xFF && (buf[1] & 0xE6) === 0xE2)) {
      return { resolvedKind: 'audio', sniffedMime: 'audio/mpeg', sniffedExt: 'mp3' };
    }
  }
  if (rawCt.startsWith('video/') || isVideoMediaUrl(url)) {
    return { resolvedKind: fallbackKind === 'animation' ? 'animation' : 'video' };
  }
  if (rawCt.startsWith('image/')) {
    return { resolvedKind: 'photo' };
  }
  return { resolvedKind: fallbackKind };
}

function guessMimeAndExt(url: string, contentType: string | null, kind: string): { mime: string; ext: string } {
  const cleanCt = String(contentType || '').split(';')[0].trim().toLowerCase();
  const cleanPath = String(url || '').split('?')[0].toLowerCase();
  const extMatch = cleanPath.match(/\.([a-z0-9]{2,5})$/);
  const extFromUrl = extMatch ? extMatch[1] : '';

  if (kind === 'photo') {
    if (extFromUrl === 'png' || cleanCt === 'image/png') return { mime: 'image/png', ext: 'png' };
    if (extFromUrl === 'webp' || cleanCt === 'image/webp') return { mime: 'image/webp', ext: 'webp' };
    return { mime: cleanCt.startsWith('image/') ? cleanCt : 'image/jpeg', ext: extFromUrl || 'jpg' };
  }
  if (kind === 'video' || kind === 'animation') {
    return { mime: cleanCt.startsWith('video/') ? cleanCt : 'video/mp4', ext: extFromUrl || 'mp4' };
  }
  if (kind === 'voice_note') {
    return { mime: 'audio/ogg', ext: extFromUrl || 'ogg' };
  }
  if (kind === 'audio') {
    return { mime: cleanCt.startsWith('audio/') ? cleanCt : 'audio/mpeg', ext: extFromUrl || 'mp3' };
  }
  return {
    mime: cleanCt && cleanCt !== 'application/octet-stream' ? cleanCt : 'application/octet-stream',
    ext: extFromUrl || 'bin'
  };
}

/**
 * Downloads remote HTTP media URLs (including optional inline markdown photos) and builds a buffered
 * Node `form-data` request factory with explicit Content-Length so `/sendRichMessage` multipart uploads
 * do not stall on chunked proxy streams (e.g. Dialog AI gateway) and can be retried cleanly.
 */
export async function buildRichMultipartFormData(params: {
  chatId: string;
  markdown: string;
  mediaItems: InputRichMessageMediaItem[];
  replyMarkup?: any;
  protectContent?: boolean;
  includeMarkdownPhotos?: boolean;
  onlyProblematicMarkdownPhotos?: boolean;
}): Promise<{
  buildRequestInit: () => RequestInit;
  attachedCount: number;
  totalBytes: number;
  usedPartialProbe: boolean;
}> {
  const {
    chatId,
    markdown,
    mediaItems,
    replyMarkup,
    protectContent,
    includeMarkdownPhotos = false,
    onlyProblematicMarkdownPhotos = false
  } = params;

  let nextMd = markdown;
  const clonedMedia: InputRichMessageMediaItem[] = mediaItems.map((item) => ({
    id: item.id,
    media: { ...item.media }
  }));

  let attachIdx = 0;
  let totalBytes = 0;
  const bufferedFiles: Array<{
    fieldKey: string;
    buffer: Buffer;
    filename: string;
    contentType: string;
  }> = [];

  const downloadToBuffer = async (
    url: string,
    kind: RichMediaKind,
    preferredTitle?: string
  ): Promise<{
    buffer: Buffer;
    contentType: string;
    filename: string;
    resolvedKind: RichMediaKind;
  } | null> => {
    const cached = getCachedMedia(url);
    if (cached) {
      if (cached.buffer.byteLength > MAX_RICH_MULTIPART_BYTES) return null;
      return {
        buffer: cached.buffer,
        contentType: cached.contentType,
        filename: cached.filename,
        resolvedKind: cached.resolvedKind
      };
    }
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) return null;
      const declaredLen = Number(res.headers.get('content-length') || 0);
      if (declaredLen > MAX_RICH_MULTIPART_BYTES) {
        return null;
      }
      const arr = await res.arrayBuffer();
      if (!arr || arr.byteLength === 0 || arr.byteLength > MAX_RICH_MULTIPART_BYTES) {
        return null;
      }
      const rawCt = String(res.headers.get('content-type') || '').toLowerCase();
      let finalBuffer: Buffer = Buffer.from(arr);
      const sniffed = sniffRichBufferKind(finalBuffer, url, rawCt, kind);
      const resolvedKind = sniffed.resolvedKind;
      const guessed = guessMimeAndExt(url, rawCt, resolvedKind);
      let finalMime = sniffed.sniffedMime || guessed.mime;
      const ext = sniffed.sniffedExt || guessed.ext;
      const disp = res.headers.get('content-disposition') || '';
      const dispMatch = disp.match(/filename\*?=(?:UTF-8'')?["']?([^"';\n]+)["']?/i);
      const rawDispName = dispMatch?.[1] ? decodeURIComponent(dispMatch[1].trim()) : '';
      const safeTitle = String(preferredTitle || '')
        .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
        .trim()
        .slice(0, 48);
      const shortHash = url.slice(-10).replace(/[^a-zA-Z0-9]/g, '') || 'file';
      let finalFilename =
        rawDispName ||
        (safeTitle ? `${safeTitle}.${ext}` : `${resolvedKind || 'media'}_${shortHash}.${ext}`);
      if (resolvedKind === 'photo') {
        const converted = await convertWebpToPngIfNeeded(finalBuffer, finalFilename, finalMime);
        if (converted.converted) {
          finalBuffer = converted.buffer;
          finalMime = converted.contentType;
          finalFilename = converted.filename;
        }
      }
      if (finalBuffer.byteLength > MAX_RICH_MULTIPART_BYTES) {
        return null;
      }
      const packed = {
        buffer: finalBuffer,
        contentType: finalMime,
        filename: finalFilename,
        resolvedKind
      };
      setCachedMedia(url, packed);
      return packed;
    } catch {
      return null;
    }
  };

  const runParallelLimit = async <T, R>(
    items: T[],
    limit: number,
    worker: (item: T) => Promise<R>
  ): Promise<R[]> => {
    const out = new Array<R>(items.length);
    let cursor = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        out[idx] = await worker(items[idx]);
      }
    });
    await Promise.all(runners);
    return out;
  };

  const alreadyAttachedUrls = new Set<string>();
  const remoteMediaItems = clonedMedia.filter((item) => /^https?:\/\//i.test(item.media?.media || ''));
  const mediaDownloaded = await runParallelLimit(remoteMediaItems, DOWNLOAD_CONCURRENCY, (item) =>
    downloadToBuffer(item.media.media, item.media.type, item.media.title || item.media.caption)
  );
  for (let i = 0; i < remoteMediaItems.length; i++) {
    const item = remoteMediaItems[i];
    const downloaded = mediaDownloaded[i];
    if (!downloaded) continue;
    if (totalBytes + downloaded.buffer.byteLength > MAX_RICH_MULTIPART_BYTES) continue;
    const origUrl = item.media.media;
    const fieldKey = `rich_file_${attachIdx}`;
    attachIdx += 1;
    totalBytes += downloaded.buffer.byteLength;
    bufferedFiles.push({
      fieldKey,
      buffer: downloaded.buffer,
      filename: downloaded.filename,
      contentType: downloaded.contentType
    });
    alreadyAttachedUrls.add(origUrl);
    item.media.media = `attach://${fieldKey}`;
    if (item.media.type === 'photo' && downloaded.resolvedKind === 'video') {
      item.media.type = 'video';
      nextMd = nextMd.replace(
        new RegExp(`tg://photo\\?id=${item.id.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')}`, 'g'),
        `tg://video?id=${item.id}`
      );
    }
  }

  let usedPartialProbe = false;
  if (includeMarkdownPhotos) {
    const urlToTargetRef = new Map<string, { id: string; kind: 'photo' | 'video' }>();
    let uniquePhotoUrls: string[] = [];
    const seenUrls = new Set<string>(alreadyAttachedUrls);
    const photoMatches = Array.from(nextMd.matchAll(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g));
    for (const m of photoMatches) {
      const mediaUrl = m[2];
      if (!mediaUrl || seenUrls.has(mediaUrl)) continue;
      if (clonedMedia.length + uniquePhotoUrls.length >= MAX_RICH_MEDIA_ATTACHMENTS) break;
      seenUrls.add(mediaUrl);
      uniquePhotoUrls.push(mediaUrl);
    }

    // For large galleries (4+ inline images), probe with cached fast HEAD requests first so we only upload
    // broken/webp/non-standard images instead of re-uploading all 15+ files over the proxy.
    if (onlyProblematicMarkdownPhotos && uniquePhotoUrls.length >= 4) {
      const probeResults = await runParallelLimit(uniquePhotoUrls, DOWNLOAD_CONCURRENCY, async (u) => {
        if (/\.webp(\?|#|$)/i.test(u)) return true;
        const cachedProbe = headProbeCache.get(u);
        if (cachedProbe && cachedProbe.expiresAt > Date.now()) {
          return cachedProbe.problematic;
        }
        let problematic = true;
        try {
          const head = await fetch(u, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
          if (!head.ok) {
            problematic = true;
          } else {
            const ct = String(head.headers.get('content-type') || '').toLowerCase();
            const len = Number(head.headers.get('content-length') || 0);
            if (!ct || ct.includes('webp') || (!ct.startsWith('image/') && !ct.startsWith('video/'))) {
              problematic = true;
            } else if (!Number.isFinite(len) || len <= 0) {
              problematic = true;
            } else {
              problematic = false;
            }
          }
        } catch {
          problematic = true;
        }
        headProbeCache.set(u, { problematic, expiresAt: Date.now() + HEAD_PROBE_CACHE_TTL_MS });
        if (headProbeCache.size > 1000) {
          const now = Date.now();
          for (const [k, v] of headProbeCache.entries()) {
            if (v.expiresAt <= now) headProbeCache.delete(k);
          }
        }
        return problematic;
      });
      const problematic = uniquePhotoUrls.filter((_u, i) => probeResults[i]);
      if (problematic.length > 0 && problematic.length < uniquePhotoUrls.length) {
        uniquePhotoUrls = problematic;
        usedPartialProbe = true;
      }
    }

    const photoDownloaded = await runParallelLimit(uniquePhotoUrls, DOWNLOAD_CONCURRENCY, (mediaUrl) =>
      downloadToBuffer(mediaUrl, isVideoMediaUrl(mediaUrl) ? 'video' : 'photo')
    );
    for (let i = 0; i < uniquePhotoUrls.length; i++) {
      const mediaUrl = uniquePhotoUrls[i];
      const downloaded = photoDownloaded[i];
      if (!downloaded) continue;
      if (clonedMedia.length >= MAX_RICH_MEDIA_ATTACHMENTS) break;
      if (totalBytes + downloaded.buffer.byteLength > MAX_RICH_MULTIPART_BYTES) continue;
      const finalKind: 'photo' | 'video' = downloaded.resolvedKind === 'video' ? 'video' : 'photo';
      const mediaId = `${finalKind === 'video' ? 'vd' : 'ph'}_${attachIdx}`;
      const fieldKey = `rich_file_${attachIdx}`;
      attachIdx += 1;
      totalBytes += downloaded.buffer.byteLength;
      bufferedFiles.push({
        fieldKey,
        buffer: downloaded.buffer,
        filename: downloaded.filename,
        contentType: downloaded.contentType
      });
      clonedMedia.push({
        id: mediaId,
        media: { type: finalKind, media: `attach://${fieldKey}` }
      });
      urlToTargetRef.set(mediaUrl, { id: mediaId, kind: finalKind });
    }
    if (urlToTargetRef.size > 0) {
      nextMd = nextMd.replace(/!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)/g, (full, alt, url) => {
        const ref = urlToTargetRef.get(url);
        return ref ? `![${alt}](tg://${ref.kind}?id=${ref.id})` : full;
      });
    }
  }

  const richObj: any = { markdown: nextMd };
  if (clonedMedia.length > 0) {
    richObj.media = clonedMedia;
  }

  let cachedInit: { headers: Record<string, string>; body: Uint8Array } | null = null;
  const buildRequestInit = (): RequestInit => {
    if (!cachedInit) {
      const fd = new NodeFormData();
      fd.append('chat_id', chatId);
      for (const f of bufferedFiles) {
        fd.append(f.fieldKey, f.buffer, {
          filename: f.filename,
          contentType: f.contentType
        });
      }
      fd.append('rich_message', JSON.stringify(richObj));
      if (replyMarkup) {
        fd.append('reply_markup', JSON.stringify(replyMarkup));
      }
      if (protectContent) {
        fd.append('protect_content', 'true');
      }
      const buf = fd.getBuffer();
      cachedInit = {
        headers: {
          ...fd.getHeaders(),
          'Content-Length': String(buf.length)
        },
        body: new Uint8Array(buf)
      };
    }
    return {
      method: 'POST',
      headers: cachedInit.headers,
      body: cachedInit.body
    };
  };

  return { buildRequestInit, attachedCount: bufferedFiles.length, totalBytes, usedPartialProbe };
}
