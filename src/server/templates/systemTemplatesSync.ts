import { pgQuery } from '../pg/client/pgHttpClient';
import { interpolatePgParams } from '../pg/cache/pgHydrator';
import {
  HUMAN_POST_STYLES,
  HUMAN_RICH_POST_STYLES,
  V2_LAYOUT_PRESETS_HUMAN,
  RICH_LAYOUT_PRESETS_HUMAN,
  type GenerationTemplateItem
} from '../../shared/humanPrompts/postAndStructureTemplates';
import {
  HUMAN_IMAGE_STYLES,
  HUMAN_CAROUSEL_TEMPLATES,
  HUMAN_ALBUM_TEMPLATES,
  HUMAN_NEUROPLAN_TEMPLATES
} from '../../shared/humanPrompts/visualAndPlanTemplates';
import { SCENARIO_HUMAN_TEMPLATES } from '../../shared/humanPrompts/scenarioAndOnboardingSeed';

export function buildAllSystemSeedTemplates(): GenerationTemplateItem[] {
  const structureTpls: GenerationTemplateItem[] = [
    ...V2_LAYOUT_PRESETS_HUMAN.filter((p) => p.id !== 'none').map((p, idx) => ({
      id: p.id,
      category: 'v2_structure' as const,
      title: p.title,
      description: p.shortHint,
      prompt: p.rules.join('\n'),
      configJson: { format: 'v2', fontsUsed: p.fontsUsed, rules: p.rules },
      isPublic: true,
      isSystem: true,
      exampleText: p.defaultExampleText,
      sortOrder: idx + 1
    })),
    ...RICH_LAYOUT_PRESETS_HUMAN.filter((p) => p.id !== 'none').map((p, idx) => ({
      id: p.id,
      category: 'rich_structure' as const,
      title: p.title,
      description: p.shortHint,
      prompt: p.rules.join('\n'),
      configJson: { format: 'rich', fontsUsed: p.fontsUsed, rules: p.rules },
      isPublic: true,
      isSystem: true,
      exampleText: p.defaultExampleText,
      sortOrder: idx + 1
    }))
  ];

  return [
    ...HUMAN_POST_STYLES,
    ...HUMAN_RICH_POST_STYLES,
    ...structureTpls,
    ...HUMAN_IMAGE_STYLES,
    ...HUMAN_CAROUSEL_TEMPLATES,
    ...HUMAN_ALBUM_TEMPLATES,
    ...SCENARIO_HUMAN_TEMPLATES,
    ...HUMAN_NEUROPLAN_TEMPLATES
  ];
}

function buildSystemUpsertSql(overwriteSystem: boolean): string {
  if (!overwriteSystem) {
    return `INSERT INTO generation_templates (
      id, category, user_id, title, description, prompt, config_json,
      is_public, is_system, example_text, example_media_urls,
      example_needs_refresh, prompt_updated_at, example_updated_at,
      channel_id, sort_order, created_at, updated_at
    ) VALUES (
      $1, $2, 'system', $3, $4, $5, $6,
      1, 1, $7, $8,
      0, $9, $10,
      NULL, $11, $9, $9
    ) ON CONFLICT (id) DO NOTHING`;
  }

  return `INSERT INTO generation_templates (
      id, category, user_id, title, description, prompt, config_json,
      is_public, is_system, example_text, example_media_urls,
      example_needs_refresh, prompt_updated_at, example_updated_at,
      channel_id, sort_order, created_at, updated_at
    ) VALUES (
      $1, $2, 'system', $3, $4, $5, $6,
      1, 1, $7, $8,
      0, $9, $10,
      NULL, $11, $9, $9
    ) ON CONFLICT (id) DO UPDATE SET
      category = EXCLUDED.category,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      prompt = EXCLUDED.prompt,
      config_json = COALESCE(EXCLUDED.config_json, generation_templates.config_json),
      is_public = 1,
      example_text = COALESCE(NULLIF(generation_templates.example_text, ''), EXCLUDED.example_text),
      example_media_urls = COALESCE(EXCLUDED.example_media_urls, generation_templates.example_media_urls),
      example_needs_refresh = generation_templates.example_needs_refresh,
      prompt_updated_at = EXCLUDED.prompt_updated_at,
      example_updated_at = COALESCE(generation_templates.example_updated_at, EXCLUDED.example_updated_at),
      sort_order = EXCLUDED.sort_order,
      updated_at = EXCLUDED.updated_at
    WHERE generation_templates.is_system = 1`;
}

function buildTemplateArgs(tpl: GenerationTemplateItem, nowIso: string): any[] {
  return [
    tpl.id,
    tpl.category,
    tpl.title,
    tpl.description,
    tpl.prompt,
    tpl.configJson ? JSON.stringify(tpl.configJson) : null,
    tpl.exampleText || null,
    tpl.exampleMediaUrls?.length ? JSON.stringify(tpl.exampleMediaUrls) : null,
    nowIso,
    tpl.exampleText ? nowIso : null,
    Math.round(Number(tpl.sortOrder ?? 0))
  ];
}

export async function syncSystemTemplatesToCloudPg(options?: {
  overwriteSystem?: boolean;
}): Promise<number> {
  const overwriteSystem = Boolean(options?.overwriteSystem);
  const allSeeds = buildAllSystemSeedTemplates();
  const nowIso = new Date().toISOString();
  const sql = buildSystemUpsertSql(overwriteSystem);
  let failed = 0;
  const batch = 10;

  for (let i = 0; i < allSeeds.length; i += batch) {
    const slice = allSeeds.slice(i, i + batch);
    await Promise.all(
      slice.map(async (tpl) => {
        try {
          await pgQuery(sql, buildTemplateArgs(tpl, nowIso));
        } catch (err) {
          failed++;
          console.warn(`[SystemTemplatesSync] Cloud PG sync warning for ${tpl.id}:`, err);
        }
      })
    );
  }
  return failed;
}

export function syncSystemTemplatesToLocalMem(
  db: any,
  options?: { overwriteSystem?: boolean }
): void {
  if (!db?.mem?.public) return;
  const overwriteSystem = Boolean(options?.overwriteSystem);
  const allSeeds = buildAllSystemSeedTemplates();
  const nowIso = new Date().toISOString();
  const insertOnlySql = buildSystemUpsertSql(false);

  for (const tpl of allSeeds) {
    const args = buildTemplateArgs(tpl, nowIso);
    try {
      db.mem.public.none(interpolatePgParams(insertOnlySql, args));
      if (overwriteSystem) {
        const updateSql = `UPDATE generation_templates SET
          category = $2,
          title = $3,
          description = $4,
          prompt = $5,
          config_json = COALESCE(config_json, $6),
          is_public = 1,
          example_text = COALESCE(NULLIF(example_text, ''), $7),
          example_media_urls = COALESCE(example_media_urls, $8),
          prompt_updated_at = $9,
          example_updated_at = COALESCE(example_updated_at, $10),
          sort_order = $11,
          updated_at = $9
        WHERE id = $1 AND is_system = 1`;
        db.mem.public.none(interpolatePgParams(updateSql, args));
      }
    } catch (err) {
      console.warn(`[SystemTemplatesSync] Local pg-mem warning for ${tpl.id}:`, err);
    }
  }
}
