import crypto from 'crypto';
import {
  normalizeRssTriggerConfig,
  RssTriggerNodeConfig
} from '../../shared/rssFeedPresets';
import { isVideoMediaUrl } from '../../utils/urlUtils';
import { getPricingConfigFromDb } from '../pricing/pricingService';
import { formatIirkyCount } from '../../shared/pricingConfig';
import { enqueueScheduledJob } from '../scheduler/jobQueueRepo';
import { triggerWorkersWake } from '../scheduler/queueWorkers';
import { DB } from '../db';
import {
  enrichSparseRssItemsBatch,
  fetchAndMergeRssFeeds,
  isJunkRssMediaUrl,
  ParsedRssItem
} from './rssFeedParser';
import { reuploadExternalMediaToCloud } from './media/rssMediaValidator';
import {
  resolveChannelTopicContextForRss,
  RssHunterMeta,
  selectBestRssArticleWithAi
} from './rssAiSelector';
import {
  buildRssItemDedupKey,
  filterUnseenRssItems,
  getRssFeedStateForScenario,
  loadSeenDedupKeysSet,
  markRssItemsSeen,
  upsertRssFeedStateBothHosts
} from './rssStateRepo';
import { convertPostFormatWithAi1Iirka } from '../formatting/formatConverterAi';

export interface RssFormattedPayload {
  topic: string;
  title: string;
  text: string;
  parsedText: string;
  sourceUrl: string;
  imageUrl: string;
  imageUrls: string[];
  attachmentUrls: string[];
  attachmentType: 'none' | 'photo' | 'video' | 'album';
  mediaItems: Array<{ type: 'photo' | 'video'; url: string }>;
  originalRssMediaUrls?: string[];
  originalRssMediaItems?: Array<{ type: 'photo' | 'video'; url: string }>;
  sourceMediaMode?: 'keep_original' | 'replace_with_generated' | 'remove_original';
  rssFeedUrl: string;
  rssFeedTitle: string;
  rssItemsCount: number;
  rssDigestMode: boolean;
  detectedFormat: 'rich' | 'v2';
  outputFormatMode?: 'auto' | 'v2' | 'rich';
  pubDateIso?: string;
  author?: string;
  selectionReason?: string;
  aiCandidatesCount?: number;
  viralScore?: number;
  whyShare?: string;
  whatToShow?: string;
  discussionHook?: string;
  coverIdea?: string;
  signalLabel?: string;
  discussionUrl?: string;
  independentSourcesCount?: number;
}

function normalizeChKeyForHistory(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '');
}

