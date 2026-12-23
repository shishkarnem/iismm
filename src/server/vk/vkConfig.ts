import { pgQuery } from '../pg/client/pgHttpClient';

export interface VkServerConfig {
  appId: string;
  clientSecret: string;
  serviceToken: string;
  apiVersion: string;
  redirectUrls: string[];
}

export interface VkPublicConfig {
  appId: string;
  apiVersion: string;
  redirectUrls: string[];
  configured: boolean;
}

const DEFAULT_REDIRECT_URLS = [
  'https://iismm.ru/api/vk/oauth/callback',
  'https://iismm.online/api/vk/oauth/callback'
];

let cachedConfig: VkServerConfig | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60_000;

export function clearVkConfigCache(): void {
  cachedConfig = null;
  cachedAt = 0;
}

function parseRedirectUrls(raw?: string): string[] {
  if (!raw) return DEFAULT_REDIRECT_URLS;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((item) => String(item || '').trim())
        .filter((u) => /^https?:\/\//i.test(u));
      if (cleaned.length > 0) return cleaned;
    }
  } catch {}
  return DEFAULT_REDIRECT_URLS;
}

/**
 * Loads VK ID application configuration from PostgreSQL `app_settings`
 * with optional `process.env` fallback. Server-side only — never send
 * `clientSecret` or `serviceToken` to browser clients.
 */
export async function getVkServerConfig(forceRefresh = false): Promise<VkServerConfig> {
  if (!forceRefresh && cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }

  const map: Record<string, string> = {};
  try {
    const res = await pgQuery<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value
       FROM app_settings
       WHERE setting_key IN ($1, $2, $3, $4, $5)`,
      ['vk_app_id', 'vk_client_secret', 'vk_service_token', 'vk_api_version', 'vk_redirect_domains']
    );
    for (const row of res.rows || []) {
      if (row?.setting_key) {
        map[row.setting_key] = String(row.setting_value ?? '').trim();
      }
    }
  } catch (err) {
    console.warn('[vkConfig] Could not read VK settings from PostgreSQL app_settings');
  }

  const config: VkServerConfig = {
    appId: map.vk_app_id || String(process.env.VK_APP_ID || '').trim(),
    clientSecret: map.vk_client_secret || String(process.env.VK_CLIENT_SECRET || '').trim(),
    serviceToken: map.vk_service_token || String(process.env.VK_SERVICE_TOKEN || '').trim(),
    apiVersion: map.vk_api_version || String(process.env.VK_API_VERSION || '5.199').trim(),
    redirectUrls: parseRedirectUrls(map.vk_redirect_domains)
  };

  cachedConfig = config;
  cachedAt = Date.now();
  return config;
}

export async function getVkPublicConfig(): Promise<VkPublicConfig> {
  const cfg = await getVkServerConfig();
  return {
    appId: cfg.appId,
    apiVersion: cfg.apiVersion,
    redirectUrls: cfg.redirectUrls,
    configured: Boolean(cfg.appId && cfg.clientSecret)
  };
}
