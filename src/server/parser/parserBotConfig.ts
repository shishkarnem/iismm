import crypto from 'crypto';
import { getPgDB, pgQuery, savePgDB } from '../db/postgres';
import { fetchTelegramBotApi, TELEGRAM_GATEWAY_PRESETS } from '../telegram/apiEndpointFallback';

export const PARSER_BOT_CONFIG_ID = 'parser_bot';

export type ParserSyncMode = 'polling' | 'webhook';

export interface ParserBotConfig {
  botToken: string;
  botUsername: string;
  botId: string;
  botName: string;
  syncMode: ParserSyncMode;
  webhookUrl: string;
  webhookSecret: string;
  webhookActive: boolean;
  proxyType: string;
  apiBaseUrl: string;
  adminChatId: string;
  lastUpdateId: number;
  consecutivePollErrors: number;
  lastPollAlertAt: string;
  updatedAt: string;
}

export interface ParserBotPublicStatus {
  isTokenConfigured: boolean;
  maskedToken: string;
  botUsername: string;
  botId: string;
  botName: string;
  syncMode: ParserSyncMode;
  proxyType: string;
  webhookUrl: string;
  webhookActive: boolean;
  updatedAt: string;
}

const INITIAL_PARSER_BOT_TOKEN = '9148252558:AAGd02Kpskwg3z2-QEv0fFKD7vWWRy0mKV4';
const INITIAL_PARSER_BOT_USERNAME = '@iismmAI';

let cachedConfig: ParserBotConfig | null = null;
let cachedFromPersistentDb = false;

function maskBotToken(token: string): string {
  const clean = String(token || '').trim();
  if (!clean) return '';
  if (clean.length <= 12) return '••••••';
  return `${clean.slice(0, 8)}•••••${clean.slice(-4)}`;
}

function normalizeBotUsername(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  return clean.startsWith('@') ? clean : `@${clean}`;
}

export function generateParserWebhookSecret(): string {
  return crypto.randomBytes(24).toString('hex');
}

export async function getParserBotConfig(forceRefresh = false): Promise<ParserBotConfig> {
  if (cachedConfig && cachedFromPersistentDb && !forceRefresh) {
    return cachedConfig;
  }

  let parsed: Record<string, any> = {};
  let loadedFromDb = false;

  try {
    const res = await pgQuery<{ config_json: string }>(
      `SELECT config_json FROM telegram_bot_config WHERE id = $1 LIMIT 1`,
      [PARSER_BOT_CONFIG_ID],
      { safeMode: true, retries: 1 }
    );
    const rawJson = res.rows?.[0]?.config_json;
    if (rawJson) {
      parsed = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
      loadedFromDb = true;
    }
  } catch {}

  if (!parsed || Object.keys(parsed).length === 0) {
    try {
      const db = await getPgDB();
      const stmt = db.prepare(`SELECT config_json FROM telegram_bot_config WHERE id = ? LIMIT 1`);
      stmt.bind([PARSER_BOT_CONFIG_ID]);
      if (stmt.step()) {
        const row = stmt.getAsObject() as any;
        if (row?.config_json) {
          parsed = typeof row.config_json === 'string' ? JSON.parse(row.config_json) : row.config_json;
          loadedFromDb = true;
        }
      }
      stmt.free();
    } catch {}
  }

  const existingToken = String(parsed.botToken || '').trim();
  const existingSecret = String(parsed.webhookSecret || '').trim();
  const botToken = existingToken || INITIAL_PARSER_BOT_TOKEN;
  const webhookSecret = existingSecret || generateParserWebhookSecret();
  const needsDbSeed = !loadedFromDb || !existingToken || !existingSecret;

  const existingSyncMode =
    parsed.syncMode === 'polling'
      ? 'polling'
      : 'webhook';

  const cfg: ParserBotConfig = {
    botToken,
    botUsername: normalizeBotUsername(parsed.botUsername || INITIAL_PARSER_BOT_USERNAME),
    botId: String(parsed.botId || (botToken.includes(':') ? botToken.split(':')[0] : '')).trim(),
    botName: String(parsed.botName || 'Бот-парсер и рерайтер').trim(),
    syncMode: existingSyncMode,
    webhookUrl: String(parsed.webhookUrl || 'https://iismm.ru/api/telegram/parser-webhook').trim(),
    webhookSecret,
    webhookActive: Boolean(parsed.webhookActive),
    proxyType: String(parsed.proxyType || 'dialog_ai'),
    apiBaseUrl: String(parsed.apiBaseUrl || process.env.TELEGRAM_API_BASE || TELEGRAM_GATEWAY_PRESETS.dialog_ai),
    adminChatId: String(parsed.adminChatId || process.env.ADMIN_TELEGRAM_ID || '').trim(),
    lastUpdateId: Number(parsed.lastUpdateId || 0),
    consecutivePollErrors: Number(parsed.consecutivePollErrors || 0),
    lastPollAlertAt: String(parsed.lastPollAlertAt || ''),
    updatedAt: String(parsed.updatedAt || new Date().toISOString())
  };

  if (needsDbSeed) {
    const jsonStr = JSON.stringify(cfg);
    try {
      await pgQuery(
        `INSERT INTO telegram_bot_config (id, config_json)
         VALUES ($1, $2)
         ON CONFLICT (id) DO UPDATE SET config_json = EXCLUDED.config_json`,
        [PARSER_BOT_CONFIG_ID, jsonStr],
        { safeMode: false, retries: 1 }
      );
      loadedFromDb = true;
    } catch {}

    try {
      const db = await getPgDB();
      db.run(
        `INSERT OR REPLACE INTO telegram_bot_config (id, config_json) VALUES (?, ?)`,
        [PARSER_BOT_CONFIG_ID, jsonStr]
      );
      savePgDB();
    } catch {}
  }

  cachedConfig = cfg;
  cachedFromPersistentDb = loadedFromDb;
  return cfg;
}

