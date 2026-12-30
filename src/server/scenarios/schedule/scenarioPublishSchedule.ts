import { DB } from '../../db';
import { getPricingConfigFromDb } from '../../pricing/pricingService';
import { hasConfiguredV2BeautyStep } from '../../../shared/beautyPostPresets';
import { getZonedPartsInTimezone, parseScheduleDateTimeInTimezone } from '../../domains/posts/postStatusHelpers';
import { resolveImageNodeFnMode } from '../runners/scenarioVisualRunner';
import type { ScenarioPublishTimingMode } from '../../../types';

export function isVisualGeneratorNodeType(nodeType: string): boolean {
  return (
    nodeType === 'ai_generate_image' ||
    nodeType === 'ai_generate_image_with_text' ||
    nodeType === 'ai_generate_image_free' ||
    nodeType === 'ai_generate_image_no_text' ||
    nodeType === 'rich_part_image' ||
    nodeType === 'rich_part_slideshow' ||
    nodeType === 'rich_part_collage'
  );
}

export function computeSingleNodeExecutionCost(
  nodeType: string,
  config: any,
  settings: any,
  activePartsCount = 1,
  scenarioFormat?: 'v2' | 'rich',
  allNodes?: any[]
): number {
  const pricing = getPricingConfigFromDb();
  const cost829 = Number(settings?.costImage829Iirky ?? pricing.imageModels.func_829 ?? 8);
  const cost621 = Number(settings?.costImage621Iirky ?? settings?.costImageNoTextIirky ?? pricing.imageModels.func_621);
  const cost826 = Number(settings?.costImage826Iirky ?? pricing.imageModels.func_826);
  const cost787 = Number(settings?.costImage787Iirky ?? pricing.imageModels.func_787);
  const cost791 = Number(settings?.costImage791Iirky ?? pricing.imageModels.func_791);
  const cost818 = Number(settings?.costImage818Iirky ?? pricing.imageModels.func_818);
  const getUnitCost = (fnMode: string) =>
    fnMode === 'func_829'
      ? cost829
      : fnMode === 'func_818'
      ? cost818
      : fnMode === 'func_791'
      ? cost791
      : fnMode === 'func_826' || fnMode === 'func_784'
      ? cost826
      : fnMode === 'func_621'
      ? cost621
      : cost787;

  const hasActiveRewriteOrText =
    Array.isArray(allNodes) &&
    allNodes.some(
      (n) =>
        n &&
        n.enabled !== false &&
        (n.type === 'ai_rewrite' || n.type === 'ai_generate_text')
    );

  if (nodeType === 'publish_crosspost') {
    return 0;
  }
  if (nodeType === 'trigger_telegram_webhook') {
    const modeRaw = String(config?.outputFormatMode ?? config?.messageFormat ?? 'auto').toLowerCase();
    const isForcedMode = modeRaw === 'v2' || modeRaw === 'rich';
    return isForcedMode && !hasActiveRewriteOrText
      ? Number(pricing.scenarioAi.formatConvertAi ?? 1)
      : 0;
  }
  if (nodeType === 'trigger_rss_feed') {
    const aiSelect = Boolean(config?.rssAiSelectBest ?? config?.aiSelectBest);
    const rssFmtRaw = String(config?.rssOutputFormat ?? config?.outputFormatMode ?? 'auto').toLowerCase();
    const needsRichConvert = rssFmtRaw === 'rich' && !hasActiveRewriteOrText;
    return (
      (aiSelect ? Number(pricing.scenarioAi.rssAiSelectBest ?? 2) : 0) +
      (needsRichConvert ? Number(pricing.scenarioAi.formatConvertAi ?? 1) : 0)
    );
  }
  if (nodeType === 'ai_rewrite') {
    const baseCost = Number(pricing.scenarioAi.aiRewritePrompt ?? 2);
    const styleExtra = Number(pricing.scenarioAi.aiRewriteStyleExtra ?? 1);
    const nodeStyleId = String(config?.rewriteStyleId || config?.postStyleId || '').trim();
    const nodeStyleTitle = String(config?.rewriteStyleTitle || config?.postStyle || '').trim();
    const nodeStyleDesc = String(config?.stylePromptOverride || config?.styleDesc || '').trim();
    const nodeStyleExplicitlyNone =
      nodeStyleId === 'none' || nodeStyleTitle.toLowerCase() === 'не выбрано';
    const hasNodeStyle =
      !nodeStyleExplicitlyNone && Boolean(nodeStyleId || nodeStyleTitle || nodeStyleDesc);
    const hasSiblingStyle =
      !nodeStyleExplicitlyNone &&
      Array.isArray(allNodes) &&
      allNodes.some((n) => {
        if (!n || n.enabled === false) return false;
        if (n.type !== 'ai_generate_text' && n.type !== 'format_beauty_post') return false;
        const c = n.config || {};
        const sid = String(c.postStyleId || '').trim();
        const st = String(c.postStyle || '').trim();
        const sd = String(c.stylePromptOverride || c.styleDesc || '').trim();
        if (sid === 'none' || st.toLowerCase() === 'не выбрано') return false;
        return Boolean(sid || sd || (st && !st.includes('Стандартный')));
      });
    const hasStyle = hasNodeStyle || hasSiblingStyle;
    const useStyle = Boolean(hasStyle && config?.useScenarioStyle !== false);
    return baseCost + (useStyle ? styleExtra : 0);
  }
  if (nodeType === 'ai_generate_topic') return pricing.scenarioAi.topicArchive;
  if (nodeType === 'ai_generate_topic_fast') return pricing.scenarioAi.topicFast;
  if (nodeType === 'ai_generate_text') {
    const rawFmt =
      config?.messageFormat && config.messageFormat !== 'auto'
        ? config.messageFormat
        : scenarioFormat || 'v2';
    const activeFmt = rawFmt === 'rich' ? 'rich' : 'v2';
    if (activeFmt === 'rich') return pricing.scenarioAi.textGeneration;
    return hasConfiguredV2BeautyStep(config)
      ? pricing.scenarioAi.textGenerationV2
      : pricing.scenarioAi.textGeneration;
  }
  if (nodeType === 'format_beauty_post') {
    if (config?.messageFormat === 'v2' || config?.formattingEngine === 'smart_rules') return 0;
    return pricing.textAi.beautyPostAi;
  }

  if (nodeType === 'ai_generate_image_prompt') {
    const perPrompt = pricing.scenarioAi.imagePromptPerItem;
    const isPerPart =
      config?.promptSourceMode !== 'whole_post' &&
      (config?.promptSourceMode === 'per_part' ||
        config?.promptSourceMode === 'each_rich_part' ||
        config?.handoffMode === 'parts_stream' ||
        activePartsCount > 1);
    if (isPerPart) {
      return perPrompt * Math.min(10, Math.max(1, Number(activePartsCount || config?.partsCount || 1)));
    }
    return perPrompt;
  }

  if (nodeType === 'rich_split_parts') {
    return config?.splitMode === 'headings_paragraphs' ? 0 : pricing.scenarioAi.richSplitAi;
  }

  if (nodeType === 'format_inline_buttons') {
    return config?.buttonsMode === 'ai_from_post' ? pricing.textAi.inlineButtons : 0;
  }

  if (
    nodeType === 'rich_part_image' ||
    nodeType === 'rich_part_slideshow' ||
    nodeType === 'rich_part_collage'
  ) {
    const fnMode = resolveImageNodeFnMode(nodeType, config);
    const unitCost = getUnitCost(fnMode);
    const perPartImages =
      nodeType === 'rich_part_image'
        ? 1
        : Math.min(10, Math.max(2, Number(config?.slidesPerPart || config?.imageCount || 3)));
    const isSelectedMode =
      config?.applyToParts === 'selected' || config?.partTargetMode === 'selected';
    const targetedParts =
      isSelectedMode && Array.isArray(config?.selectedPartNumbers)
        ? Math.max(1, config.selectedPartNumbers.length)
        : Math.max(1, activePartsCount);
    return unitCost * perPartImages * targetedParts;
  }

  if (isVisualGeneratorNodeType(nodeType)) {
    const fnMode = resolveImageNodeFnMode(nodeType, config);
    const imgCount = Math.min(10, Math.max(1, Number(config?.imageCount || 1)));
    const unitCost = getUnitCost(fnMode);
    return unitCost * imgCount;
  }

  return 0;
}

