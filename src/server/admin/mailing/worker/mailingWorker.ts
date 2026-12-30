import { sendRichTelegramMessage } from '../../../telegramRich';
import {
  createReusableSmtpTransporter,
  getColdSmtpConfigFromDb,
  getSmtpConfigFromDb,
  sendEmailWithDbSmtp
} from '../smtpConfigService';
import {
  analyzeBatchTelemetryAndRecommend,
  estimateMessageLoadProfile,
  type AdaptiveTelemetryRecommendation
} from '../mailingAdaptiveLoad';
import {
  getExternalBotById,
  updateExternalTgUserCheckResult
} from '../cold/coldTgBotsRepo';
import {
  getColdEmailUnsubscribeToken,
  markColdEmailContactResult
} from '../cold/coldEmailRepo';
import {
  getMailingCampaignById,
  getMailingRecipients,
  getOrCreateUserEmailUnsubscribeToken,
  listRunningMailingCampaigns,
  markUserTelegramBotStatus,
  recalculateAndSaveCampaignProgress,
  recordRecipientDeliveryResult,
  resolveMailingPublicSiteUrl,
  updateCampaignSpeed,
  type MailingCampaignRecord
} from '../mailingRepo';

export interface MailingBatchLogEntry {
  recipientId: string;
  userId: string;
  displayName: string;
  target: string;
  status: 'sent' | 'failed' | 'blocked' | 'deleted';
  note: string;
}

export interface MailingBatchExecutionResult {
  success: boolean;
  hasMore: boolean;
  percent: number;
  batchDurationMs: number;
  campaign: MailingCampaignRecord | null;
  batchLogs: MailingBatchLogEntry[];
  adaptiveRecommendation?: AdaptiveTelemetryRecommendation;
  error?: string;
}

interface WorkerRuntimeState {
  campaignId: string;
  batchSize: number;
  delayMs: number;
  stopRequested: boolean;
  isLoopRunning: boolean;
  lastBatchDurationMs: number | null;
  adaptiveRecommendation: AdaptiveTelemetryRecommendation | null;
  recentLogs: MailingBatchLogEntry[];
  errorMsg: string;
  updatedAtMs: number;
  preferMultipartMode?: 'partial' | 'full';
  forceSequential?: boolean;
  concurrency?: number;
}

export interface MailingWorkerSnapshot {
  campaign: MailingCampaignRecord;
  isWorkerActive: boolean;
  batchSize: number;
  delayMs: number;
  concurrency?: number;
  percent: number;
  lastBatchDurationMs: number | null;
  adaptiveRecommendation: AdaptiveTelemetryRecommendation | null;
  recentLogs: MailingBatchLogEntry[];
  errorMsg: string;
}

const activeWorkers = new Map<string, WorkerRuntimeState>();
const inFlightBatchCampaigns = new Set<string>();
const MAX_RECENT_LOGS = 150;

export class MailingConflictError extends Error {
  public readonly statusCode = 409;
  public readonly activeCampaign: MailingCampaignRecord;
  constructor(activeCampaign: MailingCampaignRecord, message?: string) {
    const label = activeCampaign.title || activeCampaign.subject || activeCampaign.id;
    super(
      message ||
        `Сейчас уже выполняется рассылка «${label}». Дождитесь завершения или остановите её перед запуском новой.`
    );
    this.name = 'MailingConflictError';
    this.activeCampaign = activeCampaign;
  }
}

export async function getActiveRunningMailing(
  excludeCampaignId?: string
): Promise<MailingCampaignRecord | null> {
  for (const [id, st] of activeWorkers.entries()) {
    if (id === excludeCampaignId) continue;
    if (st.isLoopRunning && !st.stopRequested) {
      const camp = await getMailingCampaignById(id);
      if (camp) return camp;
    }
  }
  for (const id of inFlightBatchCampaigns) {
    if (id === excludeCampaignId) continue;
    const camp = await getMailingCampaignById(id);
    if (camp) return camp;
  }
  const dbRunning = await listRunningMailingCampaigns();
  const otherDb = dbRunning.find((c) => c.id !== excludeCampaignId);
  return otherDb || null;
}

