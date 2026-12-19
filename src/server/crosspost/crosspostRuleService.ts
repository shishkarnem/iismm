import crypto from 'crypto';
import { DB } from '../db';
import { getPgDB, pgQuery, savePgDB } from '../db/postgres';
import {
  upsertScenarioInDb,
  deleteScenarioInDb,
  getScenarioByIdFromDb,
  getAllSceneriesFromDb
} from '../db/sceneriesTable';
import { ensureParserSchema } from '../parser/parserSchema';
import { canonicalizeTelegramTarget } from './channelQueueService';
import { upsertMonitoredChannel } from './monitoredChannelsService';
import {
  doesChannelMatchParserConfig,
  normalizeParserChannelTarget,
  verifyParserBotInChannel
} from './parserChannelGuard';
import {
  extractSourceChannelsFromConfig,
  formatSourceChannelsDisplay
} from '../../utils/telegram/sourceChannelsHelper';
import { syncScenarioCronEntry, removeScenarioCronEntry } from '../scenarios/scenarioCronSync';
import {
  buildAutoScenarioFromCrosspostRule,
  mergeRuleChangesIntoExistingScenario
} from './scenarioSync/crosspostScenarioMapper';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import {
  pauseScenarioInDb,
  processAutoResumePausedScenarios,
  resumeScenarioInDb
} from '../scenarios/schedule/scenarioPauseService';
import type { WorkflowNode } from '../../types';
import type { Scenario } from '../../types';

export interface ParserCrosspostRule {
  id: string;
  userId: string;
  title: string;
  enabled: boolean;
  sourceChannelKey: string;
  sourceChannelLabel: string;
  sourceChannels: string[];
  sourceChannelLabels: string[];
  targetChannelKey: string;
  targetChannelLabel: string;
  deliveryMode: 'immediate' | 'queue' | 'draft_only';
  rewriteEnabled: boolean;
  useStyle: boolean;
  styleId: string;
  styleTitle: string;
  rewritePrompt: string;
  messageFormat: 'auto' | 'v2' | 'rich';
  includeSourceLink: boolean;
  saveToPosts: boolean;
  useSourceImageReferences: boolean;
  sourceMediaMode: 'keep_original' | 'replace_with_generated' | 'remove_original';
  linkedScenarioId: string;
  pausedUntil?: string | null;
  pausedAt?: string | null;
  pauseReason?: string | null;
  lastTriggeredAt: string;
  runsCount: number;
  createdAt: string;
  updatedAt: string;
}

export type CrosspostSourceMediaMode = 'keep_original' | 'replace_with_generated' | 'remove_original';

export function normalizeCrosspostSourceMediaMode(
  raw: unknown,
  fallbackUseSourceRefs = true
): CrosspostSourceMediaMode {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'replace_with_generated') return 'replace_with_generated';
  if (val === 'remove_original') return 'remove_original';
  if (val === 'keep_original') return 'keep_original';
  return fallbackUseSourceRefs ? 'keep_original' : 'remove_original';
}

