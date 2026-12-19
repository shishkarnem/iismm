import crypto from 'crypto';
import type { PgCloudDatabase as Database } from '../pg/cache/pgMemAdapter';

export function initTelegramBotConfigTable(db: Database) {
  db.run(`
    CREATE TABLE IF NOT EXISTS telegram_bot_config (
      id TEXT PRIMARY KEY,
      config_json TEXT NOT NULL
    );
  `);

  try {
    const check = db.exec("SELECT config_json FROM telegram_bot_config WHERE id = 'default'");
    if (!check[0]?.values?.[0]?.[0]) {
      const initialConfig = {
        botToken: process.env.TELEGRAM_BOT_TOKEN || '8142466188:AAHmgvq2mvwvKl4v1IOsSkFxE3FxPmfXn_o',
        botUsername: '@IIrkiBot',
        proxyType: 'dialog_ai',
        apiBaseUrl: process.env.TELEGRAM_API_BASE || 'https://eu1.account.dialog.ai.atiks.org',
        adminTelegramId: process.env.ADMIN_TELEGRAM_ID || '169262990'
      };
      db.run(
        "INSERT INTO telegram_bot_config (id, config_json) VALUES (?, ?)",
        ['default', JSON.stringify(initialConfig)]
      );
    }

    const checkParser = db.exec("SELECT config_json FROM telegram_bot_config WHERE id = 'parser_bot'");
    if (!checkParser[0]?.values?.[0]?.[0]) {
      const initialParserConfig = {
        botToken: '9148252558:AAGd02Kpskwg3z2-QEv0fFKD7vWWRy0mKV4',
        botUsername: '@iismmAI',
        botId: '9148252558',
        botName: 'Бот-парсер и рерайтер',
        syncMode: 'webhook',
        webhookUrl: 'https://iismm.ru/api/telegram/parser-webhook',
        webhookSecret: crypto.randomBytes(24).toString('hex'),
        webhookActive: false,
        proxyType: 'dialog_ai',
        apiBaseUrl: process.env.TELEGRAM_API_BASE || 'https://eu1.account.dialog.ai.atiks.org',
        updatedAt: new Date().toISOString()
      };
      db.run(
        "INSERT INTO telegram_bot_config (id, config_json) VALUES (?, ?)",
        ['parser_bot', JSON.stringify(initialParserConfig)]
      );
    }
  } catch (e) {
    console.error('[telegramBotConfigTable] Error seeding telegram_bot_config:', e);
  }
}
