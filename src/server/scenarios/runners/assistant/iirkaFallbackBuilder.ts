import { Scenario, WorkflowNode } from '../../../../types';
import { isV2AlbumScenario } from '../../../../utils/telegram/v2AlbumButtonsGuard';
import { pickRandomMorningTimeMsk } from '../../../../utils/schedule/morningTimeRandomizer';
import {
  createReplacedStarterNode,
  StarterTriggerType
} from '../../../../shared/scenarios/starterTriggerBuilder';

export function sanitizeProseNoCaps(raw: string): string {
  return String(raw || '');
}

export function inferFormatFromTask(
  taskText: string,
  preferredFormat: 'auto' | 'v2' | 'rich',
  existingScenario?: Scenario | null
): 'v2' | 'rich' {
  if (preferredFormat === 'rich' || preferredFormat === 'v2') return preferredFormat;
  const lower = taskText.toLowerCase();
  if (
    /rich|рич|лонгрид|стать[яиюей]|раздел\w*\s+на\s+\d*\s*част|по\s+частям|слайдер|коллаж|глав[ыам]/i.test(
      lower
    )
  ) {
    return 'rich';
  }
  if (/\bv2\b|кружок|видео-кружок|голосов\w+\s+сообщ|аудиозапис|документ|файл/i.test(lower)) {
    return 'v2';
  }
  if (existingScenario?.messageFormat === 'rich') return 'rich';
  return 'v2';
}

export function extractTimeFromTask(taskText: string, fallback = pickRandomMorningTimeMsk()): string {
  const hhmm = taskText.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/);
  if (hhmm) {
    return `${String(Number(hhmm[1])).padStart(2, '0')}:${hhmm[2]}`;
  }
  const hourWord = taskText.match(/в\s+([01]?\d|2[0-3])\s*(?:час|ч\b|утра|дня|вечера)/i);
  if (hourWord) {
    let h = Number(hourWord[1]);
    if (/вечера/i.test(hourWord[0]) && h < 12) h += 12;
    return `${String(h).padStart(2, '0')}:00`;
  }
  return fallback;
}

/**
 * Умный детерминированный сборщик/редактор на случай недоступности внешней модели
 */
