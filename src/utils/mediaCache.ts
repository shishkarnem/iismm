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
            memoryBlobMap.set(url, objectUrl);
            return objectUrl;
          }
        }
      }

      const fetchUrl = url.startsWith('http')
        ? `/api/media-proxy?url=${encodeURIComponent(url)}&silent=1`
        : url;
      const res = await fetch(fetchUrl);

      if (
        res.status === 204 ||
        res.headers.get('X-Media-Gone') === '1' ||
        res.status === 404 ||
        res.status === 410
      ) {
        markUrlFailed(url);
        return '';
      }

      if (res.ok) {
        const blob = await res.blob();
        if (blob.size === 0) {
          markUrlFailed(url);
          return '';
        }
        if (cache) {
          try {
            await cache.put(
              url,
              new Response(blob, {
                status: 200,
                headers: { 'Content-Type': res.headers.get('Content-Type') || blob.type || 'image/png' }
              })
            );
          } catch {}
        }
        const objectUrl = URL.createObjectURL(blob);
        memoryBlobMap.set(url, objectUrl);
        return objectUrl;
      }

      if (res.status >= 400) {
        markUrlFailed(url);
        return '';
      }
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
 * Preload and cache a list of media files in the background
 */
export function preloadMediaFiles(urls: (string | undefined | null)[]) {
  const validUrls = urls.filter(
    (u): u is string => Boolean(u && typeof u === 'string' && u.startsWith('http') && !isMediaUrlKnownFailed(u))
  );
  validUrls.forEach((url) => {
    getCachedMediaUrl(url).catch(() => {});
  });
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
