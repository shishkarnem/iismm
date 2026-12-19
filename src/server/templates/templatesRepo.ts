import { getPgDB } from '../db/postgres';
import { pgQuery } from '../pg/client/pgHttpClient';
import { interpolatePgParams } from '../pg/cache/pgHydrator';
import type {
  GenerationTemplateItem,
  TemplateCategory
} from '../../shared/humanPrompts/postAndStructureTemplates';
import {
  syncSystemTemplatesToCloudPg,
  syncSystemTemplatesToLocalMem
} from './systemTemplatesSync';

let seedingInFlight: Promise<void> | null = null;
let deepSystemTemplatesSyncedInProcess = false;

async function ensureSystemTemplatesInRepo(db: any, overwriteSystem = false): Promise<void> {
  if (seedingInFlight) return seedingInFlight;
  seedingInFlight = (async () => {
    syncSystemTemplatesToLocalMem(db, { overwriteSystem });
    await syncSystemTemplatesToCloudPg({ overwriteSystem });
  })().finally(() => {
    seedingInFlight = null;
  });
  return seedingInFlight;
}

function runLocalMem(db: any, pgSql: string, params: any[] = []): void {
  if (!db?.mem?.public) return;
  try {
    db.mem.public.none(interpolatePgParams(pgSql, params));
  } catch (err) {
    console.warn('[TemplatesRepo] Local pg-mem warning:', err);
  }
}

export function normalizeTemplateRow(raw: any): GenerationTemplateItem {
  let parsedConfig: Record<string, any> | undefined;
  if (raw?.config_json) {
    try {
      parsedConfig =
        typeof raw.config_json === 'string'
          ? JSON.parse(raw.config_json)
          : (raw.config_json as Record<string, any>);
    } catch {
      parsedConfig = undefined;
    }
  }
  let parsedMedia: string[] | undefined;
  if (raw?.example_media_urls) {
    try {
      const arr =
        typeof raw.example_media_urls === 'string'
          ? JSON.parse(raw.example_media_urls)
          : raw.example_media_urls;
      if (Array.isArray(arr)) {
        parsedMedia = arr.map((x) => String(x || '').trim()).filter(Boolean);
      }
    } catch {
      parsedMedia = undefined;
    }
  }

  return {
    id: String(raw?.id || '').trim(),
    category: (String(raw?.category || 'post_style').trim() || 'post_style') as TemplateCategory,
    userId: raw?.user_id ? String(raw.user_id) : undefined,
    title: String(raw?.title || '').trim(),
    description: String(raw?.description || raw?.desc || '').trim(),
    prompt: String(raw?.prompt || '').trim(),
    configJson: parsedConfig,
    isPublic: raw?.is_public === undefined || raw?.is_public === null ? true : Number(raw.is_public) !== 0,
    isSystem: Number(raw?.is_system || 0) !== 0,
    exampleText: raw?.example_text ? String(raw.example_text) : undefined,
    exampleMediaUrls: parsedMedia,
    exampleNeedsRefresh: Number(raw?.example_needs_refresh || 0) !== 0,
    promptUpdatedAt: raw?.prompt_updated_at ? String(raw.prompt_updated_at) : undefined,
    exampleUpdatedAt: raw?.example_updated_at ? String(raw.example_updated_at) : undefined,
    channelId: raw?.channel_id ? String(raw.channel_id) : undefined,
    sortOrder: raw?.sort_order !== undefined && raw?.sort_order !== null ? Number(raw.sort_order) : 0
  };
}

export async function getTemplateByIdFromDb(id: string): Promise<GenerationTemplateItem | null> {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const db = await getPgDB();
  try {
    const stmt = db.prepare(`SELECT * FROM generation_templates WHERE id = ? LIMIT 1`);
    stmt.bind([cleanId]);
    if (stmt.step()) {
      const row = normalizeTemplateRow(stmt.getAsObject());
      stmt.free();
      return row;
    }
    stmt.free();
  } catch {}

  try {
    const cloudRes = await pgQuery<any>(
      `SELECT * FROM generation_templates WHERE id = $1 LIMIT 1`,
      [cleanId],
      { safeMode: true }
    );
    if (cloudRes?.rows?.length) {
      return normalizeTemplateRow(cloudRes.rows[0]);
    }
  } catch {}

  return null;
}

