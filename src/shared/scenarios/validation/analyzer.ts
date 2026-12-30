import { Scenario, WorkflowEdge, WorkflowNode } from '../../../types';
import { isScenarioTriggerNodeType } from '../scenarioGraphLayoutRepair';
import { WorkflowAuditIssue, WorkflowAuditReport } from './types';

function resolveFormat(scen?: Scenario | null): 'v2' | 'rich' {
  if (!scen) return 'v2';
  const raw = String(scen.messageFormat || '').toLowerCase();
  if (raw === 'rich') return 'rich';
  if (raw === 'v2') return 'v2';
  const rssNode = (scen.nodes || []).find((n) => n.type === 'trigger_rss_feed' && n.enabled !== false);
  const rssOut = String(rssNode?.config?.rssOutputFormat || 'auto').toLowerCase();
  if (rssOut === 'rich') return 'rich';
  if (rssOut === 'v2') return 'v2';
  const hasRichBlock = (scen.nodes || []).some(
    (n) =>
      n.enabled !== false &&
      (n.type === 'rich_split_parts' ||
        n.type === 'rich_part_image' ||
        n.type === 'rich_part_slideshow' ||
        n.type === 'rich_part_collage' ||
        n.type === 'rich_assemble_post' ||
        n.type === 'format_beauty_post')
  );
  return hasRichBlock ? 'rich' : 'v2';
}

function isImageGenType(type: string): boolean {
  return (
    type === 'ai_generate_image' ||
    type === 'ai_generate_image_with_text' ||
    type === 'ai_generate_image_free' ||
    type === 'ai_generate_image_no_text'
  );
}

function isRichVisualPartType(type: string): boolean {
  return (
    type === 'rich_part_image' ||
    type === 'rich_part_slideshow' ||
    type === 'rich_part_collage'
  );
}

function isV2AlbumGraph(nodes: WorkflowNode[], format: 'v2' | 'rich'): boolean {
  if (format !== 'v2') return false;
  const v2Media = nodes.find((n) => n.type === 'v2_media_attachment');
  if (v2Media?.config?.v2AttachmentKind === 'album') return true;
  const imgNodes = nodes.filter((n) => isImageGenType(n.type));
  const totalImgs = imgNodes.reduce(
    (sum, n) => sum + Math.max(1, Number(n.config?.imageCount || 1)),
    0
  );
  return totalImgs > 1 || imgNodes.some((n) => n.config?.mediaType === 'album');
}

function extractParserChannels(config?: Record<string, any>): string[] {
  if (!config) return [];
  const rawList: string[] = [];
  if (Array.isArray(config.sourceParserChannels)) {
    config.sourceParserChannels.forEach((c) => rawList.push(String(c || '').trim()));
  }
  if (config.sourceParserChannel) {
    rawList.push(String(config.sourceParserChannel || '').trim());
  }
  return Array.from(new Set(rawList.filter((c) => c && c !== '*')));
}

function hasCycle(nodes: WorkflowNode[], edges: WorkflowEdge[]): boolean {
  const adj = new Map<string, string[]>();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    if (adj.has(e.sourceNodeId) && adj.has(e.targetNodeId)) {
      adj.get(e.sourceNodeId)!.push(e.targetNodeId);
    }
  });
  const state = new Map<string, number>();
  const dfs = (id: string): boolean => {
    state.set(id, 1);
    for (const nxt of adj.get(id) || []) {
      const st = state.get(nxt) || 0;
      if (st === 1) return true;
      if (st === 0 && dfs(nxt)) return true;
    }
    state.set(id, 2);
    return false;
  };
  for (const n of nodes) {
    if ((state.get(n.id) || 0) === 0 && dfs(n.id)) return true;
  }
  return false;
}

