import { normalizeUserId } from '../db/postgres';
import {
  getDzenChannelByIdInScope,
  isSafeHttpUrl,
  listDzenChannelsInScope,
  publishDzenPost,
  stripHtmlToPlainText
} from './dzenDb';

export interface DzenPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

export async function executeDzenPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<DzenPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.dzenChannelIds)
    ? config.dzenChannelIds.map(String).filter(Boolean)
    : config.dzenChannelId
    ? [String(config.dzenChannelId)]
    : [];

  if (selectedIds.length === 0) {
    const scoped = await listDzenChannelsInScope(userId);
    const active = scoped.filter((c) => c.isSelected);
    if (active.length === 0) {
      throw new Error('В блоке «Публикация в Дзен» не выбран ни один канал Дзена. Создайте канал во вкладке «Каналы».');
    }
    selectedIds.push(...active.map((c) => c.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const plainFallback = stripHtmlToPlainText(rawText);
  const title = String(config.dzenTitle || runningContext.title || plainFallback.slice(0, 90) || '').trim();
  const bodyText = rawText || title;
  if (!bodyText) {
    throw new Error('Нет текста для добавления в RSS-ленту Дзена.');
  }

  let coverUrl = String(config.dzenCoverUrl || '').trim();
  if (!isSafeHttpUrl(coverUrl)) {
    const candidateUrls = [
      ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
      ...(Array.isArray(runningContext.mediaUrls) ? runningContext.mediaUrls : []),
      runningContext.imageUrl
    ];
    coverUrl = candidateUrls
      .map((u) => String(u || '').trim())
      .find((u) => isSafeHttpUrl(u) && !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u)) || '';
  }

  const videoCandidate = String(runningContext.videoUrl || '').trim();
  const videoUrl = isSafeHttpUrl(videoCandidate) && /\.(mp4|m4v)(\?|#|$)/i.test(videoCandidate)
    ? videoCandidate
    : '';

  const linkUrl = isSafeHttpUrl(String(runningContext.sourceUrl || ''))
    ? String(runningContext.sourceUrl).trim()
    : '';

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'dzen',
        simulated: true,
        channelCount: selectedIds.length,
        titlePreview: title.slice(0, 100),
        hasCover: Boolean(coverUrl)
      },
      message: `Тест: материал готов к добавлению в ${selectedIds.length} канал(а) Дзена (включите живую публикацию для записи в RSS).`,
      actualCost: 0
    };
  }

  const results: Array<Record<string, any>> = [];
  let publishedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  for (const chId of selectedIds) {
    const channel = await getDzenChannelByIdInScope(userId, chId);
    if (!channel) {
      failedCount++;
      results.push({ channelId: chId, ok: false, error: 'Канал Дзена не найден или нет доступа' });
      continue;
    }

    const { row, duplicate } = await publishDzenPost({
      channel,
      actorUserId: userId,
      title,
      bodyText,
      coverUrl,
      videoUrl,
      linkUrl,
      category: String(config.dzenCategory || channel.category || '').trim() || undefined,
      adult: typeof config.dzenAdult === 'boolean' ? config.dzenAdult : undefined,
      sourceType: 'scenario'
    });

    const articleUrl = `/dzen/${channel.slug}/${row.id}`;
    const feedUrl = `/rss/dzen/feed/${channel.slug}.xml`;
    if (duplicate) {
      duplicateCount++;
    } else {
      publishedCount++;
    }

    results.push({
      channelId: channel.id,
      channelName: channel.name,
      slug: channel.slug,
      postId: row.id,
      postUrl: articleUrl,
      feedUrl,
      duplicate,
      ok: true
    });
  }

  const firstSuccess = results.find((r) => r.ok && r.postUrl);
  return {
    output: {
      platform: 'dzen',
      published: publishedCount > 0 || duplicateCount > 0,
      publishedCount,
      duplicateCount,
      failedCount,
      dzenPostUrl: firstSuccess?.postUrl || '',
      feedUrls: results.filter((r) => r.feedUrl).map((r) => r.feedUrl),
      results
    },
    message:
      publishedCount > 0
        ? `Добавлено в RSS-ленту Дзена (${publishedCount} канал.)`
        : duplicateCount > 0
        ? 'Этот материал уже присутствует в выбранной RSS-ленте Дзена (защита от дублей).'
        : 'Не удалось добавить публикацию ни в один канал Дзена.',
    actualCost: 0
  };
}
