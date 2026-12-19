import { DB } from '../db';
import { callProTalkBotApi } from '../protalk';
import { ProTalkBotError, throwIfAborted } from '../protalk/protalkBotTransport';
import { RssTriggerNodeConfig } from '../../shared/rssFeedPresets';
import { enrichSparseRssItemsBatch, ParsedRssItem } from './rssFeedParser';

function getProTalkCreds() {
  const settings = DB.getSettings();
  const botId = settings?.protalkBotId?.trim() || process.env.PROTALK_BOT_ID || '66275';
  const botToken =
    settings?.protalkBotToken?.trim() ||
    process.env.PROTALK_BOT_TOKEN ||
    'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
  return { botId, botToken };
}

export function resolveChannelTopicContextForRss(params: {
  userId?: string;
  targetChannels?: string[];
  scenarioMeta?: {
    name?: string;
    category?: string;
    topicCategory?: string;
    nodes?: any[];
  };
  runningCategory?: string;
  cfg: RssTriggerNodeConfig;
}): string {
  const { userId, targetChannels, scenarioMeta, runningCategory, cfg } = params;
  const parts: string[] = [];

  if (cfg.aiSelectChannelTopic && cfg.aiSelectChannelTopic.trim()) {
    parts.push(`Целевая тематика от автора: ${cfg.aiSelectChannelTopic.trim()}`);
  }

  const allChannels = DB.getChannels(userId || undefined) || DB.getChannels() || [];
  const wantedSet = new Set(
    (targetChannels || []).map((c) => String(c || '').trim().toLowerCase()).filter(Boolean)
  );
  const matchedChannels =
    wantedSet.size > 0
      ? allChannels.filter((ch) => {
          const idL = String(ch.id || '').trim().toLowerCase();
          const tgL = String(ch.telegramId || '').trim().toLowerCase();
          const uL = String(ch.username || '').trim().toLowerCase();
          return wantedSet.has(idL) || wantedSet.has(tgL) || wantedSet.has(uL);
        })
      : [];

  if (matchedChannels.length > 0) {
    matchedChannels.slice(0, 3).forEach((ch) => {
      const bit = [
        ch.title ? `Канал «${ch.title}»` : ch.username || ch.telegramId,
        ch.category ? `рубрика: ${ch.category}` : '',
        ch.description ? `описание: ${String(ch.description).slice(0, 260)}` : ''
      ]
        .filter(Boolean)
        .join(', ');
      if (bit) parts.push(bit);
    });
  }

  const scenTopic = String(
    scenarioMeta?.topicCategory || scenarioMeta?.category || runningCategory || ''
  ).trim();
  if (scenTopic) {
    parts.push(`Тематика сценария: ${scenTopic}`);
  }
  if (scenarioMeta?.name) {
    parts.push(`Название сценария: ${scenarioMeta.name}`);
  }

  if (Array.isArray(scenarioMeta?.nodes)) {
    const rwNode = scenarioMeta!.nodes.find(
      (n) => n && n.enabled !== false && (n.type === 'ai_rewrite' || n.type === 'ai_generate_text')
    );
    const rwInstr = String(rwNode?.config?.rewriteInstructions || rwNode?.config?.topicCategory || '').trim();
    if (rwInstr) {
      parts.push(`Ориентир обработки текста: ${rwInstr.slice(0, 220)}`);
    }
  }

  if (cfg.aiSelectCriteria && cfg.aiSelectCriteria.trim()) {
    parts.push(`Дополнительные критерии отбора: ${cfg.aiSelectCriteria.trim()}`);
  }

  return parts.length > 0
    ? parts.join('\n')
    : 'Общеинтересные технологические, научные и практические новости для широкой аудитории Telegram-канала.';
}

function parseSelectionJson(
  rawReply: string,
  totalCandidates: number
): { selectedIndex: number; reason: string } | null {
  const clean = String(rawReply || '').trim();
  if (!clean) return null;

  const jsonMatch = clean.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      const rawIdx = Number(parsed.selectedIndex ?? parsed.index ?? parsed.id);
      if (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < totalCandidates) {
        const reason = String(parsed.reason || parsed.explanation || '')
          .replace(/\s+/g, ' ')
          .trim();
        return { selectedIndex: rawIdx, reason };
      }
    } catch {}
  }

  const idxFallback = clean.match(/(?:selectedIndex|index|номер|вариант|статья)\D{0,10}(\d{1,2})/i);
  if (idxFallback?.[1]) {
    const idx = Number(idxFallback[1]);
    if (Number.isInteger(idx) && idx >= 0 && idx < totalCandidates) {
      return {
        selectedIndex: idx,
        reason: clean.replace(/\{[\s\S]*\}/, '').replace(/\s+/g, ' ').trim().slice(0, 220)
      };
    }
  }
  return null;
}