export function collectRecentAuthorHistory(cleanUserId: string, daysLimit: number = 30): string[] {
  const safeDays = Math.min(365, Math.max(1, Number(daysLimit || 30)));
  const cutoffDate = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000);
  const authorPubs = DB.getPublications(cleanUserId);
  const authorDrafts = DB.getDayRequests(cleanUserId);
  const historyTitles: string[] = [];
  (authorPubs || []).forEach((p) => {
    const d = new Date(p.publishedAt || p.scheduledFor || 0);
    if (isNaN(d.getTime()) || d >= cutoffDate) {
      if (p.promptTitle && p.promptTitle.trim()) historyTitles.push(p.promptTitle.trim());
    }
  });
  (authorDrafts || []).forEach((d) => {
    const dt = new Date((d as any).createdAt || (d as any).scheduledAt || (d as any).updatedAt || 0);
    if (isNaN(dt.getTime()) || dt >= cutoffDate) {
      if (d.title && d.title.trim()) historyTitles.push(d.title.trim());
    }
  });
  return Array.from(new Set(historyTitles)).slice(0, 50);
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function formatZonedDateTimeLocalInput(date: Date, timeZone: string = 'Europe/Moscow'): string {
  const z = getZonedPartsInTimezone(date, timeZone || 'Europe/Moscow');
  return `${z.year}-${pad2(z.month)}-${pad2(z.day)}T${pad2(z.hours)}:${pad2(z.minutes)}`;
}

