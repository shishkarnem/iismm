/**
 * High-performance Browser Media Cache utility using Cache API + In-Memory Object URLs
 * Memoizes permanently missing (404/410) media URLs to prevent repeated network/console errors.
 */

import { normalizeProTalkMediaUrl } from '../constants/proTalkStorage';

const CACHE_NAME = 'iismm-media-cache-v3';
const FAILED_STORAGE_KEY = 'iismm-media-failed-v1';
const memoryBlobMap = new Map<string, string>();
const activeRequests = new Map<string, Promise<string>>();
const failedMediaUrls = new Set<string>();

try {
  if (typeof window !== 'undefined' && window.sessionStorage) {
    const raw = window.sessionStorage.getItem(FAILED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        parsed.forEach((u) => {
          if (typeof u === 'string' && u) failedMediaUrls.add(u);
        });
      }
    }
  }
} catch {}

function markUrlFailed(url: string) {
  if (!url) return;
  failedMediaUrls.add(url);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const list = Array.from(failedMediaUrls).slice(-300);
      window.sessionStorage.setItem(FAILED_STORAGE_KEY, JSON.stringify(list));
    }
  } catch {}
}

export function isMediaUrlKnownFailed(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const url = normalizeProTalkMediaUrl(rawUrl) || rawUrl;
  return failedMediaUrls.has(url);
}

const MAX_MEMORY_BLOBS = 150;
const NON_IMAGE_EXT_RE = /\.(mp4|mov|webm|m4v|avi|mkv|mp3|ogg|oga|wav|m4a|aac|flac|txt|json|pdf|zip|rar|7z|doc|docx|xls|xlsx|csv)(\?|#|$)/i;
const DIRECT_TGF_RE = /^https?:\/\/file\.pro-talk\.ru\/tgf\//i;

function rememberObjectUrl(url: string, objectUrl: string) {
  if (memoryBlobMap.size >= MAX_MEMORY_BLOBS) {
    const oldestKey = memoryBlobMap.keys().next().value;
    if (oldestKey) {
      const oldestUrl = memoryBlobMap.get(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {}
      }
      memoryBlobMap.delete(oldestKey);
    }
  }
  memoryBlobMap.set(url, objectUrl);
}

export async function getCachedMediaUrl(rawUrl: string): Promise<string> {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const url = normalizeProTalkMediaUrl(rawUrl) || rawUrl;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (failedMediaUrls.has(url)) return '';

  // 1. Check in-memory instant map
  if (memoryBlobMap.has(url)) {
    return memoryBlobMap.get(url)!;
  }

  // 2. Prevent duplicate in-flight requests
  if (activeRequests.has(url)) {
    return activeRequests.get(url)!;
  }

  const promise = (async () => {
    try {
      const cache = typeof window !== 'undefined' && 'caches' in window
        ? await window.caches.open(CACHE_NAME).catch(() => null)
        : null;

      if (cache) {
        const cachedResponse = await cache.match(url);
        if (cachedResponse && cachedResponse.ok && cachedResponse.status !== 204) {
          const blob = await cachedResponse.blob();
          if (blob.size > 0) {
            const objectUrl = URL.createObjectURL(blob);
            rememberObjectUrl(url, objectUrl);
            return objectUrl;
          }
        }
      }

      const fetchUrl = url.startsWith('http')
        ? `/api/media-proxy?url=${encodeURIComponent(url)}&silent=1`
        : url;
      const res = await fetch(fetchUrl);

      if (res.status === 204) {
        // Only permanently cache 404/410 (X-Media-Gone === '1'); transient upstream failures return '0'
        if (res.headers.get('X-Media-Gone') === '1') {
          markUrlFailed(url);
        }
        return '';
      }

      if (res.status === 404 || res.status === 410 || res.headers.get('X-Media-Gone') === '1') {
        markUrlFailed(url);
        return '';
      }

      if (res.ok) {
        const blob = await res.blob();
        if (blob.size === 0) {
          markUrlFailed(url);
          return '';
        }
        // Only persist moderately sized image blobs in Cache API to avoid bloating browser storage
        const contentType = res.headers.get('Content-Type') || blob.type || '';
        const isCacheableImage = contentType.startsWith('image/') && blob.size <= 4 * 1024 * 1024;
        if (cache && isCacheableImage) {
          try {
            await cache.put(
              url,
              new Response(blob, {
                status: 200,
                headers: { 'Content-Type': contentType || 'image/png' }
              })
            );
          } catch {}
        }
        const objectUrl = URL.createObjectURL(blob);
        rememberObjectUrl(url, objectUrl);
        return objectUrl;
      }

      // Do not permanently blacklist URLs on transient 429/5xx errors
      if (res.status >= 400 && res.status !== 429 && res.status < 500) {
        markUrlFailed(url);
        return '';
      }
      return '';
    } catch {
      if (/\/s3f\//i.test(url)) {
        markUrlFailed(url);
        return '';
      }
    }
    return url;
  })();

  activeRequests.set(url, promise);
  try {
    return await promise;
  } finally {
    activeRequests.delete(url);
  }
}

/**
 * Preload and cache a bounded list of image URLs with strict concurrency limit (max 3).
 * Skips videos/audio/docs and direct file.pro-talk.ru/tgf URLs (loaded lazily by <img>).
 */
export function preloadMediaFiles(urls: (string | undefined | null)[]) {
  const seen = new Set<string>();
  const queue = urls
    .filter((u): u is string => {
      if (!u || typeof u !== 'string' || !u.startsWith('http')) return false;
      if (isMediaUrlKnownFailed(u)) return false;
      if (NON_IMAGE_EXT_RE.test(u)) return false;
      if (DIRECT_TGF_RE.test(u)) return false;
      if (seen.has(u)) return false;
      seen.add(u);
      return true;
    })
    .slice(0, 18);

  if (queue.length === 0) return;

  const CONCURRENCY = 3;
  let index = 0;

  const worker = async () => {
    while (index < queue.length) {
      const url = queue[index++];
      if (!url) continue;
      await getCachedMediaUrl(url).catch(() => {});
    }
  };

  for (let i = 0; i < Math.min(CONCURRENCY, queue.length); i++) {
    void worker();
  }
}

/**
 * Clear all cached gallery media from browser cache
 */
export async function clearMediaCache(): Promise<boolean> {
  try {
    memoryBlobMap.forEach((objUrl) => URL.revokeObjectURL(objUrl));
    memoryBlobMap.clear();
    failedMediaUrls.clear();
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(FAILED_STORAGE_KEY);
    }
    if ('caches' in window) {
      return await window.caches.delete(CACHE_NAME);
    }
    return true;
  } catch {
    return false;
  }
}