export function buildFallbackScenarioFromIntent(params: {
  mode: 'create' | 'edit';
  taskText: string;
  preferredFormat: 'auto' | 'v2' | 'rich';
  channels: string[];
  existingScenario?: Scenario | null;
}): {
  assistantSummary: string;
  highlights: string[];
  scenario: Partial<Scenario>;
} {
  const { mode, taskText, preferredFormat, channels, existingScenario } = params;
  const lower = taskText.toLowerCase();
  const fmt = inferFormatFromTask(taskText, preferredFormat, existingScenario);
  const timeStr = extractTimeFromTask(taskText, pickRandomMorningTimeMsk());
  const isManual = /вручную|ручной\s+запуск|по\s+кнопке/i.test(lower);
  const isWeekdays = /будн/i.test(lower);
  const isDraftOnly = /только\s+в?\s*черновик|без\s+публикац|сохраня\w*\s+в\s+черновик/i.test(lower);
  const isImmediate = /сразу\s+публик|мгновенн|моментальн/i.test(lower);
  const hmMatch = lower.match(/через\s+(\d{1,2})\s*(?:час[а-яё]*|ч\.?)(?:\s*(?:и|,)?\s*(\d{1,2})\s*(?:минут[а-яё]*|мин\.?|м\.?))?/i);
  const minOnlyMatch = !hmMatch ? lower.match(/через\s+(\d{1,3})\s*(?:минут[а-яё]*|мин\.?)/i) : null;
  const hasExplicitDelay = Boolean(hmMatch || minOnlyMatch);
  const parsedDelayHours = hmMatch
    ? Math.min(72, Math.max(0, Number(hmMatch[1]) || 0))
    : minOnlyMatch
    ? Math.floor((Number(minOnlyMatch[1]) || 0) / 60)
    : 2;
  const parsedDelayMinutes = hmMatch
    ? Math.min(59, Math.max(0, Number(hmMatch[2] || 0)))
    : minOnlyMatch
    ? Math.min(59, Math.max(0, (Number(minOnlyMatch[1]) || 0) % 60))
    : 0;

  const rubricMatch = taskText.match(/(?:на\s+тему|про|рубрик\w*|категори\w*)\s+«?([а-яёa-z0-9\s\-]{3,40})»?/i);
  const category = sanitizeProseNoCaps(
    rubricMatch?.[1]?.trim() || existingScenario?.category || 'Технологии и нейросети'
  );

  const preferBanana829 = /\b829\b|банан|nano.?banana|обложк\w*\s+с\s+(?:русск\w*\s+)?заголовк/i.test(lower);
  const preferMuse818 = /\b818\b|muse|мьюз|комикс|редактир\w*\s+фото|правк\w*\s+фото/i.test(lower);
  const preferPro791 = /\b791\b|gpt|инфографик/i.test(lower);
  const preferFlux826 = /\b826\b|flux|флакс/i.test(lower);
  const preferFree787 = /\b787\b|бесплатн\w*\s+картинк/i.test(lower);
  const preferGrok621 = /\b621\b|grok|грок/i.test(lower);
  const defaultFnMode = preferBanana829
    ? 'func_829'
    : preferMuse818
    ? 'func_818'
    : preferPro791
    ? 'func_791'
    : preferFlux826
    ? 'func_826'
    : preferFree787
    ? 'func_787'
    : preferGrok621
    ? 'func_621'
    : 'func_829';
  const defaultAspect =
    defaultFnMode === 'func_818' && /комикс/i.test(lower)
      ? '9:16'
      : defaultFnMode === 'func_829' ||
        defaultFnMode === 'func_818' ||
        defaultFnMode === 'func_791' ||
        defaultFnMode === 'func_826'
      ? 'auto'
      : '16:9';

  if (mode === 'edit' && existingScenario && Array.isArray(existingScenario.nodes) && existingScenario.nodes.length > 0) {
    let nodes = existingScenario.nodes.map((n) => ({ ...n, config: { ...(n.config || {}) } }));
    const highlights: string[] = [];

    if (
      /замен\w*\s+(?:стартов\w*|перв\w*|триггер)|переключ\w*\s+триггер|триггер\s+(?:на|в)\s+(?:rss|рсс|парсер|ручн|распис)/i.test(
        lower
      )
    ) {
      let targetStarter: StarterTriggerType | null = null;
      if (/\brss\b|рсс|лент\w*\s+новост|фид/i.test(lower)) targetStarter = 'trigger_rss_feed';
      else if (/парсер|вебхук|из\s+канала/i.test(lower)) targetStarter = 'trigger_telegram_webhook';
      else if (/ручн|кнопк/i.test(lower)) targetStarter = 'trigger_manual';
      else if (/расписан|крон|кажд/i.test(lower)) targetStarter = 'trigger_schedule';

      if (targetStarter && nodes[0]) {
        const { node: replaced } = createReplacedStarterNode(nodes[0], targetStarter, timeStr);
        const urlHit = taskText.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
        if (targetStarter === 'trigger_rss_feed' && urlHit) {
          replaced.config = { ...(replaced.config || {}), rssUrls: [urlHit] };
        }
        nodes[0] = replaced;
        highlights.push(`Стартовый триггер заменен на «${replaced.title}» с сохранением остальных шагов`);
      }
    } else if (/расписан|врем|утра|вечера|будн|ежедневн|\b\d{1,2}[:.]\d{2}\b/i.test(lower)) {
      const trig = nodes.find((n) => n.type === 'trigger_schedule');
      if (trig) {
        trig.config.cronTime = timeStr;
        if (isWeekdays) {
          trig.config.cronInterval = 'weekly';
          trig.config.cronDays = [1, 2, 3, 4, 5];
        }
        highlights.push(`Обновлено время запуска на ${timeStr}`);
      }
    }

    if (preferBanana829) {
      let switched = false;
      nodes.forEach((n) => {
        if (['ai_generate_image', 'rich_part_image', 'rich_part_slideshow', 'rich_part_collage'].includes(n.type)) {
          n.config.functionMode = 'func_829';
          n.config.ai_model = 'nano-banana-3';
          n.config.aspectRatio = n.config.aspectRatio || 'auto';
          n.config.resolution = '1K';
          n.config.background = n.config.background || 'opaque';
          switched = true;
        }
      });
      if (switched) {
        highlights.push('Модель генерации изображений переключена на 829 🍌🍌🍌 (Nano Banana 3)');
      }
    } else if (preferMuse818) {
      let switched = false;
      nodes.forEach((n) => {
        if (['ai_generate_image', 'rich_part_image', 'rich_part_slideshow', 'rich_part_collage'].includes(n.type)) {
          n.config.functionMode = 'func_818';
          n.config.ai_model = 'muse-image';
          switched = true;
        }
      });
      if (switched) {
        highlights.push('Модель генерации изображений переключена на 818 Muse');
      }
    } else if (preferFlux826) {
      let switched = false;
      nodes.forEach((n) => {
        if (['ai_generate_image', 'rich_part_image', 'rich_part_slideshow', 'rich_part_collage'].includes(n.type)) {
          n.config.functionMode = 'func_826';
          n.config.ai_model = 'flux-826';
          n.config.aspectRatio = n.config.aspectRatio || 'auto';
          n.config.resolution = '1K';
          n.config.quality = 'low';
          n.config.output_format = 'png';
          switched = true;
        }
      });
      if (switched) {
        highlights.push('Модель генерации изображений переключена на 826 Flux');
      }
    }

    if (/кнопк/i.test(lower) && !/удал\w*\s+кнопк|убер\w*\s+кнопк/i.test(lower)) {
      if (isV2AlbumScenario(nodes, fmt)) {
        nodes = nodes.filter((n) => n.type !== 'format_inline_buttons');
        highlights.push('Инлайн-кнопки не добавлены: Telegram не поддерживает кнопки у медиа-альбома в формате v2');
      } else if (!nodes.some((n) => n.type === 'format_inline_buttons')) {
        const pubIdx = nodes.findIndex((n) => n.type === 'publish_post');
        const btnNode: WorkflowNode = {
          id: `node_btn_${Date.now()}`,
          type: 'format_inline_buttons',
          title: 'Инлайн-кнопки',
          x: 320,
          y: 0,
          enabled: true,
          cost: 1,
          config: {
            buttonsMode: 'ai_from_post',
            aiButtonsCount: 2,
            aiButtonsPerRow: 1,
            defaultButtonUrl: 'https://t.me/IIrkiBot'
          }
        };
        if (pubIdx >= 0) nodes.splice(pubIdx, 0, btnNode);
        else nodes.push(btnNode);
        highlights.push('Добавлен блок автогенерации инлайн-кнопок по тексту поста');
      }
    }

    if (/удал\w*\s+кнопк|убер\w*\s+кнопк/i.test(lower)) {
      nodes = nodes.filter((n) => n.type !== 'format_inline_buttons');
      highlights.push('Блок инлайн-кнопок удален из цепочки');
    }

    if (/фильтр|услови|стоп-слов/i.test(lower) && !nodes.some((n) => n.type === 'logic_filter')) {
      const pubIdx = nodes.findIndex((n) => n.type === 'publish_post');
      const fltNode: WorkflowNode = {
        id: `node_flt_${Date.now()}`,
        type: 'logic_filter',
        title: 'Условие (если / иначе)',
        x: 320,
        y: 0,
        enabled: true,
        cost: 0,
        config: {
          conditionLogic: 'all',
          conditionRules: [{ id: 'rule_1', field: 'has_text', value: 'true' }]
        }
      };
      if (pubIdx >= 0) nodes.splice(pubIdx, 0, fltNode);
      else nodes.push(fltNode);
      highlights.push('Добавлена логическая проверка текста перед публикацией');
    }

    if (/уведомлен/i.test(lower) && !nodes.some((n) => n.type === 'notify_author')) {
      nodes.push({
        id: `node_ntf_${Date.now()}`,
        type: 'notify_author',
        title: 'Уведомление автору',
        x: 320,
        y: 0,
        enabled: true,
        cost: 0,
        config: {}
      });
      highlights.push('Добавлено уведомление автору в конце цепочки');
    }

    const pub = nodes.find((n) => n.type === 'publish_post');
    if (pub) {
      pub.config.channels = channels;
      pub.config.channelId = channels[0];
      if (isDraftOnly) {
        pub.config.publishTimingMode = 'draft_only';
        highlights.push('Режим доставки переключен на сохранение только в черновики');
      } else if (isImmediate) {
        pub.config.publishTimingMode = 'immediate';
        highlights.push('Режим доставки переключен на мгновенную публикацию');
      } else if (hasExplicitDelay) {
        pub.config.publishTimingMode = 'delay_after_start';
        pub.config.delayHours = parsedDelayHours;
        pub.config.publishDelayHours = parsedDelayHours;
        pub.config.delayMinutesAfterStart = parsedDelayMinutes;
        pub.config.publishDelayMinutes = parsedDelayMinutes;
        highlights.push(`Задержка отправки настроена: через ${parsedDelayHours} ч. ${parsedDelayMinutes} мин.`);
      }
    }

    if (highlights.length === 0) {
      const txtNode = nodes.find((n) => n.type === 'ai_generate_text');
      if (txtNode) {
        txtNode.config.userPrompt = sanitizeProseNoCaps(
          `Напиши структурированный пост по теме {{topic}}. Учти пожелание: ${taskText}`
        );
        highlights.push('Обновлены инструкции генерации текста поста по вашему запросу');
      }
    }

    return {
      assistantSummary: `Иирка аккуратно обновила сценарий «${existingScenario.name}» по вашей задаче и перестроила связи между блоками.`,
      highlights,
      scenario: {
        ...existingScenario,
        category,
        messageFormat: fmt,
        targetChannels: channels,
        nodes,
        edges: []
      }
    };
  }

  const partsMatch = lower.match(/(\d+)\s*част/);
  const partsCount = partsMatch ? Math.min(10, Math.max(2, Number(partsMatch[1]))) : 3;
  const useHistory30 = /истори\w*|30\s*дн|архив/i.test(lower);
  const needButtons = /кнопк/i.test(lower);
  const needSignature = /подпис|хэштег|хештег/i.test(lower);
  const needFilter = /фильтр|услови|проверк/i.test(lower);
  const needNotify = /уведомлен|отчет/i.test(lower);
  const needSlideshow = /слайдер|карусел/i.test(lower);
  const needCollage = /коллаж/i.test(lower);
  const skipImages = /без\s+картин|без\s+фото|только\s+текст/i.test(lower);
  const skipV2Beauty = /без\s+(?:доп\.?\s*)?(?:красивого\s+)?оформлен|без\s+верстк|простой\s+текст|один\s+шаг/i.test(lower);

  const isRssTrigger = /\brss\b|рсс|лент\w*\s+новост|фид|https?:\/\//i.test(lower);
  const isParserTrigger = !isRssTrigger && /парсер|вебхук|из\s+телеграм\s+канала|перехват\w*\s+пост/i.test(lower);
  const wantRewrite = /рерайт|пересказ|уникализ/i.test(lower) || isRssTrigger || isParserTrigger;
  const extractedFeedUrl = taskText.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  const extractedSourceCh = taskText.match(/@[a-zA-Z0-9_]{4,}/)?.[0];

  const starterNode: Partial<WorkflowNode> = isRssTrigger
    ? {
        type: 'trigger_rss_feed',
        title: 'Внешняя Rss-лента (триггер)',
        config: {
          rssUrls: [extractedFeedUrl || 'https://lenta.ru/rss/news/russia'],
          rssTriggerMode: 'on_update',
          rssCheckIntervalMinutes: 5,
          rssCronDays: [1, 2, 3, 4, 5, 6, 7],
          rssCronTimes: [timeStr],
          rssItemsCount: 1,
          rssDigestCombine: false,
          rssDedupScope: 'per_scenario',
          rssMaxAgeHours: 72,
          rssReuploadMedia: true,
          rssFields: {
            title: true,
            description: true,
            pubDate: false,
            link: false,
            media: true,
            authorCategory: false
          }
        }
      }
    : isParserTrigger
    ? {
        type: 'trigger_telegram_webhook',
        title: 'Парсер Telegram-канала (вебхук)',
        config: {
          sourceParserChannel: extractedSourceCh && !channels.includes(extractedSourceCh) ? extractedSourceCh : '',
          sourceParserChannels:
            extractedSourceCh && !channels.includes(extractedSourceCh) ? [extractedSourceCh] : [],
          parserMode: 'channel_post',
          saveParsedToPosts: true,
          filterMinLength: 0
        }
      }
    : isManual
    ? { type: 'trigger_manual', title: 'Ручной запуск', config: {} }
    : {
        type: 'trigger_schedule',
        title: 'Запуск по расписанию',
        config: {
          cronInterval: isWeekdays ? 'weekly' : 'daily',
          cronTime: timeStr,
          cronDays: isWeekdays ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6, 7]
        }
      };

  const createdNodes: Partial<WorkflowNode>[] = [
    starterNode,
    ...(wantRewrite
      ? [
          {
            type: 'ai_rewrite' as const,
            title: 'Рерайт и уникализация',
            config: {
              rewriteInstructions:
                'Сделай живой авторский рерайт полного исходного текста поста без потери смысла, фактов и структуры.',
              useScenarioStyle: true,
              rewriteStyleId: 'expert',
              rewriteStyleTitle: '🧠 Экспертный и аналитический',
              messageFormat: fmt,
              handoffMode: 'full' as const
            }
          }
        ]
      : [
          useHistory30
            ? {
                type: 'ai_generate_topic' as const,
                title: 'Тема с анализом истории (30 дней)',
                config: { topicCategory: category, historyDaysLimit: 30, excludeHistory: true }
              }
            : {
                type: 'ai_generate_topic_fast' as const,
                title: 'Быстрая тема / идея',
                config: { topicCategory: category, topicAngle: 'guide' }
              },
          {
            type: 'ai_generate_text' as const,
            title: 'Генератор текста поста',
            config: {
              postStyleId: 'expert',
              postStyle: '🧠 Экспертный и аналитический',
              styleDesc: 'Живой и полезный авторский стиль',
              messageFormat: fmt,
              minChars: fmt === 'rich' ? 2500 : 800,
              maxChars: fmt === 'rich' ? 7500 : 2500,
              userPrompt: sanitizeProseNoCaps(
                `Напиши ценный структурированный материал по теме {{topic}}. Учти задачу: ${taskText.slice(0, 260)}`
              ),
              richIncludeHeadings: true,
              richIncludeLists: true,
              ...(fmt === 'v2'
                ? skipV2Beauty
                  ? {
                      v2BeautyEnabled: false,
                      includeTopicHeading: true,
                      v2LayoutPreset: 'none'
                    }
                  : {
                      v2BeautyEnabled: true,
                      includeTopicHeading: true,
                      headingDecor: 'sparkle',
                      topicHeadingTemplate: '{{topic}}',
                      v2LayoutPreset: 'magazine_v2',
                      v2UseBoldAccents: true,
                      v2UseItalicLead: true,
                      v2UseMonospace: true,
                      v2UseBlockquote: true,
                      v2UseSpoiler: false,
                      v2UseEmojiBullets: true
                    }
                : {})
            }
          }
        ])
  ];

  if (fmt === 'rich') {
    createdNodes.push({
      type: 'rich_split_parts',
      title: `Разделение Rich на ${partsCount} ч.`,
      config: { partsCount, splitMode: 'ai_semantic', keepPartHeadings: true, handoffMode: 'parts_stream' }
    });
    if (!skipImages) {
      createdNodes.push({
        type: 'ai_generate_image_prompt',
        title: 'Промпты иллюстраций к частям',
        config: {
          promptSourceMode: 'each_rich_part',
          handoffMode: 'parts_stream',
          promptVisualStyle: 'Современная редакционная иллюстрация, мягкий объемный свет'
        }
      });
      if (needSlideshow) {
        createdNodes.push({
          type: 'rich_part_slideshow',
          title: 'Слайдер к частям Rich',
          config: { applyToParts: 'selected', selectedPartNumbers: [1], slidesPerPart: 3, functionMode: defaultFnMode, aspectRatio: defaultAspect }
        });
      } else if (needCollage) {
        createdNodes.push({
          type: 'rich_part_collage',
          title: 'Коллаж к частям Rich',
          config: { applyToParts: 'selected', selectedPartNumbers: [1], slidesPerPart: 3, functionMode: defaultFnMode, aspectRatio: defaultAspect }
        });
      } else {
        createdNodes.push({
          type: 'rich_part_image',
          title: 'Картинка к частям Rich',
          config: { applyToParts: 'all', partVisualPosition: 'after_heading', functionMode: defaultFnMode, aspectRatio: defaultAspect }
        });
      }
    }
    createdNodes.push({
      type: 'rich_assemble_post',
      title: 'Сборка частей в единый Rich-пост',
      config: { includeMainTitle: true, partSeparator: 'line' }
    });
  } else if (!skipImages) {
    createdNodes.push(
      {
        type: 'ai_generate_image_prompt',
        title: 'Генератор промпта картинки',
        config: {
          promptSourceMode: 'previous_step',
          handoffMode: 'summary',
          promptVisualStyle: 'Современная редакционная иллюстрация, мягкий свет'
        }
      },
      {
        type: 'ai_generate_image',
        title: 'Генерация картинки',
        config: {
          functionMode: defaultFnMode,
          ...(defaultFnMode === 'func_829'
            ? { ai_model: 'nano-banana-3', resolution: '1K', background: 'opaque', censorshipFallbackMode: 'stop_free' as const }
            : defaultFnMode === 'func_818'
            ? { ai_model: 'muse-image' }
            : {}),
          promptMode: 'auto_context',
          imageCount: 1,
          mediaType: 'photo',
          aspectRatio: defaultAspect
        }
      }
    );
  }

  if (fmt === 'rich') {
    createdNodes.push({
      type: 'format_beauty_post',
      title: 'Красивое оформление поста',
      config: {
        formattingEngine: 'ai_stylist',
        includeTopicHeading: true,
        headingDecor: 'sparkle',
        topicHeadingTemplate: '{{topic}}',
        postStyleId: 'expert',
        postStyle: '🧠 Экспертный и аналитический',
        richLayoutPreset: 'editorial_longread'
      }
    });
  }

  if (needSignature) {
    createdNodes.push({
      type: 'format_signature',
      title: 'Шаблон и подпись',
      config: { signature: `Подписывайтесь на ${channels[0] || '@IIrkiBot'}` }
    });
  }

  if (needButtons && !isV2AlbumScenario(createdNodes as WorkflowNode[], fmt)) {
    createdNodes.push({
      type: 'format_inline_buttons',
      title: 'Инлайн-кнопки',
      config: {
        buttonsMode: 'ai_from_post',
        aiButtonsCount: 2,
        aiButtonsPerRow: 1,
        defaultButtonUrl: 'https://t.me/IIrkiBot'
      }
    });
  }

  if (needFilter) {
    createdNodes.push({
      type: 'logic_filter',
      title: 'Условие (если / иначе)',
      config: {
        conditionLogic: 'all',
        conditionRules: [{ id: 'rule_1', field: 'has_text', value: 'true' }]
      }
    });
  }

  createdNodes.push({
    type: 'publish_post',
    title: 'Публикация (черновик и Telegram)',
    config: {
      channels,
      channelId: channels[0] || '@SAV_AI',
      publishTimingMode: isDraftOnly ? 'draft_only' : isImmediate ? 'immediate' : 'delay_after_start',
      delayHours: parsedDelayHours,
      publishDelayHours: parsedDelayHours,
      delayMinutesAfterStart: parsedDelayMinutes,
      publishDelayMinutes: parsedDelayMinutes
    }
  });

  if (needNotify) {
    createdNodes.push({
      type: 'notify_author',
      title: 'Уведомление автору',
      config: {}
    });
  }

  return {
    assistantSummary: `Иирка создала новый сценарий формата ${fmt === 'rich' ? 'Rich' : 'v2'} для рубрики «${category}» и настроила все шаги цепочки.`,
    highlights: [
      `Формат конструктора: ${fmt === 'rich' ? 'Rich (статьи по частям)' : 'v2 (посты и медиа)'}`,
      isRssTrigger
        ? 'Источник: внешняя Rss-лента (полный текст и рерайт)'
        : isParserTrigger
        ? 'Источник: парсер Telegram-канала (@iismmAI)'
        : isManual
        ? 'Запуск по кнопке вручную'
        : `Расписание запуска: в ${timeStr}`,
      `Целевые каналы: ${channels.join(', ')}`
    ],
    scenario: {
      name: `Сценарий: ${category}`,
      description: sanitizeProseNoCaps(taskText.slice(0, 180)),
      category,
      messageFormat: fmt,
      targetChannels: channels,
      nodes: createdNodes as WorkflowNode[]
    }
  };
}
