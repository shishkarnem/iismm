export type MailingChannelType = 'telegram_rich' | 'email_html';
export type LoadLevel = 'low' | 'normal' | 'high';

export interface MessageLoadEstimate {
  textLength: number;
  attachmentCount: number;
  hasCollageOrSlideshow: boolean;
  weightScore: 'light' | 'medium' | 'heavy';
  recommendedBatchSize: number;
  recommendedDelayMs: number;
  recommendedConcurrency?: number;
  summary: string;
}

export interface AdaptiveTelemetryRecommendation {
  loadLevel: LoadLevel;
  avgMsPerRecipient: number;
  recommendedBatchSize: number;
  recommendedDelayMs: number;
  recommendedConcurrency?: number;
  shouldAdjust: boolean;
  reason: string;
}

function countMarkdownAndRichMedia(text: string): { count: number; hasGroupMedia: boolean } {
  if (!text) return { count: 0, hasGroupMedia: false };
  let count = 0;
  const imgMatches = text.match(/!\[[^\]]*\]\(([^)]+)\)/g) || [];
  for (const m of imgMatches) {
    if (!m.includes('tg://emoji') && !m.includes('tg://time')) count++;
  }
  const tagMatches = text.match(/<(?:tg-document|video|audio)\b/gi) || [];
  count += tagMatches.length;
  const hasGroupMedia = /<(?:tg-slideshow|tg-collage)>/i.test(text);
  return { count, hasGroupMedia };
}

function countEmailMedia(html: string): number {
  if (!html) return 0;
  const imgs = html.match(/<img\b[^>]*src=/gi) || [];
  return imgs.length;
}

/**
 * Evaluates payload heaviness before launch to suggest safe initial batch size & delay.
 */
export function estimateMessageLoadProfile(input: {
  channel: MailingChannelType;
  content: string;
  attachmentType?: string;
  attachmentUrl?: string;
  attachmentUrls?: string[];
  inlineButtonsCount?: number;
}): MessageLoadEstimate {
  const text = String(input.content || '');
  const textLength = text.length;

  let attachmentCount = 0;
  let hasCollageOrSlideshow = false;

  if (input.channel === 'telegram_rich') {
    const rich = countMarkdownAndRichMedia(text);
    attachmentCount += rich.count;
    hasCollageOrSlideshow = rich.hasGroupMedia;
    if (input.attachmentUrl?.trim()) attachmentCount += 1;
    if (Array.isArray(input.attachmentUrls) && input.attachmentUrls.length > 0) {
      attachmentCount += input.attachmentUrls.filter(Boolean).length;
    }
    if (input.attachmentType === 'album') hasCollageOrSlideshow = true;
  } else {
    attachmentCount = countEmailMedia(text);
    if (input.attachmentUrl?.trim()) attachmentCount += 1;
  }

  let weightScore: 'light' | 'medium' | 'heavy' = 'light';
  if (input.channel === 'telegram_rich') {
    if (attachmentCount >= 3 || hasCollageOrSlideshow || textLength > 6000) {
      weightScore = 'heavy';
    } else if (attachmentCount >= 1 || textLength > 1800 || (input.inlineButtonsCount || 0) > 4) {
      weightScore = 'medium';
    }
  } else {
    if (textLength > 18000 || attachmentCount >= 4) {
      weightScore = 'heavy';
    } else if (textLength > 6000 || attachmentCount >= 1) {
      weightScore = 'medium';
    }
  }

  if (input.channel === 'telegram_rich') {
    if (weightScore === 'heavy') {
      return {
        textLength,
        attachmentCount,
        hasCollageOrSlideshow,
        weightScore,
        recommendedBatchSize: 6,
        recommendedDelayMs: 900,
        recommendedConcurrency: 2,
        summary: `Тяжёлое Rich-сообщение (${textLength} симв., ${attachmentCount} медиа). Кеш медиа + 2 потока: рекомендуем 6 получ. / 900 мс.`
      };
    }
    if (weightScore === 'medium') {
      return {
        textLength,
        attachmentCount,
        hasCollageOrSlideshow,
        weightScore,
        recommendedBatchSize: 8,
        recommendedDelayMs: 700,
        recommendedConcurrency: 3,
        summary: `Средний вес сообщения (${textLength} симв., ${attachmentCount} медиа). В 3 потока оптимально: 8 получ. / 700 мс.`
      };
    }
    return {
      textLength,
      attachmentCount,
      hasCollageOrSlideshow,
      weightScore,
      recommendedBatchSize: 12,
      recommendedDelayMs: 500,
      recommendedConcurrency: 4,
      summary: `Лёгкое текстовое Rich-сообщение (${textLength} симв.). В 4 потока можно стартовать с 12 получ. / 500 мс.`
    };
  }

  // Email HTML profile
  if (weightScore === 'heavy') {
    return {
      textLength,
      attachmentCount,
      hasCollageOrSlideshow: false,
      weightScore,
      recommendedBatchSize: 2,
      recommendedDelayMs: 2600,
      summary: `Насыщенное HTML-письмо (${textLength} симв.). Для защиты от спам-фильтров рекомендуем 2 письма / 2600 мс.`
    };
  }
  return {
    textLength,
    attachmentCount,
    hasCollageOrSlideshow: false,
    weightScore,
    recommendedBatchSize: 3,
    recommendedDelayMs: 2000,
    summary: `Стандартное HTML-письмо (${textLength} симв.). Безопасный режим SMTP: 3 письма / 2000 мс.`
  };
}

