import { getPgDB } from '../../db/postgres';
import { pgQuery } from '../../pg/client/pgHttpClient';
import { interpolatePgParams } from '../../pg/cache/pgHydrator';
import {
  ALL_SYSTEM_POST_STYLES,
  POST_STYLES,
  RICH_POST_STYLES,
  PostStyleItem,
  resolveLegacyOrHumanStyleId
} from '../../../components/post-editor/core/postStylesData';
import { listTemplatesFromDb, upsertTemplateInDb } from '../../templates/templatesRepo';

function runLocalMem(db: any, pgSql: string, params: any[] = []): void {
  if (!db?.mem?.public) return;
  try {
    db.mem.public.none(interpolatePgParams(pgSql, params));
  } catch (err) {
    console.warn('[PostStylesDb] Local pg-mem warning:', err);
  }
}

export async function ensureUserPostStylesTable() {
  return getPgDB();
}

export async function listUserPostStylesFromDb(
  userId?: string,
  category?: 'post_style' | 'post_style_rich'
): Promise<PostStyleItem[]> {
  const db = await getPgDB();
  const cleanUid = String(userId || '').trim();
  const cleanCat = category === 'post_style_rich' ? 'post_style_rich' : category === 'post_style' ? 'post_style' : undefined;
  const items: PostStyleItem[] = [];
  const seenIds = new Set<string>();

  if (!cleanCat || cleanCat === 'post_style') {
    try {
      const stmt = db.prepare(`SELECT * FROM user_post_styles ORDER BY created_at DESC`);
      while (stmt.step()) {
        const row = stmt.getAsObject() as any;
        const rid = String(row.id || '').trim();
        if (!rid || seenIds.has(rid)) continue;
        const rowUid = String(row.user_id || 'global').trim();
        const isPublic = row.is_public === undefined || row.is_public === null ? true : Number(row.is_public) !== 0;
        const visible = isPublic || !cleanUid || rowUid === cleanUid || rowUid === 'global';
        if (!visible) continue;

        let mediaUrls: string[] = [];
        try {
          if (row.example_media_urls) {
            const parsed = JSON.parse(String(row.example_media_urls));
            if (Array.isArray(parsed)) mediaUrls = parsed;
          }
        } catch {}

        seenIds.add(rid);
        items.push({
          id: rid,
          category: 'post_style',
          userId: rowUid,
          title: String(row.title || 'Стиль канала'),
          desc: String(row.desc || 'Фирменный стиль на основе постов канала'),
          prompt: String(row.prompt || ''),
          isCustom: true,
          isPublic,
          exampleText: row.example_text ? String(row.example_text) : undefined,
          exampleMediaUrls: mediaUrls.length > 0 ? mediaUrls : undefined,
          exampleNeedsRefresh: Number(row.example_needs_refresh || 0) !== 0,
          channelId: row.channel_id ? String(row.channel_id) : undefined
        });
      }
      stmt.free();
    } catch (err) {
      console.error('listUserPostStylesFromDb error:', err);
    }
  }

  // Also include non-system custom items from generation_templates for requested format categories
  const catsToLoad: Array<'post_style' | 'post_style_rich'> = cleanCat
    ? [cleanCat]
    : ['post_style', 'post_style_rich'];
  for (const catItem of catsToLoad) {
    try {
      const genStyles = await listTemplatesFromDb({ category: catItem, userId: cleanUid || undefined });
      for (const tpl of genStyles) {
        if (tpl.isSystem || seenIds.has(tpl.id)) continue;
        seenIds.add(tpl.id);
        items.push({
          id: tpl.id,
          category: catItem,
          userId: tpl.userId,
          title: tpl.title,
          desc: tpl.description,
          prompt: tpl.prompt,
          isCustom: true,
          isPublic: tpl.isPublic,
          exampleText: tpl.exampleText,
          exampleMediaUrls: tpl.exampleMediaUrls,
          exampleNeedsRefresh: tpl.exampleNeedsRefresh,
          channelId: tpl.channelId
        });
      }
    } catch {}
  }

  return items;
}

