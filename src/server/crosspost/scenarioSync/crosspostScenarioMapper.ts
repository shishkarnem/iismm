import crypto from 'crypto';
import type { Scenario, WorkflowEdge, WorkflowNode } from '../../../types';
import { formatSourceChannelsDisplay } from '../../../utils/telegram/sourceChannelsHelper';
import type { ParserCrosspostRule } from '../crosspostRuleService';

export function buildAutoScenarioFromCrosspostRule(rule: ParserCrosspostRule): Scenario {
  const nodes: WorkflowNode[] = [];
  const edges: WorkflowEdge[] = [];
  const nowId = Date.now().toString(36);
  const srcLabels =
    rule.sourceChannelLabels && rule.sourceChannelLabels.length > 0
      ? rule.sourceChannelLabels
      : [rule.sourceChannelLabel || rule.sourceChannelKey].filter(Boolean);
  const srcDisplay = formatSourceChannelsDisplay(srcLabels);
  const targetDisplay = rule.targetChannelLabel || rule.targetChannelKey;
  const timingMode =
    rule.deliveryMode === 'immediate'
      ? 'immediate'
      : rule.deliveryMode === 'draft_only'
      ? 'draft_only'
      : 'channel_queue';
  const hasStyle = Boolean(rule.styleId && rule.styleId !== 'none');
  const useStyleEffective = hasStyle && rule.useStyle !== false;
  const pubSubtitle =
    timingMode === 'immediate'
      ? 'Сразу в канал'
      : timingMode === 'draft_only'
      ? 'Только черновик'
      : 'Очередь канала (слоты)';

  const hasRewriteOrText = Boolean(rule.rewriteEnabled);
  const standaloneFormatCost =
    !hasRewriteOrText && rule.messageFormat !== 'auto' ? 1 : 0;

  const trigId = `node_wh_${nowId}`;
  nodes.push({
    id: trigId,
    type: 'trigger_telegram_webhook',
    title: 'Парсер Telegram-канала',
    subtitle: `Вебхук @iismmAI • ${srcDisplay}`,
    x: 360,
    y: 40,
    enabled: true,
    cost: standaloneFormatCost,
    config: {
      sourceParserChannel: srcLabels[0] || '',
      sourceParserChannels: srcLabels,
      parserMode: 'channel_post',
      saveParsedToPosts: rule.saveToPosts,
      outputFormatMode: rule.messageFormat,
      sourceMediaMode: rule.sourceMediaMode || 'keep_original'
    }
  });

  let prevId = trigId;
  if (rule.rewriteEnabled) {
    const rwId = `node_rw_${nowId}`;
    nodes.push({
      id: rwId,
      type: 'ai_rewrite',
      title: 'Рерайт и уникализация',
      subtitle: useStyleEffective ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки',
      x: 360,
      y: 230,
      enabled: true,
      cost: useStyleEffective ? 3 : 2,
      config: {
        rewriteInstructions:
          rule.rewritePrompt ||
          'Перепиши пост живым авторским языком для Telegram, сохранив суть и ключевые факты.',
        useScenarioStyle: useStyleEffective,
        rewriteStyleId: hasStyle ? rule.styleId : 'none',
        rewriteStyleTitle: hasStyle ? rule.styleTitle : 'Не выбрано',
        messageFormat: rule.messageFormat
      }
    });
    edges.push({
      id: `edge_${nowId}_1`,
      sourceNodeId: prevId,
      targetNodeId: rwId,
      branch: 'default'
    });
    prevId = rwId;
  }

  const pubId = `node_pub_${nowId}`;
  nodes.push({
    id: pubId,
    type: 'publish_post',
    title: 'Публикация (черновик и Telegram)',
    subtitle: pubSubtitle,
    x: 360,
    y: rule.rewriteEnabled ? 420 : 230,
    enabled: true,
    cost: 0,
    config: {
      channelId: targetDisplay,
      channels: [targetDisplay],
      publishTimingMode: timingMode,
      timezone: 'Europe/Moscow',
      publishToSocialFeed: true,
      publishToRss: true,
      publishToDraft: timingMode === 'draft_only',
      messageFormat: rule.messageFormat,
      destinationsVersion: 2
    }
  });
  edges.push({
    id: `edge_${nowId}_2`,
    sourceNodeId: prevId,
    targetNodeId: pubId,
    branch: 'default'
  });

  return {
    id: rule.linkedScenarioId || `scen_xp_${crypto.randomBytes(4).toString('hex')}`,
    userId: rule.userId,
    name: rule.title || `Авторепост ${srcDisplay} → ${targetDisplay}`,
    description: `Автоматический парсинг постов из ${srcDisplay} через @iismmAI в ${targetDisplay}`,
    category: 'Парсинг и кросспостинг',
    enabled: rule.enabled,
    schedule: `По вебхуку бота-парсера (${srcDisplay})`,
    targetChannels: [targetDisplay],
    messageFormat: rule.messageFormat,
    pausedUntil: rule.enabled ? null : rule.pausedUntil ?? null,
    pausedAt: rule.enabled ? null : rule.pausedAt ?? null,
    pauseReason: rule.enabled ? null : rule.pauseReason ?? null,
    steps: [],
    nodes,
    edges,
    workflowLayout: 'canvas',
    createdAt: rule.createdAt || new Date().toISOString()
  };
}

