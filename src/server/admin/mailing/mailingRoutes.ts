import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { getPgDB, getUserFromPg, normalizeUserId } from '../../db/postgres';
import { DB } from '../../db';
import { sendRichTelegramMessage } from '../../telegramRich';
import {
  getColdSmtpConfigFromDb,
  getSmtpConfigFromDb,
  saveSmtpConfigToDb,
  sendEmailWithDbSmtp,
  toSafeSmtpConfigView
} from './smtpConfigService';
import {
  estimateMessageLoadProfile,
  type MailingChannelType
} from './mailingAdaptiveLoad';
import {
  getExternalBotById,
  listExternalTgUsers
} from './cold/coldTgBotsRepo';
import { listColdEmailContacts } from './cold/coldEmailRepo';
import {
  appendMissingRecipientsToCampaign,
  createMailingCampaign,
  fetchEligibleRecipients,
  getCampaignExistingRecipientKeys,
  getMailingCampaignById,
  getMailingRecipients,
  listMailingCampaigns,
  resetFailedRecipientsForRetry,
  type MailingCampaignRecord,
  type MailingSourceType
} from './mailingRepo';
import {
  MailingConflictError,
  executeSingleMailingBatch,
  getActiveRunningMailing,
  getMailingWorkerLiveSnapshot,
  isMailingWorkerRunningNow,
  listActiveMailingSnapshots,
  startMailingBackgroundWorker,
  stopMailingWorker,
  updateMailingWorkerSpeed
} from './worker/mailingWorker';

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

function personalizeContent(template: string, displayName: string): string {
  const safeName = (displayName || 'друг').trim();
  return String(template || '').replace(/\{\{\s*name\s*\}\}/gi, safeName);
}

