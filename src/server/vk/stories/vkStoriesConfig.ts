import { pgQuery, pgQueryOnHost } from '../../pg/client/pgHttpClient';
import {
  MIRROR_PROTALK_DB_URL,
  PRIMARY_PROTALK_DB_URL,
  PROTALK_DB_CONFIG
} from '../../pg/client/protalkConfig';

export type VkStoryResizeMode = 'fit_blur' | 'fill_crop' | 'fit_bars';

export interface VkStoryConfig {
  enabled: boolean;
  resizeMode: VkStoryResizeMode;
  durationSec: number;
  linkText?: string;
}

export const DEFAULT_VK_STORY_CONFIG: VkStoryConfig = {
  enabled: false,
  resizeMode: 'fit_blur',
  durationSec: 15
};

export const VK_STORY_RESIZE_OPTIONS: Array<{
  id: VkStoryResizeMode;
  label: string;
  description: string;
}> = [
  {
    id: 'fit_blur',
    label: 'По центру + размытый фон',
    description: 'Полный кадр в центре, сзади увеличенная копия с блюром (по умолчанию)'
  },
  {
    id: 'fill_crop',
    label: 'Заполнить экран 9:16',
    description: 'Растягивает на всю высоту с обрезкой краёв'
  },
  {
    id: 'fit_bars',
    label: 'Целиком на светлом фоне',
    description: 'Полный кадр без обрезки на мягком светло-розовом фоне'
  }
];

export const VK_STORY_DURATION_OPTIONS = [15, 30, 45, 60] as const;

export function normalizeVkStoryResizeMode(raw?: unknown): VkStoryResizeMode {
  const v = String(raw || '').trim();
  if (v === 'fill_crop' || v === 'fit_bars' || v === 'fit_blur') return v;
  return 'fit_blur';
}

export function normalizeVkStoryConfig(raw?: Partial<VkStoryConfig> | null): VkStoryConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VK_STORY_CONFIG };
  const dur = Math.floor(Number(raw.durationSec));
  const durationSec = Number.isFinite(dur) ? Math.max(5, Math.min(60, dur)) : 15;
  return {
    enabled: Boolean(raw.enabled),
    resizeMode: normalizeVkStoryResizeMode(raw.resizeMode),
    durationSec,
    linkText: raw.linkText ? String(raw.linkText).trim().slice(0, 48) : undefined
  };
}

function getHosts(): { active: string; peer: string } {
  const active = PROTALK_DB_CONFIG.baseUrl || PRIMARY_PROTALK_DB_URL;
  const peer =
    active.replace(/\/+$/, '') === PRIMARY_PROTALK_DB_URL.replace(/\/+$/, '')
      ? MIRROR_PROTALK_DB_URL
      : PRIMARY_PROTALK_DB_URL;
  return { active, peer };
}

async function dualWriteStorySetting(sql: string, params: unknown[]): Promise<void> {
  const { active, peer } = getHosts();
  await pgQueryOnHost(active, sql, params, { timeoutMs: 12000, retries: 1 });
  if (peer && peer !== active) {
    await pgQueryOnHost(peer, sql, params, { timeoutMs: 10000, retries: 1 }).catch((err) => {
      console.warn('[VK Stories DualWrite] Peer warning:', err instanceof Error ? err.message : String(err));
    });
  }
}

export async function getVkStoryConfigsForTargets(
  targetIds: string[]
): Promise<Map<string, VkStoryConfig>> {
  const out = new Map<string, VkStoryConfig>();
  const cleanIds = Array.from(new Set(targetIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (cleanIds.length === 0) return out;
  const keys = cleanIds.map((id) => `vk_story_cfg_${id}`);
  const placeholders = keys.map((_, i) => `$${i + 1}`).join(',');
  try {
    const res = await pgQuery<{ setting_key: string; setting_value: string }>(
      `SELECT setting_key, setting_value FROM app_settings WHERE setting_key IN (${placeholders})`,
      keys
    );
    for (const row of res.rows || []) {
      const targetId = String(row.setting_key || '').replace(/^vk_story_cfg_/, '');
      if (!targetId) continue;
      try {
        out.set(targetId, normalizeVkStoryConfig(JSON.parse(row.setting_value || '{}')));
      } catch {
        out.set(targetId, { ...DEFAULT_VK_STORY_CONFIG });
      }
    }
  } catch {
    // Non-fatal: defaults to disabled
  }
  return out;
}

export async function saveVkStoryConfigForTarget(
  targetId: string,
  config: Partial<VkStoryConfig>
): Promise<VkStoryConfig> {
  const cleanId = String(targetId || '').trim();
  const normalized = normalizeVkStoryConfig(config);
  if (!cleanId) return normalized;
  await dualWriteStorySetting(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
    [`vk_story_cfg_${cleanId}`, JSON.stringify(normalized), new Date().toISOString()]
  );
  return normalized;
}
