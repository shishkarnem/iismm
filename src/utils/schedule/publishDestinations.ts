import {
  DEST_ADMIN_DM,
  DEST_DRAFT_EDITOR,
  DEST_RSS_WIDGET,
  DEST_SOCIAL_FEED,
  deduplicateChannels,
  formatChannelOptionLabel,
  formatChannelOptionSublabel,
  getChannelCanonicalValue,
  isSpecialDestinationId,
  normalizeHandle,
  normalizeSelectedTelegramChannels
} from '../telegram/channelCanonicalizer';

export interface ResolvedPublishDestinations {
  telegramChannels: string[];
  publishToSocialFeed: boolean;
  publishToDraft: boolean;
  publishToRss: boolean;
  publishToAdminDm: boolean;
  isDraftOnly: boolean;
  hasAnyDestination: boolean;
}

export interface DestinationOptionItem {
  value: string;
  label: string;
  sublabel: string;
  kind: 'telegram' | 'special';
}

export function buildDestinationOptions(
  channels: any[],
  currentSelections: string[] = []
): DestinationOptionItem[] {
  const deduped = deduplicateChannels(channels || []);
  const tgOptions: DestinationOptionItem[] = deduped.map((ch) => ({
    value: getChannelCanonicalValue(ch),
    label: formatChannelOptionLabel(ch),
    sublabel: formatChannelOptionSublabel(ch),
    kind: 'telegram'
  }));

  const extraTg = normalizeSelectedTelegramChannels(currentSelections, deduped)
    .filter((sel) => !tgOptions.some((o) => normalizeHandle(o.value) === normalizeHandle(sel)))
    .map((sel) => ({
      value: sel,
      label: sel,
      sublabel: 'Указанный канал Telegram',
      kind: 'telegram' as const
    }));

  const specialOptions: DestinationOptionItem[] = [
    {
      value: DEST_SOCIAL_FEED,
      label: 'Открытая лента ИИSMM (iismm.ru/posts)',
      sublabel: 'Публикация в общую ленту блога платформы',
      kind: 'special'
    },
    {
      value: DEST_DRAFT_EDITOR,
      label: 'Черновик редактора',
      sublabel: 'Сохранение в черновики без автоотправки в каналы (если выбран только он)',
      kind: 'special'
    },
    {
      value: DEST_RSS_WIDGET,
      label: 'RSS-лента и виджет на сайт',
      sublabel: 'Добавление поста в XML-ленту RSS и виджет для сайта',
      kind: 'special'
    },
    {
      value: DEST_ADMIN_DM,
      label: 'В личку админу / автору в Telegram',
      sublabel: 'Отправка готового поста личным сообщением владельцу в Telegram',
      kind: 'special'
    }
  ];

  return [...tgOptions, ...extraTg, ...specialOptions];
}

export function resolvePublishDestinationsState(
  cfg: Record<string, any> | undefined,
  knownChannels: any[] = [],
  legacyFallbackChannels: string[] = []
): ResolvedPublishDestinations {
  const safeCfg = cfg || {};
  const hasExplicitV2 =
    Number(safeCfg.destinationsVersion || 0) >= 2 ||
    safeCfg.publishToDraft !== undefined ||
    safeCfg.publishToRss !== undefined ||
    safeCfg.publishToAdminDm !== undefined;

  const rawChannelsList: string[] = Array.isArray(safeCfg.channels)
    ? safeCfg.channels
    : safeCfg.channelId
    ? [safeCfg.channelId]
    : hasExplicitV2
    ? []
    : legacyFallbackChannels;

  const rawSpecialFlags = new Set(
    rawChannelsList.map((c) => String(c || '').trim()).filter((c) => isSpecialDestinationId(c))
  );

  const telegramChannels = normalizeSelectedTelegramChannels(
    rawChannelsList.filter((c) => !isSpecialDestinationId(c)),
    knownChannels
  );

  const publishToSocialFeed = hasExplicitV2
    ? safeCfg.publishToSocialFeed === true || rawSpecialFlags.has(DEST_SOCIAL_FEED)
    : safeCfg.publishToSocialFeed !== false;

  const publishToRss = hasExplicitV2
    ? safeCfg.publishToRss === true || rawSpecialFlags.has(DEST_RSS_WIDGET)
    : true;

  const publishToAdminDm =
    safeCfg.publishToAdminDm === true ||
    rawSpecialFlags.has(DEST_ADMIN_DM) ||
    rawSpecialFlags.has('bot_dm') ||
    rawSpecialFlags.has('@bot_dm') ||
    rawSpecialFlags.has('direct_message');

  const legacyDraftOnly = safeCfg.publishTimingMode === 'draft_only';
  const publishToDraft = hasExplicitV2
    ? safeCfg.publishToDraft === true || rawSpecialFlags.has(DEST_DRAFT_EDITOR)
    : legacyDraftOnly;

  const hasNonDraftTarget =
    telegramChannels.length > 0 || publishToSocialFeed || publishToRss || publishToAdminDm;

  const isDraftOnly =
    (publishToDraft && !hasNonDraftTarget) || (!hasExplicitV2 && legacyDraftOnly);

  return {
    telegramChannels: isDraftOnly && !hasExplicitV2 ? [] : telegramChannels,
    publishToSocialFeed: isDraftOnly && !hasExplicitV2 ? false : publishToSocialFeed,
    publishToDraft,
    publishToRss: isDraftOnly && !hasExplicitV2 ? false : publishToRss,
    publishToAdminDm: isDraftOnly && !hasExplicitV2 ? false : publishToAdminDm,
    isDraftOnly,
    hasAnyDestination: hasNonDraftTarget || publishToDraft
  };
}