function formatRuInTz(date: Date, timeZone: string = 'Europe/Moscow'): string {
  return date.toLocaleString('ru-RU', { timeZone: timeZone || 'Europe/Moscow' });
}

export function computeDynamicPublishSchedule(
  config: Record<string, any>,
  runStartedAt?: Date | string,
  timeZone: string = 'Europe/Moscow'
): {
  mode: ScenarioPublishTimingMode;
  scheduledForIso?: string;
  adjustedReason?: string;
  humanSummary: string;
} {
  const tz = String(timeZone || config?.timezone || 'Europe/Moscow').trim() || 'Europe/Moscow';
  const rawMode = String(config?.publishTimingMode || '').trim();
  const inferredMode: ScenarioPublishTimingMode = rawMode
    ? (rawMode as ScenarioPublishTimingMode)
    : Number(config?.offsetDays ?? config?.publishOffsetDays ?? 0) > 0
    ? 'offset_days_time'
    : Number(config?.delayHours ?? config?.publishDelayHours ?? 0) > 0 ||
      Number(config?.delayMinutesAfterStart ?? config?.publishDelayMinutes ?? 0) > 0
    ? 'delay_after_start'
    : String(config?.publishTimeOfDay || config?.publishExactTime || '').trim()
    ? 'same_day_time'
    : 'immediate';
  const mode: ScenarioPublishTimingMode = inferredMode;
  const parsedStart =
    runStartedAt instanceof Date
      ? runStartedAt
      : runStartedAt
      ? new Date(runStartedAt)
      : new Date();
  const safeStartDate = Number.isNaN(parsedStart.getTime()) ? new Date() : parsedStart;
  const startMs = safeStartDate.getTime();

  if (mode === 'draft_only') {
    return {
      mode,
      humanSummary: 'Только сохранение в черновики (ручная публикация автором)'
    };
  }

  if (mode === 'immediate') {
    return {
      mode,
      scheduledForIso: safeStartDate.toISOString(),
      humanSummary: 'Сохранение в черновики и мгновенная публикация'
    };
  }

  if (mode === 'channel_queue') {
    return {
      mode,
      scheduledForIso: safeStartDate.toISOString(),
      humanSummary: 'В ближайший свободный слот очереди канала'
    };
  }

  if (mode === 'delay_after_start') {
    const hasExplicitDays = config?.delayDays !== undefined || config?.publishDelayDays !== undefined;
    const rawDays = hasExplicitDays
      ? Math.min(30, Math.max(0, Number(config?.delayDays ?? config?.publishDelayDays ?? 0)))
      : 0;
    const rawHours = Math.max(
      0,
      Number(config?.delayHours ?? config?.publishDelayHours ?? (hasExplicitDays ? 0 : 2))
    );
    const addDays = hasExplicitDays ? rawDays : Math.min(30, Math.floor(rawHours / 24));
    const addHours = hasExplicitDays ? Math.min(23, rawHours % 24) : rawHours % 24;
    const addMinutes = Math.min(
      59,
      Math.max(0, Number(config?.delayMinutesAfterStart ?? config?.publishDelayMinutes ?? 0))
    );
    const totalHours = addDays * 24 + addHours;
    const totalMs = Math.max(60 * 1000, (totalHours * 60 + addMinutes) * 60 * 1000);
    const target = new Date(startMs + totalMs);
    const durParts: string[] = [];
    if (addDays > 0) durParts.push(`${addDays} дн.`);
    if (addHours > 0) durParts.push(`${addHours} ч.`);
    if (addMinutes > 0 || durParts.length === 0) durParts.push(`${addMinutes} мин.`);
    return {
      mode,
      scheduledForIso: target.toISOString(),
      humanSummary: `Через ${durParts.join(' ')} после старта (${formatRuInTz(target, tz)})`
    };
  }

  const zonedNow = getZonedPartsInTimezone(safeStartDate, tz);

  if (mode === 'same_day_time') {
    const rawTime = String(config?.publishTimeOfDay || config?.publishExactTime || '14:00').trim();
    const [hh, mm] = rawTime.split(':').map((n) => parseInt(n, 10));
    const h = Number.isNaN(hh) ? 14 : hh;
    const m = Number.isNaN(mm) ? 0 : mm;
    let candidate =
      parseScheduleDateTimeInTimezone(
        `${zonedNow.year}-${pad2(zonedNow.month)}-${pad2(zonedNow.day)}T${pad2(h)}:${pad2(m)}`,
        tz
      ) || new Date(safeStartDate);

    let adjustedReason: string | undefined;
    if (candidate.getTime() < startMs) {
      const fallback = config?.sameDayFallback || config?.publishLateFallback || 'plus_15m';
      if (fallback === 'plus_15m') {
        candidate = new Date(startMs + 15 * 60 * 1000);
        adjustedReason = 'Время дня уже прошло на момент старта — сдвинуто на +15 минут от старта';
      } else {
        const nextCal = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + 1));
        candidate =
          parseScheduleDateTimeInTimezone(
            `${nextCal.getUTCFullYear()}-${pad2(nextCal.getUTCMonth() + 1)}-${pad2(nextCal.getUTCDate())}T${pad2(h)}:${pad2(m)}`,
            tz
          ) || new Date(candidate.getTime() + 24 * 60 * 60 * 1000);
        adjustedReason = 'Время дня уже прошло на момент старта — перенесено на следующий день';
      }
    }

    return {
      mode,
      scheduledForIso: candidate.toISOString(),
      adjustedReason,
      humanSummary: `В ${rawTime} (${formatRuInTz(candidate, tz)})`
    };
  }

  const offsetDays = Math.min(30, Math.max(1, Number(config?.offsetDays ?? config?.publishOffsetDays ?? 1)));
  const rawTime = String(config?.publishTimeOfDay || config?.publishExactTime || '12:00').trim();
  const [hh, mm] = rawTime.split(':').map((n) => parseInt(n, 10));
  const targetCal = new Date(Date.UTC(zonedNow.year, zonedNow.month - 1, zonedNow.day + offsetDays));
  let candidate =
    parseScheduleDateTimeInTimezone(
      `${targetCal.getUTCFullYear()}-${pad2(targetCal.getUTCMonth() + 1)}-${pad2(targetCal.getUTCDate())}T${pad2(Number.isNaN(hh) ? 12 : hh)}:${pad2(Number.isNaN(mm) ? 0 : mm)}`,
      tz
    ) || new Date(startMs + offsetDays * 24 * 60 * 60 * 1000);
  if (candidate.getTime() < startMs) {
    candidate = new Date(startMs + 60 * 1000);
  }

  return {
    mode: 'offset_days_time',
    scheduledForIso: candidate.toISOString(),
    humanSummary: `Через ${offsetDays} дн. в ${rawTime} (${formatRuInTz(candidate, tz)})`
  };
}
