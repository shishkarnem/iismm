import { pgQueryOnHost } from '../pg/client/pgHttpClient';
import { getAllClusterHosts, getActiveHostUrl } from '../pg/mirror/mirrorConfig';

const MIGRATION_MARKER_KEY = 'scenario_block_prompts_infopovod_and_native_ad_v2';

const TEXT_NODE_TYPES = new Set([
  'ai_generate_text',
  'ai_rewrite',
  'format_beauty_post',
  'ai_generate_topic',
  'ai_generate_topic_fast',
  'format_inline_buttons',
  'post_editor',
  'neuroplan',
  'vk_crosspost'
]);

const NATIVE_AD_NODE_TYPES = new Set([
  'ai_generate_text',
  'ai_rewrite',
  'format_beauty_post',
  'format_inline_buttons',
  'post_editor',
  'neuroplan',
  'vk_crosspost'
]);

const IMAGE_NODE_TYPES = new Set([
  'ai_generate_image',
  'ai_generate_image_prompt',
  'ai_carousel',
  'rich_part_image',
  'rich_part_slideshow',
  'rich_part_collage',
  'promo_folder_cover'
]);

const TEXT_INFOPOVOD_SNIPPET =
  '\n{{#if infopovod_block}}\n{{infopovod_block}}\n{{/if}}';

const IMAGE_INFOPOVOD_SNIPPET =
  '\n{{#if infopovod_block}}\n{{infopovod_block}}\n{{/if}}';

const NATIVE_AD_SNIPPET =
  '\n{{#if native_ad_rule}}\n{{native_ad_rule}}\n{{/if}}';

const INFOPOVOD_SYS_HINT_TEXT =
  '\n- Если в запросе передан актуальный инфоповод, обязательно учитывай его атмосферу, смысл и акценты в тексте органично и естественно.';

const INFOPOVOD_SYS_HINT_IMAGE =
  '\n- Если в запросе передан актуальный инфоповод, обязательно отрази его настроение, сезонную атмосферу, палитру и уместные детали в визуале изображения.';

const NATIVE_AD_SYS_HINT =
  '\n- Если в запросе присутствует правило нативной рекламы в Telegram в РФ с 1 января, подавай любые ссылки и рекомендации исключительно нативно, без явной рекламы, без прямых призывов к действию и без повелительного наклонения.';

export interface PromptMigrationResult {
  skipped: boolean;
  updatedRows: number;
  hostResults: Array<{ nodeId: string; updated: number; error?: string }>;
}

/**
 * Idempotently injects `{{infopovod_block}}` into ALL text & image prompts
 * and `{{native_ad_rule}}` into ALL text/rewrite/beauty/buttons/editor/VK prompts
 * directly inside the PostgreSQL `scenario_block_prompts` table (preserving all custom edits!).
 */
