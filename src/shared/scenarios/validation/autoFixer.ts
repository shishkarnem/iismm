import { Scenario, WorkflowEdge, WorkflowNode } from '../../../types';
import {
  isScenarioTriggerNodeType,
  layoutScenarioGraphParallelAware
} from '../scenarioGraphLayoutRepair';
import { analyzeScenarioWorkflow } from './analyzer';
import { WorkflowAutoFixResult } from './types';

function isImageGenType(type: string): boolean {
  return (
    type === 'ai_generate_image' ||
    type === 'ai_generate_image_with_text' ||
    type === 'ai_generate_image_free' ||
    type === 'ai_generate_image_no_text'
  );
}

function isRichPartVisualType(type: string): boolean {
  return (
    type === 'rich_part_image' ||
    type === 'rich_part_slideshow' ||
    type === 'rich_part_collage'
  );
}

function resolveAutoFixFormat(scen: Scenario): 'v2' | 'rich' {
  const raw = String(scen.messageFormat || '').toLowerCase();
  if (raw === 'rich') return 'rich';
  if (raw === 'v2') return 'v2';
  const rss = (scen.nodes || []).find((n) => n.type === 'trigger_rss_feed' && n.enabled !== false);
  if (String(rss?.config?.rssOutputFormat || '').toLowerCase() === 'rich') return 'rich';
  const hasRichOnly = (scen.nodes || []).some(
    (n) =>
      n.enabled !== false &&
      (n.type === 'rich_split_parts' ||
        isRichPartVisualType(n.type) ||
        n.type === 'rich_assemble_post' ||
        n.type === 'format_beauty_post')
  );
  return hasRichOnly ? 'rich' : 'v2';
}

function makeUid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function getOrderPriority(node: WorkflowNode): number {
  const t = node.type;
  if (isScenarioTriggerNodeType(t)) return 10;
  if (t === 'ai_generate_topic' || t === 'ai_generate_topic_fast') return 20;
  if (t === 'ai_rewrite' || t === 'ai_generate_text') return 30;
  if (t === 'logic_filter' || t === 'logic_delay') return 35;
  if (t === 'rich_split_parts') return 40;
  if (t === 'ai_generate_image_prompt') return 45;
  if (isRichPartVisualType(t) || isImageGenType(t) || t === 'v2_media_attachment') return 50;
  if (t === 'rich_assemble_post') return 60;
  if (t === 'format_beauty_post') return 70;
  if (t === 'format_signature') return 75;
  if (t === 'format_inline_buttons') return 78;
  if (
    t === 'publish_post' ||
    t === 'publish_telegram' ||
    t === 'save_draft' ||
    t === 'action_publish_vk'
  ) return 90;
  if (t === 'notify_author') return 100;
  return 55;
}

