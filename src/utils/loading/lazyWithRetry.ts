import React from 'react';

const RELOAD_STORAGE_KEY = 'iismm_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

export function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed|ChunkLoadError/i.test(
    msg
  );
}

export function triggerChunkReloadOnce(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastReload = Number(window.sessionStorage.getItem(RELOAD_STORAGE_KEY) || 0);
    if (lastReload && Date.now() - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(RELOAD_STORAGE_KEY, String(Date.now()));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

async function importWithRetry<T>(
  importer: () => Promise<T>,
  retries = 2
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await importer();
    } catch (err) {
      lastError = err;
      if (!isDynamicImportError(err) || attempt === retries) {
        break;
      }
      const delayMs = attempt === 0 ? 350 : 900;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  if (isDynamicImportError(lastError) && triggerChunkReloadOnce()) {
    // Keep suspense pending while the browser reloads fresh modules
    return new Promise<T>(() => {});
  }

  throw lastError;
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(() => importWithRetry(importer));
}
