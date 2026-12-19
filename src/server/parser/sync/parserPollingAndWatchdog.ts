import { pgQuery, savePgDB } from '../../db/postgres';
import { fetchTelegramBotApi } from '../../telegram/apiEndpointFallback';
import { isGoogleAiStudioEnvironment } from '../../pg/client/protalkConfig';
import { ensureParserSchema } from '../parserSchema';
import {
  ensureParserBotWebhookRegistered,
  getParserBotConfig,
  saveParserBotConfig,
  writeSystemLog
} from '../parserBotConfig';

export type IncomingTelegramUpdateHandler = (update: any) => Promise<void>;

let registeredUpdateHandler: IncomingTelegramUpdateHandler | null = null;
let pollingTimer: NodeJS.Timeout | null = null;
let watchdogTimer: NodeJS.Timeout | null = null;
let localPollBusy = false;
let localWatchdogBusy = false;

const LOCK_ROW_ID = 'parser_poll_lock';
const LOCK_TTL_MS = 45_000;
const ALERT_COOLDOWN_MS = 15 * 60 * 1000;
const INSTANCE_ID = `inst_${process.pid}_${Math.random().toString(36).slice(2, 7)}`;

export function registerParserUpdateHandler(handler: IncomingTelegramUpdateHandler): void {
  registeredUpdateHandler = handler;
}

async function acquireDistributedPollingLock(): Promise<boolean> {
  await ensureParserSchema();
  const nowMs = Date.now();
  const cutoffMs = nowMs - LOCK_TTL_MS;
  const lockVal = JSON.stringify({ owner: INSTANCE_ID, lockedAtMs: nowMs, lockedAt: new Date(nowMs).toISOString() });

  try {
    // Seed row if not present
    await pgQuery(
      `INSERT INTO telegram_bot_config (id, config_json) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [LOCK_ROW_ID, JSON.stringify({ owner: '', lockedAtMs: 0 })],
      { safeMode: true, retries: 1 }
    );

    const rows = await pgQuery<{ config_json: string }>(
      `SELECT config_json FROM telegram_bot_config WHERE id = $1 LIMIT 1`,
      [LOCK_ROW_ID],
      { safeMode: true, retries: 1 }
    );
    const raw = rows.rows?.[0]?.config_json;
    let parsed: any = {};
    try {
      parsed = typeof raw === 'string' ? JSON.parse(raw) : raw || {};
    } catch {}

    const activeOwner = String(parsed?.owner || '');
    const activeAt = Number(parsed?.lockedAtMs || 0);
    if (activeOwner && activeOwner !== INSTANCE_ID && activeAt > cutoffMs) {
      return false;
    }

    await pgQuery(
      `UPDATE telegram_bot_config SET config_json = $1 WHERE id = $2`,
      [lockVal, LOCK_ROW_ID],
      { safeMode: false, retries: 1 }
    );
    return true;
  } catch {
    return true;
  }
}

async function releaseDistributedPollingLock(): Promise<void> {
  try {
    await pgQuery(
      `UPDATE telegram_bot_config SET config_json = $1 WHERE id = $2`,
      [JSON.stringify({ owner: '', lockedAtMs: 0 }), LOCK_ROW_ID],
      { safeMode: true, retries: 1 }
    );
  } catch {}
}

async function notifyAdminPollingFailureIfNeeded(errorText: string): Promise<void> {
  try {
    const cfg = await getParserBotConfig(true);
    const nextCount = Number(cfg.consecutivePollErrors || 0) + 1;
    const lastAlertMs = cfg.lastPollAlertAt ? Date.parse(cfg.lastPollAlertAt) : 0;
    const nowMs = Date.now();
    const shouldAlert =
      nextCount >= 3 &&
      Boolean(cfg.adminChatId) &&
      (!lastAlertMs || Number.isNaN(lastAlertMs) || nowMs - lastAlertMs >= ALERT_COOLDOWN_MS);

    await saveParserBotConfig({
      consecutivePollErrors: nextCount,
      ...(shouldAlert ? { lastPollAlertAt: new Date(nowMs).toISOString() } : {})
    });

    await writeSystemLog('ERROR', `Polling getUpdates error (#${nextCount}): ${errorText}`);

    if (shouldAlert && cfg.adminChatId && cfg.botToken) {
      await fetchTelegramBotApi({
        primaryBase: cfg.apiBaseUrl,
        proxyType: cfg.proxyType,
        token: cfg.botToken,
        endpoint: 'sendMessage',
        timeoutMs: 10000,
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cfg.adminChatId,
            text: `⚠️ Сбой синхронизации бота-парсера (${nextCount} ошибки подряд):\n${errorText.slice(0, 300)}`
          })
        })
      }).catch(() => null);
    }
  } catch {}
}