export async function syncInfopovodAndNativeAdIntoDbPrompts(options?: {
  force?: boolean;
}): Promise<PromptMigrationResult> {
  const hosts = getAllClusterHosts();
  const activeUrl = getActiveHostUrl();

  if (!options?.force) {
    try {
      const mRes = await pgQueryOnHost<{ setting_value: string }>(
        activeUrl,
        `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
        [MIGRATION_MARKER_KEY],
        { timeoutMs: 6000, retries: 0 }
      );
      if (mRes.rows?.[0]?.setting_value) {
        return { skipped: true, updatedRows: 0, hostResults: [] };
      }
    } catch {}
  }

  const hostResults: PromptMigrationResult['hostResults'] = [];
  let maxUpdated = 0;
  const nowIso = new Date().toISOString();

  for (const h of hosts) {
    try {
      const rowsRes = await pgQueryOnHost<{
        id: string;
        node_type: string;
        prompt_type: string;
        system_prompt: string;
        user_prompt_template: string;
        variables_hint: string;
      }>(
        h.url,
        `SELECT id, node_type, prompt_type, system_prompt, user_prompt_template, variables_hint
         FROM scenario_block_prompts`,
        [],
        { timeoutMs: 12000, retries: 1 }
      );

      let updatedCount = 0;
      for (const row of rowsRes.rows || []) {
        const nodeType = String(row.node_type || '').trim();
        const promptType = String(row.prompt_type || '').trim();

        const isVkImagePrompt = nodeType === 'vk_crosspost' && promptType.includes('image');
        const wantsImageInfo = IMAGE_NODE_TYPES.has(nodeType) || isVkImagePrompt;
        const wantsTextInfo = TEXT_NODE_TYPES.has(nodeType) && !isVkImagePrompt;
        const wantsNativeAd = NATIVE_AD_NODE_TYPES.has(nodeType) && !isVkImagePrompt;

        if (!wantsImageInfo && !wantsTextInfo && !wantsNativeAd) continue;

        let nextSys = String(row.system_prompt || '');
        let nextUsr = String(row.user_prompt_template || '');
        let nextHint = String(row.variables_hint || '');
        let changed = false;

        if (wantsImageInfo || wantsTextInfo) {
          if (!nextUsr.includes('infopovod_block')) {
            nextUsr = `${nextUsr.trimEnd()}${wantsImageInfo ? IMAGE_INFOPOVOD_SNIPPET : TEXT_INFOPOVOD_SNIPPET}`;
            changed = true;
          }
          if (nextSys.includes('({{infopovod_block}})')) {
            nextSys = nextSys.replace('({{infopovod_block}})', '').replace('передан активный инфоповод ,', 'в запросе передан актуальный инфоповод,').replace('передан активный инфоповод ,', 'в запросе передан актуальный инфоповод,');
            changed = true;
          }
          if (!nextSys.toLowerCase().includes('инфоповод')) {
            nextSys = `${nextSys.trimEnd()}${wantsImageInfo ? INFOPOVOD_SYS_HINT_IMAGE : INFOPOVOD_SYS_HINT_TEXT}`;
            changed = true;
          }
          if (!nextHint.includes('infopovod_block')) {
            nextHint = [nextHint.trim(), '{{infopovod_block}} — активные инфоповоды на текущую дату (учёт в текстах и картинках)'].filter(Boolean).join('; ');
            changed = true;
          }
        }

        if (wantsNativeAd) {
          if (!nextUsr.includes('native_ad_rule')) {
            nextUsr = `${nextUsr.trimEnd()}${NATIVE_AD_SNIPPET}`;
            changed = true;
          }
          if (nextSys.includes('({{native_ad_rule}})')) {
            nextSys = nextSys.replace('({{native_ad_rule}})', '').replace('включено ограничение нативной рекламы в Telegram в РФ с 1 января ,', 'в запросе присутствует правило нативной рекламы в Telegram в РФ с 1 января,');
            changed = true;
          }
          if (!nextSys.toLowerCase().includes('нативной рекламы')) {
            nextSys = `${nextSys.trimEnd()}${NATIVE_AD_SYS_HINT}`;
            changed = true;
          }
          if (!nextHint.includes('native_ad_rule')) {
            nextHint = [nextHint.trim(), '{{native_ad_rule}} — нативная реклама без прямых CTA и повелительного наклонения (галочка в разделе «Инфоповод»)'].filter(Boolean).join('; ');
            changed = true;
          }
        }

        if (!changed) continue;
        await pgQueryOnHost(
          h.url,
          `UPDATE scenario_block_prompts
           SET system_prompt = $1, user_prompt_template = $2, variables_hint = $3, updated_at = $4
           WHERE id = $5`,
          [nextSys, nextUsr, nextHint, nowIso, row.id],
          { timeoutMs: 10000, retries: 1 }
        );
        updatedCount++;
      }

      await pgQueryOnHost(
        h.url,
        `INSERT INTO app_settings (setting_key, setting_value, updated_at)
         VALUES ($1, '1', $2)
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = '1', updated_at = EXCLUDED.updated_at`,
        [MIGRATION_MARKER_KEY, nowIso],
        { timeoutMs: 8000, retries: 0 }
      ).catch(() => null);

      hostResults.push({ nodeId: h.nodeId, updated: updatedCount });
      if (updatedCount > maxUpdated) maxUpdated = updatedCount;
    } catch (err: any) {
      hostResults.push({ nodeId: h.nodeId, updated: 0, error: err?.message || String(err) });
    }
  }

  return { skipped: false, updatedRows: maxUpdated, hostResults };
}
