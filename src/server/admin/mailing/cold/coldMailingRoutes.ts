import type { Express, Request, Response } from 'express';
import { getPgDB, getUserFromPg, normalizeUserId } from '../../../db/postgres';
import { DB } from '../../../db';
import {
  getColdSmtpConfigFromDb,
  saveColdSmtpConfigToDb,
  toSafeSmtpConfigView
} from '../smtpConfigService';
import {
  deleteExternalBot,
  deleteExternalTgUsers,
  getExternalBotById,
  getExternalTgBotStats,
  listExternalBots,
  listExternalTgUsers,
  parseAndImportExternalTgUsers,
  toSafeBotView,
  upsertExternalBot
} from './coldTgBotsRepo';
import {
  createColdEmailList,
  deleteColdEmailContacts,
  deleteColdEmailList,
  listColdEmailContacts,
  listColdEmailLists,
  parseAndImportColdEmails,
  unsubscribeByToken
} from './coldEmailRepo';
import { runExternalBotCheckBatch, verifyExternalBotToken } from './coldTgCheckService';

const PRIMARY_ADMIN_IDS = new Set(['16926299042', '169262990']);

async function requireAdminActor(req: Request, res: Response): Promise<{ userId: string } | null> {
  await getPgDB();
  const rawUid = String(
    req.headers['x-user-id'] || req.body?.userId || req.query?.userId || ''
  ).trim();
  const normUid = rawUid ? normalizeUserId(rawUid) : '';
  if (!normUid) {
    res.status(401).json({ success: false, error: 'Требуется авторизация администратора' });
    return null;
  }
  if (PRIMARY_ADMIN_IDS.has(normUid) || PRIMARY_ADMIN_IDS.has(rawUid)) {
    return { userId: normUid };
  }
  const pgUser = getUserFromPg(normUid);
  const memUser = DB.getUserById(normUid) || DB.getUserById(rawUid);
  const role = String(pgUser?.role || memUser?.role || '').toLowerCase();
  if (role === 'admin' || role === 'superadmin') {
    return { userId: normUid };
  }
  res.status(403).json({ success: false, error: 'Доступ разрешён только администраторам' });
  return null;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function registerColdMailingRoutes(app: Express): void {
  // 1. External Telegram Bots registry
  app.get('/api/admin/mailing/cold/bots', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const bots = await listExternalBots();
      res.json({ success: true, bots: bots.map(toSafeBotView) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения списка ботов' });
    }
  });

  app.post('/api/admin/mailing/cold/bots', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const body = req.body || {};
      const existing = body.id ? await getExternalBotById(String(body.id)) : null;
      const tokenToUse = String(body.botToken || '').trim() || existing?.botToken || '';
      if (!tokenToUse) {
        res.status(400).json({ success: false, error: 'Укажите токен Telegram-бота' });
        return;
      }

      const verify = await verifyExternalBotToken({
        botToken: tokenToUse,
        apiBaseUrl: body.apiBaseUrl,
        proxyType: body.proxyType
      });
      if (!verify.ok) {
        res.status(400).json({ success: false, error: verify.error || 'Не удалось проверить токен бота (getMe)' });
        return;
      }

      const saved = await upsertExternalBot({
        id: existing?.id,
        name: String(body.name || verify.firstName || `@${verify.botUsername || 'bot'}`).trim(),
        botToken: tokenToUse,
        botUsername: verify.botUsername || '',
        botId: verify.botId || '',
        apiBaseUrl: body.apiBaseUrl,
        proxyType: body.proxyType || 'dialog_ai',
        isVerified: true
      });

      res.json({
        success: true,
        bot: toSafeBotView(saved),
        message: `Бот @${saved.botUsername || saved.name} успешно проверен и сохранён`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка сохранения бота' });
    }
  });

  app.delete('/api/admin/mailing/cold/bots/:id', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      await deleteExternalBot(req.params.id);
      res.json({ success: true, message: 'Внешний бот и его база удалены' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка удаления бота' });
    }
  });

  // 2. External Telegram Users (import, list, delete, cascading check)
  app.get('/api/admin/mailing/cold/tg-users', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const botId = String(req.query.botId || '').trim();
      if (!botId) {
        res.status(400).json({ success: false, error: 'Не указан botId' });
        return;
      }
      const statusFilter = String(req.query.status || 'all').trim();
      const previewLimit = Math.max(
        1,
        Math.min(5000, Number(req.query.limit) || (statusFilter === 'Активный' ? 50000 : 200))
      );
      const [users, activeUsers, stats] = await Promise.all([
        statusFilter === 'Активный'
          ? listExternalTgUsers(botId, 'Активный', 0)
          : listExternalTgUsers(botId, statusFilter, previewLimit),
        statusFilter === 'Активный'
          ? Promise.resolve<Awaited<ReturnType<typeof listExternalTgUsers>> | null>(null)
          : listExternalTgUsers(botId, 'Активный', 0),
        getExternalTgBotStats(botId)
      ]);
      res.json({
        success: true,
        users,
        activeUsers: activeUsers ?? users,
        stats
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка загрузки базы Telegram ID' });
    }
  });

  app.post('/api/admin/mailing/cold/tg-users/import', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const botId = String(req.body?.botId || '').trim();
      const rawText = String(req.body?.rawText || '').trim();
      const batchLabel = String(req.body?.batchLabel || '').trim();
      if (!botId) {
        res.status(400).json({ success: false, error: 'Выберите бота перед загрузкой ID' });
        return;
      }
      const bot = await getExternalBotById(botId);
      if (!bot) {
        res.status(404).json({ success: false, error: 'Бот не найден' });
        return;
      }
      if (!rawText) {
        res.status(400).json({ success: false, error: 'Вставьте список Telegram ID или загрузите файл' });
        return;
      }

      const result = await parseAndImportExternalTgUsers({ botId, rawText, batchLabel });
      res.json({
        success: true,
        ...result,
        message: `Загружено ${result.addedCount} новых ID (дублей пропущено: ${result.skippedDuplicates})`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка импорта Telegram ID' });
    }
  });

  app.delete('/api/admin/mailing/cold/tg-users', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const botId = String(req.body?.botId || req.query?.botId || '').trim();
      if (!botId) {
        res.status(400).json({ success: false, error: 'Не указан botId' });
        return;
      }
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : undefined;
      await deleteExternalTgUsers(botId, ids);
      const stats = await getExternalTgBotStats(botId);
      res.json({ success: true, stats, message: 'Записи удалены' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка удаления записей' });
    }
  });

  app.post('/api/admin/mailing/cold/tg-users/check-batch', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const botId = String(req.body?.botId || '').trim();
      if (!botId) {
        res.status(400).json({ success: false, error: 'Не указан botId' });
        return;
      }
      const bot = await getExternalBotById(botId);
      if (!bot) {
        res.status(404).json({ success: false, error: 'Внешний бот не найден' });
        return;
      }

      const result = await runExternalBotCheckBatch({
        bot,
        batchSize: Number(req.body?.batchSize) || 5,
        delayMs: Number(req.body?.delayMs) || 350,
        onlyUnchecked: req.body?.onlyUnchecked !== false,
        onlyErrors: Boolean(req.body?.onlyErrors),
        excludeTelegramIds: Array.isArray(req.body?.excludeTelegramIds)
          ? req.body.excludeTelegramIds.map((id: any) => Number(id)).filter((id: number) => Number.isFinite(id))
          : undefined
      });
      res.json({ success: true, ...result });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка каскадной проверки подписки' });
    }
  });

  // 3. Cold Email Lists & Contacts
  app.get('/api/admin/mailing/cold/email-lists', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const lists = await listColdEmailLists();
      res.json({ success: true, lists });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения списков Email' });
    }
  });

  app.post('/api/admin/mailing/cold/email-lists', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const name = String(req.body?.name || '').trim();
      const list = await createColdEmailList(name);
      res.json({ success: true, list, message: `Список «${list.name}» создан` });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка создания списка' });
    }
  });

  app.delete('/api/admin/mailing/cold/email-lists/:id', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      await deleteColdEmailList(req.params.id);
      res.json({ success: true, message: 'Список и контакты удалены' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка удаления списка' });
    }
  });

  app.get('/api/admin/mailing/cold/email-contacts', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const listId = String(req.query.listId || '').trim();
      if (!listId) {
        res.status(400).json({ success: false, error: 'Не указан listId' });
        return;
      }
      const statusFilter = String(req.query.status || 'all').trim();
      const contacts = await listColdEmailContacts(listId, statusFilter);
      res.json({ success: true, contacts });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения контактов' });
    }
  });

  app.post('/api/admin/mailing/cold/email-contacts/import', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const listId = String(req.body?.listId || '').trim();
      const rawText = String(req.body?.rawText || '').trim();
      if (!listId) {
        res.status(400).json({ success: false, error: 'Выберите список Email' });
        return;
      }
      if (!rawText) {
        res.status(400).json({ success: false, error: 'Вставьте Email-адреса или загрузите файл' });
        return;
      }
      const result = await parseAndImportColdEmails({ listId, rawText });
      res.json({
        success: true,
        ...result,
        message: `Добавлено ${result.addedCount} адресов (дублей: ${result.skippedDuplicates}, отписаны ранее: ${result.suppressedCount})`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка импорта Email' });
    }
  });

  app.delete('/api/admin/mailing/cold/email-contacts', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const listId = String(req.body?.listId || req.query?.listId || '').trim();
      if (!listId) {
        res.status(400).json({ success: false, error: 'Не указан listId' });
        return;
      }
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : undefined;
      await deleteColdEmailContacts(listId, ids);
      res.json({ success: true, message: 'Контакты удалены' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка удаления контактов' });
    }
  });

  // 4. Cold Email SMTP & Anti-spam config
  app.get('/api/admin/mailing/cold/smtp', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const cfg = await getColdSmtpConfigFromDb();
      const safe = toSafeSmtpConfigView(cfg);
      res.json({
        success: true,
        config: {
          ...safe,
          useSeparateColdSmtp: cfg.useSeparateColdSmtp,
          maxPerHour: cfg.maxPerHour,
          jitterMaxMs: cfg.jitterMaxMs
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения холодных настроек SMTP' });
    }
  });

  app.put('/api/admin/mailing/cold/smtp', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const saved = await saveColdSmtpConfigToDb(req.body || {});
      const safe = toSafeSmtpConfigView(saved);
      res.json({
        success: true,
        config: {
          ...safe,
          useSeparateColdSmtp: saved.useSeparateColdSmtp,
          maxPerHour: saved.maxPerHour,
          jitterMaxMs: saved.jitterMaxMs
        },
        message: 'Настройки антиспам-отправки для холодных писем сохранены в БД'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка сохранения настроек холодного SMTP' });
    }
  });

  // 5. Public One-Click Unsubscribe endpoint (used by iismm.ru/unsubscribe subpage and RFC 8058 One-Click clients)
  app.get('/api/mailing/unsubscribe', async (req: Request, res: Response) => {
    const token = String(req.query.token || '').trim();
    const result: { ok: boolean; targetType?: 'user' | 'cold'; email?: string } =
      await unsubscribeByToken(token).catch(() => ({ ok: false }));
    const wantsJson =
      req.query.format === 'json' ||
      String(req.headers.accept || '').toLowerCase().includes('application/json');

    if (wantsJson) {
      res.status(result.ok ? 200 : 400).json({
        success: result.ok,
        targetType: result.targetType || null,
        email: result.email || '',
        message: result.ok
          ? result.targetType === 'user'
            ? 'Для вашего аккаунта сохранён отказ от получения писем рассылки.'
            : 'Ваш адрес переведён в статус «отписался» в базе рассылки.'
          : 'Ссылка отписки недействительна или устарела.'
      });
      return;
    }

    const descriptionHtml = result.ok
      ? result.targetType === 'user'
        ? `Для зарегистрированного аккаунта <strong>${escapeHtml(result.email || '')}</strong> установлен статус отказа от информационных писем на почту. Вы всегда можете изменить это в настройках профиля на <a href="https://iismm.ru/profile" style="color:#db2777;font-weight:bold;">iismm.ru</a>.`
        : `Адрес <strong>${escapeHtml(result.email || '')}</strong> переведён в статус <strong>«отписался»</strong> и добавлен в список исключений.`
      : 'Проверьте корректность ссылки или обратитесь к отправителю письма.';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(result.ok ? 200 : 400).send(`<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1.0" />
  <title>Отписка от рассылки — ИИSMM</title>
</head>
<body style="margin:0;padding:24px;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:Arial,Helvetica,sans-serif;background:linear-gradient(135deg,#e0f2fe 0%,#fce7f3 25%,#ffedd5 50%,#fce7f3 75%,#e0f2fe 100%);color:#1e293b;">
  <div style="max-width:480px;width:100%;padding:2px;border-radius:24px;background:linear-gradient(90deg,#0ea5e9,#ec4899,#f97316,#ec4899,#0ea5e9);">
    <div style="padding:28px 24px;border-radius:22px;background:linear-gradient(135deg,rgba(224,242,254,0.95),rgba(252,231,243,0.95),rgba(255,237,213,0.95));text-align:center;">
      <h1 style="margin:0 0 12px;font-size:20px;color:#db2777;">${
        result.ok ? 'Вы отписались от рассылки' : 'Ссылка отписки недействительна'
      }</h1>
      <p style="margin:0 0 18px;font-size:15px;line-height:1.55;color:#334155;">${descriptionHtml}</p>
      <a href="https://iismm.ru" style="display:inline-block;padding:10px 20px;border-radius:12px;background:linear-gradient(90deg,#0ea5e9,#ec4899,#f97316,#ec4899,#0ea5e9);color:#ffffff;font-weight:bold;text-decoration:none;font-size:14px;">Вернуться на iismm.ru</a>
    </div>
  </div>
</body>
</html>`);
  });

  app.post('/api/mailing/unsubscribe', async (req: Request, res: Response) => {
    const token = String(req.query.token || req.body?.token || '').trim();
    const result: { ok: boolean; targetType?: 'user' | 'cold'; email?: string } =
      await unsubscribeByToken(token).catch(() => ({ ok: false }));
    res.status(result.ok ? 200 : 400).json({
      success: result.ok,
      targetType: result.targetType || null,
      email: result.email || ''
    });
  });
}