export function mergeRuleChangesIntoExistingScenario(
  existingScenario: Scenario,
  rule: ParserCrosspostRule
): Scenario {
  const existingHasFmtBranch = Array.isArray(existingScenario.nodes)
    ? existingScenario.nodes.some(
        (n) =>
          n.type === 'logic_filter' &&
          (n.config?.filterCondition === 'message_format_is' ||
            (Array.isArray(n.config?.conditionRules) &&
              n.config.conditionRules.some((r: any) => r?.field === 'message_format_is')))
      )
    : false;
  if (existingHasFmtBranch && rule.messageFormat !== 'auto') {
    return buildAutoScenarioFromCrosspostRule({
      ...rule,
      linkedScenarioId: existingScenario.id
    });
  }

  const srcLabels =
    rule.sourceChannelLabels && rule.sourceChannelLabels.length > 0
      ? rule.sourceChannelLabels
      : [rule.sourceChannelLabel || rule.sourceChannelKey].filter(Boolean);
  const srcDisplay = formatSourceChannelsDisplay(srcLabels);
  const targetDisplay = rule.targetChannelLabel || rule.targetChannelKey;
  const timingMode =
    rule.deliveryMode === 'immediate'
      ? 'immediate'
      : rule.deliveryMode === 'draft_only'
      ? 'draft_only'
      : 'channel_queue';
  const hasStyle = Boolean(rule.styleId && rule.styleId !== 'none');
  const useStyleEffective = hasStyle && rule.useStyle !== false;

  let nodes = Array.isArray(existingScenario.nodes)
    ? (JSON.parse(JSON.stringify(existingScenario.nodes)) as WorkflowNode[])
    : [];
  let edges = Array.isArray(existingScenario.edges)
    ? (JSON.parse(JSON.stringify(existingScenario.edges)) as WorkflowEdge[])
    : [];

  const trigIdx = nodes.findIndex((n) => n.type === 'trigger_telegram_webhook');
  if (trigIdx >= 0) {
    nodes[trigIdx] = {
      ...nodes[trigIdx],
      subtitle: `Вебхук @iismmAI • ${srcDisplay}`,
      config: {
        ...(nodes[trigIdx].config || {}),
        sourceParserChannel: srcLabels[0] || '',
        sourceParserChannels: srcLabels,
        saveParsedToPosts: rule.saveToPosts,
        outputFormatMode: rule.messageFormat,
        sourceMediaMode: rule.sourceMediaMode || 'keep_original'
      }
    };
  }

  const rwIndices = nodes
    .map((n, idx) => (n.type === 'ai_rewrite' ? idx : -1))
    .filter((i) => i >= 0);
  if (rwIndices.length > 0) {
    for (const rIdx of rwIndices) {
      const nodeFmt =
        existingHasFmtBranch && rule.messageFormat === 'auto'
          ? (nodes[rIdx].config?.messageFormat === 'rich' ? 'rich' : 'v2')
          : rule.messageFormat;
      nodes[rIdx] = {
        ...nodes[rIdx],
        enabled: rule.rewriteEnabled,
        subtitle: useStyleEffective ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки',
        cost: useStyleEffective ? 3 : 2,
        config: {
          ...(nodes[rIdx].config || {}),
          rewriteInstructions:
            rule.rewritePrompt ||
            nodes[rIdx].config?.rewriteInstructions ||
            'Перепиши пост живым авторским языком для Telegram, сохранив суть и ключевые факты.',
          useScenarioStyle: useStyleEffective,
          rewriteStyleId: hasStyle ? rule.styleId : 'none',
          rewriteStyleTitle: hasStyle ? rule.styleTitle : 'Не выбрано',
          messageFormat: nodeFmt
        }
      };
    }
  } else if (rule.rewriteEnabled && trigIdx >= 0 && !existingHasFmtBranch) {
    const rwId = `node_rw_${Date.now().toString(36)}`;
    const rwNode: WorkflowNode = {
      id: rwId,
      type: 'ai_rewrite',
      title: 'Рерайт и уникализация',
      subtitle: useStyleEffective ? 'Рерайт + стиль • 3 Иирки' : 'Рерайт по промпту • 2 Иирки',
      x: 360,
      y: 230,
      enabled: true,
      cost: useStyleEffective ? 3 : 2,
      config: {
        rewriteInstructions:
          rule.rewritePrompt ||
          'Перепиши пост живым авторским языком для Telegram, сохранив суть и ключевые факты.',
        useScenarioStyle: useStyleEffective,
        rewriteStyleId: hasStyle ? rule.styleId : 'none',
        rewriteStyleTitle: hasStyle ? rule.styleTitle : 'Не выбрано',
        messageFormat: rule.messageFormat
      }
    };
    const trigId = nodes[trigIdx].id;
    const directOut = edges.filter((e) => e.sourceNodeId === trigId);
    if (directOut.length > 0) {
      edges = edges.map((e) => (e.sourceNodeId === trigId ? { ...e, sourceNodeId: rwId } : e));
    }
    edges.unshift({
      id: `edge_${Date.now().toString(36)}_rw`,
      sourceNodeId: trigId,
      targetNodeId: rwId,
      branch: 'default'
    });
    nodes.splice(trigIdx + 1, 0, rwNode);
  }

  const imageNodeTypes = new Set([
    'ai_generate_image',
    'ai_generate_image_v2',
    'ai_generate_image_rich',
    'rich_part_image',
    'rich_part_slideshow',
    'rich_part_collage'
  ]);
  for (let i = 0; i < nodes.length; i++) {
    if (imageNodeTypes.has(nodes[i].type)) {
      nodes[i] = {
        ...nodes[i],
        config: {
          ...(nodes[i].config || {}),
          useSourceImageReferences:
            rule.sourceMediaMode !== 'remove_original' && rule.useSourceImageReferences !== false
        }
      };
      continue;
    }
    if (nodes[i].type === 'publish_post' || nodes[i].type === 'save_draft') {
      const prevPub = nodes[i];
      const nonTgSpecial = Array.isArray(prevPub.config?.channels)
        ? prevPub.config.channels.filter((c: string) => String(c || '').startsWith('__dest_'))
        : [];
      const pubFmt =
        existingHasFmtBranch && rule.messageFormat === 'auto'
          ? (prevPub.config?.messageFormat === 'rich' ? 'rich' : 'v2')
          : rule.messageFormat;
      nodes[i] = {
        ...prevPub,
        type: 'publish_post',
        config: {
          ...(prevPub.config || {}),
          channelId: targetDisplay,
          channels: Array.from(new Set([targetDisplay, ...nonTgSpecial])),
          publishTimingMode: timingMode,
          publishToDraft: timingMode === 'draft_only' ? true : Boolean(prevPub.config?.publishToDraft),
          publishToRss: prevPub.config?.publishToRss !== false,
          messageFormat: pubFmt,
          destinationsVersion: 2
        }
      };
    }
  }

  return {
    ...existingScenario,
    name: rule.title || existingScenario.name,
    enabled: rule.enabled,
    pausedUntil: rule.enabled ? null : rule.pausedUntil ?? existingScenario.pausedUntil ?? null,
    pausedAt: rule.enabled ? null : rule.pausedAt ?? existingScenario.pausedAt ?? null,
    pauseReason: rule.enabled ? null : rule.pauseReason ?? existingScenario.pauseReason ?? null,
    schedule: `По вебхуку бота-парсера (${srcDisplay})`,
    targetChannels: [targetDisplay],
    messageFormat: rule.messageFormat,
    nodes,
    edges
  };
}