export async function selectBestRssArticleWithAi(params: {
  candidates: ParsedRssItem[];
  channelTopicContext: string;
  limit?: number;
  userId?: string;
  totalFreshCount?: number;
  alreadySeenCount?: number;
  historyTitles?: string[];
  daysWindow?: number;
  signal?: AbortSignal;
}): Promise<{
  chosenItem: ParsedRssItem;
  chosenIndex: number;
  selectionReason: string;
  candidatesCount: number;
  aiCalled: boolean;
}> {
  throwIfAborted(params.signal);
  const maxCands = Math.max(1, Math.min(25, Number(params.limit || 12)));
  const pool = (params.candidates || []).slice(0, maxCands);
  if (pool.length === 0) {
    throw new ProTalkBotError('Нет доступных записей Rss для нейро-отбора. Иирки не списаны.');
  }

  if (pool.length === 1) {
    const singleEnriched = (await enrichSparseRssItemsBatch(pool, 9000, 1))[0] || pool[0];
    const seenCnt = Number(params.alreadySeenCount || 0);
    const freshCnt = Number(params.totalFreshCount || 1);
    const reason =
      seenCnt > 0
        ? `Найдена 1 новая необработанная статья (ещё ${seenCnt} из ${freshCnt} подходящих уже были обработаны ранее) — выбор из 1 записи выполнен без вызова нейросети (0 Иирок). Сбросьте историю обработанных статей в блоке Rss, если хотите повторить нейро-отбор.`
        : 'По текущим фильтрам в ленте найдена только 1 свежая статья — выбор из 1 записи выполнен без вызова нейросети (0 Иирок).';
    return {
      chosenItem: singleEnriched,
      chosenIndex: 0,
      selectionReason: reason,
      candidatesCount: 1,
      aiCalled: false
    };
  }

  // Briefly enrich top sparse candidates so AI has real article summaries, not only headlines
  const toEnrich = pool.slice(0, Math.min(8, pool.length));
  const enrichedTop = await enrichSparseRssItemsBatch(toEnrich, 6500, 4);
  const preparedPool = [...enrichedTop, ...pool.slice(enrichedTop.length)];

  const { botId, botToken } = getProTalkCreds();
  if (!botId || !botToken) {
    throw new ProTalkBotError('ProTalk API не настроен для нейро-отбора статей Rss.');
  }

  const candidateLines = preparedPool.map((item, idx) => {
    const snippet = String(item.plainDescription || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 320);
    const cats = item.categories.length > 0 ? ` | Теги: ${item.categories.slice(0, 3).join(', ')}` : '';
    const mediaInfo = item.mediaUrls.length > 0 ? ` | Медиа: ${item.mediaUrls.length}` : '';
    return `[${idx}] Заголовок: ${item.title || '(без заголовка)'}
Источник: ${item.feedTitle}${cats}${mediaInfo}
Суть: ${snippet || 'только заголовок в ленте'}`;
  });

  const historyList = (params.historyTitles || [])
    .map((t) => String(t || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 20);
  const daysPeriod = Math.max(1, Math.min(7, Number(params.daysWindow || 7)));
  const historyBlock =
    historyList.length > 0
      ? `\nРанее опубликованные или запланированные посты канала за последние ${daysPeriod} дн. (не повторяй эти сюжеты, новости и анекдоты):\n${historyList
          .map((t, i) => `- ${i + 1}. ${t.slice(0, 160)}`)
          .join('\n')}\n`
      : '';

  const prompt = `Ты — главный редактор Telegram-канала. Изучи свежие материалы из Rss-лент за последние ${daysPeriod} дн. и выбери ровно один самый интересный, содержательный, смешной/яркий (если это юмор или анекдоты) и наиболее подходящий по тематике канала вариант.

Профиль канала и критерии:
${params.channelTopicContext}
${historyBlock}
Кандидаты (${preparedPool.length} шт.):
${candidateLines.join('\n\n')}

Правила выбора:
1. Выбери ровно один индекс от 0 до ${preparedPool.length - 1} с максимальной ценностью для читателей этого канала, сильным сюжетом/инфоповодом и точным попаданием в тематику.
2. Строго избегай материалов, которые по теме, сюжету или сути повторяют уже вышедшие посты из истории выше, а также пустых, рекламных или оффтопных заметок.
3. Верни ответ строго в Json без пояснений снаружи и без капслока:
{"selectedIndex": 0, "reason": "Короткое обоснование выбора в 1-2 предложения без капслока"}`;

  const rawReply = await callProTalkBotApi(prompt, botId, botToken, params.userId, {
    signal: params.signal
  });
  throwIfAborted(params.signal);

  const parsed = parseSelectionJson(rawReply, preparedPool.length);
  if (!parsed) {
    throw new ProTalkBotError(
      'Нейросеть не смогла определить лучшую статью из Rss-ленты. Иирки не списаны.',
      rawReply
    );
  }

  const winner = preparedPool[parsed.selectedIndex];
  const fullWinner = (await enrichSparseRssItemsBatch([winner], 12000, 1))[0] || winner;

  return {
    chosenItem: fullWinner,
    chosenIndex: parsed.selectedIndex,
    selectionReason:
      parsed.reason || 'Статья выбрана как наиболее релевантная и интересная для аудитории канала.',
    candidatesCount: preparedPool.length,
    aiCalled: true
  };
}
