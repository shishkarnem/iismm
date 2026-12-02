import { useEffect, useState } from 'react';
import {
  DEFAULT_ECOSYSTEM_CONFIG,
  EcosystemProductsConfig,
  sanitizeEcosystemProductsConfig
} from '../../shared/ecosystemProductsConfig';

const ECOSYSTEM_UPDATED_EVENT = 'iismm-ecosystem-products-updated';
const LOCAL_STORAGE_KEY = 'iismm_ecosystem_products_cache_v2';

function readInitialCache(): EcosystemProductsConfig {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        return sanitizeEcosystemProductsConfig(JSON.parse(raw), { allowEmptyProducts: true });
      }
    } catch {}
  }
  return DEFAULT_ECOSYSTEM_CONFIG;
}

let cachedConfig: EcosystemProductsConfig = readInitialCache();
let cachedUpdatedAt: string | null = null;
let hasLoadedFromServer = false;
let inflightRequest: Promise<{ config: EcosystemProductsConfig; updatedAt: string | null }> | null = null;

function broadcastEcosystemConfig(config: EcosystemProductsConfig, updatedAt: string | null) {
  cachedConfig = config;
  cachedUpdatedAt = updatedAt;
  hasLoadedFromServer = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(config));
    } catch {}
    window.dispatchEvent(
      new CustomEvent(ECOSYSTEM_UPDATED_EVENT, {
        detail: { config, updatedAt }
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
        const clean = sanitizeEcosystemProductsConfig(data.config, { allowEmptyProducts: true });
        const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : null;
        broadcastEcosystemConfig(clean, updatedAt);
        return { config: clean, updatedAt };
      }
      return { config: cachedConfig, updatedAt: cachedUpdatedAt };
    })
    .catch(() => ({ config: cachedConfig, updatedAt: cachedUpdatedAt }))
    .finally(() => {
      inflightRequest = null;
    });

  return inflightRequest;
}

export async function fetchAdminEcosystemProducts(userId?: string): Promise<{
  config: EcosystemProductsConfig;
  updatedAt: string | null;
}> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (userId) {
    headers['x-user-id'] = userId;
  }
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
  userId?: string
): Promise<{ config: EcosystemProductsConfig; updatedAt: string | null; message?: string }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (userId) {
    headers['x-user-id'] = userId;
  }
  const res = await fetch('/api/admin/ecosystem-products', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ config, userId })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.success) {
    throw new Error(data?.error || 'Не удалось сохранить продукты экосистемы');
  }

  const saved = sanitizeEcosystemProductsConfig(data.config, { allowEmptyProducts: true });
  const updatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString();
  // Broadcast only active items for public footer consumers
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
      const custom = event as CustomEvent<{ config?: EcosystemProductsConfig }>;
      if (custom.detail?.config) {
        setConfig(custom.detail.config);
      }
    };

    const handleRefresh = () => {
      fetchPublicEcosystemProducts(true).then((res) => {
        if (mounted && res.config) {
          setConfig(res.config);
        }
      });
    };

    const timer = window.setInterval(handleRefresh, 25000);
    window.addEventListener(ECOSYSTEM_UPDATED_EVENT, handleUpdated);
    window.addEventListener('focus', handleRefresh);

    return () => {
      mounted = false;
      window.clearInterval(timer);
      window.removeEventListener(ECOSYSTEM_UPDATED_EVENT, handleUpdated);
      window.removeEventListener('focus', handleRefresh);
    };
  }, []);

  return config;
}
