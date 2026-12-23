import { getPgDB } from '../db/postgres';
import { pgQuery } from '../pg/client/pgHttpClient';
import { interpolatePgParams } from '../pg/cache/pgHydrator';
import { sanitizeSlopCliches } from '../../shared/humanPrompts/antiSlopRules';
import type { TemplateCategory } from '../../shared/humanPrompts/postAndStructureTemplates';
import { getTemplateByIdFromDb } from './templatesRepo';
import { isTemporaryS3Url } from '../media/s3TtlClient';

function runLocalMem(db: any, pgSql: string, params: any[] = []): void {
  if (!db?.mem?.public) return;
  try {
    db.mem.public.none(interpolatePgParams(pgSql, params));
  } catch (err) {
    console.warn('[TemplateExampleTracker] Local pg-mem warning:', err);
  }
}

export interface TemplateRefInput {
  id?: string | null;
  category?: TemplateCategory;
}

export interface TemplateLastExampleMeta {
  title?: string;
  messageFormat?: 'v2' | 'rich';
  signature?: string;
  inlineButtons?: any[][];
  attachmentType?: string;
  channel?: string;
  publishedAt?: string;
  includeTitleInPost?: boolean;
  scenarioId?: string;
  scenarioName?: string;
  isLastSentPost?: boolean;
}

/**
 * Saves an actual generated or published post sample into `generation_templates` (and `user_post_styles`).
 * When `forceOverwrite` + `exampleMeta.isLastSentPost` is set (on real Telegram publish),
 * it completely replaces the stored example with the full latest sent post.
 */
export async function recordTemplateExampleFromGeneration(params: {
  templateIds: Array<TemplateRefInput | string | null | undefined>;
  text?: string | null;
  mediaUrls?: string[] | null;
  forceOverwrite?: boolean;
  exampleMeta?: TemplateLastExampleMeta;
}): Promise<void> {
  const cleanText = params.text ? sanitizeSlopCliches(String(params.text).trim()) : '';
  const cleanMedia = Array.isArray(params.mediaUrls)
    ? params.mediaUrls
        .map((u) => String(u || '').trim())
        .filter((u) => Boolean(u) && !isTemporaryS3Url(u) && !/^data:/i.test(u))
        .slice(0, 10)
    : [];

  if (!cleanText && cleanMedia.length === 0) return;

  const uniqueIds = new Set<string>();
  for (const ref of params.templateIds || []) {
    if (!ref) continue;
    const rawId = typeof ref === 'string' ? ref : ref.id;
    const cid = String(rawId || '').trim();
    if (!cid || cid === 'none' || cid === 'auto') continue;
    uniqueIds.add(cid);
  }

  if (uniqueIds.size === 0) return;

  const db = await getPgDB();
  const nowIso = new Date().toISOString();
  const isSentPostRecord = Boolean(params.forceOverwrite && params.exampleMeta?.isLastSentPost);

  for (const tid of uniqueIds) {
    try {
      const existing = await getTemplateByIdFromDb(tid);
      if (existing) {
        const alreadyHasSentPost = Boolean(existing.configJson?.lastExampleMeta?.isLastSentPost);
        // Never overwrite a real sent-post example with intermediate draft nodes
        if (alreadyHasSentPost && !params.forceOverwrite) {
          continue;
        }

        const hasText = Boolean(existing.exampleText && existing.exampleText.trim().length > 0);
        const hasMedia = Boolean(existing.exampleMediaUrls && existing.exampleMediaUrls.length > 0);
        const needsRefresh = Boolean(existing.exampleNeedsRefresh) || Boolean(params.forceOverwrite);

        const shouldSetText = Boolean(cleanText) && (!hasText || needsRefresh);
        const shouldSetMedia = isSentPostRecord
          ? true
          : cleanMedia.length > 0 && (!hasMedia || needsRefresh);

        if (shouldSetText || shouldSetMedia || isSentPostRecord) {
          const nextText = shouldSetText
            ? cleanText.slice(0, 32000)
            : isSentPostRecord
            ? cleanText.slice(0, 32000) || existing.exampleText || null
            : existing.exampleText || null;
          const nextMediaArr = shouldSetMedia ? cleanMedia : existing.exampleMediaUrls || [];
          const nextMediaJson = nextMediaArr.length > 0 ? JSON.stringify(nextMediaArr) : null;

          const baseCfg =
            existing.configJson && typeof existing.configJson === 'object'
              ? { ...existing.configJson }
              : {};
          if (params.exampleMeta) {
            baseCfg.lastExampleMeta = {
              ...(baseCfg.lastExampleMeta || {}),
              ...params.exampleMeta,
              publishedAt: params.exampleMeta.publishedAt || nowIso
            };
          }
          const nextCfgJson = Object.keys(baseCfg).length > 0 ? JSON.stringify(baseCfg) : null;

          const updateSql = `
            UPDATE generation_templates
            SET example_text = $1,
                example_media_urls = $2,
                config_json = $3,
                example_needs_refresh = 0,
                example_updated_at = $4,
                updated_at = $4
            WHERE id = $5
          `;
          const args = [nextText, nextMediaJson, nextCfgJson, nowIso, tid];
          runLocalMem(db, updateSql, args);
          await pgQuery(updateSql, args).catch(() => null);
        }
      }

      // Also sync user_post_styles if this id belongs to a custom post style
      try {
        const stmt = db.prepare(
          `SELECT id, example_text, example_media_urls, example_needs_refresh FROM user_post_styles WHERE id = ? LIMIT 1`
        );
        stmt.bind([tid]);
        if (stmt.step()) {
          const row = stmt.getAsObject() as any;
          stmt.free();
          const hasText = Boolean(row.example_text && String(row.example_text).trim().length > 0);
          let existingMedia: string[] = [];
          try {
            if (row.example_media_urls) {
              const parsed = JSON.parse(String(row.example_media_urls));
              if (Array.isArray(parsed)) existingMedia = parsed;
            }
          } catch {}
          const needsRefresh = Number(row.example_needs_refresh || 0) !== 0 || Boolean(params.forceOverwrite);
          const shouldSetText = Boolean(cleanText) && (!hasText || needsRefresh);
          const shouldSetMedia = isSentPostRecord
            ? true
            : cleanMedia.length > 0 && (existingMedia.length === 0 || needsRefresh);

          if (shouldSetText || shouldSetMedia) {
            const nextText = shouldSetText ? cleanText.slice(0, 32000) : row.example_text || null;
            const nextMediaArr = shouldSetMedia ? cleanMedia : existingMedia;
            const nextMediaJson = nextMediaArr.length > 0 ? JSON.stringify(nextMediaArr) : null;
            const styleSql = `
              UPDATE user_post_styles
              SET example_text = $1,
                  example_media_urls = $2,
                  example_needs_refresh = 0,
                  example_updated_at = $3,
                  updated_at = $3
              WHERE id = $4
            `;
            const sArgs = [nextText, nextMediaJson, nowIso, tid];
            runLocalMem(db, styleSql, sArgs);
            await pgQuery(styleSql, sArgs).catch(() => null);
          }
        } else {
          stmt.free();
        }
      } catch {}
    } catch (err) {
      console.warn(`[TemplateExampleTracker] Failed to save example for ${tid}:`, err);
    }
  }
}