export function isMailingWorkerRunningNow(campaignId: string): boolean {
  const runtime = activeWorkers.get(campaignId);
  if (runtime?.stopRequested) return false;
  return Boolean(runtime?.isLoopRunning || inFlightBatchCampaigns.has(campaignId));
}

async function interruptibleSleep(ms: number, shouldStop: () => boolean): Promise<void> {
  const endAt = Date.now() + Math.max(0, ms);
  while (Date.now() < endAt) {
    if (shouldStop()) return;
    const step = Math.min(200, endAt - Date.now());
    await new Promise((r) => setTimeout(r, step));
  }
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

  // Only explicit server-independent Telegram Bot API delivery errors may change contact status.
  // Generic HTTP 403/Forbidden (e.g. proxy/WAF), "не найден" (e.g. file/media/bot), timeouts,
  // 5xx, and unknown errors MUST stay 'failed' so retry-on-errors works without false blocking.
  const isExplicitBlocked =
    s.includes('bot was blocked by the user') ||
    s.includes('bot was blocked') ||
    s.includes("bot can't initiate conversation with a user") ||
    s.includes("can't initiate conversation") ||
    s.includes('user blocked') ||
    /пользователь\s+\d+\s+заблокировал\s+бота/i.test(s);

  if (isExplicitBlocked) {
    return { status: 'blocked', isRateLimit: false, isTransient: false };
  }

  const isExplicitDeleted =
    s.includes('user is deactivated') ||
    s.includes('input_user_deactivated') ||
    s.includes('bad request: chat not found') ||
    s.includes('chat not found') ||
    s.includes('peer_id_invalid') ||
    s.includes('user not found') ||
    /аккаунт\s+пользователя\s+\d+\s+удалён\s+или\s+деактивирован/i.test(s) ||
    /чат\s+с\s+пользователем\s+\d+\s+не\s+найден/i.test(s);

  // Guard against generic proxy/file/app errors accidentally mentioning "chat not found" in non-TG wrappers
  const isNonTelegramFailure =
    /openresty|cloudflare|<html|файл не найден|шаблон не найден|бот не найден|multipart|таймаут|timeout|timed out/i.test(
      s
    );

  if (isExplicitDeleted && !isNonTelegramFailure) {
    return { status: 'deleted', isRateLimit: false, isTransient: false };
  }

  const isTransient =
    isRateLimit || /timeout|timed out|502|503|504|500|econnreset|etimedout|network|fetch failed|openresty|cloudflare/i.test(s);
  return { status: 'failed', retryAfterSec, isRateLimit, isTransient };
}

function computeCampaignPercent(campaign: MailingCampaignRecord): number {
  const total = Math.max(1, campaign.totalRecipients || 1);
  const processed =
    (campaign.sentCount || 0) +
    (campaign.failedCount || 0) +
    (campaign.blockedCount || 0) +
    (campaign.deletedCount || 0);
  if (processed >= total || campaign.status === 'completed') return 100;
  return Math.min(99, Math.round((processed / total) * 100));
}

function getOrCreateRuntimeState(campaign: MailingCampaignRecord): WorkerRuntimeState {
  const existing = activeWorkers.get(campaign.id);
  if (existing) return existing;
  const state: WorkerRuntimeState = {
    campaignId: campaign.id,
    batchSize: campaign.batchSize || 5,
    delayMs: campaign.delayMs || 1000,
    stopRequested: false,
    isLoopRunning: false,
    lastBatchDurationMs: null,
    adaptiveRecommendation: null,
    recentLogs: [],
    errorMsg: '',
    updatedAtMs: Date.now()
  };
  activeWorkers.set(campaign.id, state);
  return state;
}

function appendRecentLogs(state: WorkerRuntimeState, entries: MailingBatchLogEntry[]): void {
  if (entries.length === 0) return;
  const seen = new Set(entries.map((e) => e.recipientId));
  state.recentLogs = [
    ...entries.slice().reverse(),
    ...state.recentLogs.filter((old) => !seen.has(old.recipientId))
  ].slice(0, MAX_RECENT_LOGS);
  state.updatedAtMs = Date.now();
}

