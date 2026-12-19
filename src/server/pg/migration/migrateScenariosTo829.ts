import { pgQuery } from '../client/pgHttpClient';

const VISUAL_NODE_TYPES = new Set([
  'ai_generate_image',
  'ai_generate_image_with_text',
  'ai_generate_image_free',
  'ai_generate_image_no_text',
  'rich_part_image',
  'rich_part_slideshow',
  'rich_part_collage'
]);

function migrateVisualItemTo829(item: any): { changed: boolean; next: any } {
  if (!item || typeof item !== 'object') return { changed: false, next: item };
  const nodeType = String(item.type || '').trim();
  const cfg = item.config && typeof item.config === 'object' ? item.config : null;
  const isVisualType = VISUAL_NODE_TYPES.has(nodeType);
  const hasImageFnMode = Boolean(
    cfg?.functionMode &&
      /^func_(?:787|621|826|784|791|818|829)$/i.test(String(cfg.functionMode).trim())
  );

  if (!isVisualType && !hasImageFnMode) {
    return { changed: false, next: item };
  }

  const prevCfg = cfg || {};
  const needsUpdate =
    prevCfg.functionMode !== 'func_829' ||
    prevCfg.ai_model !== 'nano-banana-3' ||
    prevCfg.resolution !== '1K' ||
    !prevCfg.background;

  if (!needsUpdate) {
    return { changed: false, next: item };
  }

  const nextCfg: Record<string, any> = {
    ...prevCfg,
    functionMode: 'func_829',
    ai_model: 'nano-banana-3',
    resolution: '1K',
    background: prevCfg.background || 'opaque'
  };

  const count =
    nodeType === 'rich_part_slideshow' || nodeType === 'rich_part_collage'
      ? Math.max(2, Number(prevCfg.slidesPerPart || prevCfg.imageCount || 3))
      : Math.max(1, Number(prevCfg.imageCount || 1));

  const nextItem: Record<string, any> = {
    ...item,
    config: nextCfg
  };

  if (typeof item.cost === 'number') {
    nextItem.cost = 8 * count;
  }
  if (typeof item.description === 'string' && /621|787|784|826|791|818/.test(item.description)) {
    nextItem.description = item.description.replace(
      /(?:787\s*Free|621\s*Grok|826\s*Flux|818\s*Muse|791\s*GPT|784)/gi,
      '829 🍌🍌🍌'
    );
  }

  return { changed: true, next: nextItem };
}

function migrateJsonListTo829(raw: any): { changed: boolean; serialized: string } {
  if (!raw) return { changed: false, serialized: typeof raw === 'string' ? raw : '[]' };
  let parsed: any = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { changed: false, serialized: raw };
    }
  }
  if (!Array.isArray(parsed)) {
    return { changed: false, serialized: typeof raw === 'string' ? raw : JSON.stringify(parsed) };
  }

  let anyChanged = false;
  const nextList = parsed.map((entry) => {
    const res = migrateVisualItemTo829(entry);
    if (res.changed) anyChanged = true;
    return res.next;
  });

  return {
    changed: anyChanged,
    serialized: JSON.stringify(nextList)
  };
}

/**
 * Ensures 829 🍌🍌🍌 (Nano Banana 3) schema columns, pricing_config, and one-time migration of ALL existing
 * user scenarios (switching every image/visual block, including free 787, to func_829).
 */