function rowToRule(row: any): ParserCrosspostRule {
  const rawSrcKey = String(row.source_channel_key || row.source_channel || '').trim();
  const rawSrcLabel = String(row.source_channel_label || row.source_title || rawSrcKey).trim();
  let parsedLabels: string[] = [];
  try {
    const rawJson = row.source_channels_json ? JSON.parse(String(row.source_channels_json)) : [];
    if (Array.isArray(rawJson)) {
      parsedLabels = rawJson.map((x) => String(x || '').trim()).filter(Boolean);
    }
  } catch {}
  const sourceChannelLabels = extractSourceChannelsFromConfig({
    sourceParserChannels: parsedLabels,
    sourceParserChannel: rawSrcLabel || rawSrcKey
  });
  const sourceChannels = Array.from(
    new Set(sourceChannelLabels.map((c) => canonicalizeTelegramTarget(c)).filter(Boolean))
  );
  const effectiveSrcLabel = sourceChannelLabels[0] || rawSrcLabel;
  const effectiveSrcKey = sourceChannels[0] || rawSrcKey;

  const rawTgtKey = String(row.target_channel_key || row.target_channel || '').trim();
  const rawTgtLabel = String(row.target_channel_label || rawTgtKey).trim();
  const rawFmt = String(row.message_format || 'v2');
  const fmt: 'auto' | 'v2' | 'rich' =
    rawFmt === 'rich' ? 'rich' : rawFmt === 'auto' ? 'auto' : 'v2';

  return {
    id: String(row.id || ''),
    userId: String(row.user_id || ''),
    title: String(
      row.title ||
        (sourceChannelLabels.length > 0 && rawTgtLabel
          ? `Репост ${formatSourceChannelsDisplay(sourceChannelLabels)} → ${rawTgtLabel}`
          : 'Кросспост Telegram → Telegram')
    ),
    enabled: Number(row.enabled ?? 1) !== 0,
    sourceChannelKey: effectiveSrcKey,
    sourceChannelLabel: effectiveSrcLabel,
    sourceChannels: sourceChannels.length > 0 ? sourceChannels : effectiveSrcKey ? [effectiveSrcKey] : [],
    sourceChannelLabels:
      sourceChannelLabels.length > 0 ? sourceChannelLabels : effectiveSrcLabel ? [effectiveSrcLabel] : [],
    targetChannelKey: rawTgtKey,
    targetChannelLabel: rawTgtLabel,
    deliveryMode:
      row.delivery_mode === 'immediate'
        ? 'immediate'
        : row.delivery_mode === 'draft_only'
        ? 'draft_only'
        : 'queue',
    rewriteEnabled: Number(row.rewrite_enabled ?? 0) !== 0,
    useStyle: Number(row.use_style ?? 1) !== 0,
    styleId: String(row.style_id || ''),
    styleTitle: String(row.style_title || ''),
    rewritePrompt: String(row.rewrite_prompt || ''),
    messageFormat: fmt,
    includeSourceLink: Number(row.include_source_link ?? 0) !== 0,
    saveToPosts: Number(row.save_to_posts ?? 1) !== 0,
    useSourceImageReferences:
      row.use_source_refs === undefined ? true : Number(row.use_source_refs ?? 1) !== 0,
    sourceMediaMode: normalizeCrosspostSourceMediaMode(
      row.source_media_mode,
      row.use_source_refs === undefined ? true : Number(row.use_source_refs ?? 1) !== 0
    ),
    linkedScenarioId: String(row.linked_scenario_id || ''),
    pausedUntil: String(row.paused_until || '').trim() || null,
    pausedAt: String(row.paused_at || '').trim() || null,
    pauseReason: String(row.pause_reason || '').trim() || null,
    lastTriggeredAt: String(row.last_triggered_at || row.last_post_at || ''),
    runsCount: Number(row.runs_count ?? row.posts_processed ?? 0),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || '')
  };
}

export async function reconcileScenarioCrosspostRules(userId?: string): Promise<void> {
  try {
    const db = await getPgDB();
    const cleanUid = String(userId || '').trim();
    const scens = getAllSceneriesFromDb(db);
    const allScenarios =
      scens.length > 0 ? scens : (DB.getScenarios?.() || []);
    for (const scen of allScenarios) {
      if (!scen?.id) continue;
      if (cleanUid && String(scen.userId || '').trim() !== cleanUid) continue;
      const hasWebhook = Array.isArray(scen.nodes)
        ? scen.nodes.some((n: any) => n && n.type === 'trigger_telegram_webhook')
        : false;
      if (hasWebhook) {
        await syncCrosspostRuleFromScenario(scen).catch(() => null);
      }
    }
  } catch {}
}

export async function listCrosspostRules(userId?: string): Promise<ParserCrosspostRule[]> {
  await ensureParserSchema();
  const db = await getPgDB();
  await processAutoResumePausedScenarios(db).catch(() => 0);
  const cleanUid = String(userId || '').trim();
  await reconcileScenarioCrosspostRules(cleanUid || undefined).catch(() => null);
  const res = cleanUid
    ? await pgQuery<any>(
        `SELECT * FROM parser_crosspost_rules WHERE user_id = $1 ORDER BY created_at DESC`,
        [cleanUid],
        { safeMode: true, retries: 1 }
      )
    : await pgQuery<any>(
        `SELECT * FROM parser_crosspost_rules ORDER BY created_at DESC`,
        [],
        { safeMode: true, retries: 1 }
      );
  return (res.rows || []).map((row) => {
    const rule = rowToRule(row);
    if (rule.linkedScenarioId) {
      const linked =
        getScenarioByIdFromDb(db, rule.linkedScenarioId) ||
        DB.getScenarios().find((s) => s.id === rule.linkedScenarioId);
      if (linked) {
        return {
          ...rule,
          enabled: !isScenarioPausedNow(linked) && rule.enabled,
          pausedUntil: linked.pausedUntil ?? rule.pausedUntil ?? null,
          pausedAt: linked.pausedAt ?? rule.pausedAt ?? null,
          pauseReason: linked.pauseReason ?? rule.pauseReason ?? null
        };
      }
    }
    return rule;
  });
}

export async function getCrosspostRuleById(ruleId: string): Promise<ParserCrosspostRule | null> {
  await ensureParserSchema();
  const res = await pgQuery<any>(
    `SELECT * FROM parser_crosspost_rules WHERE id = $1 LIMIT 1`,
    [String(ruleId || '').trim()],
    { safeMode: true, retries: 1 }
  );
  if (!res.rows || res.rows.length === 0) return null;
  const rule = rowToRule(res.rows[0]);
  if (rule.linkedScenarioId) {
    try {
      const db = await getPgDB();
      const linked =
        getScenarioByIdFromDb(db, rule.linkedScenarioId) ||
        DB.getScenarios().find((s) => s.id === rule.linkedScenarioId);
      if (linked) {
        return {
          ...rule,
          enabled: !isScenarioPausedNow(linked) && rule.enabled,
          pausedUntil: linked.pausedUntil ?? rule.pausedUntil ?? null,
          pausedAt: linked.pausedAt ?? rule.pausedAt ?? null,
          pauseReason: linked.pauseReason ?? rule.pauseReason ?? null
        };
      }
    } catch {}
  }
  return rule;
}