export async function executeSingleMailingBatch(
  campaignId: string,
  options?: { batchSize?: number; delayMs?: number }
): Promise<MailingBatchExecutionResult> {
  const otherInFlight = Array.from(inFlightBatchCampaigns).find((id) => id !== campaignId);
  if (otherInFlight) {
    const otherCamp = await getMailingCampaignById(otherInFlight);
    const label = otherCamp?.title || otherCamp?.subject || otherInFlight;
    return {
      success: false,
      hasMore: false,
      percent: 0,
      batchDurationMs: 0,
      campaign: await getMailingCampaignById(campaignId),
      batchLogs: [],
      error: `Сейчас уже выполняется рассылка «${label}». Одновременная отправка двух рассылок запрещена.`
    };
  }
  for (const [id, st] of activeWorkers.entries()) {
    if (id !== campaignId && st.isLoopRunning && !st.stopRequested) {
      const otherCamp = await getMailingCampaignById(id);
      const label = otherCamp?.title || otherCamp?.subject || id;
      return {
        success: false,
        hasMore: false,
        percent: 0,
        batchDurationMs: 0,
        campaign: await getMailingCampaignById(campaignId),
        batchLogs: [],
        error: `Сейчас уже выполняется рассылка «${label}». Одновременная отправка двух рассылок запрещена.`
      };
    }
  }

  if (inFlightBatchCampaigns.has(campaignId)) {
    const current = await getMailingCampaignById(campaignId);
    return {
      success: true,
      hasMore: current?.status === 'running',
      percent: current ? computeCampaignPercent(current) : 0,
      batchDurationMs: 0,
      campaign: current,
      batchLogs: []
    };
  }

  inFlightBatchCampaigns.add(campaignId);
  try {
    const campaign = await getMailingCampaignById(campaignId);
    if (!campaign) {
      return {
        success: false,
        hasMore: false,
        percent: 0,
        batchDurationMs: 0,
        campaign: null,
        batchLogs: [],
        error: 'Рассылка не найдена'
      };
    }

    const runtime = getOrCreateRuntimeState(campaign);
    if (campaign.status === 'stopped' || runtime.stopRequested) {
      return {
        success: true,
        hasMore: false,
        percent: computeCampaignPercent(campaign),
        batchDurationMs: 0,
        campaign,
        batchLogs: []
      };
    }

    const batchSize = Math.min(
      100,
      Math.max(1, Number(options?.batchSize) || runtime.batchSize || campaign.batchSize || 5)
    );
    const delayMs = Math.min(
      90000,
      Math.max(200, Number(options?.delayMs) || runtime.delayMs || campaign.delayMs || 1000)
    );
    runtime.batchSize = batchSize;
    runtime.delayMs = delayMs;

    const pending = await getMailingRecipients(campaign.id, 'pending', batchSize);
    if (pending.length === 0) {
      const finalized = await recalculateAndSaveCampaignProgress(campaign.id, {
        batchSize,
        delayMs,
        forceStatus: 'completed'
      });
      return {
        success: true,
        hasMore: false,
        percent: 100,
        batchDurationMs: 0,
        campaign: finalized,
        batchLogs: []
      };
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
    const batchLogs: MailingBatchLogEntry[] = [];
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
      const errText = 'Внешний Telegram-бот кампании не найден';
      runtime.errorMsg = errText;
      await recalculateAndSaveCampaignProgress(campaign.id, { forceStatus: 'stopped' });
      return {
        success: false,
        hasMore: false,
        percent: computeCampaignPercent(campaign),
        batchDurationMs: 0,
        campaign: await getMailingCampaignById(campaign.id),
        batchLogs: [],
        error: errText
      };
    }

    const publicSiteUrl = resolveMailingPublicSiteUrl();

    try {
      const defaultWaveConc =
        loadProfile.recommendedConcurrency ||
        (loadProfile.weightScore === 'heavy' ? 2 : loadProfile.weightScore === 'medium' ? 3 : 4);
      const targetConc =
        campaign.channel === 'telegram_rich' && !runtime.forceSequential
          ? Math.max(1, Math.min(5, runtime.concurrency || defaultWaveConc))
          : 1;
      runtime.concurrency = targetConc;
      const waveConcurrency = Math.min(pending.length, targetConc);

      const processRecipient = async (rec: typeof pending[number]) => {
        if (runtime.stopRequested) return;

        if (campaign.channel === 'telegram_rich') {
          const personalized = personalizeContent(campaign.content, rec.displayName);
          const isRetriedRecipient = Boolean(
            rec.updatedAt && campaign.createdAt && rec.updatedAt !== campaign.createdAt
          );
          const retrySuffix = isRetriedRecipient
            ? `_r_${rec.updatedAt.replace(/[^a-zA-Z0-9]/g, '')}`
            : '';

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
              allowAfterAmbiguousTimeout: isRetriedRecipient,
              dedupKey: `${campaign.id}_${rec.userId}_${rec.id}${retrySuffix}`,
              preferMultipartMode: runtime.preferMultipartMode,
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
            if (tgRes.usedMultipartMode) {
              runtime.preferMultipartMode =
                runtime.preferMultipartMode === 'full' ? 'full' : tgRes.usedMultipartMode;
            }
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
              note: tgRes.usedMultipartMode ? 'Доставлено (Rich multipart)' : 'Доставлено (Rich)'
            });
          } else {
            const errText = tgRes.error || 'Ошибка доставки Telegram';
            const classified = classifyTelegramDeliveryError(errText);
            if (classified.isTransient) transientErrors++;
            if (classified.isRateLimit) {
              rateLimitCount++;
              runtime.forceSequential = true;
              runtime.concurrency = 1;
            }
            if (classified.retryAfterSec) {
              maxRetryAfterSec = Math.max(maxRetryAfterSec, classified.retryAfterSec);
            }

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
      };

      for (let start = 0; start < pending.length; start += waveConcurrency) {
        if (runtime.stopRequested) break;
        const wave = pending.slice(start, start + waveConcurrency);
        if (wave.length === 1) {
          await processRecipient(wave[0]);
        } else {
          await Promise.all(wave.map((rec) => processRecipient(rec)));
        }
        if (start + waveConcurrency < pending.length && delayMs > 0 && !runtime.stopRequested) {
          const jitter =
            campaign.sourceType === 'cold_email' && coldSmtpCfg?.jitterMaxMs
              ? Math.floor(Math.random() * coldSmtpCfg.jitterMaxMs)
              : 0;
          const waveDelay =
            wave.length > 1 ? Math.max(180, Math.round(delayMs / wave.length)) : delayMs;
          await interruptibleSleep(waveDelay + jitter, () => runtime.stopRequested);
        }
      }
    } finally {
      try { transporter?.close(); } catch {}
    }

    const batchDurationMs = Date.now() - batchStartedAt;
    const latestDelay = runtime.delayMs || delayMs;
    const latestBatch = runtime.batchSize || batchSize;

    const latestDbCampaign = await getMailingCampaignById(campaign.id);
    const mustStop = runtime.stopRequested || latestDbCampaign?.status === 'stopped';
    if (mustStop) {
      runtime.stopRequested = true;
    }

    const updatedCampaign = await recalculateAndSaveCampaignProgress(campaign.id, {
      batchSize: latestBatch,
      delayMs: latestDelay,
      forceStatus: mustStop ? 'stopped' : undefined
    });

    const remainingPending = await getMailingRecipients(campaign.id, 'pending', 1);
    const hasMore =
      !mustStop &&
      remainingPending.length > 0 &&
      updatedCampaign?.status !== 'stopped';
    const percent = updatedCampaign ? computeCampaignPercent(updatedCampaign) : 100;

    const adaptiveRecommendation = analyzeBatchTelemetryAndRecommend({
      channel: campaign.channel,
      currentBatchSize: latestBatch,
      currentDelayMs: latestDelay,
      currentConcurrency: runtime.concurrency || 1,
      processedInBatch: Math.max(1, batchLogs.length),
      batchDurationMs,
      transientErrors,
      rateLimitCount,
      retryAfterSec: maxRetryAfterSec || undefined,
      weightScore: loadProfile.weightScore,
      usedMultipartCache: Boolean(runtime.preferMultipartMode)
    });

    runtime.lastBatchDurationMs = batchDurationMs;
    runtime.adaptiveRecommendation = adaptiveRecommendation;
    runtime.errorMsg = '';
    appendRecentLogs(runtime, batchLogs);

    return {
      success: true,
      hasMore,
      percent: hasMore ? Math.min(99, percent) : 100,
      batchDurationMs,
      campaign: updatedCampaign,
      batchLogs,
      adaptiveRecommendation
    };
  } finally {
    inFlightBatchCampaigns.delete(campaignId);
  }
}

