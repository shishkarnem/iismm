import type { Express, Request, Response } from 'express';
import { DB } from '../db';
import { getPgDB, getUserFromPg, normalizeUserId, pgQuery } from '../db/postgres';
import { getZonedPartsInTimezone, parseScheduleDateTimeInTimezone } from '../domains/posts/postStatusHelpers';
import {
  allocateNextFreeChannelSlot,
  canonicalizeTelegramTarget,
  getChannelQueueSettings,
  listChannelQueueSettingsForUser,
  previewNextChannelSlots,
  saveChannelQueueSettings
} from '../crosspost/channelQueueService';
import {
  createOrUpdateCrosspostRule,
  deleteCrosspostRule,
  listCrosspostRules,
  pauseCrosspostRule,
  resumeCrosspostRule,
  toggleCrosspostRule
} from '../crosspost/crosspostRuleService';
import { isScenarioPausedNow } from '../../shared/scenarios/pauseScheduleHelpers';
import { processAutoResumePausedScenarios } from '../scenarios/schedule/scenarioPauseService';
import {
  ensureParserBotWebhookRegistered,
  getParserBotConfig,
  getParserBotPublicStatus,
  saveParserBotConfig,
  setupParserBotWebhook,
  toPublicParserBotStatus
} from './parserBotConfig';
import { clearParserChannelCache, verifyParserBotInChannel } from '../crosspost/parserChannelGuard';
import {
  listMonitoredChannels,
  removeMonitoredChannel,
  toggleMonitoredChannelActive
} from '../crosspost/monitoredChannelsService';
import { handleParserBotWebhookRequest } from './parserWebhookHandler';
import {
  runParserPollingCycle,
  startParserSyncTransport
} from './sync/parserPollingAndWatchdog';
import {
  parseChannelHandleInput,
  updateMonitoredChannelWithRenameReset
} from './sync/parserChannelMatcher';
import { applyItemFilters, previewRssTriggerFeed, runSingleRssScenarioPoll } from '../rss/rssTriggerService';
import { fetchAndMergeRssFeeds } from '../rss/rssFeedParser';
import { rankRssHunterDigestWithAi } from '../rss/rssAiSelector';
import { normalizeRssTriggerConfig, RSS_HUNTER_PACK_URLS } from '../../shared/rssFeedPresets';
import {
  getRecentRssSeenHistory,
  getRssFeedStateForScenario,
  resetRssSeenHistoryForScenario
} from '../rss/rssStateRepo';
import { getScenarioByIdFromDb } from '../db/sceneriesTable';
import { isGoogleAiStudioEnvironment } from '../pg/client/protalkConfig';

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);
const PRIMARY_ADMIN_EMAILS = new Set(['airoborent@gmail.com', 'shishkarnem@gmail.com']);

function resolveRequestUserId(req: Request): string {
  const raw =
    (req.headers['x-user-id'] as string) ||
    (req.body?.userId as string) ||
    (req.query?.userId as string) ||
    '';
  return String(raw).trim();
}