async function fetchUpdatesBatch(offset: number, timeout: number, limit = 50): Promise<any[]> {
  const cfg = await getParserBotConfig(false);
  if (!cfg.botToken) return [];

  const callGetUpdates = () =>
    fetchTelegramBotApi({
      primaryBase: cfg.apiBaseUrl,
      proxyType: cfg.proxyType,
      token: cfg.botToken,
      endpoint: 'getUpdates',
      timeoutMs: Math.max(15000, (timeout + 10) * 1000),
      buildInit: () => ({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(offset > 0 ? { offset } : {}),
          limit,
          timeout,
          allowed_updates: ['message', 'channel_post', 'edited_channel_post', 'callback_query']
        })
      })
    });

  let res = await callGetUpdates();
  if (!res?.ok && (res?.error_code === 409 || /webhook is active/i.test(String(res?.description || '')))) {
    await writeSystemLog('WARN', 'Обнаружен активный webhook при polling (409) — снимаем без потери обновлений');
    await fetchTelegramBotApi({
      primaryBase: cfg.apiBaseUrl,
      proxyType: cfg.proxyType,
      token: cfg.botToken,
      endpoint: 'deleteWebhook',
      timeoutMs: 10000,
      buildInit: () => ({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ drop_pending_updates: false })
      })
    }).catch(() => null);
    await saveParserBotConfig({ webhookActive: false }).catch(() => null);
    res = await callGetUpdates();
  }

  if (!res?.ok) {
    throw new Error(res?.description || 'Telegram getUpdates failed');
  }

  return Array.isArray(res.result) ? res.result : [];
}

async function commitTelegramOffsetImmediate(nextOffset: number): Promise<void> {
  if (!Number.isFinite(nextOffset) || nextOffset <= 0) return;
  const cfg = await getParserBotConfig(false);
  if (!cfg.botToken) return;
  await fetchTelegramBotApi({
    primaryBase: cfg.apiBaseUrl,
    proxyType: cfg.proxyType,
    token: cfg.botToken,
    endpoint: 'getUpdates',
    timeoutMs: 8000,
    buildInit: () => ({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offset: nextOffset, limit: 1, timeout: 0 })
    })
  }).catch(() => null);
  await saveParserBotConfig({ lastUpdateId: nextOffset }).catch(() => null);
}

function hasAnyMediaGroupInUpdates(updates: any[]): boolean {
  return updates.some((u) => {
    const msg = u?.channel_post || u?.edited_channel_post || u?.message;
    return Boolean(msg?.media_group_id);
  });
}

async function drainAndProcessUpdates(initialUpdates: any[]): Promise<void> {
  if (!initialUpdates.length) return;
  const allUpdates = [...initialUpdates];
  let maxUpdateId = Math.max(...allUpdates.map((u) => Number(u?.update_id || 0)));

  // Bounded multi-round album tail fetch so multi-photo/video albums (up to 10 items) arrive together
  if (hasAnyMediaGroupInUpdates(allUpdates) && maxUpdateId > 0) {
    const tailDeadlineMs = Date.now() + 8000;
    let emptyRounds = 0;
    while (Date.now() < tailDeadlineMs && emptyRounds < 2) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const tail = await fetchUpdatesBatch(maxUpdateId + 1, 0, 50);
        if (tail.length > 0) {
          emptyRounds = 0;
          allUpdates.push(...tail);
          const tailMax = Math.max(...tail.map((u) => Number(u?.update_id || 0)));
          if (tailMax > maxUpdateId) {
            maxUpdateId = tailMax;
          }
        } else {
          emptyRounds += 1;
        }
      } catch {
        break;
      }
    }
  }

  const sorted = allUpdates.sort((a, b) => Number(a?.update_id || 0) - Number(b?.update_id || 0));
  let highestHandledUpdateId = 0;
  for (const upd of sorted) {
    const uid = Number(upd?.update_id || 0);
    if (registeredUpdateHandler) {
      try {
        await registeredUpdateHandler(upd);
        if (uid > highestHandledUpdateId) highestHandledUpdateId = uid;
      } catch (err: any) {
        console.warn('[ParserPolling] Update handler error (offset held for retry):', err?.message || err);
        break;
      }
    } else if (uid > highestHandledUpdateId) {
      highestHandledUpdateId = uid;
    }
  }

  // Commit Telegram offset ONLY AFTER updates were handed off cleanly (idempotent dedup guards retries)
  if (highestHandledUpdateId > 0) {
    await commitTelegramOffsetImmediate(highestHandledUpdateId + 1);
  }
}