export function analyzeScenarioWorkflow(scen?: Scenario | null): WorkflowAuditReport {
  const format = resolveFormat(scen);
  if (!scen || !Array.isArray(scen.nodes) || scen.nodes.length === 0) {
    return {
      status: 'errors',
      format,
      whatWillHappenSummary: ['В сценарии пока нет блоков — добавьте стартовый триггер и публикацию.'],
      sequentialGuide: ['Триггер → Контент → Публикация.'],
      parallelGuide: ['Параллельные ветки доступны после добавления 2+ шагов.'],
      issues: [
        {
          id: 'empty_nodes',
          severity: 'error',
          code: 'empty_nodes',
          title: 'Пустая цепочка блоков',
          whatWillHappen: 'Сценарий не выполнит ни одного действия при запуске.',
          howToFix: 'Добавьте стартовый триггер, генерацию или рерайт и блок публикации.',
          autoFixable: true
        }
      ],
      autoFixCount: 1
    };
  }

  const nodes = scen.nodes.filter((n) => n.enabled !== false);
  const edges = (scen.edges || []).filter(
    (e) =>
      nodes.some((n) => n.id === e.sourceNodeId) &&
      nodes.some((n) => n.id === e.targetNodeId) &&
      e.sourceNodeId !== e.targetNodeId
  );
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const inEdges = new Map<string, WorkflowEdge[]>();
  const outEdges = new Map<string, WorkflowEdge[]>();
  nodes.forEach((n) => {
    inEdges.set(n.id, []);
    outEdges.set(n.id, []);
  });
  edges.forEach((e) => {
    outEdges.get(e.sourceNodeId)?.push(e);
    inEdges.get(e.targetNodeId)?.push(e);
  });

  const issues: WorkflowAuditIssue[] = [];
  const pushIssue = (issue: WorkflowAuditIssue) => {
    if (!issues.some((i) => i.code === issue.code)) issues.push(issue);
  };

  // 1. Trigger & End validation
  const triggers = nodes.filter((n) => isScenarioTriggerNodeType(n.type));
  if (triggers.length === 0) {
    pushIssue({
      id: 'missing_trigger',
      severity: 'warning',
      code: 'missing_trigger',
      title: 'Нет стартового блока-триггера',
      whatWillHappen: 'Неясно, как должен запускаться сценарий — вручную или по расписанию.',
      howToFix: 'Добавьте в начало блок запуска (расписание, Rss, парсер или ручной запуск).',
      executionModeHint: 'sequential',
      autoFixable: true
    });
  } else {
    triggers.forEach((tr) => {
      if ((inEdges.get(tr.id)?.length || 0) > 0) {
        pushIssue({
          id: `trigger_incoming_${tr.id}`,
          severity: 'error',
          code: 'trigger_has_incoming',
          title: `Триггер «${tr.title}» стоит не в начале ветки`,
          whatWillHappen: 'Стартовый триггер получает входящую связь и может нарушить порядок запуска.',
          howToFix: 'Переставьте триггер самым первым блоком в цепочке без входящих связей.',
          executionModeHint: 'sequential',
          autoFixable: true,
          affectedNodeIds: [tr.id]
        });
      }
      if (tr.type === 'trigger_telegram_webhook') {
        const chs = extractParserChannels(tr.config);
        if (chs.length === 0) {
          pushIssue({
            id: `webhook_channels_${tr.id}`,
            severity: 'error',
            code: 'webhook_no_channels',
            title: `В блоке «${tr.title}» не указаны каналы-источники`,
            whatWillHappen: 'Вебхук-парсер не сможет принимать посты из чужих каналов.',
            howToFix: 'Откройте настройки блока парсера и укажите @username или Id канала.',
            autoFixable: false,
            affectedNodeIds: [tr.id]
          });
        }
      }
      if (tr.type === 'trigger_rss_feed') {
        const urls = Array.isArray(tr.config?.rssUrls)
          ? tr.config.rssUrls.filter((u: any) => /^https?:\/\//i.test(String(u || '').trim()))
          : [];
        if (urls.length === 0) {
          pushIssue({
            id: `rss_urls_${tr.id}`,
            severity: 'error',
            code: 'rss_no_urls',
            title: `В блоке «${tr.title}» нет ни одной Rss-ссылки`,
            whatWillHappen: 'Поллер не сможет загрузить новости — запуск завершится с пустым фидом.',
            howToFix: 'Добавьте хотя бы одну ссылку https:// в настройках Rss-триггера.',
            autoFixable: false,
            affectedNodeIds: [tr.id]
          });
        }
      }
    });
  }

  const pubNodes = nodes.filter(
    (n) =>
      n.type === 'publish_post' ||
      n.type === 'publish_telegram' ||
      n.type === 'save_draft' ||
      n.type === 'action_publish_vk'
  );
  if (pubNodes.length === 0) {
    pushIssue({
      id: 'missing_publish',
      severity: 'error',
      code: 'missing_publish',
      title: 'Отсутствует блок публикации или сохранения',
      whatWillHappen: 'Сгенерированный пост никуда не сохранится и не отправится в Telegram.',
      howToFix: 'Добавьте в конец цепочки блок «Публикация (черновик и Telegram)».',
      executionModeHint: 'sequential',
      autoFixable: true
    });
  } else {
    pubNodes.forEach((pub) => {
      const outs = (outEdges.get(pub.id) || [])
        .map((e) => nodeById.get(e.targetNodeId))
        .filter((t) => t && t.type !== 'notify_author');
      if (outs.length > 0) {
        pushIssue({
          id: `pub_not_last_${pub.id}`,
          severity: 'error',
          code: 'publish_before_processing',
          title: `После блока «${pub.title}» стоят шаги обработки`,
          whatWillHappen: 'Пост уйдёт в Telegram раньше, чем выполнятся следующие за ним блоки.',
          howToFix: 'Перенесите блок публикации в конец цепочки (после текстов, картинок и оформления).',
          executionModeHint: 'sequential',
          autoFixable: true,
          affectedNodeIds: [pub.id]
        });
      }
    });
  }

  // 2. Connectivity & Cycles
  if (nodes.length > 1 && edges.length === 0) {
    pushIssue({
      id: 'no_edges',
      severity: 'error',
      code: 'no_edges',
      title: 'Блоки цепочки не соединены связями',
      whatWillHappen: 'Шаги не передадут данные друг другу и карточки могут отображаться разрозненно.',
      howToFix: 'Соедините блоки стрелками от триггера к публикации.',
      executionModeHint: 'sequential',
      autoFixable: true
    });
  } else if (nodes.length > 1) {
    const orphans = nodes.filter(
      (n) => !isScenarioTriggerNodeType(n.type) && (inEdges.get(n.id)?.length || 0) === 0
    );
    if (orphans.length > 0) {
      pushIssue({
        id: 'orphan_nodes',
        severity: 'error',
        code: 'orphan_nodes',
        title: `Есть неподключённые блоки (${orphans.length} шт.)`,
        whatWillHappen: `Блоки «${orphans.map((o) => o.title).join('», «')}» висят отдельно и не получат данные от предыдущих шагов.`,
        howToFix: 'Подключите входящую связь к каждому свободному блоку.',
        autoFixable: true,
        affectedNodeIds: orphans.map((o) => o.id)
      });
    }
    const deadEnds = nodes.filter(
      (n) =>
        n.type !== 'publish_post' &&
        n.type !== 'publish_telegram' &&
        n.type !== 'save_draft' &&
        n.type !== 'action_publish_vk' &&
        n.type !== 'notify_author' &&
        pubNodes.length > 0 &&
        (outEdges.get(n.id)?.length || 0) === 0
    );
    if (deadEnds.length > 0) {
      pushIssue({
        id: 'dead_end_nodes',
        severity: 'warning',
        code: 'dead_end_nodes',
        title: `Ветка обрывается до публикации (${deadEnds.map((d) => d.title).join(', ')})`,
        whatWillHappen: 'Результат этих блоков может не дойти до блока публикации.',
        howToFix: 'Протяните связь от тупикового блока к следующему шагу или к публикации.',
        autoFixable: true,
        affectedNodeIds: deadEnds.map((d) => d.id)
      });
    }
  }

  if (hasCycle(nodes, edges)) {
    pushIssue({
      id: 'graph_cycle',
      severity: 'error',
      code: 'graph_cycle',
      title: 'В схеме есть циклическая связь',
      whatWillHappen: 'Цепочка зациклится и порядок выполнения шагов станет непредсказуемым.',
      howToFix: 'Удалите обратную стрелку — граф сценария должен идти от триггера к публикации.',
      autoFixable: true
    });
  }

  // Self-loop guard: trigger_telegram_webhook watching the exact same channel that publish_post writes to
  const normCh = (raw: unknown) =>
    String(raw || '').trim().toLowerCase().replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '');
  const trigChSet = new Set<string>();
  nodes
    .filter((n) => n.type === 'trigger_telegram_webhook' && n.enabled !== false)
    .forEach((tr) => {
      const list = [
        ...(Array.isArray(tr.config?.sourceParserChannels) ? tr.config.sourceParserChannels : []),
        tr.config?.sourceParserChannel
      ];
      list.map(normCh).filter(Boolean).forEach((c) => trigChSet.add(c));
    });
  if (trigChSet.size > 0) {
    nodes
      .filter((n) => (n.type === 'publish_post' || n.type === 'publish_telegram') && n.enabled !== false)
      .forEach((pub) => {
        const outs = [
          ...(Array.isArray(pub.config?.channels) ? pub.config.channels : []),
          pub.config?.channelId
        ]
          .map(normCh)
          .filter(Boolean);
        const overlapping = Array.from(new Set(outs.filter((c) => trigChSet.has(c))));
        if (overlapping.length > 0) {
          pushIssue({
            id: `self_loop_tg_${pub.id}`,
            severity: 'error',
            code: 'tg_self_loop',
            title: `Риск зацикливания в канале @${overlapping[0]}`,
            whatWillHappen:
              'Сценарий слушает тот же Telegram-канал, в который публикует — каждый пост может повторно запускать сценарий.',
            howToFix:
              'Укажите другой канал для публикации или используйте отдельный блок «Публикация во ВКонтакте».',
            autoFixable: false,
            affectedNodeIds: [pub.id]
          });
        }
      });
  }

  nodes
    .filter((n) => n.type === 'logic_filter')
    .forEach((lf) => {
      const outs = outEdges.get(lf.id) || [];
      if (outs.length === 0) {
        pushIssue({
          id: `filter_empty_${lf.id}`,
          severity: 'warning',
          code: 'logic_filter_no_branches',
          title: `У условия «${lf.title}» не подключены ветки «Да» и «Нет»`,
          whatWillHappen: 'После проверки условия сценарий сразу оборвётся.',
          howToFix: 'Подключите выход «Да» (и при желании «Нет») к следующим блокам.',
          executionModeHint: 'parallel',
          autoFixable: false,
          affectedNodeIds: [lf.id]
        });
      }
    });

  // 3. Rich Visual & Block Assembly Validation (Critical for RSS + Rich + Images)
  const rawImageNodes = nodes.filter((n) => isImageGenType(n.type));
  const splitNode = nodes.find((n) => n.type === 'rich_split_parts');
  const partVisualNodes = nodes.filter((n) => isRichVisualPartType(n.type));
  const assembleNode = nodes.find((n) => n.type === 'rich_assemble_post');
  const beautyNode = nodes.find((n) => n.type === 'format_beauty_post');
  const textOrRewriteNode = nodes.find(
    (n) => n.type === 'ai_rewrite' || n.type === 'ai_generate_text'
  );
  const rssTrigger = nodes.find((n) => n.type === 'trigger_rss_feed');

  if (format === 'rich') {
    if (rawImageNodes.length > 0 && (!splitNode || !assembleNode)) {
      pushIssue({
        id: 'rich_raw_images_without_parts',
        severity: 'error',
        code: 'rich_raw_images_without_parts',
        title: 'Картинки в Rich добавлены без разбивки и сборки по главам',
        whatWillHappen:
          'Обычные блоки «Генерация картинки» после текста не делят статью на главы и не собирают их в оформленные Rich-блоки. Сгенерированные фото могут вставиться в конец или смешаться со старой обложкой из Rss.',
        howToFix:
          'Замените обычные блоки картинок на последовательную связку: «Разделение Rich по смыслу» → «Картинка к части Rich» → «Сборка частей в единый Rich-пост» → «Красивое оформление Rich».',
        executionModeHint: 'sequential',
        autoFixable: true,
        affectedNodeIds: rawImageNodes.map((n) => n.id)
      });
    }

    if (splitNode && !assembleNode) {
      pushIssue({
        id: 'rich_split_without_assemble',
        severity: 'error',
        code: 'rich_split_without_assemble',
        title: 'Есть «Разделение Rich по смыслу», но нет «Сборка частей в единый Rich-пост»',
        whatWillHappen:
          'Статья разобьётся на главы, но итоговый единый Markdown-пост с иллюстрациями перед оформлением и публикацией собран не будет.',
        howToFix:
          'Добавьте блок «Сборка частей в единый Rich-пост» сразу после генерации картинок к частям.',
        executionModeHint: 'sequential',
        autoFixable: true,
        affectedNodeIds: [splitNode.id]
      });
    }

    if (partVisualNodes.length > 0 && (!splitNode || !assembleNode)) {
      pushIssue({
        id: 'rich_part_visual_missing_frame',
        severity: 'error',
        code: 'rich_part_visual_missing_frame',
        title: 'Блок «Визуал к части Rich» используется без разбивки или сборки',
        whatWillHappen:
          'Визуалу к частям нужны главы от «Разделение Rich по смыслу» и финальная склейка через «Сборка частей в единый Rich-пост».',
        howToFix:
          'Выстройте последовательно: текст/рерайт → «Разделение Rich по смыслу» → «Картинка/слайдер/коллаж к части Rich» → «Сборка частей в единый Rich-пост».',
        executionModeHint: 'sequential',
        autoFixable: true,
        affectedNodeIds: partVisualNodes.map((n) => n.id)
      });
    }

    if (assembleNode && rawImageNodes.length > 0 && partVisualNodes.length === 0) {
      const idxAsm = nodes.findIndex((n) => n.id === assembleNode.id);
      const imgAfterAsm = rawImageNodes.some(
        (img) => nodes.findIndex((n) => n.id === img.id) > idxAsm
      );
      if (imgAfterAsm) {
        pushIssue({
          id: 'rich_img_after_assemble',
          severity: 'error',
          code: 'rich_img_after_assemble',
          title: 'Генерация картинки стоит после «Сборка частей в единый Rich-пост»',
          whatWillHappen:
            'Сборка произойдёт до появления иллюстраций — картинки не попадут внутрь глав.',
          howToFix: 'Перенесите иллюстрации между разбивкой на части и сборкой поста.',
          executionModeHint: 'sequential',
          autoFixable: true,
          affectedNodeIds: [assembleNode.id, ...rawImageNodes.map((n) => n.id)]
        });
      }
    }

    if ((textOrRewriteNode || assembleNode) && !beautyNode) {
      pushIssue({
        id: 'rich_missing_beauty',
        severity: 'warning',
        code: 'rich_missing_beauty',
        title: 'В Rich-сценарии нет блока «Красивое оформление Rich»',
        whatWillHappen:
          'Текст выйдет в базовом виде без редакционного заголовка, акцентных врезок и аккуратного макета Rich.',
        howToFix:
          'Добавьте «Красивое оформление Rich» последовательно перед блоком «Публикация» (при наличии сборки — строго после «Сборка частей в единый Rich-пост»).',
        executionModeHint: 'sequential',
        autoFixable: true
      });
    }

    if (beautyNode && assembleNode) {
      const idxBeauty = nodes.findIndex((n) => n.id === beautyNode.id);
      const idxAssemble = nodes.findIndex((n) => n.id === assembleNode.id);
      if (idxBeauty < idxAssemble) {
        pushIssue({
          id: 'rich_beauty_before_assemble',
          severity: 'warning',
          code: 'rich_beauty_before_assemble',
          title: '«Красивое оформление Rich» стоит раньше «Сборка частей в единый Rich-пост»',
          whatWillHappen:
            'Оформление потеряется или перезапишется при последующей склейке частей.',
          howToFix: 'Поставьте «Красивое оформление Rich» после «Сборка частей в единый Rich-пост».',
          executionModeHint: 'sequential',
          autoFixable: true,
          affectedNodeIds: [beautyNode.id, assembleNode.id]
        });
      }
    }
  } else {
    // v2 format checks
    if (beautyNode) {
      pushIssue({
        id: 'v2_has_beauty_block',
        severity: 'warning',
        code: 'v2_has_beauty_block',
        title: 'В формате v2 добавлен лишний блок «Красивое оформление Rich»',
        whatWillHappen: 'Этот блок работает только для Rich-статей; в v2 оформление задаётся внутри «Генерация текста».',
        howToFix: 'Удалите блок «Красивое оформление Rich» и включите Html-оформление в генераторе текста.',
        autoFixable: true,
        affectedNodeIds: [beautyNode.id]
      });
    }
    if (splitNode || assembleNode || partVisualNodes.length > 0) {
      pushIssue({
        id: 'v2_has_rich_blocks',
        severity: 'error',
        code: 'v2_has_rich_blocks',
        title: 'В сценарии формата v2 используются блоки Rich-конструктора',
        whatWillHappen: 'В формате v2 Telegram нельзя разбивать один пост на главы со встроенными картинками.',
        howToFix: 'Переключите формат сценария на Rich или замените Rich-блоки на обычный «Генерация картинки».',
        autoFixable: true
      });
    }
    const inlineBtns = nodes.find((n) => n.type === 'format_inline_buttons');
    const v2Media = nodes.find((n) => n.type === 'v2_media_attachment');
    if (inlineBtns && (isV2AlbumGraph(nodes, 'v2') || v2Media?.config?.v2AttachmentKind === 'video_note')) {
      pushIssue({
        id: 'v2_album_inline_buttons',
        severity: 'warning',
        code: 'v2_album_inline_buttons',
        title: 'Инлайн-кнопки в v2 несовместимы с альбомом или видео-кружком',
        whatWillHappen: 'Telegram Bot Api запрещает прикреплять кнопки к альбому (2+ фото), поэтому кнопки будут отброшены.',
        howToFix: 'Удалите блок инлайн-кнопок или оставьте в посте 1 медиафайл.',
        autoFixable: true,
        affectedNodeIds: [inlineBtns.id]
      });
    }
    if (
      (rawImageNodes.length > 0 || Boolean(v2Media)) &&
      nodes.some((n) => n.type === 'ai_generate_text' && Number(n.config?.maxChars || 0) > 1024)
    ) {
      pushIssue({
        id: 'v2_caption_over_1024',
        severity: 'warning',
        code: 'v2_caption_over_1024',
        title: 'Лимит текста в v2 с медиа превышает 1024 символа',
        whatWillHappen: 'Подпись к фото или альбому в Telegram обрежется на 1024 символах.',
        howToFix: 'Снизьте максимальную длину текста в блоке «Генерация текста» до 900 символов.',
        autoFixable: true
      });
    }
  }

  // 4. Signature & Schedule timing checks
  const sigNode = nodes.find((n) => n.type === 'format_signature');
  if (sigNode && pubNodes.length > 0) {
    const sigIdx = nodes.findIndex((n) => n.id === sigNode.id);
    const minPubIdx = Math.min(...pubNodes.map((p) => nodes.findIndex((n) => n.id === p.id)));
    if (sigIdx > minPubIdx) {
      pushIssue({
        id: 'sig_after_publish',
        severity: 'error',
        code: 'sig_after_publish',
        title: 'Блок подписи стоит после «Публикация»',
        whatWillHappen: 'Пост уйдёт в канал без подписи и ссылок.',
        howToFix: 'Переместите блок «Подпись и призыв» строго перед публикацией.',
        executionModeHint: 'sequential',
        autoFixable: true,
        affectedNodeIds: [sigNode.id]
      });
    }
  }

  const schedTrig = nodes.find((n) => n.type === 'trigger_schedule');
  if (schedTrig) {
    const startStr = schedTrig.config?.cronTime || '10:00';
    const [sh, sm] = String(startStr).split(':').map((v) => parseInt(v, 10) || 0);
    const startMins = sh * 60 + sm;
    pubNodes.forEach((pub) => {
      if (pub.config?.publishTimingMode === 'same_day_time') {
        const pubStr = pub.config?.publishTimeOfDay || '14:00';
        const [ph, pm] = String(pubStr).split(':').map((v) => parseInt(v, 10) || 0);
        if (ph * 60 + pm < startMins) {
          pushIssue({
            id: `same_day_time_${pub.id}`,
            severity: 'warning',
            code: 'publish_time_earlier_than_start',
            title: `Время выхода (${pubStr}) раньше времени запуска (${startStr})`,
            whatWillHappen: 'Так как время уже прошло, пост выйдет через +15 мин. или на следующий день.',
            howToFix: `Укажите время выхода позже ${startStr} или выберите режим очереди канала.`,
            autoFixable: false,
            affectedNodeIds: [pub.id]
          });
        }
      }
    });
  }

  // 5. Parallel vs Sequential diagnostics & guides
  if (rssTrigger && textOrRewriteNode && rawImageNodes.length > 0) {
    const imgFromTriggerDirect = rawImageNodes.some((img) =>
      (inEdges.get(img.id) || []).some((e) => e.sourceNodeId === rssTrigger.id)
    );
    if (imgFromTriggerDirect) {
      pushIssue({
        id: 'parallel_img_skips_rewrite',
        severity: 'warning',
        code: 'parallel_img_skips_rewrite',
        title: 'Генерация картинки идёт параллельно с рерайтом прямо от Rss',
        whatWillHappen:
          'Картинка рисуется по сырому тексту новости, не дожидаясь нового заголовка и смыслов после рерайта.',
        howToFix:
          'Пустите генерацию визуала последовательно после рерайта (и в Rich — через разбивку на части).',
        executionModeHint: 'sequential',
        autoFixable: true
      });
    }
  }

  const parallelBranches = nodes.filter((n) => (outEdges.get(n.id)?.length || 0) > 1);
  const joinNodes = nodes.filter((n) => (inEdges.get(n.id)?.length || 0) > 1);

  const whatWillHappenSummary: string[] = [];
  const startLabel = rssTrigger
    ? `Старт по Rss (${(rssTrigger.config?.rssUrls || []).length || 1} ист., свежесть ${Number(rssTrigger.config?.rssMaxAgeHours ?? 24) || 'любая'} ч.${rssTrigger.config?.rssAiSelectBest ? ', с нейро-отбором лучшей новости за 2 Иирки' : ''})`
    : triggers[0]?.title || 'Ручной старт';
  whatWillHappenSummary.push(startLabel);

  if (textOrRewriteNode) {
    whatWillHappenSummary.push(
      textOrRewriteNode.type === 'ai_rewrite'
        ? `Полный текст переписывается через ИИ под формат ${format === 'rich' ? 'Rich (Markdown-статья)' : 'v2 (Telegram Html)'}`
        : `Генерируется новый пост формата ${format === 'rich' ? 'Rich' : 'v2'}`
    );
  } else {
    whatWillHappenSummary.push('Исходный текст передаётся дальше без переписывания нейросетью');
  }

  if (format === 'rich' && splitNode && (partVisualNodes.length > 0 || assembleNode)) {
    whatWillHappenSummary.push(
      `Текст делится на ${Number(splitNode.config?.partsCount || 3)} смысловых частей, иллюстрации встраиваются в главы и собираются в единый Rich-пост${beautyNode ? ' с красивым оформлением' : ''}`
    );
  } else if (rawImageNodes.length > 0) {
    whatWillHappenSummary.push(
      `Генерируются новые иллюстрации (${rawImageNodes.length} бл.), заменяя устаревшую обложку источника`
    );
  } else if (rssTrigger) {
    whatWillHappenSummary.push('Если в новости Rss есть своё фото — оно используется как обложка');
  }

  if (pubNodes.length > 0) {
    const chs = Array.isArray(scen.targetChannels) && scen.targetChannels.length > 0
      ? scen.targetChannels.join(', ')
      : 'черновик / канал';
    whatWillHappenSummary.push(`Итог отправляется через блок публикации (${chs})`);
  }

  const sequentialGuide: string[] = [
    'Последовательно обязательно: Триггер → Рерайт или генерация текста (чтобы следующий шаг получил готовый текст).',
    format === 'rich'
      ? 'Последовательно в Rich: Текст/Рерайт → Разделение Rich по смыслу → Визуал к частям Rich → Сборка частей в единый Rich-пост → Красивое оформление Rich → Публикация.'
      : 'Последовательно в v2: Если есть «Промпт картинки», он ставится строго перед «Генерация картинки»; подпись — перед «Публикация».',
    'Последовательно в конце: Оформление и подпись → Публикация → Уведомление автору.'
  ];

  const parallelGuide: string[] = [];
  if (parallelBranches.length > 0 && joinNodes.length > 0) {
    parallelGuide.push(
      `В текущей схеме настроено параллельное ветвление (${parallelBranches.map((b) => `«${b.title}»`).join(', ')} → сведение в ${joinNodes.map((j) => `«${j.title}»`).join(', ')}).`
    );
  }
  if (format === 'rich') {
    parallelGuide.push(
      'Где можно параллельно в Rich: от «Разделение Rich по смыслу» можно пустить 2–3 ветки «Картинка / Слайдер / Коллаж к части Rich» (для разных номеров глав: часть 1, часть 2) и свести их в «Сборка частей в единый Rich-пост».'
    );
  } else {
    parallelGuide.push(
      'Где можно параллельно в v2: после «Тема дня» или «Триггер» можно параллельно запустить ветку текста и ветку «Промпт картинки → Генерация картинки», сведя обе ветки в «Публикация».'
    );
  }
  parallelGuide.push(
    'Где параллельно нельзя: нельзя ставить «Сборка частей в единый Rich-пост», «Красивое оформление Rich» или «Публикация» параллельно с генерацией — они должны ждать завершения всех веток.'
  );

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarn = issues.some((i) => i.severity === 'warning');
  const autoFixCount = issues.filter((i) => i.autoFixable).length;

  return {
    status: hasError ? 'errors' : hasWarn ? 'warnings' : 'valid',
    format,
    whatWillHappenSummary,
    sequentialGuide,
    parallelGuide,
    issues,
    autoFixCount
  };
}