export async function listTemplatesFromDb(params?: {
  category?: TemplateCategory | string;
  userId?: string;
  scope?: 'all' | 'public' | 'mine';
}): Promise<GenerationTemplateItem[]> {
  const db = await getPgDB();
  const cleanCat = String(params?.category || '').trim();
  const cleanUid = String(params?.userId || '').trim();
  const scope = params?.scope || 'all';
  const items: GenerationTemplateItem[] = [];
  const seenIds = new Set<string>();

  const readMemRows = () => {
    const out: GenerationTemplateItem[] = [];
    try {
      const sql = cleanCat
        ? `SELECT * FROM generation_templates WHERE category = ? ORDER BY is_system DESC, sort_order ASC, created_at DESC`
        : `SELECT * FROM generation_templates ORDER BY category ASC, is_system DESC, sort_order ASC, created_at DESC`;
      const stmt = db.prepare(sql);
      if (cleanCat) stmt.bind([cleanCat]);
      while (stmt.step()) {
        out.push(normalizeTemplateRow(stmt.getAsObject()));
      }
      stmt.free();
    } catch (err) {
      console.warn('[TemplatesRepo] Mem query warning:', err);
    }
    return out;
  };

  let rawRows = readMemRows();
  if (rawRows.length === 0) {
    try {
      const cloudRes = await pgQuery<any>(
        cleanCat
          ? `SELECT * FROM generation_templates WHERE category = $1 ORDER BY is_system DESC, sort_order ASC, created_at DESC`
          : `SELECT * FROM generation_templates ORDER BY category ASC, is_system DESC, sort_order ASC, created_at DESC`,
        cleanCat ? [cleanCat] : [],
        { safeMode: true }
      );
      if (cloudRes?.rows?.length) {
        rawRows = cloudRes.rows.map(normalizeTemplateRow);
      }
    } catch {}
  }

  // Only insert missing default seed rows non-destructively (ON CONFLICT DO NOTHING)
  // so admin edits to default templates and real post examples in PostgreSQL are never overwritten.
  if (!deepSystemTemplatesSyncedInProcess || !rawRows.some((r) => r.isSystem)) {
    deepSystemTemplatesSyncedInProcess = true;
    await ensureSystemTemplatesInRepo(db, false);
    rawRows = readMemRows();
  }

  for (const row of rawRows) {
    const isMine =
      !row.isSystem &&
      Boolean(cleanUid) &&
      row.userId === cleanUid;
    const isPublicItem = row.isSystem || row.isPublic;
    const visible =
      isPublicItem ||
      !cleanUid ||
      isMine ||
      row.userId === 'global' ||
      row.userId === 'system';
    if (!visible) continue;
    if (scope === 'public' && !isPublicItem) continue;
    if (scope === 'mine' && !isMine) continue;
    if (!seenIds.has(row.id)) {
      seenIds.add(row.id);
      items.push(row);
    }
  }

  // Merge legacy user_post_styles for post_style category when missing from generation_templates
  if (!cleanCat || cleanCat === 'post_style') {
    try {
      const stmt = db.prepare(`SELECT * FROM user_post_styles ORDER BY created_at DESC`);
      while (stmt.step()) {
        const row = stmt.getAsObject() as any;
        const rid = String(row.id || '').trim();
        if (!rid || seenIds.has(rid)) continue;
        const rowUid = String(row.user_id || 'global').trim();
        const rowPublic = row.is_public === undefined || row.is_public === null ? true : Number(row.is_public) !== 0;
        const isMine = Boolean(cleanUid) && rowUid === cleanUid;
        const visible = rowPublic || !cleanUid || isMine || rowUid === 'global';
        if (!visible) continue;
        if (scope === 'public' && !rowPublic) continue;
        if (scope === 'mine' && !isMine) continue;
        seenIds.add(rid);
        items.push(
          normalizeTemplateRow({
            ...row,
            category: 'post_style',
            description: row.desc || '',
            is_system: 0
          })
        );
      }
      stmt.free();
    } catch {}
  }

  return items;
}