export async function startMailingBackgroundWorker(
  campaignId: string,
  options?: { batchSize?: number; delayMs?: number }
): Promise<MailingCampaignRecord | null> {
  const campaign = await getMailingCampaignById(campaignId);
  if (!campaign) return null;

  const otherActive = await getActiveRunningMailing(campaignId);
  if (otherActive) {
    throw new MailingConflictError(otherActive);
  }

  const runtime = getOrCreateRuntimeState(campaign);
  runtime.stopRequested = false;
  runtime.errorMsg = '';
  if (options?.batchSize) {
    runtime.batchSize = Math.min(100, Math.max(1, Math.round(options.batchSize) || 5));
  } else {
    runtime.batchSize = campaign.batchSize || 5;
  }
  if (options?.delayMs) {
    runtime.delayMs = Math.min(90000, Math.max(200, Math.round(options.delayMs) || 1000));
  } else {
    runtime.delayMs = campaign.delayMs || 1000;
  }

  const pendingCheck = await getMailingRecipients(campaignId, 'pending', 1);
  if (pendingCheck.length === 0) {
    return recalculateAndSaveCampaignProgress(campaignId, {
      batchSize: runtime.batchSize,
      delayMs: runtime.delayMs,
      forceStatus: 'completed'
    });
  }

  const updated = await recalculateAndSaveCampaignProgress(campaignId, {
    batchSize: runtime.batchSize,
    delayMs: runtime.delayMs,
    forceStatus: 'running'
  });

  if (runtime.isLoopRunning) {
    return updated;
  }

  runtime.isLoopRunning = true;
  void (async () => {
    try {
      let hasMore = true;
      while (hasMore && !runtime.stopRequested) {
        const res = await executeSingleMailingBatch(campaignId, {
          batchSize: runtime.batchSize,
          delayMs: runtime.delayMs
        });
        if (!res.success) {
          runtime.errorMsg = res.error || 'Сбой фоновой рассылки';
          break;
        }
        hasMore = res.hasMore;
        if (hasMore && !runtime.stopRequested) {
          // Small breathing gap between batches so DB/UI reads stay snappy
          await new Promise((r) => setTimeout(r, 250));
        }
      }
    } catch (err: any) {
      runtime.errorMsg = err?.message || 'Ошибка фонового обработчика рассылки';
      console.error(`[MailingWorker] Fatal error for ${campaignId}:`, err);
    } finally {
      runtime.isLoopRunning = false;
      runtime.updatedAtMs = Date.now();
    }
  })();

  return updated;
}