export async function findEnabledCrosspostRulesForSource(
  rawSourceChannel: string,
  rawAltChannel?: string
): Promise<ParserCrosspostRule[]> {
  await ensureParserSchema();
  const db = await getPgDB();
  await processAutoResumePausedScenarios(db).catch(() => 0);
  const keys = Array.from(
    new Set(
      [rawSourceChannel, rawAltChannel]
        .map((c) => canonicalizeTelegramTarget(String(c || '')))
        .filter((k) => Boolean(k) && k !== '*')
    )
  );
  if (keys.length === 0) return [];
  const res = await pgQuery<any>(
    `SELECT * FROM parser_crosspost_rules WHERE enabled = 1`,
    [],
    { safeMode: true, retries: 1 }
  );
  return (res.rows || [])
    .map(rowToRule)
    .filter((rule) => {
      if (isScenarioPausedNow({ enabled: rule.enabled, pausedUntil: rule.pausedUntil })) {
        return false;
      }
      if (rule.linkedScenarioId) {
        const linked =
          getScenarioByIdFromDb(db, rule.linkedScenarioId) ||
          DB.getScenarios().find((s) => s.id === rule.linkedScenarioId);
        if (linked && isScenarioPausedNow(linked)) return false;
      }
      const labels = rule.sourceChannelLabels.length > 0 ? rule.sourceChannelLabels : [rule.sourceChannelLabel];
      if (labels.some((ch) => doesChannelMatchParserConfig(ch, rawAltChannel, rawSourceChannel))) {
        return true;
      }
      return keys.includes(rule.sourceChannelKey) || rule.sourceChannels.some((k) => keys.includes(k));
    });
}

