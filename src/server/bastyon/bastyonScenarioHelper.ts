import { normalizeUserId } from '../db/postgres';
import { buildBastyonPost } from './bastyonContentBuilder';
import { buildBastyonProfileUrl, isSafeExternalHttpUrl, publishViaBastyonWebhook } from './bastyonRpc';
import {
  computeBastyonDedupHash,
  decryptBastyonSecret,
  findDuplicateBastyonPost,
  getBastyonAccountByIdInScope,
  listBastyonAccountsInScope,
  saveBastyonPostRecord,
  updateBastyonAccountRecord
} from './bastyonDb';

export interface BastyonPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

export async function executeBastyonPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<BastyonPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.bastyonAccountIds)
    ? config.bastyonAccountIds.map(String).filter(Boolean)
    : config.bastyonAccountId
    ? [String(config.bastyonAccountId)]
    : [];

  if (selectedIds.length === 0) {
    const scoped = await listBastyonAccountsInScope(userId);
    const active = scoped.filter((a) => a.isSelected && a.status === 'active');
    if (active.length === 0) {
      throw new Error(
        'В блоке «Публикация в Bastyon» не выбран ни один канал. Подключите Bastyon во вкладке «Каналы».'
      );
    }
    selectedIds.push(...active.map((a) => a.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const plainFallback = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const title = String(config.bastyonCaption || runningContext.title || plainFallback.slice(0, 100) || '').trim();
  const bodyText = rawText || title;
  if (!bodyText) {
    throw new Error('Нет текста для подготовки или публикации поста в Bastyon.');
  }

  const imageCandidates = [
    config.bastyonCoverUrl,
    ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
    ...(Array.isArray(runningContext.mediaUrls) ? runningContext.mediaUrls : []),
    runningContext.imageUrl
  ]
    .map((u) => String(u || '').trim())
    .filter((u) => isSafeExternalHttpUrl(u) && !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u));

  const videoCandidate = String(runningContext.videoUrl || '').trim();
  const videoUrl = isSafeExternalHttpUrl(videoCandidate) ? videoCandidate : '';
  const linkUrl = isSafeExternalHttpUrl(String(runningContext.sourceUrl || ''))
    ? String(runningContext.sourceUrl).trim()
    : '';
  const lang: 'ru' | 'en' = config.bastyonLang === 'en' ? 'en' : 'ru';

  const built = buildBastyonPost({
    title: title || 'Публикация',
    bodyText,
    coverUrl: imageCandidates[0] || '',
    imageUrls: imageCandidates.slice(1),
    videoUrl,
    linkUrl,
    tags: config.bastyonTags || undefined,
    lang,
    sourceAttribution: config.bastyonIncludeSource && linkUrl ? 'Источник' : ''
  });

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'bastyon',
        simulated: true,
        accountCount: selectedIds.length,
        captionPreview: built.caption,
        imageCount: built.images.length,
        tags: built.tags,
        sizeBytes: built.sizeBytes,
        warnings: built.warnings
      },
      message: `Тест: пост конвертирован по правилам Bastyon (фото: ${built.images.length}, тегов: ${built.tags.length}, ${Math.round(
        built.sizeBytes / 1024
      )} КБ). Включите живую публикацию для отправки или сохранения.`,
      actualCost: 0
    };
  }

  const results: Array<Record<string, any>> = [];
  let publishedCount = 0;
  let preparedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  for (const accId of selectedIds) {
    const account = await getBastyonAccountByIdInScope(userId, accId);
    if (!account) {
      failedCount++;
      results.push({ accountId: accId, ok: false, error: 'Канал Bastyon не найден или нет доступа' });
      continue;
    }

    const effectiveTags = String(config.bastyonTags || account.default_tags || '').trim();
    const effectiveLang: 'ru' | 'en' = config.bastyonLang
      ? config.bastyonLang === 'en'
        ? 'en'
        : 'ru'
      : account.default_lang || 'ru';
    const includeSource =
      typeof config.bastyonIncludeSource === 'boolean'
        ? config.bastyonIncludeSource
        : Number(account.default_include_source) === 1;

    const perAccountBuilt = buildBastyonPost({
      title: title || 'Публикация',
      bodyText,
      coverUrl: imageCandidates[0] || '',
      imageUrls: imageCandidates.slice(1),
      videoUrl,
      linkUrl,
      tags: effectiveTags || built.tags,
      lang: effectiveLang,
      sourceAttribution: includeSource && linkUrl ? 'Источник' : ''
    });

    const dedupHash = computeBastyonDedupHash(account.id, perAccountBuilt.caption, perAccountBuilt.plainText);
    const existing = await findDuplicateBastyonPost(account.id, dedupHash);
    if (existing) {
      duplicateCount++;
      results.push({
        accountId: account.id,
        accountName: account.handle || account.display_name,
        postId: existing.id,
        postUrl: existing.url || buildBastyonProfileUrl(account.handle, account.address),
        duplicate: true,
        status: existing.status,
        ok: true
      });
      continue;
    }

    if (account.publish_mode === 'webhook' && account.webhook_url) {
      const secret = decryptBastyonSecret(account);
      const posted = await publishViaBastyonWebhook({
        webhookUrl: account.webhook_url,
        webhookSecret: secret,
        payload: {
          ...perAccountBuilt.sharePayload,
          accountHandle: account.handle,
          accountAddress: account.address,
          copyBundle: perAccountBuilt.copyBundle
        }
      });

      if (!posted.ok) {
        failedCount++;
        results.push({
          accountId: account.id,
          accountName: account.handle || account.display_name,
          ok: false,
          error: posted.error || 'Ошибка отправки через Bastyon Webhook'
        });
        continue;
      }

      const finalUrl = posted.url || buildBastyonProfileUrl(account.handle, account.address);
      const saved = await saveBastyonPostRecord({
        accountId: account.id,
        userId,
        handle: account.handle || account.display_name,
        txid: posted.txid || '',
        url: finalUrl,
        caption: perAccountBuilt.caption,
        messageMarkdown: perAccountBuilt.message,
        coverUrl: perAccountBuilt.images[0] || '',
        images: perAccountBuilt.images,
        tags: perAccountBuilt.tags.join(', '),
        lang: effectiveLang,
        sourceType: 'scenario',
        publishMode: 'webhook',
        status: 'published',
        dedupHash
      });

      await updateBastyonAccountRecord(account.id, {
        status: 'active',
        lastCheckMessage: `Сценарий (Webhook): ${perAccountBuilt.caption.slice(0, 48)}`,
        lastCheckedAt: new Date().toISOString()
      });

      publishedCount++;
      results.push({
        accountId: account.id,
        accountName: account.handle || account.display_name,
        postId: saved.id,
        txid: saved.txid,
        postUrl: saved.url,
        status: 'published',
        ok: true
      });
    } else {
      const profileUrl = buildBastyonProfileUrl(account.handle, account.address);
      const saved = await saveBastyonPostRecord({
        accountId: account.id,
        userId,
        handle: account.handle || account.display_name,
        url: profileUrl,
        caption: perAccountBuilt.caption,
        messageMarkdown: perAccountBuilt.message,
        coverUrl: perAccountBuilt.images[0] || '',
        images: perAccountBuilt.images,
        tags: perAccountBuilt.tags.join(', '),
        lang: effectiveLang,
        sourceType: 'scenario',
        publishMode: 'converter',
        status: 'prepared',
        dedupHash
      });

      await updateBastyonAccountRecord(account.id, {
        status: 'active',
        lastCheckMessage: `Подготовлено для Bastyon: ${perAccountBuilt.caption.slice(0, 48)}`,
        lastCheckedAt: new Date().toISOString()
      });

      preparedCount++;
      results.push({
        accountId: account.id,
        accountName: account.handle || account.display_name,
        postId: saved.id,
        postUrl: profileUrl,
        status: 'prepared',
        copyBundle: perAccountBuilt.copyBundle,
        ok: true
      });
    }
  }

  const firstSuccess = results.find((r) => r.ok && r.postUrl);
  return {
    output: {
      platform: 'bastyon',
      published: publishedCount > 0 || preparedCount > 0 || duplicateCount > 0,
      publishedCount,
      preparedCount,
      duplicateCount,
      failedCount,
      bastyonPostUrl: firstSuccess?.postUrl || '',
      postUrl: firstSuccess?.postUrl || '',
      results
    },
    message:
      publishedCount > 0
        ? `Опубликовано в Bastyon через Webhook (${publishedCount} акк.)${firstSuccess?.postUrl ? `: ${firstSuccess.postUrl}` : ''}`
        : preparedCount > 0
        ? `Подготовлено по правилам Bastyon (${preparedCount} акк.) — готово к публикации в 1 клик в разделе «Каналы» / «Посты».`
        : duplicateCount > 0
        ? 'Этот пост уже сохранён/опубликован для выбранного канала Bastyon (защита от дублей).'
        : 'Не удалось подготовить или опубликовать пост в Bastyon.',
    actualCost: 0
  };
}
