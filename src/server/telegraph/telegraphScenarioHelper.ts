import { normalizeUserId } from '../db/postgres';
import { createTelegraphPage } from './telegraphApi';
import { buildTelegraphContent } from './telegraphNodeBuilder';
import {
  computeTelegraphDedupHash,
  decryptTelegraphToken,
  findDuplicateTelegraphPost,
  getTelegraphAccountByIdInScope,
  isSafeTelegraphUrl,
  listTelegraphAccountsInScope,
  saveTelegraphPostRecord,
  updateTelegraphAccountRecord
} from './telegraphDb';

export interface TelegraphPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

export async function executeTelegraphPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<TelegraphPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.telegraphAccountIds)
    ? config.telegraphAccountIds.map(String).filter(Boolean)
    : config.telegraphAccountId
    ? [String(config.telegraphAccountId)]
    : [];

  if (selectedIds.length === 0) {
    const scoped = await listTelegraphAccountsInScope(userId);
    const active = scoped.filter((a) => a.isSelected && a.status === 'active');
    if (active.length === 0) {
      throw new Error(
        'В блоке «Публикация в Telegraph» не выбран ни один аккаунт. Создайте или подключите аккаунт во вкладке «Каналы».'
      );
    }
    selectedIds.push(...active.map((a) => a.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const plainFallback = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const title = String(config.telegraphTitle || runningContext.title || plainFallback.slice(0, 90) || '').trim();
  const bodyText = rawText || title;
  if (!bodyText) {
    throw new Error('Нет текста для публикации статьи в Telegraph.');
  }

  let coverUrl = String(config.telegraphCoverUrl || '').trim();
  if (!isSafeTelegraphUrl(coverUrl)) {
    const candidates = [
      ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
      ...(Array.isArray(runningContext.mediaUrls) ? runningContext.mediaUrls : []),
      runningContext.imageUrl
    ];
    coverUrl =
      candidates
        .map((u) => String(u || '').trim())
        .find((u) => isSafeTelegraphUrl(u) && !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)) || '';
  }

  const videoCandidate = String(runningContext.videoUrl || '').trim();
  const videoUrl =
    isSafeTelegraphUrl(videoCandidate) && /\.(mp4|m4v|webm)(\?|#|$)/i.test(videoCandidate) ? videoCandidate : '';
  const linkUrl = isSafeTelegraphUrl(String(runningContext.sourceUrl || ''))
    ? String(runningContext.sourceUrl).trim()
    : '';

  const built = buildTelegraphContent({
    title: title || 'Публикация',
    bodyText,
    coverUrl,
    videoUrl,
    linkUrl,
    sourceAttribution: config.telegraphIncludeSource && linkUrl ? 'Источник' : ''
  });

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'telegraph',
        simulated: true,
        accountCount: selectedIds.length,
        titlePreview: title.slice(0, 100),
        bytes: built.bytes,
        imageCount: built.imageCount,
        truncated: built.truncated
      },
      message: `Тест: статья готова для Telegraph (${Math.round(built.bytes / 1024 * 10) / 10} КБ, фото: ${built.imageCount}). Включите живую публикацию для создания страницы.`,
      actualCost: 0
    };
  }

  const finalTitle = (title || built.plainText.slice(0, 90) || 'Публикация').slice(0, 256);
  const results: Array<Record<string, any>> = [];
  let publishedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  for (const accId of selectedIds) {
    const account = await getTelegraphAccountByIdInScope(userId, accId);
    if (!account) {
      failedCount++;
      results.push({ accountId: accId, ok: false, error: 'Аккаунт Telegraph не найден или нет доступа' });
      continue;
    }

    const dedupHash = computeTelegraphDedupHash(account.id, finalTitle, built.plainText);
    const existing = await findDuplicateTelegraphPost(account.id, dedupHash);
    if (existing) {
      duplicateCount++;
      results.push({
        accountId: account.id,
        accountName: account.short_name,
        postId: existing.id,
        postUrl: existing.url,
        duplicate: true,
        ok: true
      });
      continue;
    }

    const token = decryptTelegraphToken(account);
    if (!token) {
      failedCount++;
      results.push({ accountId: account.id, accountName: account.short_name, ok: false, error: 'Токен не найден' });
      continue;
    }

    const authorName = String(config.telegraphAuthorName || account.author_name || account.short_name)
      .trim()
      .slice(0, 128);
    const authorUrl = String(config.telegraphAuthorUrl || account.author_url || '').trim().slice(0, 512);

    const created = await createTelegraphPage({
      accessToken: token,
      title: finalTitle,
      content: built.nodes,
      authorName,
      authorUrl: isSafeTelegraphUrl(authorUrl) ? authorUrl : undefined
    });

    if (!created.ok || !created.result?.url) {
      failedCount++;
      results.push({
        accountId: account.id,
        accountName: account.short_name,
        ok: false,
        error: created.error || 'Ошибка создания страницы на Telegra.ph'
      });
      continue;
    }

    const saved = await saveTelegraphPostRecord({
      accountId: account.id,
      userId,
      path: created.result.path,
      url: created.result.url,
      title: finalTitle,
      plainText: built.plainText,
      coverUrl,
      views: created.result.views || 0,
      sourceType: 'scenario',
      dedupHash
    });

    await updateTelegraphAccountRecord(account.id, {
      pageCount: (account.page_count || 0) + 1,
      status: 'active',
      lastCheckMessage: `Сценарий: ${finalTitle.slice(0, 55)}`,
      lastCheckedAt: new Date().toISOString()
    });

    publishedCount++;
    results.push({
      accountId: account.id,
      accountName: account.short_name,
      postId: saved.id,
      postUrl: saved.url,
      duplicate: false,
      truncated: built.truncated,
      ok: true
    });
  }

  const firstSuccess = results.find((r) => r.ok && r.postUrl);
  return {
    output: {
      platform: 'telegraph',
      published: publishedCount > 0 || duplicateCount > 0,
      publishedCount,
      duplicateCount,
      failedCount,
      telegraphPostUrl: firstSuccess?.postUrl || '',
      postUrl: firstSuccess?.postUrl || '',
      results
    },
    message:
      publishedCount > 0
        ? `Опубликовано в Telegraph (${publishedCount} акк.)${firstSuccess?.postUrl ? `: ${firstSuccess.postUrl}` : ''}`
        : duplicateCount > 0
        ? 'Эта статья уже опубликована на выбранном аккаунте Telegraph (защита от дублей).'
        : 'Не удалось опубликовать статью ни на одном аккаунте Telegraph.',
    actualCost: 0
  };
}