export async function createOrUpdateCrosspostRule(params: {
  id?: string;
  userId: string;
  title?: string;
  enabled?: boolean;
  sourceChannel?: string;
  sourceChannels?: string[] | string;
  targetChannel: string;
  deliveryMode?: 'immediate' | 'queue' | 'draft_only';
  rewriteEnabled?: boolean;
  useStyle?: boolean;
  styleId?: string;
  styleTitle?: string;
  rewritePrompt?: string;
  messageFormat?: 'auto' | 'v2' | 'rich';
  includeSourceLink?: boolean;
  saveToPosts?: boolean;
  useSourceImageReferences?: boolean;
  sourceMediaMode?: 'keep_original' | 'replace_with_generated' | 'remove_original';
  autoCreateScenario?: boolean;
}): Promise<{ rule: ParserCrosspostRule; linkedScenario?: Scenario | null }> {
  await ensureParserSchema();
  const nowIso = new Date().toISOString();
  const cleanId = String(params.id || '').trim() || `xp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const existing = params.id ? await getCrosspostRuleById(cleanId) : null;

  const rawSources = extractSourceChannelsFromConfig({
    sourceChannels: params.sourceChannels,
    sourceChannel: params.sourceChannel
  });
  const targetLabel = String(params.targetChannel || '').trim();
  const targetKey = canonicalizeTelegramTarget(targetLabel);

  const normalizedSources = rawSources.map((s) => normalizeParserChannelTarget(s));
  const invalidSrc = normalizedSources.find((n) => !n.valid);
  if (normalizedSources.length === 0 || invalidSrc) {
    throw new Error(invalidSrc?.reason || 'Укажите хотя бы один конкретный канал-источник (@username или ID -100...).');
  }
  if (!targetKey) {
    throw new Error('Укажите целевой канал для публикации');
  }

  const nextEnabled = params.enabled !== undefined ? Boolean(params.enabled) : existing ? existing.enabled : true;
  const sourceLabels: string[] = [];
  const sourceKeys: string[] = [];
  for (const ns of normalizedSources) {
    if (!sourceKeys.includes(ns.channelKey)) {
      sourceKeys.push(ns.channelKey);
      sourceLabels.push(ns.chatTarget);
    }
    if (nextEnabled) {
      const verif = await verifyParserBotInChannel(ns.chatTarget, { forceRefresh: true });
      if (!verif.isAdmin) {
        throw new Error(verif.reason || `Бот-парсер @iismmAI не добавлен администратором в канал «${ns.chatTarget}».`);
      }
      await upsertMonitoredChannel({
        userId: String(params.userId),
        channelKey: verif.channelKey || ns.channelKey,
        chatId: verif.chatId || '',
        chatUsername: verif.chatUsername || ns.chatTarget,
        chatTitle: verif.chatTitle || ns.chatTarget,
        botUsername: verif.botUsername || '@iismmAI',
        isAdmin: verif.isAdmin,
        memberStatus: verif.memberStatus
      }).catch(() => null);
    }
  }

  const sourceKey = sourceKeys[0] || '';
  const sourceDisplay = formatSourceChannelsDisplay(sourceLabels);
  const hasStyle = Boolean(params.styleId && params.styleId !== 'none');
  const linkedScenarioId = existing?.linkedScenarioId || '';
  const nextMessageFormat: 'auto' | 'v2' | 'rich' =
    params.messageFormat === 'rich'
      ? 'rich'
      : params.messageFormat === 'auto'
      ? 'auto'
      : 'v2';

  const draftRule: ParserCrosspostRule = {
    id: cleanId,
    userId: String(params.userId),
    title:
      String(params.title || '').trim() ||
      `Репост ${sourceDisplay} → ${targetLabel}`,
    enabled: nextEnabled,
    sourceChannelKey: sourceKey,
    sourceChannelLabel: sourceLabels[0] || '',
    sourceChannels: sourceKeys,
    sourceChannelLabels: sourceLabels,
    targetChannelKey: targetKey,
    targetChannelLabel: targetLabel,
    deliveryMode:
      params.deliveryMode === 'immediate'
        ? 'immediate'
        : params.deliveryMode === 'draft_only'
        ? 'draft_only'
        : 'queue',
    rewriteEnabled: Boolean(params.rewriteEnabled),
    useStyle: hasStyle ? params.useStyle !== false : false,
    styleId: hasStyle ? String(params.styleId) : '',
    styleTitle: hasStyle ? String(params.styleTitle || '') : '',
    rewritePrompt: String(params.rewritePrompt || '').trim(),
    messageFormat: nextMessageFormat,
    includeSourceLink: Boolean(params.includeSourceLink),
    saveToPosts: params.saveToPosts !== false,
    sourceMediaMode: (() => {
      if (params.sourceMediaMode) {
        return normalizeCrosspostSourceMediaMode(params.sourceMediaMode, true);
      }
      if (params.useSourceImageReferences !== undefined) {
        return params.useSourceImageReferences ? 'keep_original' : 'remove_original';
      }
      return existing?.sourceMediaMode || 'keep_original';
    })(),
    useSourceImageReferences: (() => {
      if (params.sourceMediaMode) {
        return normalizeCrosspostSourceMediaMode(params.sourceMediaMode, true) !== 'remove_original';
      }
      if (params.useSourceImageReferences !== undefined) {
        return Boolean(params.useSourceImageReferences);
      }
      return existing ? existing.useSourceImageReferences : true;
    })(),
    linkedScenarioId,
    pausedUntil: nextEnabled ? null : existing?.pausedUntil ?? null,
    pausedAt: nextEnabled ? null : existing?.pausedAt ?? null,
    pauseReason: nextEnabled ? null : existing?.pauseReason ?? null,
    lastTriggeredAt: existing?.lastTriggeredAt || '',
    runsCount: existing?.runsCount || 0,
    createdAt: existing?.createdAt || nowIso,
    updatedAt: nowIso
  };

  let linkedScenario: Scenario | null = null;
  const shouldLinkScenario = Boolean(
    params.autoCreateScenario ||
      draftRule.rewriteEnabled ||
      draftRule.messageFormat === 'auto' ||
      linkedScenarioId
  );
  if (shouldLinkScenario) {
    const db = await getPgDB();
    const existingScen = linkedScenarioId
      ? getScenarioByIdFromDb(db, linkedScenarioId) ||
        DB.getScenarios().find((s) => s.id === linkedScenarioId) ||
        null
      : null;

    linkedScenario = existingScen
      ? mergeRuleChangesIntoExistingScenario(existingScen, draftRule)
      : buildAutoScenarioFromCrosspostRule(draftRule);
    draftRule.linkedScenarioId = linkedScenario.id;
    upsertScenarioInDb(db, linkedScenario);
    try {
      const memScen = DB.getScenarios().find((s) => s.id === linkedScenario!.id);
      if (memScen) DB.updateScenario(linkedScenario.id, linkedScenario);
      else DB.addScenario(linkedScenario);
    } catch {}
    savePgDB();
    await syncScenarioCronEntry(linkedScenario).catch(() => null);
  }

  await pgQuery(
    `INSERT INTO parser_crosspost_rules (
       id, user_id, title, enabled,
       source_channel, source_title, source_channel_key, source_channel_label, source_channels_json,
       target_channel, target_channel_key, target_channel_label,
       delivery_mode, rewrite_enabled,
       use_style, style_id, style_title, rewrite_prompt, message_format,
       include_source_link, save_to_posts, use_source_refs, source_media_mode, linked_scenario_id,
       paused_until, paused_at, pause_reason,
       last_triggered_at, last_post_at, runs_count, posts_processed,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4,
       $5, $6, $5, $6, $23,
       $7, $7, $8,
       $9, $10,
       $11, $12, $13, $14, $15,
       $16, $17, $24, $28, $18,
       $25, $26, $27,
       $19, $19, $20, $20,
       $21, $22
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       enabled = EXCLUDED.enabled,
       source_channel = EXCLUDED.source_channel,
       source_title = EXCLUDED.source_title,
       source_channel_key = EXCLUDED.source_channel_key,
       source_channel_label = EXCLUDED.source_channel_label,
       source_channels_json = EXCLUDED.source_channels_json,
       target_channel = EXCLUDED.target_channel,
       target_channel_key = EXCLUDED.target_channel_key,
       target_channel_label = EXCLUDED.target_channel_label,
       delivery_mode = EXCLUDED.delivery_mode,
       rewrite_enabled = EXCLUDED.rewrite_enabled,
       use_style = EXCLUDED.use_style,
       style_id = EXCLUDED.style_id,
       style_title = EXCLUDED.style_title,
       rewrite_prompt = EXCLUDED.rewrite_prompt,
       message_format = EXCLUDED.message_format,
       include_source_link = EXCLUDED.include_source_link,
       save_to_posts = EXCLUDED.save_to_posts,
       use_source_refs = EXCLUDED.use_source_refs,
       source_media_mode = EXCLUDED.source_media_mode,
       linked_scenario_id = EXCLUDED.linked_scenario_id,
       paused_until = EXCLUDED.paused_until,
       paused_at = EXCLUDED.paused_at,
       pause_reason = EXCLUDED.pause_reason,
       updated_at = EXCLUDED.updated_at`,
    [
      draftRule.id,
      draftRule.userId,
      draftRule.title,
      draftRule.enabled ? 1 : 0,
      draftRule.sourceChannelKey,
      draftRule.sourceChannelLabel,
      draftRule.targetChannelKey,
      draftRule.targetChannelLabel,
      draftRule.deliveryMode,
      draftRule.rewriteEnabled ? 1 : 0,
      draftRule.useStyle ? 1 : 0,
      draftRule.styleId,
      draftRule.styleTitle,
      draftRule.rewritePrompt,
      draftRule.messageFormat,
      draftRule.includeSourceLink ? 1 : 0,
      draftRule.saveToPosts ? 1 : 0,
      draftRule.linkedScenarioId,
      draftRule.lastTriggeredAt,
      draftRule.runsCount,
      draftRule.createdAt,
      draftRule.updatedAt,
      JSON.stringify(draftRule.sourceChannelLabels),
      draftRule.useSourceImageReferences ? 1 : 0,
      draftRule.pausedUntil || '',
      draftRule.pausedAt || '',
      draftRule.pauseReason || '',
      draftRule.sourceMediaMode
    ],
    { safeMode: false, retries: 2 }
  );

  return { rule: draftRule, linkedScenario };
}

/**
 * Bidirectional 1-to-1 sync: upserts or cleans up the crosspost rule whenever a webhook scenario
 * is saved, updated, or reconciled, preventing discrepancies or duplicate execution.
 */
export async function syncCrosspostRuleFromScenario(scenario: {
  id: string;
  userId?: string;
  name?: string;
  enabled?: boolean;
  pausedUntil?: string | null;
  pausedAt?: string | null;
  pauseReason?: string | null;
  targetChannels?: string[];
  messageFormat?: string;
  nodes?: any[];
}): Promise<void> {
  if (!scenario?.id) return;
  await ensureParserSchema();
  const scenId = String(scenario.id).trim();
  const res = await pgQuery<any>(
    `SELECT * FROM parser_crosspost_rules WHERE linked_scenario_id = $1 LIMIT 1`,
    [scenId],
    { safeMode: true, retries: 1 }
  );
  const existingRule = res.rows && res.rows.length > 0 ? rowToRule(res.rows[0]) : null;
  const nodes: WorkflowNode[] = Array.isArray(scenario.nodes) ? scenario.nodes : [];
  const trigNode = nodes.find((n) => n.type === 'trigger_telegram_webhook');

  if (!trigNode) {
    if (existingRule) {
      if (existingRule.id.startsWith('rule_sc_')) {
        await pgQuery(`DELETE FROM parser_crosspost_rules WHERE id = $1`, [existingRule.id], {
          safeMode: true,
          retries: 1
        }).catch(() => null);
      } else {
        await pgQuery(
          `UPDATE parser_crosspost_rules SET linked_scenario_id = '', updated_at = $1 WHERE id = $2`,
          [new Date().toISOString(), existingRule.id],
          { safeMode: true, retries: 1 }
        ).catch(() => null);
      }
    }
    return;
  }

  const rwNode = nodes.find((n) => n.type === 'ai_rewrite');
  const pubNode = nodes.find((n) => n.type === 'publish_post' || n.type === 'save_draft');

  const rawSrcList = extractSourceChannelsFromConfig(trigNode.config);
  const validNorms = rawSrcList.map((s) => normalizeParserChannelTarget(s)).filter((n) => n.valid);
  const nextSourceLabels =
    validNorms.length > 0
      ? validNorms.map((n) => n.chatTarget)
      : existingRule?.sourceChannelLabels || [];
  const nextSourceKeys =
    validNorms.length > 0
      ? validNorms.map((n) => n.channelKey)
      : existingRule?.sourceChannels || [];
  const nextSourceLabel = nextSourceLabels[0] || existingRule?.sourceChannelLabel || '';
  const nextSourceKey = nextSourceKeys[0] || existingRule?.sourceChannelKey || '';

  if (nextSourceLabels.length === 0 && !existingRule) return;

  const rawPubChs: string[] = Array.isArray(pubNode?.config?.channels)
    ? pubNode!.config!.channels.filter((c: any) => !String(c || '').startsWith('__dest_'))
    : [];
  const rawTgt = String(
    rawPubChs[0] ||
      pubNode?.config?.channelId ||
      scenario.targetChannels?.[0] ||
      existingRule?.targetChannelLabel ||
      ''
  ).trim();
  const nextTargetKey = canonicalizeTelegramTarget(rawTgt) || existingRule?.targetChannelKey || '';
  const nextTargetLabel = rawTgt || existingRule?.targetChannelLabel || '';
  if (!nextTargetKey && !existingRule) return;

  const ownerUserId = String(scenario.userId || existingRule?.userId || '').trim();
  if (!ownerUserId) return;

  const rawMode = String(pubNode?.config?.publishTimingMode || '');
  const nextDeliveryMode: 'immediate' | 'queue' | 'draft_only' =
    pubNode?.type === 'save_draft' || rawMode === 'draft_only'
      ? 'draft_only'
      : rawMode === 'immediate'
      ? 'immediate'
      : rawMode === 'channel_queue'
      ? 'queue'
      : existingRule?.deliveryMode || 'queue';

  const nextRewriteEnabled = Boolean(rwNode && rwNode.enabled !== false);
  const rwStyleId = String(rwNode?.config?.rewriteStyleId || '').trim();
  const hasStyle = Boolean(rwStyleId && rwStyleId !== 'none');
  const nextUseStyle = hasStyle ? rwNode?.config?.useScenarioStyle !== false : false;
  const nextStyleTitle = hasStyle
    ? String(rwNode?.config?.rewriteStyleTitle || existingRule?.styleTitle || '')
    : '';
  const nextRewritePrompt = String(
    rwNode?.config?.rewriteInstructions || existingRule?.rewritePrompt || ''
  ).trim();
  const hasFmtBranch = nodes.some(
    (n) =>
      n.type === 'logic_filter' &&
      (n.config?.filterCondition === 'message_format_is' ||
        (Array.isArray(n.config?.conditionRules) &&
          n.config.conditionRules.some((r: any) => r?.field === 'message_format_is')))
  );
  const trigFmtRaw = String(trigNode.config?.outputFormatMode || '').trim().toLowerCase();
  const rwFmtRaw =
    rwNode && rwNode.enabled !== false
      ? String(rwNode.config?.messageFormat || '').trim().toLowerCase()
      : '';
  const pubFmtRaw = String(pubNode?.config?.messageFormat || '').trim().toLowerCase();
  const scenFmtRaw = String(scenario.messageFormat || '').trim().toLowerCase();
  const pickFmt = (val: string): 'auto' | 'v2' | 'rich' | null =>
    val === 'auto' ? 'auto' : val === 'rich' ? 'rich' : val === 'v2' ? 'v2' : null;
  const nextFmt: 'auto' | 'v2' | 'rich' = hasFmtBranch
    ? 'auto'
    : pickFmt(rwFmtRaw) ||
      pickFmt(trigFmtRaw) ||
      pickFmt(scenFmtRaw) ||
      pickFmt(pubFmtRaw) ||
      'v2';
  const nextSaveToPosts =
    trigNode.config?.saveParsedToPosts !== undefined
      ? trigNode.config.saveParsedToPosts !== false
      : existingRule?.saveToPosts !== false;
  const imageGenNodes = nodes.filter(
    (n) =>
      n &&
      [
        'ai_generate_image',
        'ai_generate_image_v2',
        'ai_generate_image_rich',
        'rich_part_image',
        'rich_part_slideshow',
        'rich_part_collage'
      ].includes(n.type)
  );
  const nextUseSourceRefs =
    imageGenNodes.length > 0
      ? imageGenNodes.some((n) => n.config?.useSourceImageReferences !== false)
      : existingRule?.useSourceImageReferences !== false;
  const nextSourceMediaMode = trigNode.config?.sourceMediaMode
    ? normalizeCrosspostSourceMediaMode(trigNode.config.sourceMediaMode, true)
    : existingRule?.sourceMediaMode || (nextUseSourceRefs ? 'keep_original' : 'remove_original');
  const effectiveEnabled = !isScenarioPausedNow(scenario) && trigNode.enabled !== false;
  const ruleId = existingRule?.id || `rule_sc_${scenId}`;
  const nowIso = new Date().toISOString();

  await pgQuery(
    `INSERT INTO parser_crosspost_rules (
       id, user_id, title, enabled,
       source_channel, source_title, source_channel_key, source_channel_label, source_channels_json,
       target_channel, target_channel_key, target_channel_label,
       delivery_mode, rewrite_enabled,
       use_style, style_id, style_title, rewrite_prompt, message_format,
       include_source_link, save_to_posts, use_source_refs, source_media_mode, linked_scenario_id,
       paused_until, paused_at, pause_reason,
       last_triggered_at, last_post_at, runs_count, posts_processed,
       created_at, updated_at
     ) VALUES (
       $1, $2, $3, $4,
       $5, $6, $5, $6, $7,
       $8, $8, $9,
       $10, $11,
       $12, $13, $14, $15, $16,
       $17, $18, $24, $28, $19,
       $25, $26, $27,
       $20, $20, $21, $21,
       $22, $23
     )
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       enabled = EXCLUDED.enabled,
       source_channel = EXCLUDED.source_channel,
       source_title = EXCLUDED.source_title,
       source_channel_key = EXCLUDED.source_channel_key,
       source_channel_label = EXCLUDED.source_channel_label,
       source_channels_json = EXCLUDED.source_channels_json,
       target_channel = EXCLUDED.target_channel,
       target_channel_key = EXCLUDED.target_channel_key,
       target_channel_label = EXCLUDED.target_channel_label,
       delivery_mode = EXCLUDED.delivery_mode,
       rewrite_enabled = EXCLUDED.rewrite_enabled,
       use_style = EXCLUDED.use_style,
       style_id = EXCLUDED.style_id,
       style_title = EXCLUDED.style_title,
       rewrite_prompt = EXCLUDED.rewrite_prompt,
       message_format = EXCLUDED.message_format,
       save_to_posts = EXCLUDED.save_to_posts,
       use_source_refs = EXCLUDED.use_source_refs,
       source_media_mode = EXCLUDED.source_media_mode,
       linked_scenario_id = EXCLUDED.linked_scenario_id,
       paused_until = EXCLUDED.paused_until,
       paused_at = EXCLUDED.paused_at,
       pause_reason = EXCLUDED.pause_reason,
       updated_at = EXCLUDED.updated_at`,
    [
      ruleId,
      ownerUserId,
      String(scenario.name || existingRule?.title || `Репост ${formatSourceChannelsDisplay(nextSourceLabels)} → ${nextTargetLabel}`).trim(),
      effectiveEnabled ? 1 : 0,
      nextSourceKey,
      nextSourceLabel,
      JSON.stringify(nextSourceLabels),
      nextTargetKey,
      nextTargetLabel,
      nextDeliveryMode,
      nextRewriteEnabled ? 1 : 0,
      nextUseStyle ? 1 : 0,
      hasStyle ? rwStyleId : '',
      nextStyleTitle,
      nextRewritePrompt,
      nextFmt,
      existingRule?.includeSourceLink ? 1 : 0,
      nextSaveToPosts ? 1 : 0,
      scenId,
      existingRule?.lastTriggeredAt || '',
      existingRule?.runsCount || 0,
      existingRule?.createdAt || nowIso,
      nowIso,
      nextSourceMediaMode !== 'remove_original' && nextUseSourceRefs ? 1 : 0,
      scenario.pausedUntil || '',
      scenario.pausedAt || '',
      scenario.pauseReason || '',
      nextSourceMediaMode
    ],
    { safeMode: false, retries: 1 }
  ).catch((err) => {
    console.warn('[CrosspostSync] Failed syncCrosspostRuleFromScenario:', err?.message || err);
    return null;
  });
}

export async function handleScenarioDeletedCrosspostSync(scenarioId: string): Promise<void> {
  const cleanId = String(scenarioId || '').trim();
  if (!cleanId) return;
  await ensureParserSchema();
  if (cleanId.startsWith('scen_xp_')) {
    await pgQuery(`DELETE FROM parser_crosspost_rules WHERE linked_scenario_id = $1`, [cleanId], {
      safeMode: true,
      retries: 1
    }).catch(() => null);
  } else {
    await pgQuery(
      `DELETE FROM parser_crosspost_rules WHERE linked_scenario_id = $1 AND id LIKE 'rule_sc_%'`,
      [cleanId],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
    await pgQuery(
      `UPDATE parser_crosspost_rules SET linked_scenario_id = '', updated_at = $1 WHERE linked_scenario_id = $2`,
      [new Date().toISOString(), cleanId],
      { safeMode: true, retries: 1 }
    ).catch(() => null);
  }
}

export async function toggleCrosspostRule(ruleId: string, userId: string, enabled: boolean): Promise<ParserCrosspostRule | null> {
  const existing = await getCrosspostRuleById(ruleId);
  if (!existing || existing.userId !== String(userId)) return null;
  if (enabled) {
    const channelsToVerify =
      existing.sourceChannelLabels.length > 0
        ? existing.sourceChannelLabels
        : [existing.sourceChannelLabel || existing.sourceChannelKey];
    for (const ch of channelsToVerify) {
      const verif = await verifyParserBotInChannel(ch, { forceRefresh: true });
      if (!verif.isAdmin) {
        throw new Error(verif.reason || `Бот-парсер @iismmAI не добавлен администратором в канал «${ch}».`);
      }
    }
    return resumeCrosspostRule(ruleId, userId);
  }
  return pauseCrosspostRule(ruleId, userId, { pausedUntil: null, reason: null });
}

export async function pauseCrosspostRule(
  ruleId: string,
  userId: string,
  opts: { pausedUntil?: string | null; durationMinutes?: number; reason?: string | null }
): Promise<ParserCrosspostRule | null> {
  const existing = await getCrosspostRuleById(ruleId);
  if (!existing || existing.userId !== String(userId)) return null;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let resolvedUntil: string | null = null;
  if (opts.pausedUntil && Date.parse(opts.pausedUntil) > nowMs) {
    resolvedUntil = new Date(opts.pausedUntil).toISOString();
  } else if (opts.durationMinutes && opts.durationMinutes > 0) {
    resolvedUntil = new Date(nowMs + Math.round(opts.durationMinutes * 60000)).toISOString();
  }
  const pauseReason = String(opts.reason || '').trim() || null;

  await pgQuery(
    `UPDATE parser_crosspost_rules
     SET enabled = 0, paused_until = $1, paused_at = $2, pause_reason = $3, updated_at = $2
     WHERE id = $4 AND user_id = $5`,
    [resolvedUntil || '', nowIso, pauseReason || '', ruleId, String(userId)],
    { safeMode: false, retries: 1 }
  );
  if (existing.linkedScenarioId) {
    await pauseScenarioInDb({
      scenarioId: existing.linkedScenarioId,
      userId,
      pausedUntil: resolvedUntil,
      reason: pauseReason
    }).catch(() => null);
  }
  return {
    ...existing,
    enabled: false,
    pausedUntil: resolvedUntil,
    pausedAt: nowIso,
    pauseReason,
    updatedAt: nowIso
  };
}

export async function resumeCrosspostRule(ruleId: string, userId: string): Promise<ParserCrosspostRule | null> {
  const existing = await getCrosspostRuleById(ruleId);
  if (!existing || existing.userId !== String(userId)) return null;
  const channelsToVerify =
    existing.sourceChannelLabels.length > 0
      ? existing.sourceChannelLabels
      : [existing.sourceChannelLabel || existing.sourceChannelKey];
  for (const ch of channelsToVerify) {
    const verif = await verifyParserBotInChannel(ch, { forceRefresh: true });
    if (!verif.isAdmin) {
      throw new Error(verif.reason || `Бот-парсер @iismmAI не добавлен администратором в канал «${ch}».`);
    }
  }
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_crosspost_rules
     SET enabled = 1, paused_until = '', paused_at = '', pause_reason = '', updated_at = $1
     WHERE id = $2 AND user_id = $3`,
    [nowIso, ruleId, String(userId)],
    { safeMode: false, retries: 1 }
  );
  if (existing.linkedScenarioId) {
    await resumeScenarioInDb({ scenarioId: existing.linkedScenarioId, userId }).catch(() => null);
  }
  return {
    ...existing,
    enabled: true,
    pausedUntil: null,
    pausedAt: null,
    pauseReason: null,
    updatedAt: nowIso
  };
}

export async function deleteCrosspostRule(ruleId: string, userId: string): Promise<boolean> {
  const existing = await getCrosspostRuleById(ruleId);
  if (!existing || existing.userId !== String(userId)) return false;
  await pgQuery(
    `DELETE FROM parser_crosspost_rules WHERE id = $1 AND user_id = $2`,
    [ruleId, String(userId)],
    { safeMode: false, retries: 1 }
  );
  if (existing.linkedScenarioId) {
    try {
      const db = await getPgDB();
      deleteScenarioInDb(db, existing.linkedScenarioId);
      DB.deleteScenario(existing.linkedScenarioId);
      savePgDB();
      await removeScenarioCronEntry(existing.linkedScenarioId);
    } catch {}
  }
  return true;
}

export async function markCrosspostRuleTriggered(ruleId: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await pgQuery(
    `UPDATE parser_crosspost_rules SET last_triggered_at = $1, runs_count = COALESCE(runs_count, 0) + 1, updated_at = $1 WHERE id = $2`,
    [nowIso, ruleId],
    { safeMode: true, retries: 1 }
  ).catch(() => null);
}