export async function saveParserBotConfig(patch: Partial<ParserBotConfig>): Promise<ParserBotConfig> {
  const current = await getParserBotConfig(true);
  const next: ParserBotConfig = {
    ...current,
    ...patch,
    botUsername: normalizeBotUsername(patch.botUsername ?? current.botUsername),
    updatedAt: new Date().toISOString()
  };
  const jsonStr = JSON.stringify(next);

  await pgQuery(
    `INSERT INTO telegram_bot_config (id, config_json)
     VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET config_json = EXCLUDED.config_json`,
    [PARSER_BOT_CONFIG_ID, jsonStr],
    { safeMode: false, retries: 2 }
  );

  try {
    const db = await getPgDB();
    db.run(
      `INSERT OR REPLACE INTO telegram_bot_config (id, config_json) VALUES (?, ?)`,
      [PARSER_BOT_CONFIG_ID, jsonStr]
    );
    savePgDB();
  } catch {}

  cachedConfig = next;
  cachedFromPersistentDb = true;
  return next;
}

export async function refreshParserBotInfoFromTelegram(): Promise<ParserBotConfig> {
  const cfg = await getParserBotConfig(true);
  if (!cfg.botToken) return cfg;

  const meRes = await fetchTelegramBotApi({
    primaryBase: cfg.apiBaseUrl,
    proxyType: cfg.proxyType,
    token: cfg.botToken,
    endpoint: 'getMe'
  });

  if (meRes?.ok && meRes.result) {
    const username = meRes.result.username ? `@${String(meRes.result.username).replace(/^@/, '')}` : cfg.botUsername;
    const botId = String(meRes.result.id || cfg.botId || '');
    const botName = String(meRes.result.first_name || cfg.botName || 'Бот-парсер');
    return saveParserBotConfig({
      botUsername: username,
      botId,
      botName
    });
  }
  return cfg;
}

export async function setupParserBotWebhook(baseAppUrl: string): Promise<{
  success: boolean;
  webhookUrl: string;
  config: ParserBotPublicStatus;
  telegramResponse?: any;
}> {
  let cfg = await getParserBotConfig(true);
  if (!cfg.botToken) {
    throw new Error('Токен бота-парсера не настроен в базе данных');
  }

  if (!cfg.botUsername) {
    cfg = await refreshParserBotInfoFromTelegram().catch(() => cfg);
  }

  const cleanBase = String(baseAppUrl || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const webhookUrl = `${cleanBase}/api/telegram/parser-webhook`;

  const tgRes = await fetchTelegramBotApi({
    primaryBase: cfg.apiBaseUrl,
    proxyType: cfg.proxyType,
    token: cfg.botToken,
    endpoint: 'setWebhook',
    buildInit: () => ({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: webhookUrl,
        secret_token: cfg.webhookSecret,
        allowed_updates: ['message', 'channel_post', 'edited_channel_post', 'callback_query'],
        drop_pending_updates: false
      })
    })
  });

  const ok = Boolean(tgRes?.ok);
  const updated = await saveParserBotConfig({
    syncMode: ok ? 'webhook' : cfg.syncMode,
    webhookUrl,
    webhookActive: ok
  });

  return {
    success: ok,
    webhookUrl,
    config: toPublicParserBotStatus(updated),
    telegramResponse: tgRes
  };
}