export async function runParserPollingCycle(): Promise<{ ok: boolean; count: number; skippedReason?: string }> {
  if (localPollBusy) return { ok: true, count: 0, skippedReason: 'local_busy' };
  localPollBusy = true;

  try {
    const cfg = await getParserBotConfig(true);
    if (!cfg.botToken) return { ok: false, count: 0, skippedReason: 'no_token' };
    if (cfg.syncMode !== 'polling') return { ok: true, count: 0, skippedReason: 'not_polling_mode' };

    const acquired = await acquireDistributedPollingLock();
    if (!acquired) return { ok: true, count: 0, skippedReason: 'distributed_lock_held' };

    try {
      const updates = await fetchUpdatesBatch(Number(cfg.lastUpdateId || 0), 0, 50);
      if (cfg.consecutivePollErrors > 0) {
        await saveParserBotConfig({ consecutivePollErrors: 0 }).catch(() => null);
      }
      if (updates.length > 0) {
        await drainAndProcessUpdates(updates);
      }
      savePgDB();
      return { ok: true, count: updates.length };
    } finally {
      await releaseDistributedPollingLock();
    }
  } catch (err: any) {
    await notifyAdminPollingFailureIfNeeded(String(err?.message || err || 'Unknown error'));
    return { ok: false, count: 0, skippedReason: String(err?.message || err) };
  } finally {
    localPollBusy = false;
  }
}

/**
 * 2-minute stuck-webhook watchdog for webhook mode:
 * If Telegram reports pending_update_count > 0 AND last_error_message,
 * temporarily removes webhook (drop_pending_updates=false), drains updates, and restores webhook.
 */
export async function runWebhookStuckWatchdog(): Promise<void> {
  if (localWatchdogBusy) return;
  localWatchdogBusy = true;
  try {
    const cfg = await getParserBotConfig(true);
    if (!cfg.botToken || cfg.syncMode !== 'webhook' || !cfg.webhookUrl) return;

    const info = await fetchTelegramBotApi({
      primaryBase: cfg.apiBaseUrl,
      proxyType: cfg.proxyType,
      token: cfg.botToken,
      endpoint: 'getWebhookInfo',
      timeoutMs: 12000
    });
    const pending = Number(info?.result?.pending_update_count || 0);
    const lastErr = String(info?.result?.last_error_message || '').trim();
    if (!info?.ok || pending <= 0 || !lastErr) return;

    const acquired = await acquireDistributedPollingLock();
    if (!acquired) return;

    try {
      await writeSystemLog(
        'WARN',
        `Watchdog обнаружил ${pending} застрявших обновлений на webhook (${lastErr}), выполняем сброс и выгрузку`
      );
      await fetchTelegramBotApi({
        primaryBase: cfg.apiBaseUrl,
        proxyType: cfg.proxyType,
        token: cfg.botToken,
        endpoint: 'deleteWebhook',
        timeoutMs: 10000,
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ drop_pending_updates: false })
        })
      });

      const updates = await fetchUpdatesBatch(0, 0, 50);
      if (updates.length > 0) {
        await drainAndProcessUpdates(updates);
      }

      await fetchTelegramBotApi({
        primaryBase: cfg.apiBaseUrl,
        proxyType: cfg.proxyType,
        token: cfg.botToken,
        endpoint: 'setWebhook',
        timeoutMs: 12000,
        buildInit: () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: cfg.webhookUrl,
            secret_token: cfg.webhookSecret,
            allowed_updates: ['message', 'channel_post', 'edited_channel_post', 'callback_query'],
            drop_pending_updates: false
          })
        })
      });
    } finally {
      await releaseDistributedPollingLock();
    }
  } catch (err: any) {
    console.warn('[ParserWatchdog] Warning:', err?.message || err);
  } finally {
    localWatchdogBusy = false;
  }
}

export async function startParserSyncTransport(): Promise<void> {
  if (pollingTimer) clearInterval(pollingTimer);
  if (watchdogTimer) clearInterval(watchdogTimer);

  // Ephemeral AI Studio dev/preview sandboxes share @iismmAI and Cloud DB with production iismm.ru.
  // Never run getUpdates polling or watchdog in preview unless PARSER_POLLING_IN_PREVIEW=1,
  // regardless of whether production uses polling or webhook mode!
  if (isGoogleAiStudioEnvironment() && process.env.PARSER_POLLING_IN_PREVIEW !== '1') {
    console.log(
      '[ParserSync] Preview sandbox detected; skipping Telegram getUpdates/watchdog loop so production (iismm.ru) never loses updates.'
    );
    return;
  }

  const cfg = await getParserBotConfig(true).catch(() => null);
  if (!cfg || !cfg.botToken) return;

  if (cfg.syncMode === 'webhook') {
    await ensureParserBotWebhookRegistered('https://iismm.ru').catch((e) =>
      console.warn('[ParserWebhook] Startup ensure warning:', e)
    );
    watchdogTimer = setInterval(() => {
      void runWebhookStuckWatchdog();
    }, 120_000);
    console.log('[ParserSync] Started in WEBHOOK mode with 2-minute stuck-update watchdog.');
  } else {
    setTimeout(() => {
      void runParserPollingCycle();
    }, 4000);
    pollingTimer = setInterval(() => {
      void runParserPollingCycle();
    }, 20_000);
    console.log('[ParserSync] Started in POLLING mode (20s EU-proxy getUpdates + distributed DB lock).');
  }
}
