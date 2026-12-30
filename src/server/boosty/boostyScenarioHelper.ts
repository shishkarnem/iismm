import { normalizeUserId } from '../db/postgres';
import { buildBoostyPost, type BoostyAccessLevel } from './boostyContentBuilder';
import {
  buildBoostyNewPostUrl,
  buildBoostyPostUrl,
  buildBoostyProfileUrl,
  isSafeExternalHttpUrl,
  publishViaBoostyWebhook
} from './boostyClient';
import {
  computeBoostyDedupHash,
  decryptBoostySecret,
  findDuplicateBoostyPost,
  getBoostyAccountByIdInScope,
  listBoostyAccountsInScope,
  saveBoostyPostRecord,
  updateBoostyAccountRecord
} from './boostyDb';

export interface BoostyPublishNodeResult {
  output: Record<string, any>;
  message: string;
  actualCost: number;
}

export async function executeBoostyPublishScenarioNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  cleanUserId: string;
  isTestRun?: boolean;
  allowLivePublishInTest?: boolean;
}): Promise<BoostyPublishNodeResult> {
  const { config, runningContext, cleanUserId, isTestRun, allowLivePublishInTest } = params;
  const userId = normalizeUserId(cleanUserId);

  const selectedIds: string[] = Array.isArray(config.boostyAccountIds)
    ? config.boostyAccountIds.map(String).filter(Boolean)
    : config.boostyAccountId
    ? [String(config.boostyAccountId)]
    : [];

  if (selectedIds.length === 0) {
    const scoped = await listBoostyAccountsInScope(userId);
    const active = scoped.filter((a) => a.isSelected && a.status === 'active');
    if (active.length === 0) {
      throw new Error(
        'В блоке «Публикация в Boosty» не выбран ни один блог. Подключите Boosty во вкладке «Каналы».'
      );
    }
    selectedIds.push(...active.map((a) => a.id));
  }

  const rawText = String(runningContext.text || runningContext.parsedText || runningContext.postText || '').trim();
  const plainFallback = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const title = String(config.boostyTitle || runningContext.title || plainFallback.slice(0, 120) || '').trim();
  const bodyText = rawText || title;
  if (!bodyText) {
    throw new Error('Нет текста для подготовки или публикации поста в Boosty.');
  }

  const imageCandidates = [
    config.boostyCoverUrl,
    ...(Array.isArray(runningContext.imageUrls) ? runningContext.imageUrls : []),
    ...(Array.isArray(runningContext.mediaUrls) ? runningContext.mediaUrls : []),
    runningContext.imageUrl
  ]
    .map((u) => String(u || '').trim())
    .filter((u) => isSafeExternalHttpUrl(u) && !/\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u));

  const videoCandidate = String(config.boostyVideoUrl || runningContext.videoUrl || '').trim();
  const videoUrl = isSafeExternalHttpUrl(videoCandidate) ? videoCandidate : '';
  const linkUrl = isSafeExternalHttpUrl(String(runningContext.sourceUrl || ''))
    ? String(runningContext.sourceUrl).trim()
    : '';
  const accessLevel: BoostyAccessLevel =
    config.boostyAccessLevel === 'subscribers' || config.boostyAccessLevel === 'paid'
      ? config.boostyAccessLevel
      : 'public';
  const priceRub = Number(config.boostyPriceRub || 0) || 0;

  const built = buildBoostyPost({
    title: title || 'Публикация',
    bodyText,
    teaserText: String(config.boostyTeaserText || '').trim(),
    coverUrl: imageCandidates[0] || '',
    imageUrls: imageCandidates.slice(1),
    videoUrl,
    linkUrl,
    tags: config.boostyTags || undefined,
    accessLevel,
    priceRub,
    disableComments: Boolean(config.boostyDisableComments),
    sourceAttribution: config.boostyIncludeSource && linkUrl ? 'Источник' : ''
  });

  if (isTestRun && !allowLivePublishInTest) {
    return {
      output: {
        platform: 'boosty',
        simulated: true,
        accountCount: selectedIds.length,
        titlePreview: built.title,
        imageCount: built.images.length,
        tags: built.tags,
        accessLevel: built.accessLevel,
        warnings: built.warnings
      },
      message: `Тест: пост конвертирован для Boosty (фото: ${built.images.length}, тегов: ${built.tags.length}, ${built.sizeChars} симв.). Включите живую публикацию для отправки или сохранения.`,
      actualCost: 0
    };
  }

  const results: Array<Record<string, any>> = [];
  let publishedCount = 0;
  let preparedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  for (const accId of selectedIds) {
    const account = await getBoostyAccountByIdInScope(userId, accId);
    if (!account) {
      failedCount++;
      results.push({ accountId: accId, ok: false, error: 'Блог Boosty не найден или нет доступа' });
      continue;
    }

    const effectiveTags = String(config.boostyTags || account.default_tags || '').trim();
    const effectiveAccess: BoostyAccessLevel = config.boostyAccessLevel
      ? accessLevel
      : account.default_access_level || 'public';
    const effectivePrice =
      effectiveAccess === 'paid'
        ? Number(config.boostyPriceRub || account.default_price_rub || 0) || 0
        : 0;
    const includeSource =
      typeof config.boostyIncludeSource === 'boolean'
        ? config.boostyIncludeSource
        : Number(account.default_include_source) === 1;
    const disableComments =
      typeof config.boostyDisableComments === 'boolean'
        ? config.boostyDisableComments
        : Number(account.default_disable_comments) === 1;

    const perAccountBuilt = buildBoostyPost({
      title: title || 'Публикация',
      bodyText,
      teaserText: String(config.boostyTeaserText || '').trim(),
      coverUrl: imageCandidates[0] || '',
      imageUrls: imageCandidates.slice(1),
      videoUrl,
      linkUrl,
      tags: effectiveTags || built.tags,
      accessLevel: effectiveAccess,
      priceRub: effectivePrice,
      disableComments,
      sourceAttribution: includeSource && linkUrl ? 'Источник' : ''
    });

    const dedupHash = computeBoostyDedupHash(account.id, perAccountBuilt.title, perAccountBuilt.plainText);
    const existing = await findDuplicateBoostyPost(account.id, dedupHash);
    if (existing) {
      duplicateCount++;
      results.push({
        accountId: account.id,
        accountName: account.display_name || account.slug,
        postId: existing.id,
        postUrl: existing.url || buildBoostyNewPostUrl(account.slug),
        duplicate: true,
        status: existing.status,
        ok: true
      });
      continue;
    }

    if (account.publish_mode === 'webhook' && account.webhook_url) {
      const secret = decryptBoostySecret(account);
      const posted = await publishViaBoostyWebhook({
        webhookUrl: account.webhook_url,
        webhookSecret: secret,
        payload: {
          ...perAccountBuilt.payload,
          blogSlug: account.slug,
          copyBundle: perAccountBuilt.copyBundle
        }
      });

      if (!posted.ok) {
        failedCount++;
        results.push({
          accountId: account.id,
          accountName: account.display_name || account.slug,
          ok: false,
          error: posted.error || 'Ошибка отправки через Boosty Webhook'
        });
        continue;
      }

      const finalUrl =
        posted.url ||
        (posted.postId ? buildBoostyPostUrl(account.slug, posted.postId) : buildBoostyProfileUrl(account.slug));
      const saved = await saveBoostyPostRecord({
        accountId: account.id,
        userId,
        slug: account.slug,
        remotePostId: posted.postId || '',
        url: finalUrl,
        title: perAccountBuilt.title,
        bodyText: perAccountBuilt.bodyText,
        teaserText: perAccountBuilt.teaserText,
        coverUrl: perAccountBuilt.images[0] || '',
        images: perAccountBuilt.images,
        tags: perAccountBuilt.tags.join(', '),
        accessLevel: effectiveAccess,
        priceRub: effectivePrice,
        sourceType: 'scenario',
        publishMode: 'webhook',
        status: 'published',
        dedupHash
      });

      await updateBoostyAccountRecord(account.id, {
        status: 'active',
        lastCheckMessage: `Сценарий (Webhook): ${perAccountBuilt.title.slice(0, 48)}`,
        lastCheckedAt: new Date().toISOString()
      });

      publishedCount++;
      results.push({
        accountId: account.id,
        accountName: account.display_name || account.slug,
        postId: saved.id,
        remotePostId: saved.remote_post_id,
        postUrl: saved.url,
        status: 'published',
        ok: true
      });
    } else {
      const newPostUrl = buildBoostyNewPostUrl(account.slug);
      const saved = await saveBoostyPostRecord({
        accountId: account.id,
        userId,
        slug: account.slug,
        url: newPostUrl,
        title: perAccountBuilt.title,
        bodyText: perAccountBuilt.bodyText,
        teaserText: perAccountBuilt.teaserText,
        coverUrl: perAccountBuilt.images[0] || '',
        images: perAccountBuilt.images,
        tags: perAccountBuilt.tags.join(', '),
        accessLevel: effectiveAccess,
        priceRub: effectivePrice,
        sourceType: 'scenario',
        publishMode: 'converter',
        status: 'prepared',
        dedupHash
      });

      await updateBoostyAccountRecord(account.id, {
        status: 'active',
        lastCheckMessage: `Подготовлено для Boosty: ${perAccountBuilt.title.slice(0, 48)}`,
        lastCheckedAt: new Date().toISOString()
      });

      preparedCount++;
      results.push({
        accountId: account.id,
        accountName: account.display_name || account.slug,
        postId: saved.id,
        postUrl: newPostUrl,
        status: 'prepared',
        copyBundle: perAccountBuilt.copyBundle,
        ok: true
      });
    }
  }

  const firstSuccess = results.find((r) => r.ok && r.postUrl);
  return {
    output: {
      platform: 'boosty',
      published: publishedCount > 0 || preparedCount > 0 || duplicateCount > 0,
      publishedCount,
      preparedCount,
      duplicateCount,
      failedCount,
      boostyPostUrl: firstSuccess?.postUrl || '',
      postUrl: firstSuccess?.postUrl || '',
      results
    },
    message:
      publishedCount > 0
        ? `Опубликовано в Boosty через Webhook (${publishedCount} бл.)${firstSuccess?.postUrl ? `: ${firstSuccess.postUrl}` : ''}`
        : preparedCount > 0
        ? `Подготовлено для Boosty (${preparedCount} бл.) — откройте «Каналы» / «Посты» и вставьте в 1 клик.`
        : duplicateCount > 0
        ? 'Этот пост уже сохранён/опубликован для выбранного блога Boosty (защита от дублей).'
        : 'Не удалось подготовить или опубликовать пост в Boosty.',
    actualCost: 0
  };
}