async function resolveParserActorRole(
  req: Request
): Promise<{ authenticated: boolean; isAdmin: boolean; userId: string }> {
  const rawUid = resolveRequestUserId(req);
  const normUid = rawUid ? normalizeUserId(rawUid) : '';

  if (!normUid && !rawUid) {
    return { authenticated: false, isAdmin: false, userId: '' };
  }

  if (PRIMARY_ADMIN_IDS.has(normUid) || PRIMARY_ADMIN_IDS.has(rawUid)) {
    return { authenticated: true, isAdmin: true, userId: normUid || rawUid };
  }

  try {
    await getPgDB().catch(() => null);
    const pgUser = (normUid ? getUserFromPg(normUid) : null) || (rawUid ? getUserFromPg(rawUid) : null);
    const memUser = (normUid ? DB.getUserById(normUid) : null) || (rawUid ? DB.getUserById(rawUid) : null);
    const role = String(pgUser?.role || memUser?.role || '').trim().toLowerCase();
    const email = String(pgUser?.email || memUser?.email || '').trim().toLowerCase();
    if (role === 'admin' || role === 'superadmin' || (email && PRIMARY_ADMIN_EMAILS.has(email))) {
      return { authenticated: true, isAdmin: true, userId: normUid || rawUid };
    }
    const dbRes = await pgQuery<{ role?: string; email?: string }>(
      `SELECT role, email FROM users WHERE id = $1 OR id = $2 LIMIT 1`,
      [normUid || rawUid, rawUid || normUid],
      { safeMode: true, timeoutMs: 3000, retries: 0 }
    );
    const row = dbRes?.rows?.[0];
    const dbRole = String(row?.role || '').trim().toLowerCase();
    const dbEmail = String(row?.email || '').trim().toLowerCase();
    if (dbRole === 'admin' || dbRole === 'superadmin' || (dbEmail && PRIMARY_ADMIN_EMAILS.has(dbEmail))) {
      return { authenticated: true, isAdmin: true, userId: normUid || rawUid };
    }
  } catch {}

  return { authenticated: true, isAdmin: false, userId: normUid || rawUid };
}