export function buildDestinationSelectionArray(state: ResolvedPublishDestinations): string[] {
  const out = [...state.telegramChannels];
  if (state.publishToSocialFeed) out.push(DEST_SOCIAL_FEED);
  if (state.publishToDraft) out.push(DEST_DRAFT_EDITOR);
  if (state.publishToRss) out.push(DEST_RSS_WIDGET);
  if (state.publishToAdminDm) out.push(DEST_ADMIN_DM);
  return out;
}

export function applyDestinationSelectionsToConfig(
  selectedValues: string[],
  prevCfg: Record<string, any> | undefined,
  knownChannels: any[] = []
): Record<string, any> {
  const set = new Set((selectedValues || []).map((v) => String(v || '').trim()).filter(Boolean));
  const tgChannels = normalizeSelectedTelegramChannels(
    Array.from(set).filter((v) => !isSpecialDestinationId(v)),
    knownChannels
  );

  const publishToSocialFeed = set.has(DEST_SOCIAL_FEED);
  const publishToDraft = set.has(DEST_DRAFT_EDITOR);
  const publishToRss = set.has(DEST_RSS_WIDGET);
  const publishToAdminDm = set.has(DEST_ADMIN_DM);
  const hasDeliveryDest =
    tgChannels.length > 0 || publishToSocialFeed || publishToRss || publishToAdminDm;

  const prevTiming = String(prevCfg?.publishTimingMode || 'immediate');
  const nextTiming =
    !hasDeliveryDest && publishToDraft
      ? 'draft_only'
      : prevTiming === 'draft_only'
      ? 'immediate'
      : prevTiming;

  return {
    destinationsVersion: 2,
    channels: tgChannels,
    channelId: tgChannels[0] || '',
    publishToSocialFeed,
    publishToDraft,
    publishToRss,
    publishToAdminDm,
    publishTimingMode: nextTiming
  };
}

export function decomposeDelayHoursAndMinutes(cfg: Record<string, any> | undefined): {
  delayDays: number;
  delayHours: number;
  delayMinutes: number;
  totalHours: number;
  totalMinutes: number;
} {
  const safe = cfg || {};
  const hasExplicitDays = safe.delayDays !== undefined || safe.publishDelayDays !== undefined;
  const rawHours = Math.max(0, Number(safe.delayHours ?? safe.publishDelayHours ?? (hasExplicitDays ? 0 : 2)) || 0);
  const rawMinutes = Math.min(
    59,
    Math.max(0, Number(safe.delayMinutesAfterStart ?? safe.publishDelayMinutes ?? 0) || 0)
  );

  let delayDays = hasExplicitDays
    ? Math.min(30, Math.max(0, Number(safe.delayDays ?? safe.publishDelayDays ?? 0) || 0))
    : Math.min(30, Math.floor(rawHours / 24));
  let delayHours = hasExplicitDays
    ? Math.min(23, rawHours % 24)
    : rawHours % 24;

  const totalHours = delayDays * 24 + delayHours;
  const totalMinutes = totalHours * 60 + rawMinutes;
  return { delayDays, delayHours, delayMinutes: rawMinutes, totalHours, totalMinutes };
}

export function formatDelayDurationSummary(days: number, hours: number, minutes: number): string {
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} дн.`);
  if (hours > 0 || (days === 0 && minutes === 0)) parts.push(`${hours} ч.`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes} мин.`);
  return parts.join(' ');
}

export interface ChannelQueueConfigLite {
  channelKey: string;
  enabled?: boolean;
  isConfigured?: boolean;
}

export function hasConfiguredChannelQueueForTargets(
  targetTelegramChannels: string[],
  queueSettings: ChannelQueueConfigLite[],
  knownChannels: any[] = []
): boolean {
  if (!Array.isArray(targetTelegramChannels) || targetTelegramChannels.length === 0) return false;
  if (!Array.isArray(queueSettings) || queueSettings.length === 0) return false;
  const activeSettings = queueSettings.filter((q) => q && q.isConfigured !== false && q.enabled !== false);
  if (activeSettings.length === 0) return false;

  const dedupedKnown = deduplicateChannels(knownChannels);
  return targetTelegramChannels.some((rawTarget) => {
    const clean = normalizeHandle(rawTarget);
    if (!clean) return false;
    const matchedKnown = dedupedKnown.find(
      (ch) =>
        normalizeHandle(getChannelCanonicalValue(ch)) === clean ||
        normalizeHandle(ch.username) === clean ||
        String(ch.telegramId || '').trim() === rawTarget.trim()
    );
    const candidateKeys = new Set<string>([clean]);
    if (matchedKnown) {
      if (matchedKnown.username) candidateKeys.add(normalizeHandle(matchedKnown.username));
      if (matchedKnown.telegramId) candidateKeys.add(normalizeHandle(String(matchedKnown.telegramId)));
      candidateKeys.add(normalizeHandle(getChannelCanonicalValue(matchedKnown)));
    }
    return activeSettings.some((q) => candidateKeys.has(normalizeHandle(q.channelKey)));
  });
}