export async function updateMailingWorkerSpeed(
  campaignId: string,
  options: { batchSize?: number; delayMs?: number; concurrency?: number }
): Promise<MailingCampaignRecord | null> {
  const campaign = await getMailingCampaignById(campaignId);
  if (!campaign) return null;

  const nextBatch = options.batchSize
    ? Math.min(100, Math.max(1, Math.round(options.batchSize) || campaign.batchSize || 5))
    : campaign.batchSize || 5;
  const nextDelay = options.delayMs
    ? Math.min(90000, Math.max(200, Math.round(options.delayMs) || campaign.delayMs || 1000))
    : campaign.delayMs || 1000;

  const runtime = getOrCreateRuntimeState(campaign);
  runtime.batchSize = nextBatch;
  runtime.delayMs = nextDelay;
  if (typeof options.concurrency === 'number' && Number.isFinite(options.concurrency)) {
    const nextConc =
      campaign.channel === 'telegram_rich'
        ? Math.min(5, Math.max(1, Math.round(options.concurrency)))
        : 1;
    runtime.concurrency = nextConc;
    runtime.forceSequential = nextConc <= 1;
  }
  runtime.updatedAtMs = Date.now();

  return updateCampaignSpeed(campaignId, nextBatch, nextDelay);
}

export async function stopMailingWorker(campaignId: string): Promise<MailingCampaignRecord | null> {
  const existing = activeWorkers.get(campaignId);
  if (existing) {
    existing.stopRequested = true;
    existing.updatedAtMs = Date.now();
  } else {
    activeWorkers.set(campaignId, {
      campaignId,
      batchSize: 5,
      delayMs: 1000,
      stopRequested: true,
      isLoopRunning: false,
      lastBatchDurationMs: null,
      adaptiveRecommendation: null,
      recentLogs: [],
      errorMsg: '',
      updatedAtMs: Date.now()
    });
  }
  return recalculateAndSaveCampaignProgress(campaignId, { forceStatus: 'stopped' });
}

