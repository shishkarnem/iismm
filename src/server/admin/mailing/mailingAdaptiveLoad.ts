export type MailingChannelType = 'telegram_rich' | 'email_html';
export type LoadLevel = 'low' | 'normal' | 'high';

export interface MessageLoadEstimate {
  textLength: number;
  attachmentCount: number;
  hasCollageOrSlideshow: boolean;
  weightScore: 'light' | 'medium' | 'heavy';
  recommendedBatchSize: number;
  recommendedDelayMs: number;
  summary: string;
}

export interface AdaptiveTelemetryRecommendation {
  loadLevel: LoadLevel;
  avgMsPerRecipient: number;
  recommendedBatchSize: number;
  recommendedDelayMs: number;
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
        recommendedBatchSize: 3,
        recommendedDelayMs: 1600,
        summary: `Тяжёлое Rich-сообщение (${textLength} симв., ${attachmentCount} медиа). Рекомендуем осторожный старт: 3 получ. / 1600 мс.`
      };
    }
    if (weightScore === 'medium') {
      return {
        textLength,
        attachmentCount,
        hasCollageOrSlideshow,
        weightScore,
        recommendedBatchSize: 5,
        recommendedDelayMs: 1000,
        summary: `Средний вес сообщения (${textLength} симв., ${attachmentCount} медиа). Оптимально: 5 получ. / 1000 мс.`
      };
    }
    return {
      textLength,
      attachmentCount,
      hasCollageOrSlideshow,
      weightScore,
      recommendedBatchSize: 6,
      recommendedDelayMs: 800,
      summary: `Лёгкое текстовое Rich-сообщение (${textLength} симв.). Можно стартовать с 6 получ. / 800 мс.`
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
  processedInBatch: number;
  batchDurationMs: number;
  transientErrors: number;
  rateLimitCount: number;
  retryAfterSec?: number;
  weightScore: 'light' | 'medium' | 'heavy';
}): AdaptiveTelemetryRecommendation {
  const count = Math.max(1, params.processedInBatch);
  const netSendingMs = Math.max(100, params.batchDurationMs - Math.max(0, count - 1) * params.currentDelayMs);
  const avgMsPerRecipient = Math.round(netSendingMs / count);

  const maxBatch = params.channel === 'telegram_rich' ? 12 : 8;
  const minBatch = 1;
  const minDelay = params.channel === 'telegram_rich' ? 400 : 800;
  const maxDelay = 10000;

  // High load: rate limits, retry_after, high error ratio, or sluggish responses
  const errorRatio = params.transientErrors / count;
  const isSlowNetwork = params.channel === 'telegram_rich' ? avgMsPerRecipient > 2200 : avgMsPerRecipient > 3500;

  if (params.rateLimitCount > 0 || (params.retryAfterSec && params.retryAfterSec > 0) || errorRatio >= 0.25 || isSlowNetwork) {
    const nextBatch = Math.max(minBatch, Math.floor(params.currentBatchSize * 0.6) || 1);
    const bumpDelay = params.retryAfterSec
      ? Math.min(maxDelay, Math.max(params.currentDelayMs + 1000, params.retryAfterSec * 1000))
      : Math.min(maxDelay, Math.round(params.currentDelayMs * 1.5));

    const reasonParts: string[] = [];
    if (params.rateLimitCount > 0 || params.retryAfterSec) {
      reasonParts.push(`обнаружено ограничение скорости (429${params.retryAfterSec ? `, retry_after ${params.retryAfterSec}с` : ''})`);
    } else if (errorRatio >= 0.25) {
      reasonParts.push(`повышенная доля сетевых ошибок (${params.transientErrors} из ${count})`);
    } else {
      reasonParts.push(`высокая задержка ответа (${avgMsPerRecipient} мс на получателя)`);
    }

    return {
      loadLevel: 'high',
      avgMsPerRecipient,
      recommendedBatchSize: nextBatch,
      recommendedDelayMs: bumpDelay,
      shouldAdjust: nextBatch !== params.currentBatchSize || bumpDelay !== params.currentDelayMs,
      reason: `Высокая нагрузка: ${reasonParts.join(', ')}. Рекомендуем снизить пакет до ${nextBatch} и увеличить паузу до ${bumpDelay} мс.`
    };
  }

  // Low load: zero transient errors, fast RTT, not already at aggressive ceiling
  const isFast = params.channel === 'telegram_rich' ? avgMsPerRecipient < 900 : avgMsPerRecipient < 1500;
  if (params.transientErrors === 0 && isFast && params.weightScore !== 'heavy') {
    const stepUp = params.channel === 'telegram_rich' ? 2 : 1;
    const nextBatch = Math.min(maxBatch, params.currentBatchSize + stepUp);
    const nextDelay = Math.max(minDelay, Math.round(params.currentDelayMs * 0.8));
    const canSpeedUp = nextBatch > params.currentBatchSize || nextDelay < params.currentDelayMs;

    if (canSpeedUp) {
      return {
        loadLevel: 'low',
        avgMsPerRecipient,
        recommendedBatchSize: nextBatch,
        recommendedDelayMs: nextDelay,
        shouldAdjust: true,
        reason: `Низкая нагрузка (${avgMsPerRecipient} мс/отправка, 0 сбоев). Можно ускорить до ${nextBatch} получ. и паузы ${nextDelay} мс.`
      };
    }
  }

  return {
    loadLevel: 'normal',
    avgMsPerRecipient,
    recommendedBatchSize: params.currentBatchSize,
    recommendedDelayMs: params.currentDelayMs,
    shouldAdjust: false,
    reason: `Стабильная скорость (${avgMsPerRecipient} мс/отправка). Текущие параметры (${params.currentBatchSize} получ. / ${params.currentDelayMs} мс) оптимальны.`
  };
}
