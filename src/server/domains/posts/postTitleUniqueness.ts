import { DayRequest, Publication } from './postTypes';
import { getSyncPgDB, updateRow } from '../../db/postgres';
import { isNonDraftSystemPostRow } from './postStatusHelpers';

export function ensureUniquePostTitleHelper(
  candidateTitle: string,
  dayRequestsCache: DayRequest[],
  publicationsCache: Publication[],
  excludeId?: string
): string {
  const baseTitle = String(candidateTitle || '').trim() || 'Новый пост';
  const existingTitles = new Set<string>();

  const stripAnyPrefix = (raw: string) =>
    String(raw || '')
      .trim()
      .toLowerCase()
      .replace(/^(sched_|req_|pub_|pos_|p_|np_|imp_|post-|blog_)/, '');

  const rawExcludeLower = excludeId ? String(excludeId).trim().toLowerCase() : '';
  const normExclude = excludeId ? stripAnyPrefix(excludeId) : null;

  const isSamePostRecord = (recordId?: string, promptId?: string) => {
    if (!normExclude) return false;
    const rLower = String(recordId || '').trim().toLowerCase();
    const pLower = String(promptId || '').trim().toLowerCase();
    if (rLower === rawExcludeLower || (pLower && pLower === rawExcludeLower)) return true;
    if (stripAnyPrefix(rLower) === normExclude) return true;
    if (pLower && stripAnyPrefix(pLower) === normExclude) return true;
    if (
      rLower.startsWith(`sched_${rawExcludeLower}_`) ||
      rLower.startsWith(`sched_${normExclude}_`)
    ) {
      return true;
    }
    return false;
  };

  dayRequestsCache.forEach((r) => {
    const rid = String(r.id || '').trim();
    if (
      rid.startsWith('sched_') ||
      rid.startsWith('pub_cron_') ||
      rid.startsWith('pub_') ||
      String(r.channel || '').trim().startsWith('DM:')
    ) {
      return;
    }
    if (isSamePostRecord(r.id)) return;
    if (r.title && r.title.trim() && !r.title.trim().startsWith('[Тест в личку')) {
      existingTitles.add(r.title.trim().toLowerCase());
    }
  });

  try {
    const pgDb = getSyncPgDB();
    if (pgDb) {
      const res = pgDb.exec('SELECT id, title, channel, author_name, status FROM posts');
      if (res && res[0] && res[0].values) {
        res[0].values.forEach((row: any[]) => {
          const pId = String(row[0] || '');
          const pTitle = String(row[1] || '').trim();
          const pChan = String(row[2] || '').trim();
          if (
            isNonDraftSystemPostRow({
              id: pId,
              title: pTitle,
              channel: pChan,
              author_name: row[3],
              status: row[4]
            })
          ) {
            return;
          }
          if (isSamePostRecord(pId)) return;
          if (pTitle) {
            existingTitles.add(pTitle.toLowerCase());
          }
        });
      }
    }
  } catch {}

  publicationsCache.forEach((p: any) => {
    const pubId = String(p.id || '');
    const pubChan = String(p.channel || '');
    if (
      pubId.startsWith('sched_') ||
      pubId.startsWith('pub_cron_') ||
      pubId.startsWith('pub_') ||
      pubChan.startsWith('DM:')
    ) {
      return;
    }
    if (isSamePostRecord(pubId, p.promptId)) return;
    if (p.promptTitle && p.promptTitle.trim() && !p.promptTitle.trim().startsWith('[Тест в личку')) {
      existingTitles.add(p.promptTitle.trim().toLowerCase());
    }
  });

  if (!existingTitles.has(baseTitle.toLowerCase())) {
    return baseTitle;
  }

  const match = baseTitle.match(/^(.*?)\s*\((\d+)\)$/);
  const cleanPrefix = match ? match[1].trim() : baseTitle;
  let counter = match ? parseInt(match[2], 10) + 1 : 2;

  while (existingTitles.has(`${cleanPrefix} (${counter})`.toLowerCase())) {
    counter++;
  }

  return `${cleanPrefix} (${counter})`;
}

export function deduplicateExistingPostTitlesHelper(_dayRequestsCache: DayRequest[]): void {
  // Intentionally disabled: existing saved post titles in PostgreSQL must never be altered on server restarts.
}
