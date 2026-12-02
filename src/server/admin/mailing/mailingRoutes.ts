import type { Express, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { getPgDB, getUserFromPg, normalizeUserId } from '../../db/postgres';
import { DB } from '../../db';
import { sendRichTelegramMessage } from '../../telegramRich';
import {
  createReusableSmtpTransporter,
  getColdSmtpConfigFromDb,
  getSmtpConfigFromDb,
  saveSmtpConfigToDb,
  sendEmailWithDbSmtp,
  toSafeSmtpConfigView
} from './smtpConfigService';
import {
  analyzeBatchTelemetryAndRecommend,
  estimateMessageLoadProfile,
  type MailingChannelType
} from './mailingAdaptiveLoad';
import {
  getExternalBotById,
  listExternalTgUsers,
  updateExternalTgUserCheckResult
} from './cold/coldTgBotsRepo';
import {
  getColdEmailUnsubscribeToken,
  listColdEmailContacts,
  markColdEmailContactResult
} from './cold/coldEmailRepo';
import {
  createMailingCampaign,
  fetchEligibleRecipients,
  getMailingCampaignById,
  getMailingRecipients,
  getOrCreateUserEmailUnsubscribeToken,
  listMailingCampaigns,
  markUserTelegramBotStatus,
  recalculateAndSaveCampaignProgress,
  recordRecipientDeliveryResult,
  resolveMailingPublicSiteUrl,
  type MailingSourceType
} from './mailingRepo';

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

function classifyTelegramDeliveryError(errMsg: string): {
  status: 'blocked' | 'deleted' | 'failed';
  retryAfterSec?: number;
  isRateLimit: boolean;
  isTransient: boolean;
} {
  const s = String(errMsg || '').toLowerCase();
  const retryMatch = s.match(/retry[_\s-]*after[:\s]*(\d+)/i);
  const retryAfterSec = retryMatch ? parseInt(retryMatch[1], 10) : undefined;
  const isRateLimit = s.includes('429') || s.includes('too many requests') || Boolean(retryAfterSec);

  if (
    s.includes('bot was blocked') ||
    s.includes('forbidden') ||
    s.includes('user blocked')
  ) {
    return { status: 'blocked', isRateLimit: false, isTransient: false };
  }
  if (s.includes('user is deactivated') || s.includes('chat not found')) {
    return { status: 'deleted', isRateLimit: false, isTransient: false };
  }
  const isTransient =
    isRateLimit || /timeout|timed out|502|503|504|econnreset|etimedout|network|fetch failed/i.test(s);
  return { status: 'failed', retryAfterSec, isRateLimit, isTransient };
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
      const channel: MailingChannelType =
        body.channel === 'email_html' ? 'email_html' : 'telegram_rich';
      const title = String(body.title || '').trim();
      const subject = String(body.subject || '').trim();
      const content = String(body.content || '').trim();
      const attachments = body.attachments || {};
      const inlineButtons = Array.isArray(body.inlineButtons) ? body.inlineButtons : [];

      if (!content && !attachments.attachmentUrl && (!Array.isArray(attachments.attachmentUrls) || attachments.attachmentUrls.length === 0)) {
        res.status(400).json({ success: false, error: 'Текст рассылки не может быть пустым' });
        return;
      }
      if (channel === 'email_html' && !subject) {
        res.status(400).json({ success: false, error: 'Укажите тему Email-письма перед запуском' });
        return;
      }

      const sourceType: MailingSourceType =
        body.sourceType === 'cold_tg'
          ? 'cold_tg'
          : body.sourceType === 'cold_email'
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

      const batchSize = Math.min(20, Math.max(1, Number(body.batchSize) || defaultBatch));
      const delayMs = Math.min(30000, Math.max(200, Number(body.delayMs) || defaultDelay));

      let targetRecipients: Array<{ userId: string; telegramId: number; email: string; displayName: string }> = [];
      const selectedIds = Array.isArray(body.recipientUserIds)
        ? new Set(body.recipientUserIds.map((x: any) => String(x)))
        : null;

      if (body.retryFromCampaignId) {
        const prevRecs = await getMailingRecipients(String(body.retryFromCampaignId), undefined, 5000);
        targetRecipients = prevRecs
          .filter((r) => r.status === 'failed' || r.status === 'pending')
          .map((r) => ({ userId: r.userId, telegramId: r.telegramId, email: r.email, displayName: r.displayName }));
      } else if (sourceType === 'cold_tg') {
        const extBot = await getExternalBotById(externalBotId);
        if (!extBot) {
          res.status(404).json({ success: false, error: 'Внешний бот не найден в базе данных' });
          return;
        }
        // Strictly allow ONLY verified Active subscribers of that external bot
        const activeExtUsers = await listExternalTgUsers(externalBotId, 'Активный', 5000);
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

      res.json({
        success: true,
        campaign: created.campaign,
        loadEstimate
      });
    } catch (err: any) {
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

  // 7. Execute one cascading batch with dynamic batchSize & delayMs + adaptive load telemetry
  app.post('/api/admin/mailing/campaigns/:id/batch', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const campaign = await getMailingCampaignById(req.params.id);
      if (!campaign) {
        res.status(404).json({ success: false, error: 'Рассылка не найдена' });
        return;
      }
      if (campaign.status === 'stopped') {
        res.json({ success: true, hasMore: false, campaign, batchLogs: [] });
        return;
      }

      const batchSize = Math.min(20, Math.max(1, Number(req.body?.batchSize) || campaign.batchSize || 5));
      const delayMs = Math.min(30000, Math.max(200, Number(req.body?.delayMs) || campaign.delayMs || 1000));

      const pending = await getMailingRecipients(campaign.id, 'pending', batchSize);
      if (pending.length === 0) {
        const finalized = await recalculateAndSaveCampaignProgress(campaign.id, { batchSize, delayMs, forceStatus: 'completed' });
        res.json({
          success: true,
          hasMore: false,
          percent: 100,
          campaign: finalized,
          batchLogs: []
        });
        return;
      }

      let attachments: any = {};
      let inlineButtons: any[] = [];
      try { attachments = JSON.parse(campaign.attachmentsJson || '{}'); } catch {}
      try { inlineButtons = JSON.parse(campaign.inlineButtonsJson || '[]'); } catch {}

      const loadProfile = estimateMessageLoadProfile({
        channel: campaign.channel,
        content: campaign.content,
        attachmentType: attachments.attachmentType,
        attachmentUrl: attachments.attachmentUrl,
        attachmentUrls: attachments.attachmentUrls,
        inlineButtonsCount: Array.isArray(inlineButtons) ? inlineButtons.length : 0
      });

      const batchStartedAt = Date.now();
      const batchLogs: Array<{
        recipientId: string;
        userId: string;
        displayName: string;
        target: string;
        status: 'sent' | 'failed' | 'blocked' | 'deleted';
        note: string;
      }> = [];

      let transientErrors = 0;
      let rateLimitCount = 0;
      let maxRetryAfterSec = 0;

      const coldSmtpCfg =
        campaign.sourceType === 'cold_email' ? await getColdSmtpConfigFromDb() : null;
      const primarySmtpCfg =
        campaign.channel === 'email_html' ? await getSmtpConfigFromDb() : null;
      const effectiveSmtpCfg =
        coldSmtpCfg && coldSmtpCfg.useSeparateColdSmtp && coldSmtpCfg.host && coldSmtpCfg.user && coldSmtpCfg.pass
          ? coldSmtpCfg
          : primarySmtpCfg;
      const transporter =
        effectiveSmtpCfg && effectiveSmtpCfg.host && effectiveSmtpCfg.user && effectiveSmtpCfg.pass
          ? createReusableSmtpTransporter(effectiveSmtpCfg)
          : null;

      const externalBot =
        campaign.sourceType === 'cold_tg' && campaign.externalBotId
          ? await getExternalBotById(campaign.externalBotId)
          : null;
      if (campaign.sourceType === 'cold_tg' && !externalBot) {
        res.status(404).json({ success: false, error: 'Внешний Telegram-бот кампании не найден' });
        return;
      }
      const publicSiteUrl = resolveMailingPublicSiteUrl();

      try {
        for (let idx = 0; idx < pending.length; idx++) {
          const rec = pending[idx];
          if (campaign.channel === 'telegram_rich') {
            const personalized = personalizeContent(campaign.content, rec.displayName);
            const tgRes = await sendRichTelegramMessage(
              campaign.title,
              personalized,
              {
                id: `${campaign.id}_${rec.userId}`,
                title: campaign.title,
                channel: String(rec.telegramId),
                channels: [String(rec.telegramId)],
                messageFormat: 'rich',
                linkPreviewEnabled: attachments.linkPreviewEnabled !== false,
                includeTitleInPost: false,
                attachmentType: attachments.attachmentType || 'none',
                attachmentUrl: attachments.attachmentUrl || '',
                attachmentUrls: Array.isArray(attachments.attachmentUrls) ? attachments.attachmentUrls : [],
                inlineButtons
              } as any,
              {
                channels: [String(rec.telegramId)],
                telegramId: rec.telegramId,
                messageFormat: 'rich',
                linkPreviewEnabled: attachments.linkPreviewEnabled !== false,
                includeTitleInPost: false,
                attachmentType: attachments.attachmentType || 'none',
                attachmentUrl: attachments.attachmentUrl || '',
                attachmentUrls: Array.isArray(attachments.attachmentUrls) ? attachments.attachmentUrls : [],
                inlineButtons,
                isTest: true,
                dedupKey: `${campaign.id}_${rec.userId}_${rec.id}`,
                ...(externalBot
                  ? {
                      botTokenOverride: externalBot.botToken,
                      botApiBaseOverride: externalBot.apiBaseUrl,
                      botProxyTypeOverride: externalBot.proxyType
                    }
                  : {})
              }
            );

            if (tgRes.ok) {
              await recordRecipientDeliveryResult({
                recipientId: rec.id,
                status: 'sent',
                messageId: tgRes.messageId || '1'
              });
              batchLogs.push({
                recipientId: rec.id,
                userId: rec.userId,
                displayName: rec.displayName,
                target: String(rec.telegramId),
                status: 'sent',
                note: 'Доставлено (Rich)'
              });
            } else {
              const errText = tgRes.error || 'Ошибка доставки Telegram';
              const classified = classifyTelegramDeliveryError(errText);
              if (classified.isTransient) transientErrors++;
              if (classified.isRateLimit) rateLimitCount++;
              if (classified.retryAfterSec) maxRetryAfterSec = Math.max(maxRetryAfterSec, classified.retryAfterSec);

              await recordRecipientDeliveryResult({
                recipientId: rec.id,
                status: classified.status,
                errorText: errText
              });

              if (campaign.sourceType === 'cold_tg' && externalBot) {
                if (classified.status === 'blocked' || classified.status === 'deleted') {
                  await updateExternalTgUserCheckResult({
                    botId: externalBot.id,
                    telegramId: rec.telegramId,
                    subscriptionStatus: classified.status === 'blocked' ? 'Блок' : 'Удален',
                    lastError: errText
                  });
                }
              } else {
                if (classified.status === 'blocked') {
                  await markUserTelegramBotStatus(rec.userId, rec.telegramId, 'Блок');
                } else if (classified.status === 'deleted') {
                  await markUserTelegramBotStatus(rec.userId, rec.telegramId, 'Удален');
                }
              }

              batchLogs.push({
                recipientId: rec.id,
                userId: rec.userId,
                displayName: rec.displayName,
                target: String(rec.telegramId),
                status: classified.status,
                note:
                  classified.status === 'blocked'
                    ? 'Бот заблокирован → статус «Блок»'
                    : classified.status === 'deleted'
                    ? 'Аккаунт удалён → статус «Удален»'
                    : errText
              });
            }
          } else {
            // Email HTML mode (internal or cold_email)
            let personalizedHtml = personalizeContent(campaign.content, rec.displayName);
            const personalizedSubject = personalizeContent(campaign.subject || campaign.title, rec.displayName);
            let emailHeaders: Record<string, string> | undefined;

            let unsubToken = '';
            if (campaign.sourceType === 'cold_email' && campaign.coldListId) {
              unsubToken = await getColdEmailUnsubscribeToken(campaign.coldListId, rec.email);
            } else if (rec.userId) {
              unsubToken = await getOrCreateUserEmailUnsubscribeToken(rec.userId);
            }

            if (unsubToken) {
              const unsubUrl = `${publicSiteUrl}/unsubscribe?token=${encodeURIComponent(unsubToken)}`;
              emailHeaders = {
                'List-Unsubscribe': `<${unsubUrl}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
              };
              personalizedHtml = personalizedHtml.replace(/\{\{\s*unsubscribeUrl\s*\}\}/gi, unsubUrl);
              if (!personalizedHtml.includes('/unsubscribe?token=')) {
                const unsubBlock = `<div style="margin-top:18px;padding-top:12px;border-top:1px solid #f5d0fe;text-align:center;font-size:13px;color:#475569;font-family:Arial,sans-serif;">Вы получили это письмо на адрес ${rec.email}. <a href="${unsubUrl}" style="color:#db2777;text-decoration:underline;font-weight:600;">Отписаться от рассылки</a></div>`;
                personalizedHtml = /<\/body>/i.test(personalizedHtml)
                  ? personalizedHtml.replace(/<\/body>/i, `${unsubBlock}</body>`)
                  : `${personalizedHtml}${unsubBlock}`;
              }
            }

            const emailRes = await sendEmailWithDbSmtp({
              to: rec.email,
              subject: personalizedSubject,
              html: personalizedHtml,
              headers: emailHeaders,
              transporter: transporter || undefined,
              cfgOverride: effectiveSmtpCfg || undefined
            });

            if (emailRes.ok) {
              await recordRecipientDeliveryResult({
                recipientId: rec.id,
                status: 'sent',
                messageId: emailRes.messageId || ''
              });
              if (campaign.sourceType === 'cold_email' && campaign.coldListId) {
                await markColdEmailContactResult({
                  listId: campaign.coldListId,
                  email: rec.email,
                  status: 'sent'
                });
              }
              batchLogs.push({
                recipientId: rec.id,
                userId: rec.userId,
                displayName: rec.displayName,
                target: rec.email,
                status: 'sent',
                note: 'Письмо отправлено'
              });
            } else {
              const errText = emailRes.error || 'Ошибка отправки SMTP';
              transientErrors++;
              if (/421|429|too many|rate limit/i.test(errText)) {
                rateLimitCount++;
              }
              const isHardBounce = /550|553|5\.1\.1|user unknown|no such user|mailbox unavailable|does not exist|invalid recipient/i.test(errText);
              if (campaign.sourceType === 'cold_email' && campaign.coldListId && isHardBounce) {
                await markColdEmailContactResult({
                  listId: campaign.coldListId,
                  email: rec.email,
                  status: 'bounced',
                  lastError: errText
                });
              }
              await recordRecipientDeliveryResult({
                recipientId: rec.id,
                status: 'failed',
                errorText: errText
              });
              batchLogs.push({
                recipientId: rec.id,
                userId: rec.userId,
                displayName: rec.displayName,
                target: rec.email,
                status: 'failed',
                note: isHardBounce ? `Bounce: ${errText}` : errText
              });
            }
          }

          if (idx < pending.length - 1 && delayMs > 0) {
            const jitter =
              campaign.sourceType === 'cold_email' && coldSmtpCfg?.jitterMaxMs
                ? Math.floor(Math.random() * coldSmtpCfg.jitterMaxMs)
                : 0;
            await new Promise((r) => setTimeout(r, delayMs + jitter));
          }
        }
      } finally {
        try { transporter?.close(); } catch {}
      }

      const batchDurationMs = Date.now() - batchStartedAt;
      const updatedCampaign = await recalculateAndSaveCampaignProgress(campaign.id, {
        batchSize,
        delayMs
      });

      const remainingPending = await getMailingRecipients(campaign.id, 'pending', 1);
      const hasMore = remainingPending.length > 0 && updatedCampaign?.status !== 'stopped';
      const total = Math.max(1, updatedCampaign?.totalRecipients || campaign.totalRecipients || 1);
      const processedTotal =
        (updatedCampaign?.sentCount || 0) +
        (updatedCampaign?.failedCount || 0) +
        (updatedCampaign?.blockedCount || 0) +
        (updatedCampaign?.deletedCount || 0);
      const percent = hasMore ? Math.min(99, Math.round((processedTotal / total) * 100)) : 100;

      const adaptiveRecommendation = analyzeBatchTelemetryAndRecommend({
        channel: campaign.channel,
        currentBatchSize: batchSize,
        currentDelayMs: delayMs,
        processedInBatch: pending.length,
        batchDurationMs,
        transientErrors,
        rateLimitCount,
        retryAfterSec: maxRetryAfterSec || undefined,
        weightScore: loadProfile.weightScore
      });

      res.json({
        success: true,
        hasMore,
        percent,
        batchDurationMs,
        campaign: updatedCampaign,
        batchLogs,
        adaptiveRecommendation
      });
    } catch (err: any) {
      console.error('[admin/mailing/batch] Error:', err);
      res.status(500).json({ success: false, error: err?.message || 'Ошибка выполнения пакета рассылки' });
    }
  });

  // 8. Stop / Pause campaign
  app.post('/api/admin/mailing/campaigns/:id/stop', async (req: Request, res: Response) => {
    const actor = await requireAdminActor(req, res);
    if (!actor) return;
    try {
      const updated = await recalculateAndSaveCampaignProgress(req.params.id, { forceStatus: 'stopped' });
      res.json({ success: true, campaign: updated });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Ошибка остановки рассылки' });
    }
  });
}