export async function runOneTime829ScenarioMigration(
  nowIso: string,
  existingTables: Set<string>
): Promise<void> {
  // 1. Ensure 829 columns on protalk_settings
  if (existingTables.has('protalk_settings')) {
    try {
      const ptColsRes = await pgQuery<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'protalk_settings'`,
        [],
        { safeMode: true }
      );
      const existingPtCols = new Set(
        (ptColsRes.rows || []).map((r) => String(r.column_name).toLowerCase())
      );
      if (!existingPtCols.has('cost_image_829_iirky') || !existingPtCols.has('function_829_id')) {
        await pgQuery(`
          ALTER TABLE protalk_settings
            ADD COLUMN IF NOT EXISTS cost_image_829_iirky INT4 DEFAULT 8,
            ADD COLUMN IF NOT EXISTS function_829_id INT4 DEFAULT 829;
        `).catch(() => null);
      }
    } catch {}
  }

  // 2. Upgrade pricing_config & protalk_settings for 829 🍌🍌🍌 (cost 8 Иирок)
  if (existingTables.has('app_settings')) {
    try {
      const pricingV3Marker = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'pricing_config_v3_banana_829' LIMIT 1`,
        [],
        { safeMode: true }
      );
      if (!pricingV3Marker?.rows?.length) {
        const existingPricingRes = await pgQuery<{ setting_value: string }>(
          `SELECT setting_value FROM app_settings WHERE setting_key = 'pricing_config' LIMIT 1`,
          [],
          { safeMode: true }
        ).catch(() => null);
        const rawVal = existingPricingRes?.rows?.[0]?.setting_value;
        if (rawVal) {
          try {
            const parsedPricing = JSON.parse(String(rawVal));
            if (parsedPricing && typeof parsedPricing === 'object') {
              const imgModels = { ...(parsedPricing.imageModels || {}) };
              if (imgModels.func_829 === undefined) imgModels.func_829 = 8;
              parsedPricing.imageModels = imgModels;
              parsedPricing.updatedAt = nowIso;
              await pgQuery(
                `UPDATE app_settings SET setting_value = $1, updated_at = $2 WHERE setting_key = 'pricing_config'`,
                [JSON.stringify(parsedPricing), nowIso]
              ).catch(() => null);
            }
          } catch {}
        }
        await pgQuery(
          `UPDATE protalk_settings
           SET cost_image_829_iirky = COALESCE(cost_image_829_iirky, 8),
               function_829_id = COALESCE(function_829_id, 829)
           WHERE id = 'setting_1'`
        ).catch(() => null);
        await pgQuery(
          `INSERT INTO app_settings (setting_key, setting_value, updated_at)
           VALUES ('pricing_config_v3_banana_829', '1', $1)
           ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
          [nowIso]
        ).catch(() => null);
      }
    } catch {}
  }

  // 3. One-time migration of ALL existing user scenarios (nodes & steps) to func_829
  if (existingTables.has('sceneries') && existingTables.has('app_settings')) {
    try {
      const markerRes = await pgQuery<{ setting_value: string }>(
        `SELECT setting_value FROM app_settings WHERE setting_key = 'scenarios_migrated_to_829_banana3_v1' LIMIT 1`,
        [],
        { safeMode: true }
      );
      if (!markerRes?.rows?.length) {
        const scRes = await pgQuery<{ id: string; nodes: string | null; steps: string | null }>(
          `SELECT id, nodes, steps FROM sceneries`,
          [],
          { safeMode: true }
        );
        let updatedCount = 0;
        let failedCount = 0;
        for (const row of scRes?.rows || []) {
          const nodesRes = migrateJsonListTo829(row.nodes);
          const stepsRes = migrateJsonListTo829(row.steps);
          if (!nodesRes.changed && !stepsRes.changed) continue;
          try {
            await pgQuery(
              `UPDATE sceneries SET nodes = $1, steps = $2, updated_at = $3 WHERE id = $4`,
              [
                nodesRes.changed ? nodesRes.serialized : row.nodes,
                stepsRes.changed ? stepsRes.serialized : row.steps,
                nowIso,
                row.id
              ]
            );
            updatedCount++;
          } catch (err) {
            failedCount++;
            console.warn(`[Migration 829] Failed migrating scenario ${row.id}:`, err);
          }
        }
        if (failedCount === 0) {
          await pgQuery(
            `INSERT INTO app_settings (setting_key, setting_value, updated_at)
             VALUES ('scenarios_migrated_to_829_banana3_v1', $1, $2)
             ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
            [`migrated:${updatedCount}`, nowIso]
          ).catch(() => null);
        }
        console.log(
          `[Migration 829] Existing scenarios migrated to 829 🍌🍌🍌: updated=${updatedCount}, failed=${failedCount}`
        );
      }
    } catch (err) {
      console.warn('[Migration 829] Scenario migration warning:', err);
    }
  }
}