export function applyScenarioAutoFix(scen: Scenario): WorkflowAutoFixResult {
  const appliedFixes: string[] = [];
  const format = resolveAutoFixFormat(scen);
  let nodes: WorkflowNode[] = (scen.nodes || []).map((n) => ({
    ...n,
    config: { ...(n.config || {}) }
  }));
  let edges: WorkflowEdge[] = (scen.edges || []).map((e) => ({ ...e }));

  if (nodes.length === 0) {
    nodes = [
      {
        id: makeUid('node_trig'),
        type: 'trigger_manual',
        title: 'Ручной запуск',
        subtitle: 'Старт вручную',
        x: 320,
        y: 40,
        enabled: true,
        cost: 0,
        config: {}
      },
      {
        id: makeUid('node_text'),
        type: 'ai_generate_text',
        title: 'Генерация текста поста',
        subtitle: format === 'rich' ? 'Rich' : 'v2',
        x: 320,
        y: 225,
        enabled: true,
        cost: 1,
        config: { messageFormat: format, maxChars: format === 'rich' ? 5000 : 900 }
      },
      {
        id: makeUid('node_pub'),
        type: 'publish_post',
        title: 'Публикация (черновик и Telegram)',
        subtitle: 'Публикация',
        x: 320,
        y: 410,
        enabled: true,
        cost: 0,
        config: {
          channels: scen.targetChannels || [],
          channelId: scen.targetChannels?.[0] || '',
          publishTimingMode: 'immediate',
          publishToSocialFeed: true
        }
      }
    ];
    appliedFixes.push('Создана базовая цепочка: триггер → генерация текста → публикация.');
  }

  // Ensure starter trigger exists
  if (!nodes.some((n) => isScenarioTriggerNodeType(n.type) && n.enabled !== false)) {
    nodes.unshift({
      id: makeUid('node_trig'),
      type: 'trigger_manual',
      title: 'Ручной запуск',
      subtitle: 'Стартовый блок',
      x: 320,
      y: 40,
      enabled: true,
      cost: 0,
      config: {}
    });
    appliedFixes.push('Добавлен стартовый блок ручного запуска в начало цепочки.');
  }

  let mustRewireChain = false;

  if (format === 'v2') {
    const beautyCount = nodes.filter((n) => n.type === 'format_beauty_post').length;
    if (beautyCount > 0) {
      nodes = nodes.filter((n) => n.type !== 'format_beauty_post');
      mustRewireChain = true;
      appliedFixes.push('Удалён лишний блок «Красивое оформление Rich» (в v2 оформление настраивается в тексте).');
    }

    const hasRichNodes = nodes.some(
      (n) => n.type === 'rich_split_parts' || n.type === 'rich_assemble_post' || isRichPartVisualType(n.type)
    );
    if (hasRichNodes) {
      const firstRichImg = nodes.find((n) => isRichPartVisualType(n.type));
      nodes = nodes.filter(
        (n) => n.type !== 'rich_split_parts' && n.type !== 'rich_assemble_post' && !isRichPartVisualType(n.type)
      );
      if (firstRichImg && !nodes.some((n) => isImageGenType(n.type))) {
        nodes.push({
          id: makeUid('node_img'),
          type: 'ai_generate_image',
          title: 'Генерация картинки',
          subtitle: 'Фото для v2',
          x: 320,
          y: 0,
          enabled: true,
          cost: 8,
          config: {
            functionMode: firstRichImg.config?.functionMode || 'func_829',
            ai_model:
              (firstRichImg.config?.functionMode || 'func_829') === 'func_829'
                ? 'nano-banana-3'
                : firstRichImg.config?.ai_model,
            resolution: '1K',
            background: firstRichImg.config?.background || 'opaque',
            promptMode: 'auto_context',
            styleHint: firstRichImg.config?.styleHint || '',
            aspectRatio: firstRichImg.config?.aspectRatio || 'auto',
            mediaType: 'photo',
            imageCount: 1,
            messageFormat: 'v2'
          }
        });
      }
      mustRewireChain = true;
      appliedFixes.push('Rich-блоки заменены на совместимую с v2 генерацию изображения.');
    }

    // Clamp v2 captions when media exists
    const hasV2Media =
      nodes.some((n) => isImageGenType(n.type) && n.enabled !== false) ||
      nodes.some((n) => n.type === 'v2_media_attachment' && n.enabled !== false);
    if (hasV2Media) {
      nodes = nodes.map((n) => {
        if (n.type === 'ai_generate_text' && Number(n.config?.maxChars || 0) > 1024) {
          appliedFixes.push('Лимит текста в v2 с медиа снижен до 900 символов (ограничение подписи Telegram).');
          return { ...n, config: { ...n.config, maxChars: 900 } };
        }
        return n;
      });
    }

    const totalImgs = nodes
      .filter((n) => isImageGenType(n.type) && n.enabled !== false)
      .reduce((sum, n) => sum + Math.max(1, Number(n.config?.imageCount || 1)), 0);
    const v2Media = nodes.find((n) => n.type === 'v2_media_attachment' && n.enabled !== false);
    const isAlbum =
      totalImgs > 1 ||
      v2Media?.config?.v2AttachmentKind === 'album' ||
      v2Media?.config?.v2AttachmentKind === 'video_note';
    if (isAlbum && nodes.some((n) => n.type === 'format_inline_buttons')) {
      nodes = nodes.filter((n) => n.type !== 'format_inline_buttons');
      mustRewireChain = true;
      appliedFixes.push('Удалены инлайн-кнопки: Telegram не разрешает кнопки у альбома в v2.');
    }
  } else {
    // Rich format auto-fixes
    const rawImgNodes = nodes.filter((n) => isImageGenType(n.type) && n.enabled !== false);
    const hasSplit = nodes.some((n) => n.type === 'rich_split_parts' && n.enabled !== false);
    const hasPartVisual = nodes.some((n) => isRichPartVisualType(n.type) && n.enabled !== false);
    const hasAssemble = nodes.some((n) => n.type === 'rich_assemble_post' && n.enabled !== false);

    if (rawImgNodes.length > 0 && (!hasSplit || !hasAssemble || !hasPartVisual)) {
      const primaryImg = rawImgNodes[0];
      const totalRequestedSlots = rawImgNodes.reduce(
        (sum, n) => sum + Math.max(1, Number(n.config?.imageCount || 1)),
        0
      );
      const targetPartsCount = Math.min(6, Math.max(2, totalRequestedSlots));
      const fnMode = primaryImg.config?.functionMode || 'func_829';
      const partStyleHint =
        primaryImg.config?.styleHint ||
        'Современная редакционная иллюстрация по смыслу главы, мягкий свет';
      const aspectRatio = primaryImg.config?.aspectRatio || 'auto';

      // Remove standalone raw image nodes and replace with Rich parts workflow
      nodes = nodes.filter((n) => !isImageGenType(n.type));
      mustRewireChain = true;

      if (!nodes.some((n) => n.type === 'rich_split_parts')) {
        nodes.push({
          id: makeUid('node_split'),
          type: 'rich_split_parts',
          title: 'Разделение Rich по смыслу',
          subtitle: `${targetPartsCount} ч. • Нейроразбивка`,
          x: 320,
          y: 0,
          enabled: true,
          cost: 1,
          config: {
            partsCount: targetPartsCount,
            splitMode: 'ai_semantic',
            keepPartHeadings: true,
            handoffMode: 'parts_stream'
          }
        });
      }

      if (!nodes.some((n) => isRichPartVisualType(n.type))) {
        nodes.push({
          id: makeUid('node_part_img'),
          type: 'rich_part_image',
          title: 'Картинка к части Rich',
          subtitle: `Для всех ${targetPartsCount} частей • После заголовка`,
          x: 320,
          y: 0,
          enabled: true,
          cost: Number(primaryImg.cost || 8) * targetPartsCount,
          config: {
            applyToParts: 'all',
            selectedPartNumbers: Array.from({ length: targetPartsCount }, (_, i) => i + 1),
            partVisualPosition: 'after_heading',
            functionMode: fnMode,
            ...(fnMode === 'func_829'
              ? { ai_model: 'nano-banana-3', resolution: '1K', background: primaryImg.config?.background || 'opaque' }
              : {}),
            aspectRatio,
            styleHint: partStyleHint,
            imageStyleId: primaryImg.config?.imageStyleId
          }
        });
      }

      if (!nodes.some((n) => n.type === 'rich_assemble_post')) {
        nodes.push({
          id: makeUid('node_assemble'),
          type: 'rich_assemble_post',
          title: 'Сборка частей в единый Rich-пост',
          subtitle: 'Сборка в Markdown',
          x: 320,
          y: 0,
          enabled: true,
          cost: 0,
          config: {
            includeMainTitle: true,
            partSeparator: 'line',
            appendSignatureInAssemble: false
          }
        });
      }

      appliedFixes.push(
        `Генерация фото переведена на правильную Rich-цепочку из ${targetPartsCount} глав («Разделение Rich по смыслу» → «Картинка к части Rich» → «Сборка частей в единый Rich-пост»), чтобы новые иллюстрации точно встраивались в текст и не смешивались со старой обложкой Rss.`
      );
    } else {
      if (hasSplit && !hasAssemble) {
        nodes.push({
          id: makeUid('node_assemble'),
          type: 'rich_assemble_post',
          title: 'Сборка частей в единый Rich-пост',
          subtitle: 'Сборка в Markdown',
          x: 320,
          y: 0,
          enabled: true,
          cost: 0,
          config: {
            includeMainTitle: true,
            partSeparator: 'line',
            appendSignatureInAssemble: false
          }
        });
        mustRewireChain = true;
        appliedFixes.push('Добавлен обязательный блок «Сборка частей в единый Rich-пост».');
      }
      if (hasPartVisual && !hasSplit) {
        nodes.push({
          id: makeUid('node_split'),
          type: 'rich_split_parts',
          title: 'Разделение Rich по смыслу',
          subtitle: '3 ч. • Нейроразбивка',
          x: 320,
          y: 0,
          enabled: true,
          cost: 1,
          config: {
            partsCount: 3,
            splitMode: 'ai_semantic',
            keepPartHeadings: true,
            handoffMode: 'parts_stream'
          }
        });
        mustRewireChain = true;
        appliedFixes.push('Добавлен блок «Разделение Rich по смыслу» перед генерацией картинок к главам.');
      }
    }

    const hasContentProducer = nodes.some(
      (n) =>
        n.type === 'ai_rewrite' ||
        n.type === 'ai_generate_text' ||
        n.type === 'rich_assemble_post'
    );
    if (hasContentProducer && !nodes.some((n) => n.type === 'format_beauty_post')) {
      const textCfg = nodes.find((n) => n.type === 'ai_rewrite' || n.type === 'ai_generate_text')?.config || {};
      nodes.push({
        id: makeUid('node_beauty'),
        type: 'format_beauty_post',
        title: 'Красивое оформление Rich',
        subtitle: 'Rich • Заголовок темы • Нейростиль',
        x: 320,
        y: 0,
        enabled: true,
        cost: 1,
        config: {
          formattingEngine: 'ai_stylist',
          includeTopicHeading: true,
          headingDecor: 'sparkle',
          topicHeadingTemplate: '{{topic}}',
          postStyleId: textCfg.rewriteStyleId || textCfg.postStyleId || 'expert',
          postStyle: textCfg.rewriteStyleTitle || textCfg.postStyle || 'Экспертный',
          richLayoutPreset: 'editorial_longread',
          maxCharsRich: Number(textCfg.maxChars || 5500),
          richUseSubheadings: true,
          richUseBoldItalic: true,
          richUseBlockquote: true,
          richUseChecklist: true,
          richUseDividers: true
        }
      });
      mustRewireChain = true;
      appliedFixes.push('Добавлен блок «Красивое оформление Rich» перед публикацией для структурированной верстки и сохранения иллюстраций.');
    }

    // Align RSS trigger output format if scenario is explicitly Rich
    nodes = nodes.map((n) => {
      if (n.type === 'trigger_rss_feed' && n.config?.rssOutputFormat !== 'rich') {
        return { ...n, config: { ...n.config, rssOutputFormat: 'rich' } };
      }
      return n;
    });
  }

  // Ensure publish_post exists
  if (
    !nodes.some(
      (n) =>
        n.type === 'publish_post' ||
        n.type === 'publish_telegram' ||
        n.type === 'save_draft' ||
        n.type === 'action_publish_vk'
    )
  ) {
    const chs = Array.isArray(scen.targetChannels) ? scen.targetChannels : [];
    nodes.push({
      id: makeUid('node_pub'),
      type: 'publish_post',
      title: 'Публикация (черновик и Telegram)',
      subtitle: 'Публикация',
      x: 320,
      y: 0,
      enabled: true,
      cost: 0,
      config: {
        channels: chs,
        channelId: chs[0] || '',
        publishTimingMode: 'immediate',
        publishToSocialFeed: true,
        publishToRss: true
      }
    });
    mustRewireChain = true;
    appliedFixes.push('Добавлен завершающий блок «Публикация (черновик и Telegram)».');
  }

  // Sort topological order if structural changes happened or order violations detected
  const preReport = analyzeScenarioWorkflow({ ...scen, messageFormat: format, nodes, edges });
  const hasOrderOrConnectivityIssue = preReport.issues.some((i) =>
    [
      'no_edges',
      'orphan_nodes',
      'dead_end_nodes',
      'graph_cycle',
      'trigger_has_incoming',
      'publish_before_processing',
      'sig_after_publish',
      'rich_beauty_before_assemble',
      'rich_img_after_assemble',
      'parallel_img_skips_rewrite'
    ].includes(i.code)
  );

  if (mustRewireChain || hasOrderOrConnectivityIssue) {
    // Stable sort by priority so parallel branches stay adjacent
    nodes = [...nodes].sort((a, b) => getOrderPriority(a) - getOrderPriority(b));

    // Check if there are multiple rich_part_* nodes that can legitimately run in parallel between rich_split_parts and rich_assemble_post
    const splitNode = nodes.find((n) => n.type === 'rich_split_parts');
    const assembleNode = nodes.find((n) => n.type === 'rich_assemble_post');
    const partNodes = nodes.filter((n) => isRichPartVisualType(n.type));

    if (splitNode && assembleNode && partNodes.length > 1) {
      const newEdges: WorkflowEdge[] = [];
      const nonPartBeforeSplit = nodes.filter(
        (n) => getOrderPriority(n) < getOrderPriority(splitNode)
      );
      const afterAssemble = nodes.filter(
        (n) => getOrderPriority(n) > getOrderPriority(assembleNode)
      );

      for (let i = 0; i < nonPartBeforeSplit.length - 1; i++) {
        newEdges.push({
          id: makeUid('e_pre'),
          sourceNodeId: nonPartBeforeSplit[i].id,
          targetNodeId: nonPartBeforeSplit[i + 1].id,
          branch: 'default'
        });
      }
      if (nonPartBeforeSplit.length > 0) {
        newEdges.push({
          id: makeUid('e_to_split'),
          sourceNodeId: nonPartBeforeSplit[nonPartBeforeSplit.length - 1].id,
          targetNodeId: splitNode.id,
          branch: 'default'
        });
      }
      partNodes.forEach((pn) => {
        newEdges.push({
          id: makeUid('e_par_in'),
          sourceNodeId: splitNode.id,
          targetNodeId: pn.id,
          branch: 'default'
        });
        newEdges.push({
          id: makeUid('e_par_out'),
          sourceNodeId: pn.id,
          targetNodeId: assembleNode.id,
          branch: 'default'
        });
      });
      if (afterAssemble.length > 0) {
        newEdges.push({
          id: makeUid('e_from_asm'),
          sourceNodeId: assembleNode.id,
          targetNodeId: afterAssemble[0].id,
          branch: 'default'
        });
        for (let i = 0; i < afterAssemble.length - 1; i++) {
          newEdges.push({
            id: makeUid('e_post'),
            sourceNodeId: afterAssemble[i].id,
            targetNodeId: afterAssemble[i + 1].id,
            branch: 'default'
          });
        }
      }
      edges = newEdges;
    } else {
      // Clean linear sequence preserving correct dependency order
      edges = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        edges.push({
          id: makeUid('e_seq'),
          sourceNodeId: nodes[i].id,
          targetNodeId: nodes[i + 1].id,
          branch: nodes[i].type === 'logic_filter' ? 'yes' : 'default'
        });
      }
    }
    if (hasOrderOrConnectivityIssue && appliedFixes.length === 0) {
      appliedFixes.push('Восстановлен правильный порядок и связи между блоками цепочки.');
    }
  }

  const laidOut = layoutScenarioGraphParallelAware(nodes, edges, {
    autoConnectOrphans: true,
    autoConnectWhenEmpty: true
  });

  const updatedScenario: Scenario = {
    ...scen,
    messageFormat: format,
    nodes: laidOut.nodes,
    edges: laidOut.edges
  };

  const reportAfter = analyzeScenarioWorkflow(updatedScenario);
  return {
    scenario: updatedScenario,
    appliedFixes,
    reportAfter
  };
}