/**
 * Computes real-time adaptive recommendation after each batch finishes.
 */
export function analyzeBatchTelemetryAndRecommend(params: {
  channel: MailingChannelType;
  currentBatchSize: number;
  currentDelayMs: number;
  currentConcurrency?: number;
  processedInBatch: number;
  batchDurationMs: number;
  transientErrors: number;
  rateLimitCount: number;
  retryAfterSec?: number;
  weightScore: 'light' | 'medium' | 'heavy';
  usedMultipartCache?: boolean;
}): AdaptiveTelemetryRecommendation {
  const count = Math.max(1, params.processedInBatch);
  const effConc = Math.max(
    1,
    params.channel === 'telegram_rich' ? Number(params.currentConcurrency || 1) : 1
  );
  const waveCount = Math.ceil(count / effConc);
  const effectiveWaveDelay =
    effConc > 1 ? Math.max(180, Math.round(params.currentDelayMs / effConc)) : params.currentDelayMs;
  const netSendingMs = Math.max(100, params.batchDurationMs - Math.max(0, waveCount - 1) * effectiveWaveDelay);
  const avgMsPerRecipient = Math.round(netSendingMs / count);

  const maxBatch = params.channel === 'telegram_rich' ? 100 : 50;
  const minBatch = 1;
  const minDelay =
    params.channel === 'telegram_rich'
      ? params.weightScore === 'heavy'
        ? 400
        : 250
      : 800;
  const maxDelay = 90000;
  const maxConc =
    params.channel === 'telegram_rich'
      ? params.weightScore === 'heavy'
        ? 3
        : params.weightScore === 'medium'
        ? 4
        : 5
      : 1;

  // High load: rate limits, retry_after, high error ratio, or sluggish responses
  const errorRatio = params.transientErrors / count;
  const slowThresholdMs =
    params.channel === 'telegram_rich'
      ? params.weightScore === 'heavy'
        ? 3500
        : 2000
      : 3500;
  const isSlowNetwork = avgMsPerRecipient > slowThresholdMs;

  if (params.rateLimitCount > 0 || (params.retryAfterSec && params.retryAfterSec > 0) || errorRatio >= 0.25 || isSlowNetwork) {
    const nextBatch = Math.max(minBatch, Math.floor(params.currentBatchSize * 0.65) || 1);
    const bumpDelay = params.retryAfterSec
      ? Math.min(maxDelay, Math.max(params.currentDelayMs + 800, params.retryAfterSec * 1000))
      : Math.min(maxDelay, Math.round(params.currentDelayMs * 1.4));
    const nextConc = params.rateLimitCount > 0 || errorRatio >= 0.3 ? 1 : Math.max(1, effConc - 1);

    const reasonParts: string[] = [];
    if (params.rateLimitCount > 0 || params.retryAfterSec) {
      reasonParts.push(`обнаружено ограничение скорости (429${params.retryAfterSec ? `, retry_after ${params.retryAfterSec}с` : ''})`);
    } else if (errorRatio >= 0.25) {
      reasonParts.push(`повышенная доля сетевых ошибок (${params.transientErrors} из ${count})`);
    } else {
      reasonParts.push(`высокая задержка ответа (${avgMsPerRecipient} мс на получателя)`);
    }

    const concNote = params.channel === 'telegram_rich' ? `, потоков: ${nextConc}` : '';
    return {
      loadLevel: 'high',
      avgMsPerRecipient,
      recommendedBatchSize: nextBatch,
      recommendedDelayMs: bumpDelay,
      recommendedConcurrency: nextConc,
      shouldAdjust:
        nextBatch !== params.currentBatchSize ||
        bumpDelay !== params.currentDelayMs ||
        nextConc !== effConc,
      reason: `Высокая нагрузка: ${reasonParts.join(', ')}. Рекомендуем пакет ${nextBatch}, паузу ${bumpDelay} мс${concNote}.`
    };
  }

  // Low load: zero transient errors, healthy throughput (including cached heavy multipart campaigns!)
  const fastThresholdMs =
    params.channel === 'telegram_rich'
      ? params.weightScore === 'heavy'
        ? 1800
        : 1000
      : 1500;
  const isFast = avgMsPerRecipient < fastThresholdMs;
  if (params.transientErrors === 0 && isFast) {
    const stepUp = params.channel === 'telegram_rich' ? (params.weightScore === 'heavy' ? 2 : 3) : 1;
    const nextBatch = Math.min(maxBatch, params.currentBatchSize + stepUp);
    const delayFactor = params.weightScore === 'heavy' ? 0.85 : 0.75;
    const nextDelay = Math.max(minDelay, Math.round(params.currentDelayMs * delayFactor / 50) * 50);
    const nextConc = Math.min(maxConc, effConc < maxConc ? effConc + 1 : effConc);
    const canSpeedUp =
      nextBatch > params.currentBatchSize ||
      nextDelay < params.currentDelayMs ||
      nextConc > effConc;

    if (canSpeedUp) {
      const cacheTag = params.usedMultipartCache ? ' (кеш медиа активен)' : '';
      const concNote = params.channel === 'telegram_rich' ? `, потоков: ${nextConc}` : '';
      return {
        loadLevel: 'low',
        avgMsPerRecipient,
        recommendedBatchSize: nextBatch,
        recommendedDelayMs: nextDelay,
        recommendedConcurrency: nextConc,
        shouldAdjust: true,
        reason: `Низкая нагрузка (${avgMsPerRecipient} мс/получ., 0 сбоев)${cacheTag}. Можно ускорить: пакет ${nextBatch}, пауза ${nextDelay} мс${concNote}.`
      };
    }
  }

  const concNote = params.channel === 'telegram_rich' ? `, потоков: ${effConc}` : '';
  return {
    loadLevel: 'normal',
    avgMsPerRecipient,
    recommendedBatchSize: params.currentBatchSize,
    recommendedDelayMs: params.currentDelayMs,
    recommendedConcurrency: effConc,
    shouldAdjust: false,
    reason: `Стабильная скорость (${avgMsPerRecipient} мс/получ.). Текущие параметры (${params.currentBatchSize} получ. / ${params.currentDelayMs} мс${concNote}) оптимальны.`
  };
}
