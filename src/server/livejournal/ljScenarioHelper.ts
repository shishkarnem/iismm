import { normalizeUserId } from '../db/postgres';
import { ljPostEvent } from './ljXmlRpc';
import { buildLiveJournalHtml } from './ljContentBuilder';
import {
  computeLjDedupHash,
  decryptLjPasswordHash,
  findDuplicateLjPost,
  getLjAccountByIdInScope,
  listLjAccountsInScope,
  parseUseJournals,
  sanitizeLjUsername,
  saveLjPostRecord,
  updateLjAccountRecord,
  type LjSecurityMode
} from './ljDb';

export interface LjPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const p = new URL(url);
    return p.protocol === 'http:' || p.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function executeLiveJournalPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<LjPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.ljAccountIds)
    ? config.ljAccountIds.map(String).filter(Boolean)
    : config.ljAccountId
    ? [String(config.ljAccountId)]
    : [];

  if (selectedIds.length === 0) {
    const scoped = await listLjAccountsInScope(userId);
    const active = scoped.filter((a) => a.isSelected && a.status === 'active');
    if (active.length === 0) {
      throw new Error(
        'В блоке «Публикация в LiveJournal (ЖЖ)» не выбран ни один аккаунт. Подключите журнал во вкладке «Каналы».'
      );
    }
    selectedIds.push(...active.map((a) => a.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const plainFallback = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const subject = String(config.ljSubject || runningContext.title || plainFallback.slice(0, 90) || '').trim();
  const bodyText = rawText || subject;
  if (!bodyText) {
    throw new Error('Нет текста для публикации записи в LiveJournal.');
  }

  let coverUrl = String(config.ljCoverUrl || '').trim();
  if (!isSafeHttpUrl(coverUrl)) {
    const candidates = [
      ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
      ...(Array.isArray(runningContext.mediaUrls) ? runningContext.mediaUrls : []),
      runningContext.imageUrl
    ];
    coverUrl =
      candidates
        .map((u) => String(u || '').trim())
        .find((u) => isSafeHttpUrl(u) && !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)) || '';
  }

  const videoCandidate = String(runningContext.videoUrl || '').trim();
  const videoUrl =
    isSafeHttpUrl(videoCandidate) && /\.(mp4|m4v|webm)(\?|#|$)/i.test(videoCandidate) ? videoCandidate : '';
  const linkUrl = isSafeHttpUrl(String(runningContext.sourceUrl || ''))
    ? String(runningContext.sourceUrl).trim()
    : '';
  const ljCutText = String(config.ljCutText || '').trim().slice(0, 80);

  const built = buildLiveJournalHtml({
    title: subject || 'Публикация',
    bodyText,
    coverUrl,
    videoUrl,
    linkUrl,
    ljCutText,
    sourceAttribution: config.ljIncludeSource && linkUrl ? 'Источник' : ''
  });

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'livejournal',
        simulated: true,
        accountCount: selectedIds.length,
        subjectPreview: subject.slice(0, 100),
        imageCount: built.imageCount,
        hasCut: Boolean(ljCutText)
      },
      message: `Тест: запись готова для LiveJournal (фото: ${built.imageCount}${ljCutText ? ', с <lj-cut>' : ''}). Включите живую публикацию для отправки в ЖЖ.`,
      actualCost: 0
    };
  }

  const finalSubject = (subject || built.plainText.slice(0, 90) || 'Публикация').slice(0, 250);
  const requestedJournal = sanitizeLjUsername(String(config.ljJournal || ''));
  const explicitSecurity: LjSecurityMode | '' =
    config.ljSecurity === 'friends' || config.ljSecurity === 'private' || config.ljSecurity === 'public'
      ? config.ljSecurity
      : '';

  const results: Array<Record<string, any>> = [];
  let publishedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  for (const accId of selectedIds) {
    const account = await getLjAccountByIdInScope(userId, accId);
    if (!account) {
      failedCount++;
      results.push({ accountId: accId, ok: false, error: 'Аккаунт LiveJournal не найден или нет доступа' });
      continue;
    }

    const allowedJournals = new Set([
      account.username.toLowerCase(),
      ...parseUseJournals(account.usejournals_json).map((j) => j.toLowerCase())
    ]);
    const targetJournal =
      requestedJournal && allowedJournals.has(requestedJournal)
        ? requestedJournal
        : account.default_journal && allowedJournals.has(account.default_journal.toLowerCase())
        ? account.default_journal
        : account.username;

    const dedupHash = computeLjDedupHash(account.id, targetJournal, finalSubject, built.plainText);
    const existing = await findDuplicateLjPost(account.id, dedupHash);
    if (existing) {
      duplicateCount++;
      results.push({
        accountId: account.id,
        accountName: account.username,
        journal: existing.journal,
        postId: existing.id,
        postUrl: existing.url,
        duplicate: true,
        ok: true
      });
      continue;
    }

    const passwordMd5Hex = decryptLjPasswordHash(account);
    if (!passwordMd5Hex) {
      failedCount++;
      results.push({ accountId: account.id, accountName: account.username, ok: false, error: 'Данные доступа не найдены' });
      continue;
    }

    const security: LjSecurityMode = explicitSecurity || account.default_security || 'public';
    const tags = String(config.ljTags !== undefined && config.ljTags !== '' ? config.ljTags : account.default_tags || '')
      .trim()
      .slice(0, 250);
    const noComments =
      typeof config.ljNoComments === 'boolean' ? config.ljNoComments : Number(account.default_no_comments) === 1;

    const posted = await ljPostEvent({
      username: account.username,
      passwordMd5Hex,
      subject: finalSubject,
      eventHtml: built.html,
      usejournal: targetJournal !== account.username ? targetJournal : undefined,
      security,
      tags,
      noComments
    });

    if (!posted.ok || !posted.result?.url) {
      failedCount++;
      results.push({
        accountId: account.id,
        accountName: account.username,
        journal: targetJournal,
        ok: false,
        error: posted.error || 'Ошибка публикации в LiveJournal'
      });
      continue;
    }

    const saved = await saveLjPostRecord({
      accountId: account.id,
      userId,
      journal: targetJournal,
      itemid: posted.result.itemid,
      anum: posted.result.anum,
      url: posted.result.url,
      subject: finalSubject,
      plainText: built.plainText,
      coverUrl,
      security,
      tags,
      sourceType: 'scenario',
      dedupHash
    });

    await updateLjAccountRecord(account.id, {
      status: 'active',
      lastCheckMessage: `Сценарий (${targetJournal}): ${finalSubject.slice(0, 48)}`,
      lastCheckedAt: new Date().toISOString()
    });

    publishedCount++;
    results.push({
      accountId: account.id,
      accountName: account.username,
      journal: targetJournal,
      postId: saved.id,
      postUrl: saved.url,
      duplicate: false,
      ok: true
    });
  }

  const firstSuccess = results.find((r) => r.ok && r.postUrl);
  return {
    output: {
      platform: 'livejournal',
      published: publishedCount > 0 || duplicateCount > 0,
      publishedCount,
      duplicateCount,
      failedCount,
      ljPostUrl: firstSuccess?.postUrl || '',
      postUrl: firstSuccess?.postUrl || '',
      results
    },
    message:
      publishedCount > 0
        ? `Опубликовано в LiveJournal (${publishedCount} акк.)${firstSuccess?.postUrl ? `: ${firstSuccess.postUrl}` : ''}`
        : duplicateCount > 0
        ? 'Эта запись уже опубликована в выбранном журнале (защита от дублей).'
        : 'Не удалось опубликовать запись ни в одном аккаунте LiveJournal.',
    actualCost: 0
  };
}