export function registerAdminMailingRoutes(app: Express): void {
  // 1. SMTP configuration (stored in PostgreSQL app_settings -> smtp_config)
  app.get('/api/admin/mailing/smtp', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const cfg = await getSmtpConfigFromDb();
      res.json({ success: true, config: toSafeSmtpConfigView(cfg) });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения SMTP настроек' });
    }
  });

  app.put('/api/admin/mailing/smtp', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const saved = await saveSmtpConfigToDb(req.body || {});
      res.json({
        success: true,
        config: toSafeSmtpConfigView(saved),
        message: 'Настройки SMTP и лимиты рассылки сохранены в базе данных PostgreSQL'
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка сохранения SMTP' });
    }
  });

  app.post('/api/admin/mailing/smtp/test', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const targetEmail = String(req.body?.to || '').trim();
      if (!targetEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
        res.status(400).json({ success: false, error: 'Укажите корректный Email для тестового письма' });
        return;
      }
      const subject = String(req.body?.subject || 'Тест рассылки ИИSMM (SMTP)').trim();
      const html =
        String(req.body?.html || '').trim() ||
        `<div style="font-family:Arial,sans-serif;padding:24px;border-radius:16px;background:linear-gradient(135deg,#e0f2fe,#fce7f3,#ffedd5);color:#0f172a;">
          <h2 style="margin:0 0 10px;color:#db2777;">Проверка SMTP-сервера ИИSMM</h2>
          <p style="margin:0;font-size:15px;line-height:1.5;">Письмо успешно доставлено с текущими настройками SMTP из базы данных PostgreSQL.</p>
        </div>`;

      const result = await sendEmailWithDbSmtp({ to: targetEmail, subject, html });
      if (!result.ok) {
        res.status(400).json({ success: false, error: result.error || 'Не удалось отправить тестовое письмо' });
        return;
      }
      res.json({ success: true, messageId: result.messageId, message: `Тестовое письмо отправлено на ${targetEmail}` });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка теста SMTP' });
    }
  });

  // 2. Eligible recipients query (Active TG vs All valid Email regardless of TG status)
  app.get('/api/admin/mailing/recipients', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const channel: MailingChannelType =
        req.query.channel === 'email_html' ? 'email_html' : 'telegram_rich';
      const recipients = await fetchEligibleRecipients(channel);
      res.json({ success: true, channel, total: recipients.length, recipients });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка загрузки получателей' });
    }
  });

  // 3. Test SendRichMessage to Admin DM (platform bot or external cold bot)
  app.post('/api/admin/mailing/test-telegram', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const body = req.body || {};
      const targetTg = Number(body.telegramId || getUserFromPg(actor.userId)?.telegramId || 169262990);
      const title = String(body.title || '').trim();
      const content = personalizeContent(String(body.content || ''), 'Администратор');
      const attachments = body.attachments || {};
      const inlineButtons = Array.isArray(body.inlineButtons) ? body.inlineButtons : [];
      const externalBotId = String(body.externalBotId || '').trim();
      const extBot = externalBotId ? await getExternalBotById(externalBotId) : null;
      if (externalBotId && !extBot) {
        res.status(404).json({ success: false, error: 'Выбранный внешний бот не найден в базе' });
        return;
      }

      const sendRes = await sendRichTelegramMessage(
        title,
        content,
        {
          id: `mailing_test_${Date.now()}`,
          title,
          channel: String(targetTg),
          channels: [String(targetTg)],
          messageFormat: 'rich',
          linkPreviewEnabled: body.linkPreviewEnabled !== false,
          includeTitleInPost: false,
          attachmentType: attachments.attachmentType || 'none',
          attachmentUrl: attachments.attachmentUrl || '',
          attachmentUrls: Array.isArray(attachments.attachmentUrls) ? attachments.attachmentUrls : [],
          inlineButtons
        } as any,
        {
          channels: [String(targetTg)],
          telegramId: targetTg,
          messageFormat: 'rich',
          linkPreviewEnabled: body.linkPreviewEnabled !== false,
          includeTitleInPost: false,
          attachmentType: attachments.attachmentType || 'none',
          attachmentUrl: attachments.attachmentUrl || '',
          attachmentUrls: Array.isArray(attachments.attachmentUrls) ? attachments.attachmentUrls : [],
          inlineButtons,
          isTest: true,
          dedupKey: `mailing_test_${Date.now()}_${targetTg}`,
          ...(extBot
            ? {
                botTokenOverride: extBot.botToken,
                botApiBaseOverride: extBot.apiBaseUrl,
                botProxyTypeOverride: extBot.proxyType
              }
            : {})
        }
      );

      if (!sendRes.ok) {
        res.status(400).json({ success: false, error: sendRes.error || 'Ошибка тестовой отправки в Telegram' });
        return;
      }
      res.json({
        success: true,
        messageId: sendRes.messageId,
        message: extBot
          ? `Тестовое Rich-сообщение отправлено через @${extBot.botUsername || extBot.name} (${targetTg})`
          : `Тестовое Rich-сообщение отправлено в личку (${targetTg})`
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка теста Telegram рассылки' });
    }
  });

  // 4. AI Email HTML Generator (ProTalk -> Gemini fallback, server-side keys only)
  app.post('/api/admin/mailing/generate-email', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const promptText = String(req.body?.prompt || '').trim();
      const tone = String(req.body?.tone || 'дружелюбный экспертный').trim();
      if (!promptText) {
        res.status(400).json({ success: false, error: 'Опишите тему письма для нейрогенерации' });
        return;
      }

      const systemPrompt =
        'Ты — опытный email-маркетолог и редактор платформы ИИSMM. Верни строго JSON без пояснений вокруг: {"subject":"...","preheader":"...","bannerTitle":"...","bodyHtml":"<p>...</p>","ctaText":"..."}. Пиши естественным живым русским языком, без капслока, структурированными короткими абзацами <p>, списками <ul><li>, выделениями <strong>. Можешь использовать переменную {{name}} для обращения к получателю.';
      const userPrompt = `Тема рассылки: ${promptText}\nТон общения: ${tone}\nСформируй тему письма, прехедер, заголовок баннера, HTML-содержимое основной части (только внутренние теги p, ul, li, strong, em, blockquote) и текст кнопки CTA.`;

      let rawResponse = '';
      const apiKey = process.env.GEMINI_API_KEY;
      if (apiKey) {
        const ai = new GoogleGenAI({ apiKey });
        const resp = await ai.models.generateContent({
          model: 'gemini-3.5-flash',
          contents: `${systemPrompt}\n\n${userPrompt}`,
          config: { temperature: 0.7 }
        });
        rawResponse = resp.text || '';
      } else {
        const botId = process.env.PROTALK_BOT_ID || '66275';
        const botToken = process.env.PROTALK_BOT_TOKEN || 'GaycdyJeSzd3Jja0E2S9jVTQiekUVkrE';
        const ptRes = await fetch('https://ai.pro-talk.ru/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${botId}_${botToken}`
          },
          body: JSON.stringify({
            model: 'iismm_landing',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt }
            ],
            temperature: 0.7,
            stream: false
          })
        });
        const ptJson = await ptRes.json();
        rawResponse = ptJson?.choices?.[0]?.message?.content || '';
      }

      const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        res.json({ success: true, generated: parsed });
        return;
      }

      res.json({
        success: true,
        generated: {
          subject: promptText.slice(0, 70),
          preheader: 'Новые возможности ИИSMM для вашего канала',
          bannerTitle: promptText.slice(0, 80),
          bodyHtml: `<p>Здравствуйте, {{name}}!</p><p>${rawResponse.replace(/\n+/g, '</p><p>')}</p>`,
          ctaText: 'Перейти в ИИSMM'
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Не удалось сгенерировать письмо' });
    }
  });

  // 5. Create campaign & pre-compute payload load recommendation
  app.post('/api/admin/mailing/campaigns', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const body = req.body || {};
      const retrySourceId = body.retryFromCampaignId ? String(body.retryFromCampaignId).trim() : '';
      const activeOther = await getActiveRunningMailing(retrySourceId || undefined);
      if (activeOther) {
        const label = activeOther.title || activeOther.subject || activeOther.id;
        res.status(409).json({
          success: false,
          error: `Сейчас уже выполняется рассылка «${label}». Дождитесь завершения или остановите её перед запуском новой.`,
          activeCampaign: activeOther
        });
        return;
      }

      const retrySourceCampaign = retrySourceId
        ? await getMailingCampaignById(retrySourceId)
        : null;
      if (retrySourceId && !retrySourceCampaign) {
        res.status(404).json({ success: false, error: 'Исходная рассылка для повтора не найдена' });
        return;
      }

      // Prevent legacy/cached clients from cloning a duplicate campaign via retryFromCampaignId:
      // reset ONLY failed recipients in-place and resume that single campaign.
      if (retrySourceCampaign) {
        if (isMailingWorkerRunningNow(retrySourceCampaign.id) || retrySourceCampaign.status === 'running') {
          res.status(409).json({
            success: false,
            error: 'Эта рассылка уже выполняется. Дождитесь завершения или остановите её перед повтором ошибок.',
            activeCampaign: retrySourceCampaign
          });
          return;
        }
        const batchSizeOverride = body.batchSize
          ? Math.min(100, Math.max(1, Number(body.batchSize) || retrySourceCampaign.batchSize || 5))
          : undefined;
        const delayMsOverride = body.delayMs
          ? Math.min(90000, Math.max(200, Number(body.delayMs) || retrySourceCampaign.delayMs || 1000))
          : undefined;
        const { resetCount, campaign } = await resetFailedRecipientsForRetry(retrySourceCampaign.id, {
          batchSize: batchSizeOverride,
          delayMs: delayMsOverride
        });
        if (resetCount === 0) {
          res.status(400).json({
            success: false,
            error: 'Нет получателей со статусом «Ошибка» для повторной отправки'
          });
          return;
        }
        const started =
          (await startMailingBackgroundWorker(retrySourceCampaign.id, {
            batchSize: batchSizeOverride ?? campaign?.batchSize,
            delayMs: delayMsOverride ?? campaign?.delayMs
          })) || campaign;
        res.json({ success: true, campaign: started, resetCount, reusedExistingCampaign: true });
        return;
      }

      const channel: MailingChannelType = body.channel === 'email_html' ? 'email_html' : 'telegram_rich';
      const title = String(body.title || '').trim();
      const subject = String(body.subject ?? '').trim();
      const content = String(body.content ?? '').trim();
      const attachments = body.attachments && typeof body.attachments === 'object' ? body.attachments : {};
      const inlineButtons = Array.isArray(body.inlineButtons) ? body.inlineButtons : [];

      if (!content && !attachments.attachmentUrl && (!Array.isArray(attachments.attachmentUrls) || attachments.attachmentUrls.length === 0)) {
        res.status(400).json({ success: false, error: 'Текст рассылки не может быть пустым' });
        return;
      }
      if (channel === 'email_html' && !subject) {
        res.status(400).json({ success: false, error: 'Укажите тему Email-письма перед запуском' });
        return;
      }

      const rawSourceType = body.sourceType || 'internal';
      const sourceType: MailingSourceType =
        rawSourceType === 'cold_tg'
          ? 'cold_tg'
          : rawSourceType === 'cold_email'
          ? 'cold_email'
          : 'internal';
      const externalBotId = String(body.externalBotId || '').trim();
      const coldListId = String(body.coldListId || '').trim();

      if (sourceType === 'cold_tg' && !externalBotId) {
        res.status(400).json({ success: false, error: 'Выберите стороннего Telegram-бота' });
        return;
      }
      if (sourceType === 'cold_email' && !coldListId) {
        res.status(400).json({ success: false, error: 'Выберите список Email для холодной рассылки' });
        return;
      }

      const loadEstimate = estimateMessageLoadProfile({
        channel,
        content,
        attachmentType: attachments.attachmentType,
        attachmentUrl: attachments.attachmentUrl,
        attachmentUrls: attachments.attachmentUrls,
        inlineButtonsCount: inlineButtons.reduce((acc: number, row: any) => acc + (Array.isArray(row?.buttons) ? row.buttons.length : 1), 0)
      });

      const smtpCfg = await getSmtpConfigFromDb();
      const coldSmtpCfg = sourceType === 'cold_email' ? await getColdSmtpConfigFromDb() : null;
      const defaultBatch =
        sourceType === 'cold_email'
          ? coldSmtpCfg?.defaultEmailBatchSize || 2
          : channel === 'telegram_rich'
          ? smtpCfg.defaultTelegramBatchSize
          : smtpCfg.defaultEmailBatchSize;
      const defaultDelay =
        sourceType === 'cold_email'
          ? coldSmtpCfg?.defaultEmailDelayMs || 3000
          : channel === 'telegram_rich'
          ? smtpCfg.defaultTelegramDelayMs
          : smtpCfg.defaultEmailDelayMs;

      const batchSize = Math.min(100, Math.max(1, Number(body.batchSize) || defaultBatch));
      const delayMs = Math.min(90000, Math.max(200, Number(body.delayMs) || defaultDelay));

      let targetRecipients: Array<{ userId: string; telegramId: number; email: string; displayName: string }> = [];
      const selectedIds = Array.isArray(body.recipientUserIds)
        ? new Set(body.recipientUserIds.map((x: any) => String(x)))
        : null;

      if (sourceType === 'cold_tg') {
        const extBot = await getExternalBotById(externalBotId);
        if (!extBot) {
          res.status(404).json({ success: false, error: 'Внешний бот не найден в базе данных' });
          return;
        }
        // Strictly allow ONLY verified Active subscribers of that external bot
        const activeExtUsers = await listExternalTgUsers(externalBotId, 'Активный', 0);
        if (activeExtUsers.length === 0) {
          res.status(400).json({
            success: false,
            error: 'Сначала выполните каскадную проверку подписки: нет ни одного активного подписчика выбранного бота'
          });
          return;
        }
        targetRecipients = (selectedIds && selectedIds.size > 0
          ? activeExtUsers.filter((u) => selectedIds.has(u.id))
          : activeExtUsers
        ).map((u) => ({
          userId: u.id,
          telegramId: u.telegramId,
          email: '',
          displayName: u.displayName
        }));
      } else if (sourceType === 'cold_email') {
        const allContacts = await listColdEmailContacts(coldListId, 'all', 5000);
        const eligibleCold = allContacts.filter((c) => c.status === 'active' || c.status === 'sent');
        targetRecipients = (selectedIds && selectedIds.size > 0
          ? eligibleCold.filter((c) => selectedIds.has(c.id))
          : eligibleCold
        ).map((c) => ({
          userId: c.id,
          telegramId: 0,
          email: c.email,
          displayName: c.displayName || c.email.split('@')[0]
        }));
      } else {
        const eligible = await fetchEligibleRecipients(channel);
        targetRecipients = (selectedIds && selectedIds.size > 0
          ? eligible.filter((u) => selectedIds.has(u.userId))
          : eligible
        ).map((u) => ({
          userId: u.userId,
          telegramId: u.telegramId,
          email: u.email,
          displayName: u.displayName
        }));
      }

      if (targetRecipients.length === 0) {
        res.status(400).json({ success: false, error: 'Не выбрано ни одного доступного получателя для рассылки' });
        return;
      }

      const created = await createMailingCampaign({
        channel,
        sourceType,
        externalBotId,
        coldListId,
        title,
        subject,
        content,
        attachmentsJson: JSON.stringify(attachments),
        inlineButtonsJson: JSON.stringify(inlineButtons),
        batchSize,
        delayMs,
        createdBy: actor.userId,
        recipients: targetRecipients
      });

      // Immediately start background worker on the server so closing modal/browser never stops the mailing
      const startedCampaign =
        (await startMailingBackgroundWorker(created.campaign.id, { batchSize, delayMs })) ||
        created.campaign;

      res.json({
        success: true,
        campaign: startedCampaign,
        loadEstimate
      });
    } catch (err: any) {
      if (err instanceof MailingConflictError) {
        res.status(409).json({ success: false, error: err.message, activeCampaign: err.activeCampaign });
        return;
      }
      res.status(500).json({ success: false, error: err?.message || 'Ошибка создания рассылки' });
    }
  });

  // 6. List campaigns & inspect single campaign
  app.get('/api/admin/mailing/campaigns', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaigns = await listMailingCampaigns(50);
      res.json({ success: true, campaigns });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения истории рассылок' });
    }
  });

  app.get('/api/admin/mailing/campaigns/:id', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaign = await getMailingCampaignById(req.params.id);
      if (!campaign) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      const recipients = await getMailingRecipients(campaign.id, undefined, 5000);
      res.json({ success: true, campaign, recipients });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения деталей рассылки' });
    }
  });

  // 6b. List currently running background mailings (for minimized global widget across pages/reopens)
  app.get('/api/admin/mailing/active', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const activeCampaigns = await listActiveMailingSnapshots();
      res.json({ success: true, activeCampaigns });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения активных рассылок' });
    }
  });

  // 6c. Live campaign status snapshot (polled by open modal without driving batches from browser)
  app.get('/api/admin/mailing/campaigns/:id/status', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const snapshot = await getMailingWorkerLiveSnapshot(String(req.params.id || '').trim());
      if (!snapshot) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      res.json({ success: true, ...snapshot });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка чтения статуса рассылки' });
    }
  });

  // 6d. Resume / ensure background worker is running for a campaign with pending recipients
  app.post('/api/admin/mailing/campaigns/:id/resume', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaignId = String(req.params.id || '').trim();
      const existing = await getMailingCampaignById(campaignId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      const otherActive = await getActiveRunningMailing(campaignId);
      if (otherActive) {
        const label = otherActive.title || otherActive.subject || otherActive.id;
        res.status(409).json({
          success: false,
          error: `Сейчас уже выполняется рассылка «${label}». Дождитесь завершения или остановите её, прежде чем продолжать другую.`,
          activeCampaign: otherActive
        });
        return;
      }
      if (isMailingWorkerRunningNow(campaignId)) {
        const snapshot = await getMailingWorkerLiveSnapshot(campaignId);
        res.json({ success: true, alreadyRunning: true, campaign: snapshot?.campaign || existing, snapshot });
        return;
      }
      const batchSize = req.body?.batchSize ? Number(req.body.batchSize) : existing.batchSize;
      const delayMs = req.body?.delayMs ? Number(req.body.delayMs) : existing.delayMs;
      const campaign = await startMailingBackgroundWorker(campaignId, { batchSize, delayMs });
      const snapshot = await getMailingWorkerLiveSnapshot(campaignId);
      res.json({ success: true, campaign, snapshot });
    } catch (err: any) {
      if (err instanceof MailingConflictError) {
        res.status(409).json({ success: false, error: err.message, activeCampaign: err.activeCampaign });
        return;
      }
      res.status(500).json({ success: false, error: err?.message || 'Ошибка возобновления рассылки' });
    }
  });

  // 6e. Live speed adjustment applied immediately to the running server worker & saved to DB
  app.post('/api/admin/mailing/campaigns/:id/speed', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaignId = String(req.params.id || '').trim();
      const updated = await updateMailingWorkerSpeed(campaignId, {
        batchSize: req.body?.batchSize ? Number(req.body.batchSize) : undefined,
        delayMs: req.body?.delayMs ? Number(req.body.delayMs) : undefined,
        concurrency: req.body?.concurrency ? Number(req.body.concurrency) : undefined
      });
      if (!updated) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      res.json({ success: true, campaign: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка обновления скорости рассылки' });
    }
  });

  // 7. Execute one cascading batch (delegates to shared mutex-guarded worker)
  app.post('/api/admin/mailing/campaigns/:id/batch', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const result = await executeSingleMailingBatch(String(req.params.id || '').trim(), {
        batchSize: req.body?.batchSize ? Number(req.body.batchSize) : undefined,
        delayMs: req.body?.delayMs ? Number(req.body.delayMs) : undefined
      });
      if (!result.success && result.error?.includes('Одновременная отправка')) {
        res.status(409).json(result);
        return;
      }
      if (!result.success && !result.campaign) {
        res.status(404).json(result);
        return;
      }
      res.json(result);
    } catch (err: any) {
      console.error('[admin/mailing/batch] Error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Ошибка выполнения пакета рассылки' });
    }
  });

  // 8. Reset failed recipients in-place for retry & immediately start background worker
  app.post('/api/admin/mailing/campaigns/:id/retry-failed', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaignId = String(req.params.id || '').trim();
      const existing = await getMailingCampaignById(campaignId);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      const otherActive = await getActiveRunningMailing(campaignId);
      if (otherActive) {
        const label = otherActive.title || otherActive.subject || otherActive.id;
        res.status(409).json({
          success: false,
          error: `Сейчас уже выполняется рассылка «${label}». Дождитесь завершения или остановите её перед повтором ошибок.`,
          activeCampaign: otherActive
        });
        return;
      }
      if (isMailingWorkerRunningNow(campaignId) || existing.status === 'running') {
        res.status(409).json({
          success: false,
          error: 'Эта рассылка ещё выполняется. Дождитесь завершения или остановите её, затем нажмите «Повторить по ошибкам».',
          activeCampaign: existing
        });
        return;
      }

      const batchSize = req.body?.batchSize
        ? Math.min(100, Math.max(1, Number(req.body.batchSize) || existing.batchSize || 5))
        : undefined;
      const delayMs = req.body?.delayMs
        ? Math.min(90000, Math.max(200, Number(req.body.delayMs) || existing.delayMs || 1000))
        : undefined;

      const { resetCount, campaign } = await resetFailedRecipientsForRetry(campaignId, {
        batchSize,
        delayMs
      });

      if (resetCount === 0) {
        res.status(400).json({ success: false, error: 'Нет получателей со статусом «Ошибка» для повторной отправки' });
        return;
      }

      const started =
        (await startMailingBackgroundWorker(campaignId, {
          batchSize: batchSize ?? campaign?.batchSize,
          delayMs: delayMs ?? campaign?.delayMs
        })) || campaign;

      res.json({ success: true, resetCount, campaign: started });
    } catch (err: any) {
      if (err instanceof MailingConflictError) {
        res.status(409).json({ success: false, error: err.message, activeCampaign: err.activeCampaign });
        return;
      }
      res.status(500).json({ success: false, error: err?.message || 'Ошибка подготовки повторной отправки по ошибкам' });
    }
  });

  // 9. Stop / Pause campaign
  app.post('/api/admin/mailing/campaigns/:id/stop', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaignId = String(req.params.id || '').trim();
      const updated = await stopMailingWorker(campaignId);
      const snapshot = await getMailingWorkerLiveSnapshot(campaignId);
      res.json({ success: true, campaign: updated, snapshot });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка остановки рассылки' });
    }
  });

  // 10. Inspect & safely append missing eligible recipients to an existing campaign (works both while running and after stop/completion)
  async function resolveCampaignMissingRecipients(campaign: MailingCampaignRecord): Promise<{
    totalEligible: number;
    existingCount: number;
    missing: Array<{ userId: string; telegramId: number; email: string; displayName: string }>;
  }> {
    const existing = await getCampaignExistingRecipientKeys(campaign.id);
    let eligible: Array<{ userId: string; telegramId: number; email: string; displayName: string }> = [];

    if (campaign.sourceType === 'cold_tg') {
      if (!campaign.externalBotId) {
        return { totalEligible: 0, existingCount: existing.existingCount, missing: [] };
      }
      const activeExtUsers = await listExternalTgUsers(campaign.externalBotId, 'Активный', 0);
      eligible = activeExtUsers.map((u) => ({
        userId: u.id,
        telegramId: u.telegramId,
        email: '',
        displayName: u.displayName
      }));
    } else if (campaign.sourceType === 'cold_email') {
      if (!campaign.coldListId) {
        return { totalEligible: 0, existingCount: existing.existingCount, missing: [] };
      }
      const allContacts = await listColdEmailContacts(campaign.coldListId, 'all', 50000);
      eligible = allContacts
        .filter((c) => c.status === 'active' || c.status === 'sent')
        .map((c) => ({
          userId: c.id,
          telegramId: 0,
          email: c.email,
          displayName: c.displayName || c.email.split('@')[0]
        }));
    } else {
      const internalEligible = await fetchEligibleRecipients(campaign.channel);
      eligible = internalEligible.map((u) => ({
        userId: u.userId,
        telegramId: u.telegramId,
        email: u.email,
        displayName: u.displayName
      }));
    }

    const missing: Array<{ userId: string; telegramId: number; email: string; displayName: string }> = [];
    const seenUid = new Set<string>();
    const seenTg = new Set<number>();
    const seenEmail = new Set<string>();

    for (const item of eligible) {
      const uid = String(item.userId || '').trim();
      const tgId = Number(item.telegramId || 0);
      const em = String(item.email || '').trim().toLowerCase();

      const dupUid = Boolean(uid && (existing.userIds.has(uid) || seenUid.has(uid)));
      const dupTg = Boolean(tgId > 0 && (existing.telegramIds.has(tgId) || seenTg.has(tgId)));
      const dupEm = Boolean(em && (existing.emails.has(em) || seenEmail.has(em)));
      if (dupUid || dupTg || dupEm) continue;

      if (uid) seenUid.add(uid);
      if (tgId > 0) seenTg.add(tgId);
      if (em) seenEmail.add(em);
      missing.push(item);
    }

    return {
      totalEligible: eligible.length,
      existingCount: existing.existingCount,
      missing
    };
  }

  app.get('/api/admin/mailing/campaigns/:id/missing-recipients', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaign = await getMailingCampaignById(String(req.params.id || '').trim());
      if (!campaign) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      const result = await resolveCampaignMissingRecipients(campaign);
      res.json({
        success: true,
        totalEligible: result.totalEligible,
        existingCount: result.existingCount,
        missingCount: result.missing.length
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка проверки недостающих получателей' });
    }
  });

  app.post('/api/admin/mailing/campaigns/:id/append-missing', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaignId = String(req.params.id || '').trim();
      const campaign = await getMailingCampaignById(campaignId);
      if (!campaign) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }

      const { missing } = await resolveCampaignMissingRecipients(campaign);
      if (missing.length === 0) {
        res.json({
          success: true,
          addedCount: 0,
          skippedCount: 0,
          startedWorker: false,
          campaign,
          message: 'Все активные получатели уже добавлены в эту рассылку'
        });
        return;
      }

      const isThisRunning = isMailingWorkerRunningNow(campaignId) || campaign.status === 'running';
      const appended = await appendMissingRecipientsToCampaign({
        mailingId: campaignId,
        recipients: missing,
        nextStatus: isThisRunning ? 'running' : 'stopped'
      });

      let finalCampaign = appended.campaign;
      let startedWorker = false;
      const shouldAutoStart = req.body?.autoStart !== false;

      if (!isThisRunning && shouldAutoStart && appended.addedCount > 0) {
        const otherActive = await getActiveRunningMailing(campaignId);
        if (!otherActive) {
          finalCampaign =
            (await startMailingBackgroundWorker(campaignId, {
              batchSize: campaign.batchSize,
              delayMs: campaign.delayMs
            })) || finalCampaign;
          startedWorker = true;
        }
      }

      const message = isThisRunning
        ? `Добавлено ${appended.addedCount} оставшихся получателей в текущую очередь (без дублей). Отправка продолжится автоматически.`
        : startedWorker
        ? `Добавлено ${appended.addedCount} оставшихся получателей и запущена доотправка.`
        : `Добавлено ${appended.addedCount} оставшихся получателей в очередь. Нажмите «Продолжить», когда текущая рассылка завершится.`;

      res.json({
        success: true,
        addedCount: appended.addedCount,
        skippedCount: appended.skippedCount,
        startedWorker,
        campaign: finalCampaign,
        message
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка добавления оставшихся получателей' });
    }
  });
}