function resolveBaseOrigin(req: Request): string {
  const rawHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
  const host = rawHost.split(',')[0].trim();
  const rawProto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
  const protocol = rawProto.split(',')[0].trim();
  if (host) return `${protocol}://${host}`;
  return String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function registerParserAndCrosspostRoutes(app: Express): void {
  // Public Telegram Webhook for @iismmAI (verified internally via X-Telegram-Bot-Api-Secret-Token)
  app.post('/api/telegram/parser-webhook', handleParserBotWebhookRequest);

  app.get('/api/parser/bot-status', async (req: Request, res: Response) => {
    try {
      const [actor, status] = await Promise.all([
        resolveParserActorRole(req),
        getParserBotPublicStatus()
      ]);
      res.json({
        success: true,
        bot: actor.isAdmin
          ? status
          : {
              ...status,
              maskedToken: '',
              webhookUrl: '',
              proxyType: ''
            }
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка получения статуса бота-парсера' });
    }
  });

  app.post('/api/parser/setup-webhook', async (req: Request, res: Response) => {
    try {
      const actor = await resolveParserActorRole(req);
      if (!actor.authenticated) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      if (!actor.isAdmin) {
        res.status(403).json({ error: 'Управление вебхуком доступно только администратору' });
        return;
      }
      const rawOrigin = String(req.body?.baseUrl || '').trim() || resolveBaseOrigin(req);
      const isEphemeralOrigin =
        !rawOrigin || /localhost|127\.0\.0\.1|ais-dev-|ais-pre-/i.test(rawOrigin);
      const origin =
        isEphemeralOrigin && req.body?.allowPreviewWebhook !== true
          ? String(process.env.PUBLIC_APP_URL || 'https://iismm.ru').trim().replace(/\/+$/, '')
          : rawOrigin.replace(/\/+$/, '');
      const result = await setupParserBotWebhook(origin);
      if (result.success) {
        await startParserSyncTransport().catch(() => null);
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось активировать вебхук бота-парсера' });
    }
  });

  app.post('/api/parser/sync-mode', async (req: Request, res: Response) => {
    try {
      const actor = await resolveParserActorRole(req);
      if (!actor.authenticated) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      if (!actor.isAdmin) {
        res.status(403).json({ error: 'Изменение режима синхронизации доступно только администратору' });
        return;
      }
      const mode = req.body?.syncMode === 'webhook' ? 'webhook' : 'polling';
      const proxyType = req.body?.proxyType ? String(req.body.proxyType) : undefined;
      const apiBaseUrl = req.body?.apiBaseUrl ? String(req.body.apiBaseUrl) : undefined;
      const cfg = await saveParserBotConfig({
        syncMode: mode,
        ...(proxyType ? { proxyType } : {}),
        ...(apiBaseUrl ? { apiBaseUrl } : {})
      });
      await startParserSyncTransport().catch(() => null);
      const pollRes = mode === 'polling' && req.body?.pollNow ? await runParserPollingCycle() : undefined;
      res.json({ success: true, bot: toPublicParserBotStatus(cfg), pollResult: pollRes });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка обновления режима синхронизации' });
    }
  });

  app.get('/api/parser/system-logs', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const limit = Math.min(200, Math.max(10, Number(req.query.limit || 50)));
      const logsRes = await pgQuery<any>(
        `SELECT * FROM system_logs ORDER BY created_at DESC LIMIT $1`,
        [limit],
        { safeMode: true, retries: 1 }
      );
      res.json({ success: true, logs: logsRes.rows || [] });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки системных логов' });
    }
  });

  app.post('/api/parser/check-channel-admin', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const rawChannel = String(req.body?.channel || '').trim();
      const previousKey = req.body?.previousKey ? String(req.body.previousKey).trim() : undefined;
      if (!rawChannel) {
        res.status(400).json({ error: 'Укажите @username или ID канала' });
        return;
      }

      if (previousKey) clearParserChannelCache(previousKey);
      const parsed = parseChannelHandleInput(rawChannel);
      const check = await verifyParserBotInChannel(parsed.lookupTarget, { forceRefresh: true });
      if (check.memberStatus === 'bot_not_configured') {
        res.status(400).json({ error: check.reason || 'Бот-парсер не настроен' });
        return;
      }

      const savedMonitored = await updateMonitoredChannelWithRenameReset({
        userId: uid,
        previousKey,
        rawInput: rawChannel,
        resolvedChatId: check.chatId || parsed.chatId,
        resolvedUsername: check.chatUsername || parsed.username,
        resolvedTitle: check.chatTitle || check.chatUsername || parsed.lookupTarget,
        botUsername: check.botUsername || '@iismmAI',
        isAdmin: check.isAdmin,
        memberStatus: check.memberStatus
      }).catch(() => null);

      if (check.chatId) clearParserChannelCache(check.chatId);
      if (check.chatUsername) clearParserChannelCache(check.chatUsername);

      // Ensure bot-wide webhook is active automatically whenever a channel is verified
      if (check.isAdmin) {
        const cfg = await getParserBotConfig(false).catch(() => null);
        if (cfg && cfg.syncMode === 'webhook' && !cfg.webhookActive) {
          void ensureParserBotWebhookRegistered('https://iismm.ru').catch(() => null);
        }
      }

      res.json({
        success: true,
        isAdmin: check.isAdmin,
        memberStatus: check.memberStatus,
        chatId: check.chatId || '',
        chatTitle: check.chatTitle || parsed.lookupTarget,
        chatUsername: check.chatUsername || check.channelInput || parsed.lookupTarget,
        botUsername: check.botUsername || '@iismmAI',
        monitoredChannel: savedMonitored,
        error: !check.isAdmin ? check.reason : undefined
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось проверить права бота в канале' });
    }
  });

  app.get('/api/parser/monitored-channels', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const channels = await listMonitoredChannels(uid);
      res.json({ success: true, channels });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки каналов парсера' });
    }
  });

  app.post('/api/parser/monitored-channels/:channelKey/toggle', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const channelKey = decodeURIComponent(String(req.params.channelKey || ''));
      const isActive = req.body?.isActive !== false;
      const ok = await toggleMonitoredChannelActive(channelKey, uid, isActive);
      res.json({ success: ok, isActive });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка переключения активности канала' });
    }
  });

  app.delete('/api/parser/monitored-channels/:channelKey', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const channelKey = decodeURIComponent(String(req.params.channelKey || ''));
      const removed = await removeMonitoredChannel(channelKey, uid);
      clearParserChannelCache(channelKey);
      res.json({ success: removed });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка удаления канала из мониторинга' });
    }
  });

  // Crosspost Rules CRUD
  app.get('/api/parser/crosspost-rules', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const rules = await listCrosspostRules(uid);
      res.json({ success: true, rules });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки правил кросспостинга' });
    }
  });

  app.post('/api/parser/crosspost-rules', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const b = req.body || {};
      const saved = await createOrUpdateCrosspostRule({
        id: b.id,
        userId: uid,
        title: b.title,
        enabled: b.enabled,
        sourceChannel: b.sourceChannel,
        sourceChannels: b.sourceChannels,
        targetChannel: b.targetChannel,
        deliveryMode: b.deliveryMode,
        rewriteEnabled: b.rewriteEnabled,
        useStyle: b.useStyle,
        styleId: b.styleId,
        styleTitle: b.styleTitle,
        rewritePrompt: b.rewritePrompt,
        messageFormat: b.messageFormat,
        includeSourceLink: b.includeSourceLink,
        saveToPosts: b.saveToPosts,
        useSourceImageReferences: b.useSourceImageReferences,
        sourceMediaMode: b.sourceMediaMode,
        autoCreateScenario: b.autoCreateScenario
      });
      res.json({ success: true, ...saved });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Не удалось сохранить правило кросспостинга' });
    }
  });

  app.put('/api/parser/crosspost-rules/:id', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const id = String(req.params.id || '').trim();
      const b = req.body || {};
      if (b.enabled !== undefined && Object.keys(b).filter((k) => k !== 'userId').length === 1) {
        const toggled = await toggleCrosspostRule(id, uid, Boolean(b.enabled));
        if (!toggled) {
          res.status(404).json({ error: 'Правило не найдено' });
          return;
        }
        res.json({ success: true, rule: toggled });
        return;
      }
      const saved = await createOrUpdateCrosspostRule({
        id,
        userId: uid,
        title: b.title,
        enabled: b.enabled,
        sourceChannel: b.sourceChannel,
        sourceChannels: b.sourceChannels,
        targetChannel: b.targetChannel,
        deliveryMode: b.deliveryMode,
        rewriteEnabled: b.rewriteEnabled,
        useStyle: b.useStyle,
        styleId: b.styleId,
        styleTitle: b.styleTitle,
        rewritePrompt: b.rewritePrompt,
        messageFormat: b.messageFormat,
        includeSourceLink: b.includeSourceLink,
        saveToPosts: b.saveToPosts,
        useSourceImageReferences: b.useSourceImageReferences,
        sourceMediaMode: b.sourceMediaMode,
        autoCreateScenario: b.autoCreateScenario
      });
      res.json({ success: true, ...saved });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Ошибка обновления правила' });
    }
  });

  app.post('/api/parser/crosspost-rules/:id/pause', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const paused = await pauseCrosspostRule(String(req.params.id || '').trim(), uid, {
        pausedUntil: req.body?.pausedUntil ?? null,
        durationMinutes:
          req.body?.durationMinutes !== undefined ? Number(req.body.durationMinutes) : undefined,
        reason: req.body?.reason ?? null
      });
      if (!paused) {
        res.status(404).json({ error: 'Правило не найдено' });
        return;
      }
      res.json({ success: true, rule: paused });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Не удалось поставить правило на паузу' });
    }
  });

  app.post('/api/parser/crosspost-rules/:id/resume', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const resumed = await resumeCrosspostRule(String(req.params.id || '').trim(), uid);
      if (!resumed) {
        res.status(404).json({ error: 'Правило не найдено' });
        return;
      }
      res.json({ success: true, rule: resumed });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Не удалось возобновить правило' });
    }
  });

  app.delete('/api/parser/crosspost-rules/:id', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const ok = await deleteCrosspostRule(String(req.params.id || ''), uid);
      if (!ok) {
        res.status(404).json({ error: 'Правило не найдено' });
        return;
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка удаления правила' });
    }
  });

  // Channel Queue Settings & Preview
  app.get('/api/channel-queue/settings', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const channel = String(req.query.channel || '').trim();
      if (channel) {
        const settings = await getChannelQueueSettings(channel, uid);
        const upcoming = await previewNextChannelSlots(channel, uid, 5);
        res.json({ success: true, settings, upcoming });
        return;
      }
      const list = await listChannelQueueSettingsForUser(uid);
      res.json({ success: true, settingsList: list });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Ошибка загрузки настроек очереди канала' });
    }
  });

  app.post('/api/channel-queue/settings', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const b = req.body || {};
      const rawChannel = String(b.channel || b.channelKey || '').trim();
      if (!rawChannel) {
        res.status(400).json({ error: 'Укажите канал для настройки очереди' });
        return;
      }
      const saved = await saveChannelQueueSettings({
        rawChannel,
        userId: uid,
        channelLabel: b.channelLabel,
        enabled: b.enabled,
        timezone: b.timezone,
        slots: b.slots,
        daysOfWeek: b.daysOfWeek,
        minIntervalMinutes: b.minIntervalMinutes,
        defaultDeliveryMode: b.defaultDeliveryMode
      });
      const upcoming = await previewNextChannelSlots(rawChannel, uid, 5);
      res.json({ success: true, settings: saved, upcoming });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось сохранить расписание очереди канала' });
    }
  });

  // Place an existing or edited post into its channel's next unoccupied time slot
  app.post('/api/posts/:id/enqueue-channel', async (req: Request, res: Response) => {
    try {
      await getPgDB();
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const postId = String(req.params.id || '').trim();
      const existing = DB.getDayRequestById(postId);
      if (!existing) {
        res.status(404).json({ error: 'Пост не найден' });
        return;
      }
      if (existing.userId && String(existing.userId) !== uid) {
        res.status(403).json({ error: 'Нет прав на редактирование этого поста' });
        return;
      }

      const b = req.body || {};
      const rawChan =
        String(b.channel || '').trim() ||
        (Array.isArray(b.channels) && b.channels[0]) ||
        existing.channel ||
        (Array.isArray(existing.channels) && existing.channels[0]) ||
        '';
      if (!rawChan) {
        res.status(400).json({ error: 'Выберите канал для постановки в очередь' });
        return;
      }

      const slot = await allocateNextFreeChannelSlot({
        rawChannel: String(rawChan),
        userId: uid
      });
      const zoned = getZonedPartsInTimezone(slot.scheduledDate, slot.timezone);
      const exactDateTime =
        slot.exactDateTimeLocal ||
        `${zoned.year}-${pad2(zoned.month)}-${pad2(zoned.day)}T${pad2(zoned.hours)}:${pad2(zoned.minutes)}`;
      const triggerSchedule = {
        ...(existing.triggerSchedule || {}),
        enabled: true,
        frequency: 'once' as const,
        exactDateTime,
        timezone: slot.timezone,
        notifyUser: true
      };

      const targetChannels = Array.isArray(b.channels) && b.channels.length > 0
        ? b.channels
        : Array.isArray(existing.channels) && existing.channels.length > 0
        ? existing.channels
        : [String(rawChan)];

      const updatedPost = await DB.updateDayRequestAsync(postId, {
        ...(typeof b.title === 'string' ? { title: b.title } : {}),
        ...(typeof b.postText === 'string' ? { postText: b.postText } : {}),
        channels: targetChannels,
        channel: targetChannels[0],
        triggerSchedule,
        scheduledTime: slot.scheduledIso,
        status: 'запланирован'
      });

      DB.addPublication({
        id: updatedPost.id,
        userId: uid,
        promptId: updatedPost.id,
        promptTitle: updatedPost.title,
        category: updatedPost.category || 'Очередь канала',
        text: updatedPost.postText,
        channel: targetChannels.join(', '),
        status: false,
        statusType: 'scheduled',
        scheduledFor: slot.scheduledIso,
        publishedAt: slot.scheduledIso,
        response: `Поставлено в очередь канала (${slot.humanLabel})`,
        attachmentType: updatedPost.attachmentType || 'none',
        attachmentUrl: updatedPost.attachmentUrl || '',
        attachmentUrls: updatedPost.attachmentUrls || [],
        inlineButtons: updatedPost.inlineButtons || [],
        messageFormat: updatedPost.messageFormat || 'v2',
        signature: updatedPost.signature || '',
        triggerSchedule,
        skipPostsTable: true
      });

      res.json({
        success: true,
        post: updatedPost,
        slot: {
          scheduledIso: slot.scheduledIso,
          exactDateTimeLocal: exactDateTime,
          timezone: slot.timezone,
          humanLabel: slot.humanLabel,
          channelKey: canonicalizeTelegramTarget(String(rawChan))
        }
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось поставить пост в очередь канала' });
    }
  });

  // Live preview & validation for External RSS trigger node
  app.post('/api/rss-trigger/preview', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const result = await previewRssTriggerFeed(req.body || {}, {
        scenarioId: req.body?.scenarioId ? String(req.body.scenarioId) : undefined,
        userId: normalizeUserId(uid)
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось проверить Rss-ленту' });
    }
  });

  app.get('/api/rss-trigger/status/:scenarioId', async (req: Request, res: Response) => {
    try {
      const actor = await resolveParserActorRole(req);
      if (!actor.authenticated) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const scenarioId = String(req.params.scenarioId || '').trim();
      const db = await getPgDB();
      await processAutoResumePausedScenarios(db).catch(() => 0);
      const scen =
        DB.getScenarios().find((s) => s.id === scenarioId) ||
        getScenarioByIdFromDb(db, scenarioId);
      if (!scen) {
        res.status(404).json({ error: 'Сценарий не найден' });
        return;
      }
      if (!actor.isAdmin && normalizeUserId(String(scen.userId || '')) !== actor.userId) {
        res.status(403).json({ error: 'Нет доступа к этому сценарию' });
        return;
      }

      const [state, seenHistory] = await Promise.all([
        getRssFeedStateForScenario(scenarioId).catch(() => null),
        getRecentRssSeenHistory(scenarioId, 10).catch(() => [])
      ]);
      const rssNode = (scen.nodes || []).find((n: any) => n?.type === 'trigger_rss_feed');
      res.json({
        ok: true,
        scenarioId,
        scenarioEnabled: !isScenarioPausedNow(scen),
        pausedUntil: scen.pausedUntil || null,
        pausedAt: scen.pausedAt || null,
        pauseReason: scen.pauseReason || null,
        isPreviewSandbox: isGoogleAiStudioEnvironment(),
        checkIntervalMinutes: Math.max(5, Number(rssNode?.config?.rssCheckIntervalMinutes ?? 5) || 5),
        state,
        seenHistory
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось получить статус Rss-поллера' });
    }
  });

  app.post('/api/rss-trigger/check-now', async (req: Request, res: Response) => {
    try {
      const actor = await resolveParserActorRole(req);
      if (!actor.authenticated) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const scenarioId = String(req.body?.scenarioId || '').trim();
      const dryRun = req.body?.dryRun !== false;
      const db = await getPgDB();
      const scen = getScenarioByIdFromDb(db, scenarioId);
      if (!scen) {
        res.status(404).json({ error: 'Сценарий не найден' });
        return;
      }
      if (!actor.isAdmin && normalizeUserId(String(scen.userId || '')) !== actor.userId) {
        res.status(403).json({ error: 'Нет доступа к этому сценарию' });
        return;
      }

      // Allow UI live-check with latest unsaved node config overrides when provided
      const patchedScen = req.body?.nodeConfig
        ? {
            ...scen,
            nodes: (scen.nodes || []).map((n: any) =>
              n?.type === 'trigger_rss_feed' ? { ...n, config: { ...(n.config || {}), ...req.body.nodeConfig } } : n
            )
          }
        : scen;

      const pollRes = await runSingleRssScenarioPoll({
        scenario: patchedScen,
        dryRun,
        force: true
      });
      const [state, seenHistory] = await Promise.all([
        getRssFeedStateForScenario(scenarioId).catch(() => null),
        getRecentRssSeenHistory(scenarioId, 10).catch(() => [])
      ]);
      res.json({
        ok: true,
        pollResult: pollRes,
        state,
        seenHistory
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось выполнить проверку обновлений Rss' });
    }
  });

  app.post('/api/rss-trigger/reset-seen', async (req: Request, res: Response) => {
    try {
      const actor = await resolveParserActorRole(req);
      if (!actor.authenticated) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const scenarioId = String(req.body?.scenarioId || '').trim();
      const db = await getPgDB();
      const scen = getScenarioByIdFromDb(db, scenarioId);
      if (!scen) {
        res.status(404).json({ error: 'Сценарий не найден' });
        return;
      }
      if (!actor.isAdmin && normalizeUserId(String(scen.userId || '')) !== actor.userId) {
        res.status(403).json({ error: 'Нет доступа к этому сценарию' });
        return;
      }
      const removedCount = await resetRssSeenHistoryForScenario(
        scenarioId,
        normalizeUserId(String(scen.userId || actor.userId))
      );
      const state = await getRssFeedStateForScenario(scenarioId).catch(() => null);
      res.json({
        ok: true,
        removedCount,
        state,
        seenHistory: []
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось сбросить историю Rss' });
    }
  });

  // Ranked TOP-5 viral tech stories digest (ТАКС | RSS Hunter)
  app.post('/api/rss-trigger/hunter-digest', async (req: Request, res: Response) => {
    try {
      const uid = resolveRequestUserId(req);
      if (!uid) {
        res.status(401).json({ error: 'Требуется авторизация пользователя' });
        return;
      }
      const rawUrls = Array.isArray(req.body?.rssUrls)
        ? req.body.rssUrls.map((u: any) => String(u || '').trim()).filter((u: string) => /^https?:\/\//i.test(u))
        : [];
      const urls = rawUrls.length > 0 ? rawUrls : RSS_HUNTER_PACK_URLS;
      const windowHours = Math.max(1, Math.min(168, Number(req.body?.windowHours || 24) || 24));
      const fetched = await fetchAndMergeRssFeeds(urls);
      const filterCfg = normalizeRssTriggerConfig({
        rssUrls: urls,
        rssMaxAgeHours: windowHours,
        rssMaxAgeDays: Math.max(1, Math.min(7, Math.ceil(windowHours / 24))),
        rssIncludeKeywords: req.body?.rssIncludeKeywords || '',
        rssExcludeKeywords: req.body?.rssExcludeKeywords || ''
      });
      const fresh24 = applyItemFilters(fetched.items, filterCfg);
      const usedArchiveFallback = fresh24.length === 0 && fetched.items.length > 0;
      const pool = usedArchiveFallback
        ? applyItemFilters(fetched.items, { ...filterCfg, maxAgeHours: 0, includeKeywords: '' })
        : fresh24;
      const digest = await rankRssHunterDigestWithAi({
        items: pool,
        totalFeeds: fetched.totalFeeds,
        respondedFeeds: fetched.respondedCount,
        notModifiedCount: fetched.notModifiedCount,
        feedErrors: fetched.feedErrors,
        totalRawCount: fetched.totalRawCount,
        windowHours,
        usedArchiveFallback,
        userId: normalizeUserId(uid)
      });
      res.json(digest);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не удалось собрать дайджест RSS Hunter' });
    }
  });
}