export async function upsertUserPostStyleInDb(params: {
  id?: string;
  category?: 'post_style' | 'post_style_rich';
  userId?: string;
  title: string;
  desc?: string;
  prompt: string;
  isPublic?: boolean;
  exampleText?: string;
  exampleMediaUrls?: string[];
  channelId?: string;
}): Promise<PostStyleItem> {
  const cleanTitleRaw = String(params.title || 'Фирменный стиль канала').trim();
  const formattedTitle = cleanTitleRaw.startsWith('👑') ? cleanTitleRaw : `👑 ${cleanTitleRaw}`;
  const cleanCategory = params.category === 'post_style_rich' ? 'post_style_rich' : 'post_style';
  const cleanId =
    String(params.id || '').trim() ||
    `custom_${cleanCategory === 'post_style_rich' ? 'rich_' : ''}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const savedTpl = await upsertTemplateInDb({
    id: cleanId,
    category: cleanCategory,
    userId: String(params.userId || 'global').trim() || 'global',
    title: formattedTitle,
    description: String(params.desc || 'Авторский стиль оформления постов').trim(),
    prompt: String(params.prompt || '').trim(),
    isPublic: params.isPublic !== false, // Default public = true
    isSystem: false,
    exampleText: params.exampleText,
    exampleMediaUrls: params.exampleMediaUrls,
    channelId: params.channelId
  });

  return {
    id: savedTpl.id,
    category: cleanCategory,
    userId: savedTpl.userId,
    title: savedTpl.title,
    desc: savedTpl.description,
    prompt: savedTpl.prompt,
    isCustom: true,
    isPublic: savedTpl.isPublic,
    exampleText: savedTpl.exampleText,
    exampleMediaUrls: savedTpl.exampleMediaUrls,
    exampleNeedsRefresh: savedTpl.exampleNeedsRefresh,
    channelId: savedTpl.channelId
  };
}

export async function deleteUserPostStyleFromDb(id: string, userId?: string): Promise<boolean> {
  const db = await getPgDB();
  const cleanId = String(id || '').trim();
  if (!cleanId) return false;
  const cleanUid = String(userId || '').trim();

  const sqlUps = cleanUid
    ? `DELETE FROM user_post_styles WHERE id = $1 AND (user_id = $2 OR user_id = 'global')`
    : `DELETE FROM user_post_styles WHERE id = $1`;
  const args = cleanUid ? [cleanId, cleanUid] : [cleanId];
  runLocalMem(db, sqlUps, args);
  await pgQuery(sqlUps, args).catch(() => null);

  const sqlGen = cleanUid
    ? `DELETE FROM generation_templates WHERE id = $1 AND is_system = 0 AND (user_id = $2 OR user_id = 'global')`
    : `DELETE FROM generation_templates WHERE id = $1 AND is_system = 0`;
  runLocalMem(db, sqlGen, args);
  await pgQuery(sqlGen, args).catch(() => null);

  return true;
}

export async function resolvePostStyleForScenario(params: {
  styleId?: string;
  styleTitle?: string;
  stylePromptOverride?: string;
  userId?: string;
  messageFormat?: string;
}): Promise<{ id: string; title: string; prompt: string }> {
  const rawId = String(params.styleId || '').trim();
  const rawTitle = String(params.styleTitle || '').trim();
  if (rawId === 'none' || rawTitle.toLowerCase() === 'не выбрано') {
    return {
      id: 'none',
      title: 'Не выбрано',
      prompt: String(params.stylePromptOverride || '').trim()
    };
  }

  const isRichFmt = params.messageFormat === 'rich';
  const normalizedId = rawId ? resolveLegacyOrHumanStyleId(rawId, params.messageFormat) : '';
  const [customList, dbV2List, dbRichList] = await Promise.all([
    listUserPostStylesFromDb(params.userId),
    listTemplatesFromDb({ category: 'post_style', userId: params.userId }).catch(() => []),
    listTemplatesFromDb({ category: 'post_style_rich', userId: params.userId }).catch(() => [])
  ]);

  const toPostStyleItem = (t: any): PostStyleItem => ({
    id: t.id,
    category: t.category === 'post_style_rich' ? 'post_style_rich' : 'post_style',
    title: t.title,
    desc: t.description,
    prompt: t.prompt,
    isCustom: !t.isSystem,
    isPublic: t.isPublic,
    exampleText: t.exampleText
  });

  const prioritizedSystem = isRichFmt
    ? [...RICH_POST_STYLES, ...POST_STYLES]
    : [...POST_STYLES, ...RICH_POST_STYLES];
  const prioritizedDb = isRichFmt
    ? [...dbRichList.map(toPostStyleItem), ...dbV2List.map(toPostStyleItem)]
    : [...dbV2List.map(toPostStyleItem), ...dbRichList.map(toPostStyleItem)];

  const all = [...prioritizedSystem, ...customList, ...prioritizedDb, ...ALL_SYSTEM_POST_STYLES];

  const byId = rawId
    ? all.find((s) => s.id === rawId) || (normalizedId ? all.find((s) => s.id === normalizedId) : undefined)
    : undefined;
  const byTitle =
    !byId && rawTitle
      ? all.find(
          (s) =>
            s.title.toLowerCase() === rawTitle.toLowerCase() ||
            s.id === rawTitle
        )
      : undefined;
  const fallbackDefault = isRichFmt ? RICH_POST_STYLES[0] : POST_STYLES[0];
  const matched = byId || byTitle || fallbackDefault;
  const finalPrompt = String(params.stylePromptOverride || matched.prompt || '').trim();

  return {
    id: matched.id,
    title: matched.title,
    prompt: finalPrompt
  };
}