export async function upsertTemplateInDb(input: {
  id?: string;
  category: TemplateCategory;
  userId?: string;
  title: string;
  description?: string;
  prompt: string;
  configJson?: Record<string, any>;
  isPublic?: boolean;
  isSystem?: boolean;
  exampleText?: string;
  exampleMediaUrls?: string[];
  channelId?: string;
  sortOrder?: number;
}): Promise<GenerationTemplateItem> {
  const db = await getPgDB();
  const nowIso = new Date().toISOString();
  const cleanCat = (String(input.category || 'post_style').trim() || 'post_style') as TemplateCategory;
  const cleanId =
    String(input.id || '').trim() ||
    `tpl_${cleanCat}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const cleanUid = String(input.userId || 'global').trim() || 'global';
  const cleanTitle = String(input.title || 'Авторский шаблон').trim();
  const cleanDesc = String(input.description || '').trim();
  const cleanPrompt = String(input.prompt || '').trim();
  const isPublicNum = input.isPublic === false ? 0 : 1; // Default checked = true
  const isSystemNum = input.isSystem ? 1 : 0;
  const configStr = input.configJson ? JSON.stringify(input.configJson) : null;
  const cleanChannelId = input.channelId ? String(input.channelId).trim() : null;
  const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Number(input.sortOrder) : 100;

  const existing = await getTemplateByIdFromDb(cleanId);
  const manualExampleTextProvided = typeof input.exampleText === 'string' && input.exampleText.trim().length > 0;
  const manualMediaProvided = Array.isArray(input.exampleMediaUrls) && input.exampleMediaUrls.length > 0;

  const promptChanged = Boolean(existing && existing.prompt.trim() !== cleanPrompt);
  const finalExampleText =
    typeof input.exampleText === 'string'
      ? input.exampleText
      : existing?.exampleText || null;
  const finalMediaArr = Array.isArray(input.exampleMediaUrls)
    ? input.exampleMediaUrls.map((u) => String(u || '').trim()).filter(Boolean)
    : existing?.exampleMediaUrls || [];
  const finalMediaStr = finalMediaArr.length > 0 ? JSON.stringify(finalMediaArr) : null;

  const exampleNeedsRefreshNum =
    manualExampleTextProvided || manualMediaProvided
      ? 0
      : promptChanged
      ? 1
      : existing?.exampleNeedsRefresh
      ? 1
      : 0;

  const promptUpdatedAt = promptChanged || !existing ? nowIso : existing.promptUpdatedAt || nowIso;
  const exampleUpdatedAt =
    manualExampleTextProvided || manualMediaProvided
      ? nowIso
      : existing?.exampleUpdatedAt || null;

  const upsertSql = `
    INSERT INTO generation_templates (
      id, category, user_id, title, description, prompt, config_json,
      is_public, is_system, example_text, example_media_urls,
      example_needs_refresh, prompt_updated_at, example_updated_at,
      channel_id, sort_order, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11,
      $12, $13, $14,
      $15, $16, $17, $18
    )
    ON CONFLICT (id) DO UPDATE SET
      category = EXCLUDED.category,
      user_id = EXCLUDED.user_id,
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      prompt = EXCLUDED.prompt,
      config_json = EXCLUDED.config_json,
      is_public = EXCLUDED.is_public,
      example_text = EXCLUDED.example_text,
      example_media_urls = EXCLUDED.example_media_urls,
      example_needs_refresh = EXCLUDED.example_needs_refresh,
      prompt_updated_at = EXCLUDED.prompt_updated_at,
      example_updated_at = EXCLUDED.example_updated_at,
      channel_id = EXCLUDED.channel_id,
      sort_order = EXCLUDED.sort_order,
      updated_at = EXCLUDED.updated_at
  `;
  const args = [
    cleanId,
    cleanCat,
    cleanUid,
    cleanTitle,
    cleanDesc,
    cleanPrompt,
    configStr,
    isPublicNum,
    isSystemNum,
    finalExampleText,
    finalMediaStr,
    exampleNeedsRefreshNum,
    promptUpdatedAt,
    exampleUpdatedAt,
    cleanChannelId,
    sortOrder,
    nowIso,
    nowIso
  ];

  runLocalMem(db, upsertSql, args);
  await pgQuery(upsertSql, args).catch((err) => {
    console.warn('[TemplatesRepo] Cloud PG upsert warning:', err);
  });

  // Mirror post_style to user_post_styles table as well so legacy consumers stay synced
  if (cleanCat === 'post_style' && !isSystemNum) {
    const mirrorSql = `
      INSERT INTO user_post_styles (
        id, user_id, title, "desc", prompt, is_public,
        example_text, example_media_urls, example_needs_refresh,
        prompt_updated_at, example_updated_at, channel_id, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        "desc" = EXCLUDED."desc",
        prompt = EXCLUDED.prompt,
        is_public = EXCLUDED.is_public,
        example_text = EXCLUDED.example_text,
        example_media_urls = EXCLUDED.example_media_urls,
        example_needs_refresh = EXCLUDED.example_needs_refresh,
        prompt_updated_at = EXCLUDED.prompt_updated_at,
        example_updated_at = EXCLUDED.example_updated_at,
        channel_id = EXCLUDED.channel_id,
        updated_at = EXCLUDED.updated_at
    `;
    const mirrorArgs = [
      cleanId,
      cleanUid,
      cleanTitle,
      cleanDesc,
      cleanPrompt,
      isPublicNum,
      finalExampleText,
      finalMediaStr,
      exampleNeedsRefreshNum,
      promptUpdatedAt,
      exampleUpdatedAt,
      cleanChannelId,
      nowIso,
      nowIso
    ];
    runLocalMem(db, mirrorSql, mirrorArgs);
    await pgQuery(mirrorSql, mirrorArgs).catch(() => null);
  }

  return normalizeTemplateRow({
    id: cleanId,
    category: cleanCat,
    user_id: cleanUid,
    title: cleanTitle,
    description: cleanDesc,
    prompt: cleanPrompt,
    config_json: configStr,
    is_public: isPublicNum,
    is_system: isSystemNum,
    example_text: finalExampleText,
    example_media_urls: finalMediaStr,
    example_needs_refresh: exampleNeedsRefreshNum,
    prompt_updated_at: promptUpdatedAt,
    example_updated_at: exampleUpdatedAt,
    channel_id: cleanChannelId,
    sort_order: sortOrder
  });
}

export async function deleteTemplateInDb(id: string, userId?: string): Promise<boolean> {
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  const db = await getPgDB();
  const existing = await getTemplateByIdFromDb(cleanId);
  if (existing?.isSystem) {
    throw new Error('Системный шаблон нельзя удалить — его можно отредактировать или создать свой вариант');
  }

  const cleanUid = String(userId || '').trim();
  const sql = cleanUid
    ? `DELETE FROM generation_templates WHERE id = $1 AND is_system = 0 AND (user_id = $2 OR user_id = 'global')`
    : `DELETE FROM generation_templates WHERE id = $1 AND is_system = 0`;
  const args = cleanUid ? [cleanId, cleanUid] : [cleanId];

  runLocalMem(db, sql, args);
  await pgQuery(sql, args).catch(() => null);

  const legacySql = cleanUid
    ? `DELETE FROM user_post_styles WHERE id = $1 AND (user_id = $2 OR user_id = 'global')`
    : `DELETE FROM user_post_styles WHERE id = $1`;
  runLocalMem(db, legacySql, args);
  await pgQuery(legacySql, args).catch(() => null);
  return true;
}