export function collectRecentRssChannelHistoryTitles(params: {
  userId?: string;
  targetChannels?: string[];
  daysWindow?: number;
}): string[] {
  const days = Math.max(1, Math.min(7, Number(params.daysWindow || 7)));
  const cutoffMs = Date.now() - days * 24 * 3600 * 1000;
  const chFilter = new Set(
    (params.targetChannels || []).map(normalizeChKeyForHistory).filter(Boolean)
  );
  const allChannels = DB.getChannels(params.userId || undefined) || DB.getChannels() || [];
  const expandedChKeys = new Set<string>(chFilter);
  if (chFilter.size > 0) {
    allChannels.forEach((ch: any) => {
      const idK = normalizeChKeyForHistory(ch.id);
      const tgK = normalizeChKeyForHistory(ch.telegramId);
      const uK = normalizeChKeyForHistory(ch.username);
      if (expandedChKeys.has(idK) || expandedChKeys.has(tgK) || expandedChKeys.has(uK)) {
        if (idK) expandedChKeys.add(idK);
        if (tgK) expandedChKeys.add(tgK);
        if (uK) expandedChKeys.add(uK);
      }
    });
  }

  const seen = new Set<string>();
  const titles: string[] = [];
  const addLine = (raw?: string) => {
    const clean = String(raw || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/[*_`>#\[\]]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);
    if (!clean || clean.length < 6) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    titles.push(clean);
  };

  const pubs = (DB.getPublications(params.userId || undefined) || [])
    .slice()
    .sort(
      (a: any, b: any) =>
        Date.parse(b.publishedAt || b.scheduledAt || b.createdAt || '') -
        Date.parse(a.publishedAt || a.scheduledAt || a.createdAt || '')
    );
  for (const pub of pubs) {
    if (titles.length >= 25) break;
    const ts = Date.parse(pub.publishedAt || pub.scheduledAt || pub.createdAt || '');
    if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) continue;
    if (expandedChKeys.size > 0) {
      const pChs = [pub.channelId, ...(Array.isArray(pub.channels) ? pub.channels : [])]
        .map(normalizeChKeyForHistory)
        .filter(Boolean);
      if (pChs.length > 0 && !pChs.some((k) => expandedChKeys.has(k))) continue;
    }
    const firstLine = String(pub.topic || pub.text || '')
      .split('\n')
      .find((l) => l.trim().length > 4);
    addLine(firstLine || pub.topic || pub.text);
  }

  const reqs = DB.getDayRequests(params.userId || undefined) || [];
  for (const req of reqs) {
    if (titles.length >= 25) break;
    const ts = Date.parse(req.createdAt || req.date || '');
    if (Number.isFinite(ts) && ts > 0 && ts < cutoffMs) continue;
    if (expandedChKeys.size > 0) {
      const reqChs = (Array.isArray(req.channels) ? req.channels : [])
        .map(normalizeChKeyForHistory)
        .filter(Boolean);
      if (reqChs.length > 0 && !reqChs.some((k) => expandedChKeys.has(k))) continue;
    }
    addLine(req.topic || req.prompt);
  }

  return titles;
}

export function formatMskCompact(isoOrMs?: string | number): string {
  if (!isoOrMs) return '';
  const dt = new Date(isoOrMs);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function applyItemFilters(
  items: ParsedRssItem[],
  cfg: RssTriggerNodeConfig
): ParsedRssItem[] {
  const nowMs = Date.now();
  const maxAgeMs = cfg.maxAgeHours > 0 ? cfg.maxAgeHours * 3600 * 1000 : 0;
  const includeKws = String(cfg.includeKeywords || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const excludeKws = String(cfg.excludeKeywords || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return items.filter((it) => {
    if (maxAgeMs > 0 && it.hasPubDate && it.pubDateMs > 0 && nowMs - it.pubDateMs > maxAgeMs) {
      return false;
    }
    const haystack = `${it.title}\n${it.plainDescription}\n${it.categories.join(' ')}`.toLowerCase();
    if (includeKws.length > 0 && !includeKws.some((kw) => haystack.includes(kw))) {
      return false;
    }
    if (excludeKws.length > 0 && excludeKws.some((kw) => haystack.includes(kw))) {
      return false;
    }
    return true;
  });
}

export interface RssPreviewSampleItem {
  title: string;
  pubDateIso: string;
  pubDateMs: number;
  hasPubDate: boolean;
  isSeen: boolean;
  isFreshByAge: boolean;
  link: string;
  feedTitle: string;
  mediaCount: number;
  imageUrl: string;
  mediaUrls: string[];
  author: string;
  categories: string[];
  excerpt: string;
  fullText: string;
  formattedText: string;
  detectedFormat: 'v2' | 'rich';
}

function buildSingleRssItemFormattedText(
  item: ParsedRssItem,
  cfg: RssTriggerNodeConfig,
  useRichMarkdown: boolean
): string {
  const parts: string[] = [];
  if (cfg.fields.title && item.title) {
    parts.push(useRichMarkdown ? `# ${item.title}` : `<b>${item.title}</b>`);
  }
  if (cfg.fields.authorCategory) {
    const metaBits = [
      item.author ? `Автор: ${item.author}` : '',
      item.categories.length > 0 ? `Рубрика: ${item.categories.slice(0, 3).join(', ')}` : ''
    ].filter(Boolean);
    if (metaBits.length > 0) parts.push(metaBits.join(' • '));
  }
  if (cfg.fields.pubDate && item.pubDateIso) {
    const dt = new Date(item.pubDateIso);
    const label = Number.isNaN(dt.getTime())
      ? item.pubDateIso
      : dt.toLocaleString('ru-RU', {
          timeZone: 'Europe/Moscow',
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
    parts.push(`Дата: ${label}`);
  }
  if (cfg.fields.description) {
    const body = useRichMarkdown
      ? item.formattedMarkdown || item.plainDescription
      : item.formattedHtml || item.plainDescription;
    if (body) parts.push(body);
  }
  if (cfg.fields.link && item.link) {
    parts.push(useRichMarkdown ? `[Источник](${item.link})` : `<a href="${item.link}">Источник</a>`);
  }
  return parts.filter(Boolean).join('\n\n').trim();
}

export function hasActiveDownstreamAiTextOrRewrite(allNodes?: any[]): boolean {
  return (
    Array.isArray(allNodes) &&
    allNodes.some(
      (n) =>
        n &&
        n.enabled !== false &&
        (n.type === 'ai_rewrite' || n.type === 'ai_generate_text')
    )
  );
}

export function resolveRssTargetFormat(
  cfg: RssTriggerNodeConfig,
  allNodes?: any[],
  scenarioMeta?: any
): 'v2' | 'rich' {
  if (cfg.outputFormatMode === 'rich') return 'rich';
  if (cfg.outputFormatMode === 'v2') return 'v2';
  if (scenarioMeta?.messageFormat === 'rich') return 'rich';
  if (
    Array.isArray(allNodes) &&
    allNodes.some(
      (n) =>
        n &&
        n.enabled !== false &&
        (n.type === 'rich_split_parts' ||
          n.type === 'rich_assemble_post' ||
          n.type === 'format_beauty_post' ||
          n.config?.messageFormat === 'rich')
    )
  ) {
    return 'rich';
  }
  return 'v2';
}

export async function buildRssItemPayload(params: {
  items: ParsedRssItem[];
  cfg: RssTriggerNodeConfig;
  userId: string;
  reuploadMedia?: boolean;
  selectionReason?: string;
  aiCandidatesCount?: number;
  hunterMeta?: RssHunterMeta;
  allNodes?: any[];
  scenarioMeta?: any;
}): Promise<RssFormattedPayload> {
  const { items: rawItems, cfg, userId } = params;
  if (rawItems.length === 0) {
    return {
      topic: '',
      title: '',
      text: '',
      parsedText: '',
      sourceUrl: '',
      imageUrl: '',
      imageUrls: [],
      attachmentUrls: [],
      attachmentType: 'none',
      mediaItems: [],
      rssFeedUrl: cfg.urls[0] || '',
      rssFeedTitle: '',
      rssItemsCount: 0,
      rssDigestMode: false,
      detectedFormat: 'v2'
    };
  }

  const items = await enrichSparseRssItemsBatch(rawItems, 12000, 4);

  const isDigest = cfg.digestCombine && items.length > 1;
  const allowSourceMedia = cfg.fields.media && cfg.sourceMediaMode !== 'remove_original';
  const rawMediaList = allowSourceMedia
    ? (isDigest
        ? items.flatMap((it) => it.mediaUrls.slice(0, 2))
        : items[0].mediaUrls
      )
        .filter((u) => !isJunkRssMediaUrl(u))
        .slice(0, 8)
    : [];

  const uploadedMediaItems: Array<{ type: 'photo' | 'video'; url: string }> =
    params.reuploadMedia !== false && cfg.reuploadMediaToCloud !== false && rawMediaList.length > 0
      ? await reuploadExternalMediaToCloud(rawMediaList, userId, items[0]?.link)
      : rawMediaList.map((u) => ({ type: isVideoMediaUrl(u) ? 'video' : 'photo', url: u }));
  const uploadedUrls = uploadedMediaItems.map((m) => m.url);

  const keepAsPostAttachment = cfg.sourceMediaMode === 'keep_original';
  const finalMediaItems = keepAsPostAttachment ? uploadedMediaItems : [];
  const finalMedia = finalMediaItems.map((m) => m.url);

  const attachmentType: 'none' | 'photo' | 'video' | 'album' =
    finalMediaItems.length > 1
      ? 'album'
      : finalMediaItems.length === 1
      ? finalMediaItems[0].type
      : 'none';

  const resolvedFormat = resolveRssTargetFormat(cfg, params.allNodes, params.scenarioMeta);
  const useRichOutput = resolvedFormat === 'rich';

  if (isDigest) {
    const blocks = items.map((it, idx) => {
      const segs: string[] = [];
      const numPrefix = `${idx + 1}. `;
      if (cfg.fields.title && it.title) {
        segs.push(useRichOutput ? `**${numPrefix}${it.title}**` : `<b>${numPrefix}${it.title}</b>`);
      } else {
        segs.push(
          useRichOutput
            ? `**${numPrefix}Запись из ${it.feedTitle}**`
            : `<b>${numPrefix}Запись из ${it.feedTitle}</b>`
        );
      }
      if (cfg.fields.description) {
        const body = useRichOutput
          ? it.formattedMarkdown || it.plainDescription
          : it.formattedHtml || it.plainDescription;
        if (body) segs.push(body);
      }
      if (cfg.fields.pubDate && it.pubDateIso) {
        segs.push(`Дата: ${new Date(it.pubDateIso).toLocaleDateString('ru-RU')}`);
      }
      if (cfg.fields.link && it.link) {
        segs.push(useRichOutput ? `[Источник](${it.link})` : `<a href="${it.link}">Источник</a>`);
      }
      return segs.join('\n\n');
    });

    const firstFeed = items[0]?.feedTitle || 'Rss-лента';
    const title = `Дайджест из ${firstFeed} (${items.length} материалов)`;
    const text = useRichOutput
      ? `## ${title}\n\n${blocks.join('\n\n---\n\n')}`
      : `<b>${title}</b>\n\n${blocks.join('\n\n')}`;
    return {
      topic: title,
      title,
      text,
      parsedText: text,
      sourceUrl: items[0]?.link || cfg.urls[0] || '',
      imageUrl: finalMedia[0] || '',
      imageUrls: finalMedia,
      attachmentUrls: finalMedia,
      attachmentType,
      mediaItems: finalMediaItems,
      originalRssMediaUrls: cfg.sourceMediaMode === 'remove_original' ? [] : uploadedUrls,
      originalRssMediaItems: cfg.sourceMediaMode === 'remove_original' ? [] : uploadedMediaItems,
      sourceMediaMode: cfg.sourceMediaMode,
      rssFeedUrl: items[0]?.feedUrl || cfg.urls[0] || '',
      rssFeedTitle: firstFeed,
      rssItemsCount: items.length,
      rssDigestMode: true,
      detectedFormat: resolvedFormat,
      outputFormatMode: cfg.outputFormatMode,
      pubDateIso: items[0]?.pubDateIso,
      ...(params.selectionReason ? { selectionReason: params.selectionReason } : {}),
      ...(params.aiCandidatesCount ? { aiCandidatesCount: params.aiCandidatesCount } : {})
    };
  }

  const single = items[0];
  const text =
    buildSingleRssItemFormattedText(single, cfg, useRichOutput) || single.title || single.link || '';
  const plainFull = [
    single.title || '',
    single.plainDescription || '',
    cfg.fields.link && single.link ? `Источник: ${single.link}` : ''
  ]
    .filter(Boolean)
    .join('\n\n')
    .trim();
  const title = (single.title || text.replace(/<[^>]+>/g, '').slice(0, 90) || `Пост из ${single.feedTitle}`).trim();

  return {
    topic: title,
    title,
    text,
    parsedText: plainFull || text,
    sourceUrl: single.link || single.feedUrl,
    imageUrl: finalMedia[0] || '',
    imageUrls: finalMedia,
    attachmentUrls: finalMedia,
    attachmentType,
    mediaItems: finalMediaItems,
    originalRssMediaUrls: cfg.sourceMediaMode === 'remove_original' ? [] : uploadedUrls,
    originalRssMediaItems: cfg.sourceMediaMode === 'remove_original' ? [] : uploadedMediaItems,
    sourceMediaMode: cfg.sourceMediaMode,
    rssFeedUrl: single.feedUrl,
    rssFeedTitle: single.feedTitle,
    rssItemsCount: 1,
    rssDigestMode: false,
    detectedFormat: resolvedFormat,
    outputFormatMode: cfg.outputFormatMode,
    pubDateIso: single.pubDateIso,
    author: single.author || '',
    ...(params.selectionReason ? { selectionReason: params.selectionReason } : {}),
    ...(params.aiCandidatesCount ? { aiCandidatesCount: params.aiCandidatesCount } : {}),
    ...(params.hunterMeta ? { viralScore: params.hunterMeta.viralScore, whyShare: params.hunterMeta.whyShare, whatToShow: params.hunterMeta.whatToShow, discussionHook: params.hunterMeta.discussionHook, coverIdea: params.hunterMeta.coverIdea, signalLabel: params.hunterMeta.signalLabel } : {}),
    ...(single.discussionUrl ? { discussionUrl: single.discussionUrl } : {}),
    ...(single.independentSourcesCount ? { independentSourcesCount: single.independentSourcesCount } : {})
  };
}

export async function maybeConvertRssPayloadFormatIfStandalone(params: {
  payload: RssFormattedPayload;
  cfg: RssTriggerNodeConfig;
  allNodes?: any[];
  userId: string;
  signal?: AbortSignal;
}): Promise<{ payload: RssFormattedPayload; convertCost: number; converted: boolean }> {
  const { payload, cfg, allNodes, userId, signal } = params;
  if (
    cfg.outputFormatMode !== 'rich' ||
    hasActiveDownstreamAiTextOrRewrite(allNodes) ||
    !String(payload.text || payload.parsedText || '').trim()
  ) {
    return { payload, convertCost: 0, converted: false };
  }

  const conv = await convertPostFormatWithAi1Iirka({
    sourceText: payload.parsedText || payload.text,
    topic: payload.title,
    sourceUrl: payload.sourceUrl,
    fromFormat: 'v2',
    toFormat: 'rich',
    userId,
    hasMedia: payload.imageUrls.length > 0,
    mediaItems: payload.mediaItems,
    signal
  });

  return {
    payload: {
      ...payload,
      text: conv.text,
      detectedFormat: 'rich',
      outputFormatMode: cfg.outputFormatMode
    },
    convertCost: conv.actualCost,
    converted: conv.converted
  };
}

export async function previewRssTriggerFeed(
  rawConfig: Record<string, any>,
  opts?: { scenarioId?: string; userId?: string }
): Promise<{
  ok: boolean;
  totalFetched: number;
  afterFilterCount: number;
  freshMatchedCount: number;
  unseenCount: number;
  seenCount: number;
  usedArchiveFallback: boolean;
  newestPubDateIso: string;
  feedsMeta: Array<{ url: string; title: string; count: number }>;
  feedErrors: Array<{ url: string; error: string }>;
  previewPost?: RssFormattedPayload;
  sampleItems: RssPreviewSampleItem[];
  error?: string;
}> {
  const cfg = normalizeRssTriggerConfig(rawConfig);
  if (cfg.urls.length === 0) {
    return {
      ok: false,
      totalFetched: 0,
      afterFilterCount: 0,
      freshMatchedCount: 0,
      unseenCount: 0,
      seenCount: 0,
      usedArchiveFallback: false,
      newestPubDateIso: '',
      feedsMeta: [],
      feedErrors: [],
      sampleItems: [],
      error: 'Укажите хотя бы одну ссылку на Rss-ленту (https://...)'
    };
  }

  const fetched = await fetchAndMergeRssFeeds(cfg.urls);
  const strictFiltered = applyItemFilters(fetched.items, cfg);
  const usedArchiveFallback = strictFiltered.length === 0 && fetched.items.length > 0 && cfg.maxAgeHours > 0;
  const filtered = usedArchiveFallback
    ? applyItemFilters(fetched.items, { ...cfg, maxAgeHours: 0 })
    : strictFiltered;

  const scenId = String(opts?.scenarioId || rawConfig?.scenarioId || '').trim();
  const uid = String(opts?.userId || rawConfig?.userId || '').trim();
  const seenSet =
    scenId && cfg.dedupScope !== 'none'
      ? await loadSeenDedupKeysSet(cfg.dedupScope, scenId, uid).catch(() => new Set<string>())
      : new Set<string>();

  const strictKeys = strictFiltered.map((it) =>
    scenId ? buildRssItemDedupKey(it, cfg.dedupScope, scenId, uid) : ''
  );
  const strictSeenCount = scenId
    ? strictKeys.filter((k) => k && seenSet.has(k)).length
    : 0;
  const strictUnseenCount = Math.max(0, strictFiltered.length - strictSeenCount);

  const unseenStrict = strictFiltered.filter((_, idx) => !strictKeys[idx] || !seenSet.has(strictKeys[idx]));
  const previewPool = unseenStrict.length > 0 ? unseenStrict : filtered;

  const enrichedFiltered = await enrichSparseRssItemsBatch(filtered.slice(0, 4), 12000, 4);
  const finalFiltered = [...enrichedFiltered, ...filtered.slice(4)];
  const batch = (unseenStrict.length > 0 ? unseenStrict : finalFiltered).slice(0, cfg.itemsCount);
  const previewPost =
    batch.length > 0
      ? await buildRssItemPayload({
          items: batch,
          cfg,
          userId: uid || 'preview',
          reuploadMedia: false
        })
      : undefined;

  const nowMs = Date.now();
  const maxAgeMs = cfg.maxAgeHours > 0 ? cfg.maxAgeHours * 3600 * 1000 : 0;

  return {
    ok: fetched.items.length > 0 || fetched.feedErrors.length === 0,
    totalFetched: fetched.items.length,
    afterFilterCount: finalFiltered.length,
    freshMatchedCount: strictFiltered.length,
    unseenCount: strictUnseenCount,
    seenCount: strictSeenCount,
    usedArchiveFallback,
    newestPubDateIso: fetched.items[0]?.pubDateIso || '',
    feedsMeta: fetched.feedsMeta,
    feedErrors: fetched.feedErrors,
    previewPost,
    sampleItems: finalFiltered.slice(0, 12).map((it) => {
      const dk = scenId ? buildRssItemDedupKey(it, cfg.dedupScope, scenId, uid) : '';
      const isSeen = Boolean(dk && seenSet.has(dk));
      const isFreshByAge =
        maxAgeMs <= 0 || !it.hasPubDate || it.pubDateMs <= 0 || nowMs - it.pubDateMs <= maxAgeMs;
      const fullText = [
        it.title ? `${it.title}` : '',
        it.plainDescription || '',
        it.link ? `Источник: ${it.link}` : ''
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim();
      const detectedFormat: 'v2' | 'rich' = resolveRssTargetFormat(cfg);
      const formattedText = buildSingleRssItemFormattedText(it, cfg, detectedFormat === 'rich') || fullText;
      return {
        title: it.title || '(без заголовка)',
        pubDateIso: it.pubDateIso,
        pubDateMs: it.pubDateMs,
        hasPubDate: it.hasPubDate,
        isSeen,
        isFreshByAge,
        link: it.link,
        feedTitle: it.feedTitle,
        mediaCount: it.mediaUrls.length,
        imageUrl: it.mediaUrls[0] || '',
        mediaUrls: it.mediaUrls,
        author: it.author,
        categories: it.categories,
        excerpt: it.plainDescription.slice(0, 220),
        fullText,
        formattedText,
        detectedFormat
      };
    })
  };
}

export async function executeTriggerRssFeedNode(params: {
  config: Record<string, any>;
  runningContext: Record<string, any>;
  allNodes?: any[];
  cleanUserId: string;
  scenarioId?: string;
  scenarioMeta?: any;
  isTestRun?: boolean;
  signal?: AbortSignal;
}): Promise<{ output: Record<string, any>; message: string; actualCost: number; branchTaken?: 'yes' | 'no' }> {
  const { config, runningContext, allNodes, cleanUserId, scenarioId, scenarioMeta, isTestRun, signal } = params;
  const cfg = normalizeRssTriggerConfig(config);
  const resolvedFmt = resolveRssTargetFormat(cfg, allNodes, scenarioMeta);

  // If background poller already pre-populated a specific item or digest batch, reuse it directly
  if (runningContext.rssPreparedByPoller && (runningContext.text || runningContext.topic)) {
    const preCost = Number(runningContext.rssTriggerActualCost || 0);
    const activeFmt =
      resolvedFmt === 'rich' ? 'rich' : runningContext.detectedFormat || resolvedFmt;
    const effectiveMediaMode = runningContext.sourceMediaMode || cfg.sourceMediaMode;
    runningContext.targetFormatOverride = cfg.outputFormatMode;
    runningContext.messageFormat = activeFmt;
    runningContext.sourceMediaMode = effectiveMediaMode;
    return {
      output: {
        topic: runningContext.topic || runningContext.title || 'Пост из Rss',
        title: runningContext.title || runningContext.topic || 'Пост из Rss',
        text: runningContext.text || '',
        parsedText: runningContext.parsedText || runningContext.text || '',
        sourceUrl: runningContext.sourceUrl || '',
        imageUrl: runningContext.imageUrl || '',
        imageUrls: runningContext.imageUrls || [],
        attachmentUrls: runningContext.attachmentUrls || runningContext.imageUrls || [],
        attachmentType: runningContext.attachmentType || 'none',
        mediaItems: runningContext.mediaItems || [],
        sourceMediaMode: effectiveMediaMode,
        originalRssMediaUrls: runningContext.originalRssMediaUrls || [],
        originalRssMediaItems: runningContext.originalRssMediaItems || [],
        detectedFormat: activeFmt,
        messageFormat: activeFmt,
        outputFormatMode: cfg.outputFormatMode,
        ...(runningContext.selectionReason ? { selectionReason: runningContext.selectionReason } : {}),
        ...(runningContext.aiCandidatesCount ? { aiCandidatesCount: runningContext.aiCandidatesCount } : {}),
        ...(runningContext.viralScore !== undefined ? { viralScore: runningContext.viralScore, whyShare: runningContext.whyShare, whatToShow: runningContext.whatToShow, discussionHook: runningContext.discussionHook, coverIdea: runningContext.coverIdea, signalLabel: runningContext.signalLabel } : {}),
        ...(runningContext.discussionUrl ? { discussionUrl: runningContext.discussionUrl } : {}),
        ...(runningContext.independentSourcesCount ? { independentSourcesCount: runningContext.independentSourcesCount } : {})
      },
      message: runningContext.selectionReason
        ? `Нейро-отбор Rss (${formatIirkyCount(preCost)}): «${String(runningContext.title || 'Без заголовка').slice(0, 65)}»`
        : `Получен материал из Rss: «${String(runningContext.title || 'Без заголовка').slice(0, 70)}»`,
      actualCost: preCost
    };
  }
  if (cfg.urls.length === 0) {
    throw new Error('В триггере «Внешняя Rss-лента» не указано ни одной ссылки.');
  }

  const scenId = String(scenarioId || '');
  const prevState = scenId ? await getRssFeedStateForScenario(scenId).catch(() => null) : null;
  const fetched = await fetchAndMergeRssFeeds(cfg.urls);
  let filtered = applyItemFilters(fetched.items, cfg);
  let seenRes = isTestRun
    ? { unseen: filtered, seenCount: 0, keys: [] }
    : await filterUnseenRssItems(
        filtered,
        cfg.dedupScope,
        scenId,
        cleanUserId,
        prevState?.last_item_pub_date_ms || 0
      );

  let usedWidenedPool = false;
  if (
    seenRes.unseen.length === 0 &&
    fetched.items.length > 0 &&
    (cfg.aiAllowOffTopic || filtered.length === 0)
  ) {
    const widenedCfg = {
      ...cfg,
      maxAgeHours: Math.max(168, Number(cfg.maxAgeHours || 0)),
      includeKeywords: cfg.aiAllowOffTopic ? '' : cfg.includeKeywords
    };
    const widenedFiltered = applyItemFilters(fetched.items, widenedCfg);
    const widenedSeen = isTestRun
      ? { unseen: widenedFiltered, seenCount: 0, keys: [] }
      : await filterUnseenRssItems(
          widenedFiltered,
          cfg.dedupScope,
          scenId,
          cleanUserId,
          0
        );
    if (widenedSeen.unseen.length > 0) {
      filtered = widenedFiltered;
      seenRes = widenedSeen;
      usedWidenedPool = true;
    } else if (cfg.aiAllowOffTopic) {
      const allTimeCfg = {
        ...cfg,
        maxAgeHours: 0,
        includeKeywords: ''
      };
      const allTimeFiltered = applyItemFilters(fetched.items, allTimeCfg);
      const allTimeSeen = isTestRun
        ? { unseen: allTimeFiltered, seenCount: 0, keys: [] }
        : await filterUnseenRssItems(
            allTimeFiltered,
            cfg.dedupScope,
            scenId,
            cleanUserId,
            0
          );
      if (allTimeSeen.unseen.length > 0) {
        filtered = allTimeFiltered;
        seenRes = allTimeSeen;
        usedWidenedPool = true;
      }
    }
  }

  const availablePool = seenRes.unseen.length > 0 ? seenRes.unseen : isTestRun ? filtered : [];
  if (availablePool.length === 0) {
    const filterReason =
      fetched.feedErrors.length > 0 && fetched.items.length === 0
        ? `Ошибка загрузки Rss: ${fetched.feedErrors[0]?.error}`
        : filtered.length === 0 && fetched.items.length > 0
        ? `В ленте ${fetched.items.length} зап., но свежих по фильтру (${cfg.maxAgeHours} ч.) не найдено`
        : `Проверено ${fetched.items.length} зап. (свежих ${filtered.length}, уже в истории ${seenRes.seenCount}) — новых записей нет`;
    if (!isTestRun && scenId) {
      const topItem = filtered[0] || fetched.items[0];
      await upsertRssFeedStateBothHosts({
        scenarioId: scenId,
        feedUrl: cfg.urls[0] || '',
        lastItemGuid: topItem?.guid || '',
        lastItemPubDateMs: topItem?.pubDateMs || 0,
        lastItemPubDateIso: topItem?.pubDateIso || '',
        lastItemTitle: topItem?.title || '',
        totalItemsCount: fetched.items.length,
        freshItemsCount: filtered.length,
        unseenItemsCount: 0,
        seenItemsCount: seenRes.seenCount,
        lastPollDecision: filterReason,
        nowMs: Date.now(),
        lastError: fetched.feedErrors[0]?.error || ''
      });
    }
    return {
      output: {
        skippedNoNewItems: true,
        filterReason,
        topic: '',
        text: ''
      },
      branchTaken: 'no',
      message:
        fetched.feedErrors.length > 0 && fetched.items.length === 0
          ? `Не удалось загрузить Rss: ${fetched.feedErrors[0]?.error}`
          : `${filterReason} — пропуск без списания`,
      actualCost: 0
    };
  }

  let batch: ParsedRssItem[] = [];
  let actualCost = 0;
  let selectionReason: string | undefined;
  let aiCandidatesCount: number | undefined;
  let hunterMeta: RssHunterMeta | undefined;

  if (cfg.aiSelectBest) {
    const channelTopicContext = resolveChannelTopicContextForRss({
      userId: cleanUserId,
      targetChannels: runningContext.targetChannels || scenarioMeta?.targetChannels,
      scenarioMeta,
      runningCategory: runningContext.category,
      cfg
    });
    const historyTitles = collectRecentRssChannelHistoryTitles({
      userId: cleanUserId,
      targetChannels: runningContext.targetChannels || scenarioMeta?.targetChannels,
      daysWindow: cfg.maxAgeDays
    });
    const picked = await selectBestRssArticleWithAi({
      candidates: availablePool,
      channelTopicContext,
      limit: cfg.aiSelectCandidatesLimit || 12,
      userId: cleanUserId,
      totalFreshCount: filtered.length,
      alreadySeenCount: seenRes.seenCount,
      historyTitles,
      daysWindow: usedWidenedPool ? 7 : cfg.maxAgeDays,
      allowOffTopic: Boolean(cfg.aiAllowOffTopic),
      selectMode: cfg.aiSelectMode,
      signal
    });
    batch = [picked.chosenItem];
    hunterMeta = picked.hunterMeta;
    selectionReason = usedWidenedPool
      ? `${picked.selectionReason} (взят расширенный архив за 7 дн., т.к. за ${cfg.maxAgeHours} ч. необработанных записей не осталось)`
      : picked.selectionReason;
    aiCandidatesCount = picked.candidatesCount;
    actualCost = picked.aiCalled
      ? Number(getPricingConfigFromDb().scenarioAi.rssAiSelectBest ?? 2)
      : 0;
  } else {
    batch = availablePool.slice(0, cfg.itemsCount);
  }

  const primaryItems = !isTestRun && !cfg.aiSelectBest && !cfg.digestCombine && batch.length > 1 ? [batch[0]] : batch;
  const rawPayload = await buildRssItemPayload({
    items: primaryItems,
    cfg,
    userId: cleanUserId,
    reuploadMedia: true,
    selectionReason,
    aiCandidatesCount,
    hunterMeta,
    allNodes,
    scenarioMeta
  });
  const convRes = await maybeConvertRssPayloadFormatIfStandalone({
    payload: rawPayload,
    cfg,
    allNodes,
    userId: cleanUserId,
    signal
  });
  const payload = convRes.payload;
  actualCost += convRes.convertCost;

  if (!isTestRun) {
    const markedKeys = await markRssItemsSeen(batch, cfg.dedupScope, scenId, cleanUserId, 'queued');
    if (markedKeys.length > 0) {
      runningContext.rssSeenDedupKeysToReleaseOnFail = markedKeys;
    }
    if (scenId) {
      const topItem = filtered[0] || batch[0];
      const nowMs = Date.now();
      await upsertRssFeedStateBothHosts({
        scenarioId: scenId,
        feedUrl: cfg.urls[0] || '',
        lastItemGuid: topItem?.guid || '',
        lastItemPubDateMs: topItem?.pubDateMs || 0,
        lastItemPubDateIso: topItem?.pubDateIso || '',
        lastItemTitle: topItem?.title || '',
        totalItemsCount: fetched.items.length,
        freshItemsCount: filtered.length,
        unseenItemsCount: Math.max(0, availablePool.length - batch.length),
        seenItemsCount: seenRes.seenCount + batch.length,
        lastPollDecision: selectionReason
          ? `Ии выбрал статью из ${aiCandidatesCount || 1} новых: «${(batch[0]?.title || '').slice(0, 70)}»`
          : `Взято ${batch.length} из ${availablePool.length} новых статей (свежих ${filtered.length})`,
        lastTriggeredMs: nowMs,
        lastTriggeredAt: new Date(nowMs).toISOString(),
        nowMs,
        lastError: fetched.feedErrors[0]?.error || ''
      });
    }
  }

  // When running on schedule with itemsCount > 1 and NOT digestCombine and NOT AI single-pick, enqueue sibling runs for items[1..]
  if (!isTestRun && !cfg.aiSelectBest && !cfg.digestCombine && batch.length > 1 && scenId) {
    const nowMs = Date.now();
    let extraEnq = 0;
    for (let idx = 1; idx < batch.length; idx++) {
      const rawSibPayload = await buildRssItemPayload({
        items: [batch[idx]],
        cfg,
        userId: cleanUserId,
        reuploadMedia: true,
        allNodes,
        scenarioMeta
      });
      const sibConv = await maybeConvertRssPayloadFormatIfStandalone({
        payload: rawSibPayload,
        cfg,
        allNodes,
        userId: cleanUserId,
        signal
      });
      const siblingPayload = sibConv.payload;
      const sibKey = buildRssItemDedupKey(batch[idx], cfg.dedupScope, scenId, cleanUserId);
      const stableKey =
        cfg.dedupScope !== 'none'
          ? batch[idx].guid || batch[idx].link || batch[idx].title
          : `${batch[idx].guid || batch[idx].link || idx}_${nowMs}`;
      const tag = crypto
        .createHash('md5')
        .update(stableKey)
        .digest('hex')
        .slice(0, 12);
      const enq = await enqueueScheduledJob({
        jobType: 'scenario',
        entityId: scenId,
        userId: cleanUserId,
        slotKey: `rss_batch:${tag}`,
        runId: `rss_b_${scenId}_${tag}`,
        scheduledForIso: new Date(nowMs + idx * 12000).toISOString(),
        priority: 30,
        maxAttempts: 1,
        payload: {
          source: 'trigger_rss_feed',
          initialContext: {
            ...siblingPayload,
            rssPreparedByPoller: true,
            parsedFromRssFeed: true,
            defaultPublishToRss: true,
            targetFormatOverride: cfg.outputFormatMode,
            messageFormat: siblingPayload.detectedFormat,
            ...(sibConv.convertCost > 0 ? { rssTriggerActualCost: sibConv.convertCost } : {}),
            ...(cfg.dedupScope !== 'none' ? { rssSeenDedupKeysToReleaseOnFail: [sibKey] } : {})
          }
        }
      }).catch(() => ({ inserted: false }));
      if (enq.inserted) extraEnq += 1;
    }
    if (extraEnq > 0) {
      triggerWorkersWake({ enqueuedScenarios: extraEnq });
    }
  }

  Object.assign(runningContext, payload, {
    parsedFromRssFeed: true,
    defaultPublishToRss: true,
    targetFormatOverride: cfg.outputFormatMode,
    messageFormat: payload.detectedFormat,
    sourceMediaMode: cfg.sourceMediaMode,
    originalRssMediaUrls: payload.originalRssMediaUrls || [],
    originalRssMediaItems: payload.originalRssMediaItems || []
  });

  const convertSuffix = convRes.converted
    ? ` • переведено в Rich (${formatIirkyCount(convRes.convertCost)})`
    : '';
  return {
    output: {
      ...payload,
      messageFormat: payload.detectedFormat,
      convertedFormat: convRes.converted
    },
    branchTaken: 'yes',
    message: selectionReason
      ? `ИИ выбрал лучшую статью из ${aiCandidatesCount || 1} (${formatIirkyCount(actualCost)}): «${payload.title.slice(0, 60)}»${convertSuffix}`
      : payload.rssDigestMode
      ? `Собран Rss-дайджест из ${payload.rssItemsCount} записей${convertSuffix}`
      : `Загружена Rss-запись: «${payload.title.slice(0, 70)}»${convertSuffix}`,
    actualCost
  };
}

export { runSingleRssScenarioPoll, processDueRssPollers } from './rssPollerService';