export async function ensureParserBotWebhookRegistered(
  defaultBaseUrl: string = 'https://iismm.ru'
): Promise<void> {
  const cfg = await getParserBotConfig(true);
  if (!cfg.botToken) return;

  const rawEnvUrl = String(process.env.PUBLIC_APP_URL || process.env.APP_URL || '').trim();
  const isEphemeralOrLocalUrl =
    !rawEnvUrl ||
    /localhost|127\.0\.0\.1|ais-dev-|ais-pre-/i.test(rawEnvUrl);
  const base = (isEphemeralOrLocalUrl ? defaultBaseUrl : rawEnvUrl)
    .trim()
    .replace(/\/+$/, '');
  const expectedWebhookUrl = `${base}/api/telegram/parser-webhook`;

  let liveUrl = '';
  try {
    const info = await fetchTelegramBotApi({
      primaryBase: cfg.apiBaseUrl,
      proxyType: cfg.proxyType,
      token: cfg.botToken,
      endpoint: 'getWebhookInfo',
      timeoutMs: 12000
    });
    if (info?.ok && info.result) {
      liveUrl = String(info.result.url || '').trim();
    }
  } catch {}

  if (liveUrl !== expectedWebhookUrl || !cfg.webhookActive || cfg.webhookUrl !== expectedWebhookUrl) {
    const res = await setupParserBotWebhook(base);
    console.log(
      `[ParserWebhook] Auto-registered ${cfg.botUsername || '@iismmAI'} webhook -> ${res.webhookUrl} (ok=${res.success})`
    );
  }
}

export function toPublicParserBotStatus(cfg: ParserBotConfig): ParserBotPublicStatus {
  return {
    isTokenConfigured: Boolean(cfg.botToken),
    maskedToken: maskBotToken(cfg.botToken),
    botUsername: cfg.botUsername || '',
    botId: cfg.botId || '',
    botName: cfg.botName || 'Бот-парсер и рерайтер',
    syncMode: cfg.syncMode || 'webhook',
    proxyType: cfg.proxyType || 'dialog_ai',
    webhookUrl: cfg.webhookUrl || '',
    webhookActive: Boolean(cfg.webhookActive),
    updatedAt: cfg.updatedAt
  };
}

export async function writeSystemLog(
  level: 'INFO' | 'WARN' | 'ERROR',
  message: string,
  source: string = 'CHANNEL_BLOG_SYNC'
): Promise<void> {
  const id = `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = new Date().toISOString();
  const cleanMsg = String(message || '').slice(0, 2000);
  try {
    await pgQuery(
      `INSERT INTO system_logs (id, level, source, message, created_at) VALUES ($1, $2, $3, $4, $5)`,
      [id, level, source, cleanMsg, nowIso],
      { safeMode: true, retries: 1 }
    );
  } catch {}
}

export async function getParserBotPublicStatus(): Promise<ParserBotPublicStatus> {
  let cfg = await getParserBotConfig(false);
  if (cfg.botToken && !cfg.botUsername) {
    cfg = await refreshParserBotInfoFromTelegram().catch(() => cfg);
  }
  return toPublicParserBotStatus(cfg);
}

export async function callParserBotTelegramApi(params: {
  endpoint: string;
  body?: Record<string, any>;
  timeoutMs?: number;
}): Promise<any> {
  const cfg = await getParserBotConfig(false);
  if (!cfg.botToken) {
    throw new Error('Токен бота-парсера не настроен');
  }
  return fetchTelegramBotApi({
    primaryBase: cfg.apiBaseUrl,
    proxyType: cfg.proxyType,
    token: cfg.botToken,
    endpoint: params.endpoint,
    timeoutMs: params.timeoutMs,
    buildInit: params.body
      ? () => ({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params.body)
        })
      : undefined
  });
}
