import { useEffect, useState } from 'react';
import {
  DEFAULT_ECOSYSTEM_CONFIG,
  EcosystemProductsConfig,
  sanitizeEcosystemProductsConfig
} from '../../shared/ecosystemProductsConfig';

const ECOSYSTEM_UPDATED_EVENT = 'iismm-ecosystem-products-updated';
const ECOSYSTEM_BROADCAST_CHANNEL = 'iismm_ecosystem_products_bc_v1';
const LOCAL_STORAGE_KEY = 'iismm_ecosystem_products_cache_v2';

interface StoredCachePayload {
  config: EcosystemProductsConfig;
  updatedAt: string | null;
}

function readInitialCache(): {
  config: EcosystemProductsConfig;
  updatedAt: string | null;
  hasLocalCache: boolean;
} {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && 'config' in parsed) {
          return {
            config: sanitizeEcosystemProductsConfig(parsed.config, { allowEmptyProducts: true }),
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
            hasLocalCache: true
          };
        }
        return {
          config: sanitizeEcosystemProductsConfig(parsed, { allowEmptyProducts: true }),
          updatedAt: null,
          hasLocalCache: true
        };
      }
    } catch {}
  }
  return {
    config: DEFAULT_ECOSYSTEM_CONFIG,
    updatedAt: null,
    hasLocalCache: false
  };
}

const initialCache = readInitialCache();
let cachedConfig: EcosystemProductsConfig = initialCache.config;
let cachedUpdatedAt: string | null = initialCache.updatedAt;
let hasConfirmedPersistedConfig = initialCache.hasLocalCache;
let hasLoadedFromServer = false;
let inflightRequest: Promise<{ config: EcosystemProductsConfig; updatedAt: string | null }> | null = null;

function isTimestampOlder(candidateIso: string | null, baselineIso: string | null): boolean {
  if (!candidateIso || !baselineIso) return false;
  const candidateMs = Date.parse(candidateIso);
  const baselineMs = Date.parse(baselineIso);
  if (!Number.isFinite(candidateMs) || !Number.isFinite(baselineMs)) return false;
  return candidateMs < baselineMs;
}

function broadcastEcosystemConfig(
  config: EcosystemProductsConfig,
  updatedAt: string | null,
  options?: { fromBroadcast?: boolean }
) {
  cachedConfig = config;
  cachedUpdatedAt = updatedAt;
  hasConfirmedPersistedConfig = true;
  hasLoadedFromServer = true;

  if (typeof window !== 'undefined') {
    const payload: StoredCachePayload = { config, updatedAt };
    if (!options?.fromBroadcast) {
      try {
        window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
      } catch {}
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel(ECOSYSTEM_BROADCAST_CHANNEL);
          bc.postMessage(payload);
          bc.close();
        }
      } catch {}
    }

    window.dispatchEvent(
      new CustomEvent(ECOSYSTEM_UPDATED_EVENT, {
        detail: payload
      })
    );
  }
}

export async function fetchPublicEcosystemProducts(
  force = false
): Promise<{ config: EcosystemProductsConfig; updatedAt: string | null }> {
  if (hasLoadedFromServer && !force) {
    return { config: cachedConfig, updatedAt: cachedUpdatedAt };
  }
  if (inflightRequest && !force) {
    return inflightRequest;
  }

  inflightRequest = fetch('/api/ecosystem-products', {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  })
    .then(async (res) => {
      if (!res.ok) {
        return { config: cachedConfig, updatedAt: cachedUpdatedAt };
      }
      const data = await res.json();
      if (data?.config) {
        if (data.isFallback && hasConfirmedPersistedConfig) {
          return { config: cachedConfig, updatedAt: cachedUpdatedAt };
        }
        const incomingUpdatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : null;
        if (isTimestampOlder(incomingUpdatedAt, cachedUpdatedAt)) {
          return { config: cachedConfig, updatedAt: cachedUpdatedAt };
        }
        const clean = sanitizeEcosystemProductsConfig(data.config, { allowEmptyProducts: true });
        if (!data.isFallback) {
          broadcastEcosystemConfig(clean, incomingUpdatedAt);
        } else {
          cachedConfig = clean;
          cachedUpdatedAt = incomingUpdatedAt;
        }
        return { config: clean, updatedAt: incomingUpdatedAt };
      }
      return { config: cachedConfig, updatedAt: cachedUpdatedAt };
    })
    .catch(() => ({ config: cachedConfig, updatedAt: cachedUpdatedAt }))
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
}