export async function getMailingWorkerLiveSnapshot(
  campaignId: string
): Promise<MailingWorkerSnapshot | null> {
  const campaign = await getMailingCampaignById(campaignId);
  if (!campaign) return null;
  const runtime = activeWorkers.get(campaignId);
  const stopFlag = Boolean(runtime?.stopRequested);
  const isWorkerActive = Boolean(
    !stopFlag && (runtime?.isLoopRunning || inFlightBatchCampaigns.has(campaignId))
  );
  return {
    campaign: stopFlag && campaign.status === 'running' ? { ...campaign, status: 'stopped' } : campaign,
    isWorkerActive,
    batchSize: runtime?.batchSize || campaign.batchSize || 5,
    delayMs: runtime?.delayMs || campaign.delayMs || 1000,
    concurrency: runtime?.concurrency || 1,
    percent: computeCampaignPercent(campaign),
    lastBatchDurationMs: runtime?.lastBatchDurationMs ?? null,
    adaptiveRecommendation: runtime?.adaptiveRecommendation ?? null,
    recentLogs: runtime?.recentLogs ?? [],
    errorMsg: runtime?.errorMsg || ''
  };
}

export async function listActiveMailingSnapshots(): Promise<MailingWorkerSnapshot[]> {
  const runningCampaigns = await listRunningMailingCampaigns();
  const ids = new Set<string>(runningCampaigns.map((c) => c.id));
  for (const [id, st] of activeWorkers.entries()) {
    if (st.stopRequested) {
      ids.delete(id);
      continue;
    }
    if (st.isLoopRunning || inFlightBatchCampaigns.has(id)) {
      ids.add(id);
    }
  }
  const snapshots: MailingWorkerSnapshot[] = [];
  for (const id of ids) {
    if (activeWorkers.get(id)?.stopRequested) continue;
    const snap = await getMailingWorkerLiveSnapshot(id);
    if (snap && (snap.isWorkerActive || snap.campaign.status === 'running')) {
      snapshots.push(snap);
    }
  }
  snapshots.sort((a, b) => {
    if (a.isWorkerActive !== b.isWorkerActive) return a.isWorkerActive ? -1 : 1;
    return b.campaign.createdAt.localeCompare(a.campaign.createdAt);
  });
  // Strictly expose at most one active mailing so UI never opens/alternates two modals
  return snapshots.slice(0, 1);
}

export async function resumeInterruptedMailingsOnStartup(): Promise<void> {
  try {
    const running = await listRunningMailingCampaigns();
    if (running.length === 0) return;
    const sorted = [...running].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const [primary, ...duplicates] = sorted;

    if (duplicates.length > 0) {
      console.warn(
        `[MailingWorker] Found ${duplicates.length} extra running mailing(s) on startup — pausing them to enforce single active mailing rule.`
      );
      for (const dup of duplicates) {
        await recalculateAndSaveCampaignProgress(dup.id, { forceStatus: 'stopped' }).catch(() => null);
      }
    }

    console.log(`[MailingWorker] Resuming single interrupted mailing ${primary.id} in background...`);
    await startMailingBackgroundWorker(primary.id, {
      batchSize: primary.batchSize,
      delayMs: primary.delayMs
    });
  } catch (err) {
    console.warn('[MailingWorker] Failed to resume interrupted mailings on startup:', err);
  }
}