export async function fetchAdminEcosystemProducts(
  userId?: string,
  userEmail?: string
): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string | null;
}> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (userId) headers['x-user-id'] = userId;
  if (userEmail) headers['x-user-email'] = userEmail;
  const res = await fetch('/api/admin/ecosystem-products', {
    method: 'GET',
    headers,
    cache: 'no-store'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Не удалось загрузить продукты экосистемы из базы данных');
  }
  const clean = sanitizeEcosystemProductsConfig(data.config, { allowEmptyProducts: true });
  return {
    config: clean,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null
  };
}

export async function updateEcosystemProductsOnServer(
  config: EcosystemProductsConfig,
  userId?: string,
  userEmail?: string
): Promise<{ config: EcosystemProductsConfig; updatedAt: string | null; message?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (userId) headers['x-user-id'] = userId;
  if (userEmail) headers['x-user-email'] = userEmail;
  const res = await fetch('/api/admin/ecosystem-products', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ config, userId, userEmail })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Не удалось сохранить продукты экосистемы');
  }

  const saved = sanitizeEcosystemProductsConfig(data.config, { allowEmptyProducts: true });
  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();
  // Broadcast only active items for public footer consumers across tabs and current view
  broadcastEcosystemConfig(
    {
      products: saved.products.filter((p) => p.isActive),
      layout: saved.layout
    },
    updatedAt
  );

  return {
    config: saved,
    updatedAt,
    message: typeof data.message === 'string' ? data.message : undefined
  };
}

export function useEcosystemProducts(): EcosystemProductsConfig {
  const [config, setConfig] = useState<EcosystemProductsConfig>(cachedConfig);

  useEffect(() => {
    let mounted = true;

    fetchPublicEcosystemProducts(true).then((res) => {
      if (mounted && res.config) {
        setConfig(res.config);
      }
    });

    const handleUpdated = (event: Event) => {
      const custom = event as CustomEvent<StoredCachePayload>;
      if (custom.detail?.config && mounted) {
        setConfig(custom.detail.config);
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === LOCAL_STORAGE_KEY && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue);
          const rawConfig = parsed && typeof parsed === 'object' && 'config' in parsed ? parsed.config : parsed;
          const updatedAt = parsed && typeof parsed === 'object' && typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null;
          if (isTimestampOlder(updatedAt, cachedUpdatedAt)) return;
          const clean = sanitizeEcosystemProductsConfig(rawConfig, { allowEmptyProducts: true });
          broadcastEcosystemConfig(clean, updatedAt, { fromBroadcast: true });
          if (mounted) setConfig(clean);
        } catch {}
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(ECOSYSTEM_BROADCAST_CHANNEL);
        bc.onmessage = (msg) => {
          const payload = msg?.data as StoredCachePayload | undefined;
          if (!payload?.config) return;
          if (isTimestampOlder(payload.updatedAt || null, cachedUpdatedAt)) return;
          const clean = sanitizeEcosystemProductsConfig(payload.config, { allowEmptyProducts: true });
          broadcastEcosystemConfig(clean, payload.updatedAt || null, { fromBroadcast: true });
          if (mounted) setConfig(clean);
        };
      }
    } catch {}

    const handleRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchPublicEcosystemProducts(true).then((res) => {
        if (mounted && res.config) {
          setConfig(res.config);
        }
      });
    };

    const timer = window.setInterval(handleRefresh, 60_000);
    window.addEventListener(ECOSYSTEM_UPDATED_EVENT, handleUpdated);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', handleRefresh);
    document.addEventListener('visibilitychange', handleRefresh);

    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener(ECOSYSTEM_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', handleRefresh);
      document.removeEventListener('visibilitychange', handleRefresh);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, []);

  return config;
}
